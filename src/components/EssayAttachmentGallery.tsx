import React, { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileImage,
  FileText,
  Loader2,
  RotateCw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { EssayAttachment } from '../types/exam';

interface EssayAttachmentGalleryProps {
  attachments: EssayAttachment[];
  getAuthToken?: () => Promise<string>;
  onRemove?: (attachmentId: string) => void;
  compact?: boolean;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const EssayAttachmentGallery: React.FC<EssayAttachmentGalleryProps> = ({
  attachments,
  getAuthToken,
  onRemove,
  compact = false,
}) => {
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [previewItem, setPreviewItem] = useState<EssayAttachment | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [imgNaturalSize, setImgNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [expandedWordId, setExpandedWordId] = useState<string | null>(null);

  const imageKey = attachments
    .filter((a) => a.kind === 'image')
    .map((a) => a.id)
    .join(',');

  // Preload authenticated blob URLs for image thumbnails
  useEffect(() => {
    if (!getAuthToken) return;
    let cancelled = false;
    const created: string[] = [];

    const loadImages = async () => {
      const imageAtts = attachments.filter((a) => a.kind === 'image');
      if (imageAtts.length === 0) return;

      try {
        const token = await getAuthToken();
        if (!token || cancelled) return;

        await Promise.all(
          imageAtts.map(async (att) => {
            if (blobUrls[att.id]) return;
            try {
              const res = await fetch(att.url, {
                headers: { Authorization: `Bearer ${token}` },
              });
              if (!res.ok || cancelled) return;
              const blob = await res.blob();
              if (cancelled) return;
              const objUrl = URL.createObjectURL(blob);
              created.push(objUrl);
              setBlobUrls((prev) => ({ ...prev, [att.id]: objUrl }));
            } catch {
              // Ignore single thumbnail error
            }
          })
        );
      } catch {
        // Ignore auth token error
      }
    };

    loadImages();

    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageKey]);

  const ensureBlobUrl = async (att: EssayAttachment): Promise<string | null> => {
    if (blobUrls[att.id]) return blobUrls[att.id];
    if (!getAuthToken) return null;

    setLoadingMap((prev) => ({ ...prev, [att.id]: true }));
    try {
      const token = await getAuthToken();
      const res = await fetch(att.url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      setBlobUrls((prev) => ({ ...prev, [att.id]: objUrl }));
      return objUrl;
    } catch {
      return null;
    } finally {
      setLoadingMap((prev) => ({ ...prev, [att.id]: false }));
    }
  };

  const handleOpenPreview = async (att: EssayAttachment) => {
    if (att.kind === 'word') {
      setExpandedWordId((prev) => (prev === att.id ? null : att.id));
      return;
    }
    await ensureBlobUrl(att);
    setZoomScale(1);
    setRotation(0);
    setImgNaturalSize(null);
    setPreviewItem(att);
  };

  const handleDownload = async (att: EssayAttachment) => {
    const objUrl = await ensureBlobUrl(att);
    if (!objUrl) return;
    const link = document.createElement('a');
    link.href = objUrl;
    link.download = att.fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="space-y-2.5">
      <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'} gap-2.5`}>
        {attachments.map((att) => {
          const thumbUrl = blobUrls[att.id];
          const isLoading = Boolean(loadingMap[att.id]);
          const isWordOpen = expandedWordId === att.id;

          return (
            <div
              key={att.id}
              className="border border-slate-200 bg-white rounded-lg p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-start gap-2.5">
                {att.kind === 'image' ? (
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(att)}
                    className="w-14 h-14 rounded-md border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer hover:border-sky-500 transition-colors"
                    title="Nhấn để phóng to ảnh bài làm"
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={att.fileName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <FileImage className="w-5 h-5 text-slate-400" />
                    )}
                  </button>
                ) : (
                  <div
                    className={`w-10 h-10 rounded-md border flex items-center justify-center shrink-0 ${
                      att.kind === 'pdf'
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : 'border-sky-200 bg-sky-50 text-sky-700'
                    }`}
                  >
                    <FileText className="w-5 h-5" />
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1">
                  <div
                    className="text-xs font-semibold text-slate-800 truncate"
                    title={att.fileName}
                  >
                    {att.fileName}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                    <span>
                      {att.kind === 'image'
                        ? 'Hình ảnh'
                        : att.kind === 'pdf'
                        ? 'Tệp PDF'
                        : 'Tệp Word'}
                    </span>
                    <span>·</span>
                    <span className="font-mono-tabular">{formatFileSize(att.sizeBytes)}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isLoading || !getAuthToken}
                    onClick={() => handleOpenPreview(att)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 disabled:opacity-50 rounded cursor-pointer"
                  >
                    {isLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Eye className="w-3 h-3" />
                    )}
                    {att.kind === 'word'
                      ? isWordOpen
                        ? 'Ẩn nội dung'
                        : 'Xem nội dung'
                      : 'Xem bài'}
                  </button>

                  {getAuthToken && (
                    <button
                      type="button"
                      onClick={() => handleDownload(att)}
                      title="Tải tệp xuống"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      Tải về
                    </button>
                  )}
                </div>

                {onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(att.id)}
                    title="Xoá tệp này"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Xoá
                  </button>
                )}
              </div>

              {att.kind === 'word' && isWordOpen && (
                <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700 whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
                  {att.extractedText?.trim()
                    ? att.extractedText
                    : 'Không trích xuất được văn bản thuần túy từ tệp Word này (có thể nội dung là ảnh dán hoặc định dạng .doc cũ). Vui lòng tải tệp về để xem đầy đủ.'}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Lightbox Preview Modal for Images & PDF */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="bg-white rounded-xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {previewItem.fileName}
                </div>
                <div className="text-xs text-slate-500">
                  {previewItem.kind === 'image' ? 'Ảnh bài làm đính kèm' : 'Tài liệu PDF bài làm'}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {previewItem.kind === 'image' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setZoomScale((s) => Math.max(0.5, Number((s - 0.25).toFixed(2))))}
                      className="p-1.5 text-slate-700 border border-slate-200 bg-white hover:bg-slate-100 rounded-md cursor-pointer"
                      title="Thu nhỏ"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomScale(1)}
                      title="Đặt lại 100%"
                      className="min-w-[46px] px-1.5 py-1 text-xs font-mono-tabular font-semibold text-slate-700 hover:bg-slate-200/70 rounded-md text-center cursor-pointer"
                    >
                      {Math.round(zoomScale * 100)}%
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomScale((s) => Math.min(4, Number((s + 0.25).toFixed(2))))}
                      className="p-1.5 text-slate-700 border border-slate-200 bg-white hover:bg-slate-100 rounded-md cursor-pointer"
                      title="Phóng to"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="p-1.5 text-slate-700 border border-slate-200 bg-white hover:bg-slate-100 rounded-md cursor-pointer"
                      title="Xoay ảnh 90°"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => handleDownload(previewItem)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-100 rounded-md cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tải về
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div
              className="flex-1 overflow-auto bg-slate-900/5 p-4 flex min-h-[420px]"
              onWheel={(e) => {
                if (previewItem.kind !== 'image') return;
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.2 : -0.2;
                setZoomScale((s) => Math.max(0.5, Math.min(4, Number((s + delta).toFixed(2)))));
              }}
            >
              {blobUrls[previewItem.id] ? (
                previewItem.kind === 'image' ? (
                  (() => {
                    const isQuarterTurn = rotation % 180 !== 0;
                    if (!imgNaturalSize) {
                      return (
                        <div className="m-auto flex items-center justify-center">
                          <img
                            src={blobUrls[previewItem.id]}
                            alt={previewItem.fileName}
                            onLoad={(e) =>
                              setImgNaturalSize({
                                w: e.currentTarget.naturalWidth || e.currentTarget.clientWidth,
                                h: e.currentTarget.naturalHeight || e.currentTarget.clientHeight,
                              })
                            }
                            style={{
                              transform: `scale(${zoomScale}) rotate(${rotation}deg)`,
                              transformOrigin: 'center center',
                            }}
                            className="max-w-full max-h-[72vh] object-contain transition-transform duration-150 rounded shadow"
                          />
                        </div>
                      );
                    }
                    const maxFitW = 880;
                    const maxFitH = typeof window !== 'undefined' ? Math.min(580, window.innerHeight * 0.68) : 540;
                    const natW = isQuarterTurn ? imgNaturalSize.h : imgNaturalSize.w;
                    const natH = isQuarterTurn ? imgNaturalSize.w : imgNaturalSize.h;
                    const fitRatio = Math.min(1, maxFitW / natW, maxFitH / natH);
                    const dispW = Math.max(48, Math.round(imgNaturalSize.w * fitRatio * zoomScale));
                    const dispH = Math.max(48, Math.round(imgNaturalSize.h * fitRatio * zoomScale));
                    const boxW = isQuarterTurn ? dispH : dispW;
                    const boxH = isQuarterTurn ? dispW : dispH;
                    return (
                      <div
                        className="m-auto flex items-center justify-center shrink-0"
                        style={{ width: boxW, height: boxH }}
                      >
                        <img
                          src={blobUrls[previewItem.id]}
                          alt={previewItem.fileName}
                          width={dispW}
                          height={dispH}
                          style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
                          className="max-w-none shrink-0 rounded shadow transition-all duration-150"
                        />
                      </div>
                    );
                  })()
                ) : (
                  <iframe
                    src={blobUrls[previewItem.id]}
                    title={previewItem.fileName}
                    className="w-full h-[72vh] rounded border border-slate-200 bg-white m-auto"
                  />
                )
              ) : (
                <div className="m-auto flex items-center gap-2 text-sm text-slate-600">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Đang tải tệp bài làm...
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
