export interface PreparedGeometryImage {
  base64: string;
  mimeType: 'image/jpeg' | 'image/png';
  previewDataUrl: string;
  width: number;
  height: number;
  originalBytes: number;
  processedBytes: number;
}

async function decodeImageSource(
  file: Blob
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể đọc tệp hình ảnh vừa chọn.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Fast ink/pencil contrast enhancement on light paper/whiteboard photos.
 * Sampled background lightness shifts paper background cleanly toward white
 * while deepening pencil/pen lines so AI detects edges and labels quickly.
 */
function applyPaperInkContrastBoost(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Estimate background luminance via fast strided sampling (80th percentile)
  const samples: number[] = [];
  const step = Math.max(4, Math.floor((width * height) / 4000)) * 4;
  for (let i = 0; i < data.length; i += step) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    samples.push(lum);
  }
  samples.sort((a, b) => a - b);
  const bgLum = samples.length > 0 ? samples[Math.floor(samples.length * 0.78)] : 220;

  // Skip enhancement if image is a dark-background whiteboard photo
  if (bgLum < 95) {
    return;
  }

  const whitePoint = Math.max(150, Math.min(248, bgLum * 0.94));
  const darkAnchor = Math.max(15, bgLum * 0.22);
  const span = Math.max(40, whitePoint - darkAnchor);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    if (lum >= whitePoint) {
      // Gently whiten paper / faint grid lines without hard clipping colored ink
      data[i] = Math.round(r + (255 - r) * 0.85);
      data[i + 1] = Math.round(g + (255 - g) * 0.85);
      data[i + 2] = Math.round(b + (255 - b) * 0.85);
    } else {
      // Stretch contrast on darker ink/pencil strokes while preserving hue
      const norm = Math.max(0, Math.min(1, (lum - darkAnchor) / span));
      const targetLum = Math.pow(norm, 1.18) * 235;
      const ratio = lum > 1 ? targetLum / lum : 0;
      data[i] = Math.max(0, Math.min(255, Math.round(r * ratio)));
      data[i + 1] = Math.max(0, Math.min(255, Math.round(g * ratio)));
      data[i + 2] = Math.max(0, Math.min(255, Math.round(b * ratio)));
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export async function prepareGeometryImageForAi(
  file: Blob,
  options?: { enhanceContrast?: boolean; maxDimension?: number }
): Promise<PreparedGeometryImage> {
  if (!file.type.startsWith('image/') && file.size > 0) {
    // Allow image blobs with empty mime type (e.g. clipboard) while rejecting clearly non-image types
    if (file.type && !file.type.startsWith('image/')) {
      throw new Error('Vui lòng chọn tệp hình ảnh (.png, .jpg, .jpeg, .webp).');
    }
  }

  const maxDim = options?.maxDimension ?? 1120;
  const enhanceContrast = options?.enhanceContrast ?? true;

  const decoded = await decodeImageSource(file);
  try {
    const srcW = Math.max(1, decoded.width);
    const srcH = Math.max(1, decoded.height);
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(64, Math.round(srcW * scale));
    const targetH = Math.max(64, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Không thể khởi tạo bộ xử lý ảnh trên trình duyệt.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    decoded.draw(ctx, targetW, targetH);

    if (enhanceContrast) {
      applyPaperInkContrastBoost(ctx, targetW, targetH);
    }

    const mimeType: 'image/jpeg' = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, 0.88);
    const base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const processedBytes = Math.round((base64.length * 3) / 4);

    return {
      base64,
      mimeType,
      previewDataUrl: dataUrl,
      width: targetW,
      height: targetH,
      originalBytes: file.size,
      processedBytes,
    };
  } finally {
    decoded.cleanup();
  }
}

export function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
