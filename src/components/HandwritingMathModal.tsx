import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Code2,
  CornerDownLeft,
  Eraser,
  GripHorizontal,
  Lasso,
  Loader2,
  Maximize2,
  Minimize2,
  PenTool,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { MathText } from './MathText';

interface HandwritingMathModalProps {
  isOpen: boolean;
  questionLabel?: string;
  getAuthToken: () => Promise<string>;
  onClose: () => void;
  onInsert: (wrappedLatex: string, options?: { keepOpen?: boolean }) => void;
}

type ToolMode = 'write' | 'erase' | 'select';
type RecognizeMode = 'auto' | 'math' | 'text';
type OutputKind = 'math' | 'text';
type PanelSize = 'compact' | 'expanded' | 'full';

interface StrokePoint {
  x: number;
  y: number;
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Stroke {
  id: string;
  points: StrokePoint[];
  bbox: BBox;
}

interface SelectionRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const DEFAULT_PAD_WIDTH = 760;
const DEFAULT_PAD_HEIGHT = 290;
const MIN_PAD_HEIGHT = 220;
const MAX_PAD_HEIGHT = 760;
const STROKE_WIDTH = 3.2;

function formatMathLines(raw: string, displayBlock: boolean): string {
  let normalized = raw.trim();
  if (!normalized) return '';
  normalized = normalized.replace(/\\begin\{([^}]+)\}[\s\S]*?\\end\{\1\}/g, (block) =>
    block.replace(/\s*\r?\n\s*/g, ' ')
  );
  normalized = normalized.replace(/\\left\[[\s\S]*?\\right\./g, (block) =>
    block.replace(/\s*\r?\n\s*/g, ' ')
  );

  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.replace(/^\$+/, '').replace(/\$+$/, '').trim())
    .filter(Boolean);

  if (lines.length === 0) return '';
  return lines
    .map((line) => (displayBlock ? `$\\displaystyle ${line}$` : `$${line}$`))
    .join('\n');
}

function computeBBox(points: StrokePoint[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function distancePointToSegment(
  p: StrokePoint,
  a: StrokePoint,
  b: StrokePoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

function hitTestStroke(stroke: Stroke, pt: StrokePoint, radius = 14): boolean {
  if (
    pt.x < stroke.bbox.minX - radius ||
    pt.x > stroke.bbox.maxX + radius ||
    pt.y < stroke.bbox.minY - radius ||
    pt.y > stroke.bbox.maxY + radius
  ) {
    return false;
  }
  const pts = stroke.points;
  if (pts.length === 1) {
    return Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y) <= radius;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    if (distancePointToSegment(pt, pts[i], pts[i + 1]) <= radius) {
      return true;
    }
  }
  return false;
}

function strokeIntersectsRect(stroke: Stroke, rect: SelectionRect): boolean {
  const minX = Math.min(rect.x1, rect.x2);
  const maxX = Math.max(rect.x1, rect.x2);
  const minY = Math.min(rect.y1, rect.y2);
  const maxY = Math.max(rect.y1, rect.y2);

  if (
    stroke.bbox.maxX < minX ||
    stroke.bbox.minX > maxX ||
    stroke.bbox.maxY < minY ||
    stroke.bbox.minY > maxY
  ) {
    return false;
  }

  return stroke.points.some(
    (p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY
  );
}

function drawSmoothStroke(ctx: CanvasRenderingContext2D, points: StrokePoint[]) {
  if (points.length === 0) return;
  ctx.beginPath();
  if (points.length === 1) {
    ctx.arc(points[0].x, points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

function renderStrokesToCleanPngBase64(targetStrokes: Stroke[]): string | null {
  if (targetStrokes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of targetStrokes) {
    if (s.bbox.minX < minX) minX = s.bbox.minX;
    if (s.bbox.minY < minY) minY = s.bbox.minY;
    if (s.bbox.maxX > maxX) maxX = s.bbox.maxX;
    if (s.bbox.maxY > maxY) maxY = s.bbox.maxY;
  }

  const padding = 28;
  const contentW = Math.max(80, maxX - minX + padding * 2);
  const contentH = Math.max(64, maxY - minY + padding * 2);
  const scale = Math.min(2.0, Math.max(1.25, 760 / Math.max(contentW, contentH)));

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.round(contentW * scale);
  offscreen.height = Math.round(contentH * scale);
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(padding - minX, padding - minY);
  ctx.strokeStyle = '#0F172A';
  ctx.fillStyle = '#0F172A';
  ctx.lineWidth = STROKE_WIDTH + 0.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const s of targetStrokes) {
    drawSmoothStroke(ctx, s.points);
  }
  ctx.restore();

  const dataUrl = offscreen.toDataURL('image/png');
  return dataUrl.replace(/^data:image\/png;base64,/, '');
}

export const HandwritingMathModal: React.FC<HandwritingMathModalProps> = ({
  isOpen,
  questionLabel,
  getAuthToken,
  onClose,
  onInsert,
}) => {
  const [tool, setTool] = useState<ToolMode>('write');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [undoStack, setUndoStack] = useState<Stroke[][]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[][]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionRect, setSelectionRect] = useState<SelectionRect | null>(null);

  const [recognizeMode, setRecognizeMode] = useState<RecognizeMode>('auto');
  const [detectedKind, setDetectedKind] = useState<OutputKind>('math');
  const [recognizedLatex, setRecognizedLatex] = useState('');
  const [candidates, setCandidates] = useState<string[]>([]);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [recognizeError, setRecognizeError] = useState('');
  const [showRawEdit, setShowRawEdit] = useState(false);
  const [insertAsDisplayBlock, setInsertAsDisplayBlock] = useState(false);
  const [autoRecognize, setAutoRecognize] = useState(true);
  const [cooldownSecondsLeft, setCooldownSecondsLeft] = useState(0);
  const [eraserCursor, setEraserCursor] = useState<StrokePoint | null>(null);
  const [panelSize, setPanelSize] = useState<PanelSize>('compact');
  const [padHeight, setPadHeight] = useState<number>(DEFAULT_PAD_HEIGHT);
  const basePadWidth =
    panelSize === 'full' ? 1160 : panelSize === 'expanded' ? 960 : DEFAULT_PAD_WIDTH;
  const maxStrokeX = useMemo(() => {
    let mx = 0;
    for (const s of strokes) {
      if (s.bbox.maxX > mx) mx = s.bbox.maxX;
    }
    return mx;
  }, [strokes]);
  const padWidth = Math.max(basePadWidth, Math.ceil(maxStrokeX + 24));
  const padWidthRef = useRef<number>(padWidth);
  padWidthRef.current = padWidth;
  const padHeightRef = useRef<number>(padHeight);
  padHeightRef.current = padHeight;

  // Draggable window position
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const padResizeRef = useRef<{
    resizing: boolean;
    startY: number;
    origH: number;
  }>({ resizing: false, startY: 0, origH: DEFAULT_PAD_HEIGHT });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const isDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const eraseSnapshotTakenRef = useRef(false);
  const selectionStartRef = useRef<StrokePoint | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastRecognizedSigRef = useRef<string>('');
  const cooldownUntilRef = useRef<number>(0);
  const resultCacheRef = useRef<
    Map<string, { detectedKind: OutputKind; primaryLatex: string; candidates: string[] }>
  >(new Map());

  // Keep latest strokes in ref for pointermove/pointerup synchronous access
  const strokesRef = useRef<Stroke[]>(strokes);
  strokesRef.current = strokes;

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (padResizeRef.current.resizing) {
        const dy = e.clientY - padResizeRef.current.startY;
        const nextH = Math.round(
          Math.max(MIN_PAD_HEIGHT, Math.min(MAX_PAD_HEIGHT, padResizeRef.current.origH + dy))
        );
        setPadHeight(nextH);
        return;
      }

      if (!dragStateRef.current.dragging) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      const rawX = dragStateRef.current.origX + dx;
      const rawY = dragStateRef.current.origY + dy;

      const panelEl = panelRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelW = panelEl?.offsetWidth ?? Math.min(760, vw - 24);
      const panelH = panelEl?.offsetHeight ?? Math.min(580, vh - 24);

      const minVisibleX = Math.min(180, panelW * 0.4);
      const maxX = Math.max(0, (vw + panelW) / 2 - minVisibleX);
      const minX = -maxX;
      const maxY = Math.max(0, (vh + panelH) / 2 - 56);
      const minY = -Math.max(0, (vh - panelH) / 2 - 8);

      setDragOffset({
        x: Math.min(Math.max(rawX, minX), maxX),
        y: Math.min(Math.max(rawY, minY), maxY),
      });
    };
    const stopDrag = () => {
      dragStateRef.current.dragging = false;
      padResizeRef.current.resizing = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, []);

  const applyPanelSize = (nextSize: PanelSize) => {
    setPanelSize(nextSize);
    if (nextSize === 'compact') {
      setPadHeight(290);
    } else if (nextSize === 'expanded') {
      setPadHeight(380);
    } else {
      setPadHeight(450);
      setDragOffset({ x: 0, y: 0 });
    }
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: dragOffset.x,
      origY: dragOffset.y,
    };
  };

  // Cleanup timers/requests when closed
  useEffect(() => {
    if (!isOpen) {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    }
  }, [isOpen]);

  // Countdown timer when server returns 429 rate-limit cooldown
  useEffect(() => {
    if (cooldownSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((cooldownUntilRef.current - Date.now()) / 1000));
      setCooldownSecondsLeft(rem);
      if (rem === 0) {
        setRecognizeError('');
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSecondsLeft]);

  const runRecognition = useCallback(
    async (
      targetStrokes: Stroke[],
      options?: { force?: boolean; selectionOnly?: boolean; modeOverride?: RecognizeMode }
    ) => {
      const effectiveMode = options?.modeOverride ?? recognizeMode;

      if (targetStrokes.length === 0) {
        if (abortRef.current) {
          abortRef.current.abort();
          abortRef.current = null;
        }
        setRecognizedLatex('');
        setCandidates([]);
        setRecognizeError('');
        setIsRecognizing(false);
        lastRecognizedSigRef.current = '';
        return;
      }

      const sig =
        `${effectiveMode}:` +
        (options?.selectionOnly ? 'sel:' : 'all:') +
        targetStrokes.map((s) => `${s.id}:${s.points.length}`).join('|');

      if (!options?.force && sig === lastRecognizedSigRef.current) {
        return;
      }

      const base64 = renderStrokesToCleanPngBase64(targetStrokes);
      if (!base64) return;

      const cacheKey = `${effectiveMode}:${Boolean(options?.selectionOnly)}:${base64}`;
      const cached = resultCacheRef.current.get(cacheKey);
      if (cached) {
        lastRecognizedSigRef.current = sig;
        setDetectedKind(cached.detectedKind);
        if (cached.primaryLatex) setRecognizedLatex(cached.primaryLatex);
        setCandidates(cached.candidates);
        setRecognizeError('');
        return;
      }

      if (Date.now() < cooldownUntilRef.current) {
        const rem = Math.max(1, Math.ceil((cooldownUntilRef.current - Date.now()) / 1000));
        setCooldownSecondsLeft(rem);
        setRecognizeError(
          `Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời. Tự động mở lại sau ${rem} giây...`
        );
        return;
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setIsRecognizing(true);
      setRecognizeError('');

      try {
        const token = await getAuthToken();
        const res = await fetch('/api/ai/recognize-handwritten-math', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            imageBase64: base64,
            selectionOnly: Boolean(options?.selectionOnly),
            mode: effectiveMode,
          }),
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => ({}))) as {
          detectedKind?: OutputKind;
          primaryLatex?: string;
          candidates?: string[];
          error?: string;
          retryAfterSeconds?: number;
        };

        if (!res.ok) {
          if (res.status === 429) {
            const waitSec =
              typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
                ? Math.min(90, Math.ceil(payload.retryAfterSeconds))
                : 25;
            cooldownUntilRef.current = Date.now() + waitSec * 1000;
            setCooldownSecondsLeft(waitSec);
          }
          throw new Error(payload.error || 'Không thể nhận dạng nội dung viết tay.');
        }

        lastRecognizedSigRef.current = sig;
        const resolvedKind: OutputKind =
          effectiveMode === 'text'
            ? 'text'
            : effectiveMode === 'math'
            ? 'math'
            : payload.detectedKind === 'text'
            ? 'text'
            : 'math';
        setDetectedKind(resolvedKind);

        const primary = typeof payload.primaryLatex === 'string' ? payload.primaryLatex.trim() : '';
        const list = Array.isArray(payload.candidates)
          ? payload.candidates.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          : [];
        const finalList = list.length > 0 ? list : primary ? [primary] : [];

        if (primary) {
          setRecognizedLatex(primary);
        }
        setCandidates(finalList);

        if (resultCacheRef.current.size >= 60) {
          const oldest = resultCacheRef.current.keys().next().value;
          if (oldest) resultCacheRef.current.delete(oldest);
        }
        resultCacheRef.current.set(cacheKey, {
          detectedKind: resolvedKind,
          primaryLatex: primary,
          candidates: finalList,
        });
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setRecognizeError(
          err instanceof Error ? err.message : 'Lỗi kết nối khi nhận dạng chữ viết tay.'
        );
      } finally {
        if (abortRef.current === controller) {
          setIsRecognizing(false);
        }
      }
    },
    [getAuthToken, recognizeMode]
  );

  // Smart debounced live recognition (1.5s idle after strokes settle, paused during rate-limit cooldown)
  useEffect(() => {
    if (!isOpen) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (strokes.length === 0) {
      setRecognizedLatex('');
      setCandidates([]);
      setRecognizeError('');
      setIsRecognizing(false);
      lastRecognizedSigRef.current = '';
      return;
    }

    if (!autoRecognize || cooldownSecondsLeft > 0) {
      return;
    }

    debounceTimerRef.current = window.setTimeout(() => {
      if (isDrawingRef.current || isErasingRef.current) return;
      void runRecognition(strokes);
    }, 1500);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [strokes, isOpen, recognizeMode, autoRecognize, cooldownSecondsLeft, runRecognition]);

  // Redraw yellow grid & ruled writing pad & strokes
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const currentPadW = padWidthRef.current;
    const currentPadH = padHeightRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = currentPadW * dpr;
    const targetH = currentPadH * dpr;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Warm yellow notebook background matching the video
    const bgGrad = ctx.createLinearGradient(0, 0, 0, currentPadH);
    bgGrad.addColorStop(0, '#FEF9C3');
    bgGrad.addColorStop(1, '#FEF3C7');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, currentPadW, currentPadH);

    // Subtle graph paper sub-grid lines
    const gridStep = 24;
    ctx.strokeStyle = 'rgba(180, 148, 62, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gridStep; x < currentPadW; x += gridStep) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, currentPadH);
    }
    for (let y = gridStep; y < currentPadH; y += gridStep) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(currentPadW, y + 0.5);
    }
    ctx.stroke();

    // Clearer notebook horizontal writing line guides every 48px for multi-line writing
    const lineStep = 48;
    ctx.strokeStyle = 'rgba(161, 128, 42, 0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = lineStep; y < currentPadH; y += lineStep) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(currentPadW, y + 0.5);
    }
    ctx.stroke();

    // Draw committed strokes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokesRef.current) {
      const isSelected = selectedIds.includes(stroke.id);
      if (isSelected) {
        ctx.strokeStyle = 'rgba(2, 132, 199, 0.28)';
        ctx.fillStyle = 'rgba(2, 132, 199, 0.28)';
        ctx.lineWidth = STROKE_WIDTH + 6;
        drawSmoothStroke(ctx, stroke.points);
      }
      ctx.strokeStyle = isSelected ? '#0369A1' : '#0F172A';
      ctx.fillStyle = isSelected ? '#0369A1' : '#0F172A';
      ctx.lineWidth = STROKE_WIDTH;
      drawSmoothStroke(ctx, stroke.points);
    }

    // Draw active stroke in progress
    if (activeStrokeRef.current) {
      ctx.strokeStyle = '#0F172A';
      ctx.fillStyle = '#0F172A';
      ctx.lineWidth = STROKE_WIDTH;
      drawSmoothStroke(ctx, activeStrokeRef.current.points);
    }

    // Draw selection bounding box if strokes are selected
    if (selectedIds.length > 0) {
      const selStrokes = strokesRef.current.filter((s) => selectedIds.includes(s.id));
      if (selStrokes.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const s of selStrokes) {
          minX = Math.min(minX, s.bbox.minX);
          minY = Math.min(minY, s.bbox.minY);
          maxX = Math.max(maxX, s.bbox.maxX);
          maxY = Math.max(maxY, s.bbox.maxY);
        }
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(minX - 8, minY - 8, maxX - minX + 16, maxY - minY + 16);
        ctx.setLineDash([]);
      }
    }

    // Draw active marquee selection rectangle
    if (selectionRect) {
      const rx = Math.min(selectionRect.x1, selectionRect.x2);
      const ry = Math.min(selectionRect.y1, selectionRect.y2);
      const rw = Math.abs(selectionRect.x2 - selectionRect.x1);
      const rh = Math.abs(selectionRect.y2 - selectionRect.y1);
      ctx.fillStyle = 'rgba(2, 132, 199, 0.12)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
    }

    // Draw eraser indicator cursor
    if (tool === 'erase' && eraserCursor) {
      ctx.beginPath();
      ctx.arc(eraserCursor.x, eraserCursor.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220, 38, 38, 0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.65)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }

    ctx.restore();
  }, [selectedIds, selectionRect, tool, eraserCursor]);

  useEffect(() => {
    if (isOpen) {
      redrawCanvas();
    }
  }, [isOpen, strokes, selectedIds, selectionRect, tool, eraserCursor, padWidth, padHeight, redrawCanvas]);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const currentPadW = padWidthRef.current;
    const currentPadH = padHeightRef.current;
    const scaleX = currentPadW / rect.width;
    const scaleY = currentPadH / rect.height;
    return {
      x: Math.max(0, Math.min(currentPadW, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(currentPadH, (e.clientY - rect.top) * scaleY)),
    };
  };

  const pushHistorySnapshot = (prevStrokes: Stroke[]) => {
    setUndoStack((u) => [...u.slice(-29), prevStrokes]);
    setRedoStack([]);
  };

  const eraseAtPoint = (pt: StrokePoint) => {
    const cur = strokesRef.current;
    const remaining = cur.filter((s) => !hitTestStroke(s, pt, 14));
    if (remaining.length !== cur.length) {
      if (!eraseSnapshotTakenRef.current) {
        pushHistorySnapshot(cur);
        eraseSnapshotTakenRef.current = true;
      }
      strokesRef.current = remaining;
      setStrokes(remaining);
      setSelectedIds((ids) => ids.filter((id) => remaining.some((s) => s.id === id)));
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);

    if (tool === 'write') {
      setSelectedIds([]);
      isDrawingRef.current = true;
      activeStrokeRef.current = {
        id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        points: [pt],
        bbox: computeBBox([pt]),
      };
      redrawCanvas();
      return;
    }

    if (tool === 'erase') {
      isErasingRef.current = true;
      eraseSnapshotTakenRef.current = false;
      setEraserCursor(pt);
      eraseAtPoint(pt);
      return;
    }

    if (tool === 'select') {
      selectionStartRef.current = pt;
      setSelectionRect({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);

    if (tool === 'erase') {
      setEraserCursor(pt);
      if (isErasingRef.current) {
        eraseAtPoint(pt);
      }
      return;
    }

    if (tool === 'write' && isDrawingRef.current && activeStrokeRef.current) {
      const coalesced =
        typeof e.nativeEvent.getCoalescedEvents === 'function'
          ? e.nativeEvent.getCoalescedEvents()
          : null;

      const pts = activeStrokeRef.current.points;
      if (coalesced && coalesced.length > 0) {
        const canvas = canvasRef.current;
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          const currentPadW = padWidthRef.current;
          const currentPadH = padHeightRef.current;
          const scaleX = currentPadW / rect.width;
          const scaleY = currentPadH / rect.height;
          for (const ce of coalesced) {
            const cx = Math.max(0, Math.min(currentPadW, (ce.clientX - rect.left) * scaleX));
            const cy = Math.max(0, Math.min(currentPadH, (ce.clientY - rect.top) * scaleY));
            const last = pts[pts.length - 1];
            if (!last || Math.hypot(cx - last.x, cy - last.y) >= 1.5) {
              pts.push({ x: cx, y: cy });
            }
          }
        }
      } else {
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5) {
          pts.push(pt);
        }
      }
      activeStrokeRef.current.bbox = computeBBox(pts);
      redrawCanvas();
      return;
    }

    if (tool === 'select' && selectionStartRef.current) {
      setSelectionRect({
        x1: selectionStartRef.current.x,
        y1: selectionStartRef.current.y,
        x2: pt.x,
        y2: pt.y,
      });
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture already released
    }

    if (tool === 'write' && isDrawingRef.current) {
      isDrawingRef.current = false;
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (finished && finished.points.length > 0) {
        const prev = strokesRef.current;
        pushHistorySnapshot(prev);
        const next = [...prev, finished];
        strokesRef.current = next;
        setStrokes(next);
      }
      return;
    }

    if (tool === 'erase') {
      isErasingRef.current = false;
      eraseSnapshotTakenRef.current = false;
      return;
    }

    if (tool === 'select' && selectionStartRef.current) {
      const pt = toCanvasPoint(e);
      const start = selectionStartRef.current;
      selectionStartRef.current = null;
      const dragDist = Math.hypot(pt.x - start.x, pt.y - start.y);

      if (dragDist < 8) {
        // Single click/tap selects the hit stroke
        const hit = [...strokesRef.current].reverse().find((s) => hitTestStroke(s, pt, 14));
        setSelectedIds(hit ? [hit.id] : []);
      } else {
        const rect: SelectionRect = { x1: start.x, y1: start.y, x2: pt.x, y2: pt.y };
        const matched = strokesRef.current
          .filter((s) => strokeIntersectsRect(s, rect))
          .map((s) => s.id);
        setSelectedIds(matched);
      }
      setSelectionRect(null);
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, strokesRef.current]);
    setUndoStack((u) => u.slice(0, -1));
    setSelectedIds([]);
    setStrokes(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, strokesRef.current]);
    setRedoStack((r) => r.slice(0, -1));
    setSelectedIds([]);
    setStrokes(next);
  };

  const handleClearAll = () => {
    if (strokesRef.current.length === 0 && !recognizedLatex) return;
    if (strokesRef.current.length > 0) {
      pushHistorySnapshot(strokesRef.current);
    }
    setStrokes([]);
    setSelectedIds([]);
    setSelectionRect(null);
    setRecognizedLatex('');
    setCandidates([]);
    setRecognizeError('');
    lastRecognizedSigRef.current = '';
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    const prev = strokesRef.current;
    pushHistorySnapshot(prev);
    const next = prev.filter((s) => !selectedIds.includes(s.id));
    setStrokes(next);
    setSelectedIds([]);
  };

  const handleRecognizeSelected = () => {
    const selectedStrokes = strokesRef.current.filter((s) => selectedIds.includes(s.id));
    if (selectedStrokes.length === 0) return;
    void runRecognition(selectedStrokes, { force: true, selectionOnly: true });
  };

  const effectiveKind: OutputKind =
    recognizeMode === 'text' ? 'text' : recognizeMode === 'math' ? 'math' : detectedKind;

  const previewWrapped = useMemo(() => {
    const trimmed = recognizedLatex.trim();
    if (!trimmed) return '';
    if (effectiveKind === 'text') return trimmed;
    return formatMathLines(trimmed, insertAsDisplayBlock);
  }, [recognizedLatex, effectiveKind, insertAsDisplayBlock]);

  const isMultiLineOutput = useMemo(
    () => recognizedLatex.includes('\n') || effectiveKind === 'text',
    [recognizedLatex, effectiveKind]
  );

  // Proportional preview height synchronized with writing pad height
  const previewMinH = Math.round(Math.max(76, Math.min(180, padHeight * 0.28)));
  const previewMaxH = Math.round(Math.max(150, Math.min(340, padHeight * 0.5)));

  const handleInsertFormula = (keepOpen: boolean) => {
    const trimmed = recognizedLatex.trim();
    if (!trimmed) return;
    let outputSnippet = trimmed;
    if (effectiveKind === 'math') {
      const formatted = formatMathLines(trimmed, insertAsDisplayBlock);
      outputSnippet = insertAsDisplayBlock ? `\n${formatted}\n` : formatted;
    }
    onInsert(outputSnippet, { keepOpen });
    if (keepOpen) {
      // Prepare clean slate for next line of solution
      setStrokes([]);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedIds([]);
      setRecognizedLatex('');
      setCandidates([]);
      setRecognizeError('');
      lastRecognizedSigRef.current = '';
      setTool('write');
    } else {
      handleClearAll();
      onClose();
    }
  };

  if (!isOpen) return null;

  const modalSizeClasses =
    panelSize === 'full'
      ? 'max-w-[96vw] w-[96vw] h-[94vh]'
      : panelSize === 'expanded'
      ? 'max-w-5xl w-full max-h-[94vh]'
      : 'max-w-3xl w-full max-h-[94vh]';

  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-label="Bảng viết tay công thức toán học"
    >
      <div
        ref={panelRef}
        style={{
          transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
        }}
        className={`pointer-events-auto bg-white border border-slate-300 rounded-xl shadow-2xl flex flex-col overflow-hidden transition-[max-width] duration-150 ${modalSizeClasses}`}
      >
        {/* Draggable Window Title Bar */}
        <div
          onPointerDown={startDrag}
          onDoubleClick={() => setDragOffset({ x: 0, y: 0 })}
          title="Kéo giữ để di chuyển bảng viết tay sang vị trí thuận tiện (nhấp đúp để căn giữa)"
          className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50 cursor-move select-none touch-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
            <PenTool className="w-4 h-4 text-amber-700 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                  Bảng Viết Tay Công Thức Toán
                </h3>
                <span className="hidden sm:inline text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                  · Kéo để di chuyển
                </span>
              </div>
              {questionLabel && (
                <div className="text-[11px] text-slate-500 truncate">
                  Đang chèn tại vị trí con trỏ: {questionLabel}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
              {(
                [
                  { id: 'compact', label: 'Vừa' },
                  { id: 'expanded', label: 'Mở rộng' },
                  { id: 'full', label: 'Toàn khung' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => applyPanelSize(opt.id)}
                  className={`px-2 py-1 rounded font-medium transition-colors cursor-pointer ${
                    panelSize === opt.id
                      ? 'bg-sky-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => applyPanelSize(panelSize === 'compact' ? 'expanded' : 'compact')}
              title={panelSize === 'compact' ? 'Mở rộng vùng viết & hiển thị' : 'Thu gọn kích thước vừa'}
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer hidden sm:inline-flex"
            >
              {panelSize === 'compact' ? (
                <Maximize2 className="w-3.5 h-3.5" />
              ) : (
                <Minimize2 className="w-3.5 h-3.5" />
              )}
            </button>

            {(dragOffset.x !== 0 || dragOffset.y !== 0) && (
              <button
                type="button"
                onClick={() => setDragOffset({ x: 0, y: 0 })}
                title="Đưa bảng về chính giữa"
                className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
              aria-label="Đóng bảng viết tay"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4 space-y-3 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-600 mr-0.5">
                Chế độ nhận dạng:
              </span>
              {(
                [
                  { id: 'auto', label: 'Tự động (Toán & Chữ)' },
                  { id: 'math', label: 'Công thức Toán' },
                  { id: 'text', label: 'Văn bản đánh máy' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setRecognizeMode(m.id);
                    if (m.id === 'math') setDetectedKind('math');
                    if (m.id === 'text') setDetectedKind('text');
                    if (strokesRef.current.length > 0) {
                      void runRecognition(strokesRef.current, {
                        force: true,
                        modeOverride: m.id,
                      });
                    }
                  }}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                    recognizeMode === m.id
                      ? 'border-sky-700 bg-sky-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="text-[11px] text-slate-500">
              Quy ước toán: <span className="font-semibold text-slate-700">&ldquo;hoặc&rdquo;</span> &#8594;{' '}
              <span className="font-mono font-semibold text-slate-800">[</span>,{' '}
              <span className="font-semibold text-slate-700">&ldquo;và&rdquo;</span> &#8594;{' '}
              <span className="font-mono font-semibold text-slate-800">{'{'}</span>
            </div>
          </div>

          {/* Top Live Formula / Typed Text Output Strip */}
          <div className="rounded-lg border-2 border-slate-200 bg-white overflow-hidden">
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-700">
                <span>
                  {effectiveKind === 'text'
                    ? 'Văn bản đánh máy nhận dạng'
                    : 'Công thức nhận dạng tự động'}
                </span>
                {isRecognizing && (
                  <span className="inline-flex items-center gap-1 text-sky-700 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Đang nhận dạng...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoRecognize}
                    onChange={(e) => setAutoRecognize(e.target.checked)}
                    className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                  />
                  <span>Tự động dịch nét</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowRawEdit((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                    showRawEdit
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  {effectiveKind === 'text' ? 'Sửa chữ' : 'Sửa mã'}
                </button>
                <button
                  type="button"
                  disabled={strokes.length === 0 || isRecognizing || cooldownSecondsLeft > 0}
                  onClick={() => void runRecognition(strokes, { force: true })}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 text-[11px] font-medium cursor-pointer"
                  title="Nhận dạng lại toàn bộ bảng viết"
                >
                  <RefreshCw className={`w-3 h-3 ${isRecognizing ? 'animate-spin' : ''}`} />
                  {cooldownSecondsLeft > 0 ? `Chờ ${cooldownSecondsLeft}s` : 'Nhận dạng lại'}
                </button>
              </div>
            </div>

            <div
              style={{ minHeight: `${previewMinH}px`, maxHeight: `${previewMaxH}px` }}
              className={`px-4 py-3 flex text-slate-900 overflow-y-auto overflow-x-auto leading-relaxed ${
                isMultiLineOutput
                  ? `items-start justify-start text-left ${
                      effectiveKind === 'text' ? 'text-sm sm:text-base' : 'text-lg sm:text-xl'
                    }`
                  : 'items-center justify-center text-xl sm:text-2xl'
              }`}
            >
              {previewWrapped ? (
                <MathText text={previewWrapped} className="block w-full" />
              ) : (
                <span className="text-xs sm:text-sm text-slate-400 mx-auto my-auto text-center">
                  Viết công thức toán hoặc chữ viết tay tiếng Việt vào bảng vàng bên dưới — kết quả đánh máy sẽ tự hiện ở đây...
                </span>
              )}
            </div>

            {/* Candidate Selector Strip ("Chọn & Sửa" alternatives) */}
            {candidates.length > 1 && (
              <div className="px-3 py-2 bg-slate-50/80 border-t border-slate-200 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600">
                  Phương án gợi ý (chạm để chọn nếu nét viết có thể hiểu cách khác):
                </span>
                {candidates.map((cand, idx) => {
                  const isActive = cand === recognizedLatex.trim();
                  return (
                    <button
                      key={`${idx}-${cand}`}
                      type="button"
                      onClick={() => setRecognizedLatex(cand)}
                      className={`px-2.5 py-1 rounded-md border text-sm transition-colors cursor-pointer text-left ${
                        isActive
                          ? 'border-sky-600 bg-sky-50 text-sky-900 ring-1 ring-sky-500'
                          : 'border-slate-300 bg-white hover:border-sky-400 text-slate-800'
                      }`}
                    >
                      <MathText
                        text={effectiveKind === 'text' ? cand : formatMathLines(cand, false)}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Collapsible Direct Text / LaTeX Editor (textarea preserves line breaks in both modes) */}
            {showRawEdit && (
              <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 space-y-1">
                <label
                  htmlFor="handwriting-raw-latex"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  {effectiveKind === 'text'
                    ? 'Chỉnh sửa trực tiếp văn bản đánh máy (giữ nguyên các lần xuống dòng):'
                    : 'Chỉnh sửa trực tiếp LaTeX (mỗi dòng là một biểu thức xuống dòng):'}
                </label>
                <textarea
                  id="handwriting-raw-latex"
                  rows={panelSize === 'compact' ? 3 : 4}
                  value={recognizedLatex}
                  onChange={(e) => setRecognizedLatex(e.target.value)}
                  placeholder={
                    effectiveKind === 'text'
                      ? 'Ví dụ: Ta có phương trình hoành độ giao điểm...'
                      : 'Ví dụ:\n2x - 4 = 0\n\\Leftrightarrow x = 2'
                  }
                  className={`w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-sky-600 ${
                    effectiveKind === 'text' ? 'font-sans' : 'font-mono'
                  }`}
                />
              </div>
            )}
          </div>

          {recognizeError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{recognizeError}</span>
            </div>
          )}

          {/* Selected strokes contextual bar (when Select & Correct tool has strokes selected) */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs">
              <span className="font-medium text-sky-900">
                Đã chọn {selectedIds.length} nét viết tay
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRecognizeSelected}
                  disabled={isRecognizing}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-700 text-white hover:bg-sky-800 disabled:opacity-50 font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Nhận dạng lại phần chọn
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-300 bg-white text-red-700 hover:bg-red-50 font-medium cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Xoá nét chọn
                </button>
              </div>
            </div>
          )}

          {/* Yellow Graph & Ruled Writing Pad with Proportional Resize Handle */}
          <div className="rounded-lg border-2 border-amber-300/90 overflow-hidden shadow-inner bg-[#FEF9C3]">
            <div className="relative">
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerLeave={() => setEraserCursor(null)}
                onPointerCancel={handleCanvasPointerUp}
                style={{ aspectRatio: `${padWidth} / ${padHeight}` }}
                className={`w-full block touch-none select-none ${
                  tool === 'write'
                    ? 'cursor-crosshair'
                    : tool === 'erase'
                    ? 'cursor-cell'
                    : 'cursor-default'
                }`}
              />

              {strokes.length === 0 && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-amber-900/55 px-4 text-center space-y-1">
                  <span className="text-xs sm:text-sm font-medium">
                    Viết tay công thức toán hoặc lời văn theo từng dòng kẻ ngang bên dưới
                  </span>
                  <span className="text-[11px] text-amber-900/50">
                    Mẹo: Xuống dòng trên giấy vàng sẽ hiển thị xuống dòng tương ứng; &ldquo;hoặc&rdquo;/[ &#8594; ngoặc vuông, &ldquo;và&rdquo;/{'{'} &#8594; ngoặc nhọn
                  </span>
                </div>
              )}
            </div>

            <div className="px-3 py-1.5 bg-amber-100/80 border-t border-amber-300/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-950/80">
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  padResizeRef.current = {
                    resizing: true,
                    startY: e.clientY,
                    origH: padHeight,
                  };
                }}
                title="Kéo lên hoặc xuống để mở rộng / thu gọn chiều cao vùng viết và vùng hiển thị"
                className="flex items-center gap-1.5 cursor-ns-resize select-none touch-none font-medium"
              >
                <GripHorizontal className="w-3.5 h-3.5 text-amber-800" />
                <span>Kéo xuống để mở rộng vùng viết &amp; hiển thị ({padHeight}px)</span>
              </div>

              <div className="flex items-center gap-1.5">
                {padHeight > DEFAULT_PAD_HEIGHT && (
                  <button
                    type="button"
                    onClick={() => setPadHeight((h) => Math.max(MIN_PAD_HEIGHT, h - 96))}
                    className="px-2 py-0.5 rounded border border-amber-400/80 bg-white/80 hover:bg-white text-amber-950 font-medium cursor-pointer"
                  >
                    Thu bớt dòng
                  </button>
                )}
                <button
                  type="button"
                  disabled={padHeight >= MAX_PAD_HEIGHT}
                  onClick={() => setPadHeight((h) => Math.min(MAX_PAD_HEIGHT, h + 96))}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-500 bg-amber-200/80 hover:bg-amber-200 disabled:opacity-40 text-amber-950 font-semibold cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Mở rộng thêm dòng
                </button>
              </div>
            </div>
          </div>

          {/* Control Toolbar matching the video: Viết | Xoá nét | Chọn & Sửa | Hoàn tác | Làm lại | Xoá hết */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTool('write');
                  setSelectedIds([]);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  tool === 'write'
                    ? 'border-sky-700 bg-sky-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                Viết
              </button>

              <button
                type="button"
                onClick={() => {
                  setTool('erase');
                  setSelectedIds([]);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  tool === 'erase'
                    ? 'border-red-600 bg-red-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                Xoá nét
              </button>

              <button
                type="button"
                onClick={() => setTool('select')}
                title="Khoanh hoặc chạm để chọn nét sửa hoặc xem phương án khác"
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  tool === 'select'
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Lasso className="w-3.5 h-3.5" />
                Chọn &amp; Sửa
              </button>

              <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Hoàn tác"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-medium cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Hoàn tác</span>
              </button>

              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Làm lại"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-medium cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Làm lại</span>
              </button>

              <button
                type="button"
                onClick={handleClearAll}
                disabled={strokes.length === 0 && !recognizedLatex}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:border-red-300 hover:text-red-700 disabled:opacity-40 text-xs font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Xoá hết
              </button>
            </div>

            {effectiveKind === 'math' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={insertAsDisplayBlock}
                  onChange={(e) => setInsertAsDisplayBlock(e.target.checked)}
                  className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                />
                <span>Chèn dòng riêng cỡ lớn</span>
              </label>
            )}
          </div>
        </div>

        {/* Footer Insert Bar */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-[11px] text-slate-500">
            Mẹo: Có thể nhấp trực tiếp vào ô bài làm để đổi vị trí con trỏ trước khi bấm Chèn.
          </span>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!recognizedLatex.trim()}
              onClick={() => handleInsertFormula(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-sky-800 border border-sky-300 bg-sky-50 hover:bg-sky-100 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              title="Chèn vào vị trí con trỏ và xoá bảng để viết tiếp dòng mới"
            >
              <CornerDownLeft className="w-4 h-4" />
              Chèn &amp; Viết tiếp
            </button>
            <button
              type="button"
              disabled={!recognizedLatex.trim()}
              onClick={() => handleInsertFormula(false)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              {effectiveKind === 'text' ? 'Chèn văn bản' : 'Chèn công thức'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
