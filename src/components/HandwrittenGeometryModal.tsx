import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Compass,
  Download,
  Eraser,
  GripHorizontal,
  Loader2,
  Maximize2,
  Minimize2,
  PenTool,
  Redo2,
  RefreshCw,
  RotateCcw,
  Ruler,
  Shapes,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  calibrateGspDimensions,
  dist,
  evaluateSketch,
  extractGspMeasurableParts,
  GSP_CANVAS_HEIGHT,
  GSP_CANVAS_WIDTH,
  GspDimensionConstraint,
  GspDocument,
  Pt,
  renderSketchToCanvas,
  scaleGspDocument,
  setGspCircleRadius,
  setGspSegmentLength,
  toggleGspLengthMeasure,
} from '../utils/gspEngine';
import {
  applyDragWithRelations,
  computeLiveGeometryRelations,
  createDragSessionForHit,
  createResizeCircleDragSession,
  DragSession,
  drawLiveGeometryRelations,
  drawSelectedFixedCircleResizeHandle,
  hitTestDocumentObject,
  hitTestFixedCircleResizeHandle,
} from '../utils/gspInteraction';

import {
  formatCompactBytes,
  prepareGeometryImageForAi,
  PreparedGeometryImage,
} from '../utils/geometryImagePrep';
import {
  compileMathExpression,
  createDefaultGraphDoc,
  GRAPH_CANVAS_HEIGHT,
  GRAPH_CANVAS_WIDTH,
  GRAPH_CURVE_PALETTE,
  GraphCurve,
  GraphParam,
  InteractiveGraphDoc,
  renderInteractiveGraphToCanvas,
  syncParamsForCurves,
} from '../utils/interactiveGraphEngine';
import {
  createCubePresetAnchors,
  createDefaultSolid3dDoc,
  getDefaultSliceAnchors,
  renderSolid3dToCanvas,
  SOLID3D_CANVAS_HEIGHT,
  SOLID3D_CANVAS_WIDTH,
  Solid3dDoc,
  Solid3dKind,
} from '../utils/solid3dEngine';
import { InteractiveGraphWorkspace } from './InteractiveGraphWorkspace';
import { InteractiveSolid3dWorkspace } from './InteractiveSolid3dWorkspace';

interface HandwrittenGeometryModalProps {
  isOpen: boolean;
  questionId: string | null;
  questionLabel?: string;
  questionPrompt?: string;
  initialUploadFile?: { file: File; nonce: number } | null;
  getAuthToken: () => Promise<string>;
  onClose: () => void;
  onAttachImageFile: (questionId: string, file: File) => Promise<void>;
  onOpenInSketchpad?: (questionId: string, doc: GspDocument) => void;
}

type ToolMode = 'draw' | 'erase';
type PanelSize = 'compact' | 'expanded' | 'full';
type StrokeStyleType = 'solid' | 'dashed';
type WorkspaceMode = 'plane2d' | 'graph' | 'solid3d';

interface SketchPoint {
  x: number;
  y: number;
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface SketchStroke {
  id: string;
  points: SketchPoint[];
  bbox: BBox;
  color: string;
  dashed: boolean;
}

const PAD_WIDTH = 640;
const PAD_HEIGHT = 420;
const STROKE_WIDTH = 2.8;

function computeBBox(points: SketchPoint[]): BBox {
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

function distancePointToSegment(p: SketchPoint, a: SketchPoint, b: SketchPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestStroke(stroke: SketchStroke, pt: SketchPoint, radius = 14): boolean {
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

function drawSmoothStroke(ctx: CanvasRenderingContext2D, stroke: SketchStroke) {
  const { points, dashed } = stroke;
  if (points.length === 0) return;

  ctx.save();
  ctx.setLineDash(dashed ? [8, 6] : []);
  ctx.beginPath();
  if (points.length === 1) {
    ctx.setLineDash([]);
    ctx.arc(points[0].x, points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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
  ctx.restore();
}

function renderSketchStrokesToCleanPngBase64(strokes: SketchStroke[]): string | null {
  if (strokes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    if (s.bbox.minX < minX) minX = s.bbox.minX;
    if (s.bbox.minY < minY) minY = s.bbox.minY;
    if (s.bbox.maxX > maxX) maxX = s.bbox.maxX;
    if (s.bbox.maxY > maxY) maxY = s.bbox.maxY;
  }

  const padding = 32;
  const contentW = Math.max(140, maxX - minX + padding * 2);
  const contentH = Math.max(120, maxY - minY + padding * 2);
  const scale = Math.min(2.0, Math.max(1.2, 860 / Math.max(contentW, contentH)));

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
  ctx.lineWidth = STROKE_WIDTH + 0.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const s of strokes) {
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    drawSmoothStroke(ctx, s);
  }
  ctx.restore();

  const dataUrl = offscreen.toDataURL('image/png');
  return dataUrl.replace(/^data:image\/png;base64,/, '');
}

interface UploadedSketchImage {
  file: File;
  name: string;
  prepared: PreparedGeometryImage;
  imgEl: HTMLImageElement;
}

function getUploadedContainRect(imgEl: HTMLImageElement): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const pad = 8;
  const availW = PAD_WIDTH - pad * 2;
  const availH = PAD_HEIGHT - pad * 2;
  const imgW = Math.max(1, imgEl.naturalWidth || imgEl.width);
  const imgH = Math.max(1, imgEl.naturalHeight || imgEl.height);
  const scale = Math.min(availW / imgW, availH / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return {
    x: (PAD_WIDTH - w) / 2,
    y: (PAD_HEIGHT - h) / 2,
    w,
    h,
  };
}

function renderUploadedAndStrokesToPayload(
  uploaded: UploadedSketchImage,
  strokes: SketchStroke[]
): { base64: string; mimeType: 'image/jpeg' | 'image/png' } {
  if (strokes.length === 0) {
    return {
      base64: uploaded.prepared.base64,
      mimeType: uploaded.prepared.mimeType,
    };
  }

  const scale = 1.6;
  const offscreen = document.createElement('canvas');
  offscreen.width = Math.round(PAD_WIDTH * scale);
  offscreen.height = Math.round(PAD_HEIGHT * scale);
  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    return {
      base64: uploaded.prepared.base64,
      mimeType: uploaded.prepared.mimeType,
    };
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);
  ctx.save();
  ctx.scale(scale, scale);
  const rect = getUploadedContainRect(uploaded.imgEl);
  ctx.drawImage(uploaded.imgEl, rect.x, rect.y, rect.w, rect.h);

  ctx.lineWidth = STROKE_WIDTH + 0.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    drawSmoothStroke(ctx, s);
  }
  ctx.restore();

  const dataUrl = offscreen.toDataURL('image/jpeg', 0.88);
  return {
    base64: dataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, ''),
    mimeType: 'image/jpeg',
  };
}

export const HandwrittenGeometryModal: React.FC<HandwrittenGeometryModalProps> = ({
  isOpen,
  questionId,
  questionLabel,
  questionPrompt,
  initialUploadFile,
  getAuthToken,
  onClose,
  onAttachImageFile,
  onOpenInSketchpad,
}) => {
  const [tool, setTool] = useState<ToolMode>('draw');
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyleType>('solid');
  const [penColor, setPenColor] = useState<string>('#0F172A');
  const [strokes, setStrokes] = useState<SketchStroke[]>([]);
  const [undoStack, setUndoStack] = useState<SketchStroke[][]>([]);
  const [redoStack, setRedoStack] = useState<SketchStroke[][]>([]);
  const [eraserCursor, setEraserCursor] = useState<SketchPoint | null>(null);

  const [panelSize, setPanelSize] = useState<PanelSize>('expanded');
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('plane2d');
  const [autoRecognize, setAutoRecognize] = useState(true);
  const [exportWithGrid, setExportWithGrid] = useState(true);

  const [recognizedDoc, setRecognizedDoc] = useState<GspDocument | null>(null);
  const [graphDoc, setGraphDoc] = useState<InteractiveGraphDoc>(() => createDefaultGraphDoc());
  const [solid3dDoc, setSolid3dDoc] = useState<Solid3dDoc>(() =>
    createDefaultSolid3dDoc('cube')
  );
  const [recognizedSummary, setRecognizedSummary] = useState('');
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [recognizeError, setRecognizeError] = useState('');
  const [isAttaching, setIsAttaching] = useState(false);
  const [cooldownSecondsLeft, setCooldownSecondsLeft] = useState(0);

  // Uploaded hand-drawn photo state
  const [uploadedImage, setUploadedImage] = useState<UploadedSketchImage | null>(null);
  const [enhanceUploadContrast, setEnhanceUploadContrast] = useState(true);
  const [isPreparingUpload, setIsPreparingUpload] = useState(false);
  const [isDragOverUpload, setIsDragOverUpload] = useState(false);

  // Step-by-step incremental text instruction state
  const [stepInstruction, setStepInstruction] = useState('');
  const [autoStepDraw, setAutoStepDraw] = useState(true);
  const [isStepDrawing, setIsStepDrawing] = useState(false);
  const [stepHistory, setStepHistory] = useState<string[]>([]);
  const [docUndoStack, setDocUndoStack] = useState<
    Array<{ doc: GspDocument | null; summary: string; steps: string[] }>
  >([]);

  // Interactive drag / snap state on the rendered geometry preview canvas
  const [selectedPreviewIds, setSelectedPreviewIds] = useState<string[]>([]);
  const [hoveredPreviewId, setHoveredPreviewId] = useState<string | null>(null);
  const [isHoveringResizeHandle, setIsHoveringResizeHandle] = useState(false);
  const [isPreviewDragging, setIsPreviewDragging] = useState(false);
  const [activeSnapPoint, setActiveSnapPoint] = useState<Pt | null>(null);
  const [snapBadgeText, setSnapBadgeText] = useState<string | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [previewPan, setPreviewPan] = useState<Pt>({ x: 0, y: 0 });
  const [isPreviewPanning, setIsPreviewPanning] = useState(false);
  const [dimensionInputs, setDimensionInputs] = useState<Record<string, string>>({});
  const [showDimensionEditor, setShowDimensionEditor] = useState(true);

  // Draggable position
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const sketchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<SketchStroke | null>(null);
  const isDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const eraseSnapshotTakenRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const stepDebounceTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const stepAbortRef = useRef<AbortController | null>(null);
  const lastRecognizedSigRef = useRef<string>('');
  const lastStepSigRef = useRef<string>('');
  const prevStrokesCountRef = useRef<number>(0);
  const cooldownUntilRef = useRef<number>(0);
  const resultCacheRef = useRef<Map<string, { doc: GspDocument; summary: string }>>(new Map());
  const strokesRef = useRef<SketchStroke[]>(strokes);
  strokesRef.current = strokes;
  const recognizedDocRef = useRef<GspDocument | null>(recognizedDoc);
  recognizedDocRef.current = recognizedDoc;
  const recognizedSummaryRef = useRef<string>(recognizedSummary);
  recognizedSummaryRef.current = recognizedSummary;
  const stepHistoryRef = useRef<string[]>(stepHistory);
  stepHistoryRef.current = stepHistory;
  const previewDragRef = useRef<DragSession | null>(null);
  const previewPanRef = useRef<{
    startClientX: number;
    startClientY: number;
    origPan: Pt;
    scaleX: number;
    scaleY: number;
  } | null>(null);
  const uploadedImageRef = useRef<UploadedSketchImage | null>(uploadedImage);
  uploadedImageRef.current = uploadedImage;
  const workspaceModeRef = useRef<WorkspaceMode>(workspaceMode);
  workspaceModeRef.current = workspaceMode;
  const lastInitialUploadNonceRef = useRef<number | null>(null);

  // Reset per-question sketch cleanly when switching to a different question
  const lastQuestionIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    if (questionId !== lastQuestionIdRef.current) {
      lastQuestionIdRef.current = questionId;
      setStrokes([]);
      setUndoStack([]);
      setRedoStack([]);
      setUploadedImage(null);
      uploadedImageRef.current = null;
      setRecognizedDoc(null);
      setRecognizedSummary('');
      setRecognizeError('');
      setStepInstruction('');
      setStepHistory([]);
      setDocUndoStack([]);
      setSelectedPreviewIds([]);
      setHoveredPreviewId(null);
      setIsHoveringResizeHandle(false);
      setIsPreviewDragging(false);
      setActiveSnapPoint(null);
      setSnapBadgeText(null);
      setPreviewZoom(1);
      setPreviewPan({ x: 0, y: 0 });
      setIsPreviewPanning(false);
      previewDragRef.current = null;
      previewPanRef.current = null;
      lastRecognizedSigRef.current = '';
      lastStepSigRef.current = '';
      prevStrokesCountRef.current = 0;
      setTool('draw');
    }
  }, [isOpen, questionId]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.dragging) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      const rawX = dragStateRef.current.origX + dx;
      const rawY = dragStateRef.current.origY + dy;

      const panelEl = panelRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelW = panelEl?.offsetWidth ?? Math.min(980, vw - 24);
      const panelH = panelEl?.offsetHeight ?? Math.min(640, vh - 24);

      const minVisibleX = Math.min(200, panelW * 0.4);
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

  useEffect(() => {
    if (!isOpen) {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (stepDebounceTimerRef.current) {
        window.clearTimeout(stepDebounceTimerRef.current);
        stepDebounceTimerRef.current = null;
      }
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      if (stepAbortRef.current) {
        stepAbortRef.current.abort();
        stepAbortRef.current = null;
      }
    }
  }, [isOpen]);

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

  const runGeometryRecognition = useCallback(
    async (
      targetStrokes: SketchStroke[],
      options?: { force?: boolean; uploaded?: UploadedSketchImage | null }
    ) => {
      const activeUpload =
        options?.uploaded !== undefined ? options.uploaded : uploadedImageRef.current;

      if (targetStrokes.length === 0 && !activeUpload) {
        if (abortRef.current) {
          abortRef.current.abort();
          abortRef.current = null;
        }
        setRecognizedDoc(null);
        setRecognizedSummary('');
        setRecognizeError('');
        setIsRecognizing(false);
        lastRecognizedSigRef.current = '';
        return;
      }

      const uploadSig = activeUpload
        ? `${activeUpload.name}:${activeUpload.prepared.processedBytes}:${activeUpload.prepared.base64.slice(0, 24)}`
        : '';
      const strokeSig = targetStrokes
        .map((s) => `${s.id}:${s.points.length}:${s.dashed ? 1 : 0}`)
        .join('|');
      const sig = `${uploadSig}#${strokeSig}`;
      if (!options?.force && sig === lastRecognizedSigRef.current) {
        return;
      }

      let base64: string | null = null;
      let mimeType: 'image/png' | 'image/jpeg' = 'image/png';
      let sourceType: 'sketch' | 'upload' = 'sketch';

      if (activeUpload) {
        const rendered = renderUploadedAndStrokesToPayload(activeUpload, targetStrokes);
        base64 = rendered.base64;
        mimeType = rendered.mimeType;
        sourceType = 'upload';
      } else {
        base64 = renderSketchStrokesToCleanPngBase64(targetStrokes);
        mimeType = 'image/png';
        sourceType = 'sketch';
      }
      if (!base64) return;

      const activeMode = workspaceModeRef.current;
      const cacheKey = `${activeMode}:${mimeType}:${sourceType}:${questionPrompt || ''}:${base64}`;
      if (activeMode === 'plane2d') {
        const cached = resultCacheRef.current.get(cacheKey);
        if (cached) {
          lastRecognizedSigRef.current = sig;
          setRecognizedDoc(cached.doc);
          setRecognizedSummary(cached.summary);
          setRecognizeError('');
          return;
        }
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

        if (activeMode === 'graph' || activeMode === 'solid3d') {
          const res = await fetch('/api/ai/recognize-interactive-math', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              imageBase64: base64,
              mimeType,
              mode: activeMode,
              questionPrompt: questionPrompt || '',
            }),
            signal: controller.signal,
          });

          const payload = (await res.json().catch(() => ({}))) as {
            detectedMode?: 'graph' | 'solid3d';
            summary?: string;
            error?: string;
            retryAfterSeconds?: number;
            graph?: {
              equations: string[];
              parameters: Array<{
                name: string;
                defaultValue: number;
                min: number;
                max: number;
                step: number;
              }>;
            };
            solid3d?: {
              solidKind: Solid3dKind;
              width: number;
              height: number;
              depth: number;
              showSlicePlane: boolean;
              sliceSidesPreset?: 3 | 4 | 5 | 6;
            };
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
            throw new Error(payload.error || 'Không thể nhận dạng nội dung từ nét vẽ tay.');
          }

          lastRecognizedSigRef.current = sig;
          if (payload.detectedMode === 'graph' && payload.graph) {
            const curves: GraphCurve[] = payload.graph.equations.map((eq, idx) => ({
              id: `c-ai-${idx}-${Date.now().toString(36)}`,
              rawExpr: eq,
              color: GRAPH_CURVE_PALETTE[idx % GRAPH_CURVE_PALETTE.length],
              visible: true,
            }));
            const initialParams: GraphParam[] = (payload.graph.parameters || []).map((p) => ({
              name: p.name,
              value: p.defaultValue,
              min: p.min,
              max: p.max,
              step: p.step,
            }));
            const synced = syncParamsForCurves(curves, initialParams);
            setGraphDoc((prev) => ({
              ...prev,
              curves,
              params: synced,
            }));
          } else if (payload.detectedMode === 'solid3d' && payload.solid3d) {
            const s = payload.solid3d;
            setSolid3dDoc((prev) => ({
              ...prev,
              solidKind: s.solidKind,
              dimensions: { width: s.width, height: s.height, depth: s.depth },
              showSlicePlane: s.showSlicePlane,
              extractCrossSection: s.showSlicePlane,
              sliceAnchors:
                s.solidKind === 'cube' &&
                (s.sliceSidesPreset === 3 ||
                  s.sliceSidesPreset === 4 ||
                  s.sliceSidesPreset === 5 ||
                  s.sliceSidesPreset === 6)
                  ? createCubePresetAnchors(s.sliceSidesPreset)
                  : getDefaultSliceAnchors(s.solidKind),
            }));
          }

          setRecognizedSummary(
            typeof payload.summary === 'string' && payload.summary.trim()
              ? payload.summary.trim()
              : activeMode === 'graph'
              ? 'Đã dựng đồ thị hàm số tương tác từ nét vẽ tay.'
              : 'Đã dựng mô hình hình học không gian 3D tương tác.'
          );
          return;
        }

        const res = await fetch('/api/ai/recognize-handwritten-geometry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
            sourceType,
            questionPrompt: questionPrompt || '',
          }),
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => ({}))) as {
          doc?: GspDocument;
          summary?: string;
          error?: string;
          retryAfterSeconds?: number;
        };

        if (!res.ok || !payload.doc) {
          if (res.status === 429) {
            const waitSec =
              typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
                ? Math.min(90, Math.ceil(payload.retryAfterSeconds))
                : 25;
            cooldownUntilRef.current = Date.now() + waitSec * 1000;
            setCooldownSecondsLeft(waitSec);
          }
          throw new Error(payload.error || 'Không thể nhận dạng hình hình học vẽ tay.');
        }

        lastRecognizedSigRef.current = sig;
        const cleanDoc = payload.doc;
        const cleanSummary =
          typeof payload.summary === 'string' && payload.summary.trim()
            ? payload.summary.trim()
            : 'Đã dựng hình hình học tương ứng.';
        setRecognizedDoc(cleanDoc);
        setRecognizedSummary(cleanSummary);

        if (resultCacheRef.current.size >= 50) {
          const oldest = resultCacheRef.current.keys().next().value;
          if (oldest) resultCacheRef.current.delete(oldest);
        }
        resultCacheRef.current.set(cacheKey, { doc: cleanDoc, summary: cleanSummary });
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setRecognizeError(
          err instanceof Error ? err.message : 'Lỗi kết nối khi nhận dạng hình vẽ tay.'
        );
      } finally {
        if (abortRef.current === controller) {
          setIsRecognizing(false);
        }
      }
    },
    [getAuthToken, questionPrompt]
  );

  const handleUploadSketchFile = useCallback(
    async (file: File, options?: { contrastBoost?: boolean }) => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      setRecognizeError('');
      setIsPreparingUpload(true);
      try {
        const useContrast = options?.contrastBoost ?? enhanceUploadContrast;
        const prepared = await prepareGeometryImageForAi(file, {
          enhanceContrast: useContrast,
          maxDimension: 1120,
        });
        const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('Không thể hiển thị ảnh vừa tải lên.'));
          img.src = prepared.previewDataUrl;
        });
        const nextUpload: UploadedSketchImage = {
          file,
          name: file.name || 'anh-ve-tay.jpg',
          prepared,
          imgEl,
        };
        uploadedImageRef.current = nextUpload;
        setUploadedImage(nextUpload);
        // Immediately convert uploaded photo with 0ms delay
        void runGeometryRecognition(strokesRef.current, {
          force: true,
          uploaded: nextUpload,
        });
      } catch (err) {
        setRecognizeError(
          err instanceof Error ? err.message : 'Không thể xử lý tệp ảnh vẽ tay vừa chọn.'
        );
      } finally {
        setIsPreparingUpload(false);
      }
    },
    [enhanceUploadContrast, runGeometryRecognition]
  );

  // Pre-load uploaded image when opened from ExamWorkspace shortcut
  useEffect(() => {
    if (!isOpen || !initialUploadFile) return;
    if (lastInitialUploadNonceRef.current === initialUploadFile.nonce) return;
    lastInitialUploadNonceRef.current = initialUploadFile.nonce;
    void handleUploadSketchFile(initialUploadFile.file);
  }, [isOpen, initialUploadFile, handleUploadSketchFile]);

  // Support Ctrl+V image paste while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleUploadSketchFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isOpen, handleUploadSketchFile]);

  // Debounced recognition after student finishes drawing (1.5s idle)
  useEffect(() => {
    if (!isOpen) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const hadStrokesBefore = prevStrokesCountRef.current > 0;
    prevStrokesCountRef.current = strokes.length;

    if (strokes.length === 0 && !uploadedImageRef.current) {
      if (hadStrokesBefore && stepHistoryRef.current.length === 0) {
        setRecognizedDoc(null);
        setRecognizedSummary('');
      }
      setRecognizeError('');
      setIsRecognizing(false);
      lastRecognizedSigRef.current = '';
      return;
    }

    if (strokes.length === 0 && uploadedImageRef.current) {
      if (hadStrokesBefore && autoRecognize && cooldownSecondsLeft === 0) {
        void runGeometryRecognition([], { force: true, uploaded: uploadedImageRef.current });
      }
      return;
    }

    if (!autoRecognize || cooldownSecondsLeft > 0) return;

    debounceTimerRef.current = window.setTimeout(() => {
      if (isDrawingRef.current || isErasingRef.current) return;
      void runGeometryRecognition(strokes);
    }, 1500);

    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [strokes, isOpen, autoRecognize, cooldownSecondsLeft, runGeometryRecognition]);

  const runStepGeometryDraw = useCallback(
    async (rawInstruction?: string, options?: { force?: boolean }) => {
      const trimmed = (rawInstruction ?? stepInstruction).trim();
      if (!trimmed) return;

      const activeMode = workspaceModeRef.current;

      // Instant client-side curve append in Graph mode if user typed a clean equation directly
      if (activeMode === 'graph' && /[=]|^(?:[a-zA-Z0-9\s+\-*/^().]+)$/.test(trimmed)) {
        const parts = trimmed
          .split(/[\n;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (parts.length > 0 && parts.every((p) => Boolean(compileMathExpression(p).ast))) {
          setGraphDoc((prev) => {
            const newCurves: GraphCurve[] = parts.map((expr, idx) => ({
              id: `c-step-${idx}-${Date.now().toString(36)}`,
              rawExpr: expr,
              color:
                GRAPH_CURVE_PALETTE[
                  (prev.curves.length + idx) % GRAPH_CURVE_PALETTE.length
                ],
              visible: true,
            }));
            const merged = [...prev.curves, ...newCurves];
            return {
              ...prev,
              curves: merged,
              params: syncParamsForCurves(merged, prev.params),
            };
          });
          setStepHistory((prev) => [...prev.slice(-7), trimmed]);
          setStepInstruction('');
          setRecognizeError('');
          return;
        }
      }

      const currentCount = recognizedDocRef.current?.objects.length ?? 0;
      const sig = `${activeMode}:${currentCount}:${trimmed}`;
      if (!options?.force && sig === lastStepSigRef.current) return;

      if (Date.now() < cooldownUntilRef.current) {
        const rem = Math.max(1, Math.ceil((cooldownUntilRef.current - Date.now()) / 1000));
        setCooldownSecondsLeft(rem);
        setRecognizeError(
          `Hệ thống AI đang chạm giới hạn lượt xử lý tạm thời. Tự động mở lại sau ${rem} giây...`
        );
        return;
      }

      if (stepAbortRef.current) {
        stepAbortRef.current.abort();
      }
      const controller = new AbortController();
      stepAbortRef.current = controller;

      setIsStepDrawing(true);
      setRecognizeError('');

      try {
        const token = await getAuthToken();

        if (activeMode === 'graph' || activeMode === 'solid3d') {
          const res = await fetch('/api/ai/recognize-interactive-math', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              textPrompt: trimmed,
              mode: activeMode,
              questionPrompt: questionPrompt || '',
            }),
            signal: controller.signal,
          });
          const payload = (await res.json().catch(() => ({}))) as {
            detectedMode?: 'graph' | 'solid3d';
            summary?: string;
            error?: string;
            retryAfterSeconds?: number;
            graph?: {
              equations: string[];
              parameters: Array<{
                name: string;
                defaultValue: number;
                min: number;
                max: number;
                step: number;
              }>;
            };
            solid3d?: {
              solidKind: Solid3dKind;
              width: number;
              height: number;
              depth: number;
              showSlicePlane: boolean;
              sliceSidesPreset?: 3 | 4 | 5 | 6;
            };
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
            throw new Error(payload.error || 'Không thể vẽ theo yêu cầu vừa nhập.');
          }
          lastStepSigRef.current = sig;
          if (payload.detectedMode === 'graph' && payload.graph) {
            const curves: GraphCurve[] = payload.graph.equations.map((eq, idx) => ({
              id: `c-ai-${idx}-${Date.now().toString(36)}`,
              rawExpr: eq,
              color: GRAPH_CURVE_PALETTE[idx % GRAPH_CURVE_PALETTE.length],
              visible: true,
            }));
            const initialParams: GraphParam[] = (payload.graph.parameters || []).map((p) => ({
              name: p.name,
              value: p.defaultValue,
              min: p.min,
              max: p.max,
              step: p.step,
            }));
            setGraphDoc((prev) => ({
              ...prev,
              curves,
              params: syncParamsForCurves(curves, initialParams),
            }));
          } else if (payload.detectedMode === 'solid3d' && payload.solid3d) {
            const s = payload.solid3d;
            setSolid3dDoc((prev) => ({
              ...prev,
              solidKind: s.solidKind,
              dimensions: { width: s.width, height: s.height, depth: s.depth },
              showSlicePlane: s.showSlicePlane,
              extractCrossSection: s.showSlicePlane,
              sliceAnchors:
                s.solidKind === 'cube' &&
                (s.sliceSidesPreset === 3 ||
                  s.sliceSidesPreset === 4 ||
                  s.sliceSidesPreset === 5 ||
                  s.sliceSidesPreset === 6)
                  ? createCubePresetAnchors(s.sliceSidesPreset)
                  : getDefaultSliceAnchors(s.solidKind),
            }));
          }
          setRecognizedSummary(
            typeof payload.summary === 'string' && payload.summary.trim()
              ? payload.summary.trim()
              : 'Đã dựng hình tương tác theo yêu cầu.'
          );
          setStepHistory((prev) => [...prev.slice(-7), trimmed]);
          setStepInstruction('');
          return;
        }

        const res = await fetch('/api/ai/step-draw-geometry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            instruction: trimmed,
            currentDoc:
              recognizedDocRef.current && recognizedDocRef.current.objects.length > 0
                ? recognizedDocRef.current
                : undefined,
          }),
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => ({}))) as {
          doc?: GspDocument;
          summary?: string;
          error?: string;
          retryAfterSeconds?: number;
        };

        if (!res.ok || !payload.doc) {
          if (res.status === 429) {
            const waitSec =
              typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
                ? Math.min(90, Math.ceil(payload.retryAfterSeconds))
                : 25;
            cooldownUntilRef.current = Date.now() + waitSec * 1000;
            setCooldownSecondsLeft(waitSec);
          }
          throw new Error(payload.error || 'Không thể vẽ tiếp yêu cầu vừa nhập.');
        }

        lastStepSigRef.current = sig;
        setDocUndoStack((prev) => [
          ...prev.slice(-14),
          {
            doc: recognizedDocRef.current,
            summary: recognizedSummaryRef.current,
            steps: stepHistoryRef.current,
          },
        ]);
        setRecognizedDoc(payload.doc);
        setRecognizedSummary(
          typeof payload.summary === 'string' && payload.summary.trim()
            ? payload.summary.trim()
            : 'Đã vẽ tiếp hình hình học theo yêu cầu.'
        );
        setStepHistory((prev) => [...prev.slice(-7), trimmed]);
        setStepInstruction('');
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setRecognizeError(
          err instanceof Error ? err.message : 'Lỗi kết nối khi vẽ tiếp hình học.'
        );
      } finally {
        if (stepAbortRef.current === controller) {
          setIsStepDrawing(false);
        }
      }
    },
    [getAuthToken, questionPrompt, stepInstruction]
  );

  // Auto-draw step 1.5s after student stops typing a drawing instruction
  useEffect(() => {
    if (!isOpen || !autoStepDraw || cooldownSecondsLeft > 0) return;
    if (stepDebounceTimerRef.current) {
      window.clearTimeout(stepDebounceTimerRef.current);
      stepDebounceTimerRef.current = null;
    }
    const trimmed = stepInstruction.trim();
    if (trimmed.length < 5 || isStepDrawing || isRecognizing) return;

    stepDebounceTimerRef.current = window.setTimeout(() => {
      void runStepGeometryDraw(trimmed);
    }, 1500);

    return () => {
      if (stepDebounceTimerRef.current) {
        window.clearTimeout(stepDebounceTimerRef.current);
        stepDebounceTimerRef.current = null;
      }
    };
  }, [
    isOpen,
    autoStepDraw,
    cooldownSecondsLeft,
    stepInstruction,
    isStepDrawing,
    isRecognizing,
    runStepGeometryDraw,
  ]);

  // Draw student's hand-drawn sketch canvas
  const redrawSketchCanvas = useCallback(() => {
    const canvas = sketchCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = PAD_WIDTH * dpr;
    const targetH = PAD_HEIGHT * dpr;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const uploaded = uploadedImageRef.current;
    if (uploaded) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, PAD_WIDTH, PAD_HEIGHT);
      const rect = getUploadedContainRect(uploaded.imgEl);
      ctx.drawImage(uploaded.imgEl, rect.x, rect.y, rect.w, rect.h);
    } else {
      // Warm yellow grid drafting pad
      const bgGrad = ctx.createLinearGradient(0, 0, 0, PAD_HEIGHT);
      bgGrad.addColorStop(0, '#FEFCE8');
      bgGrad.addColorStop(1, '#FEF9C3');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, PAD_WIDTH, PAD_HEIGHT);

      // Grid lines (20px & 100px)
      ctx.strokeStyle = 'rgba(180, 148, 62, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 20; x < PAD_WIDTH; x += 20) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, PAD_HEIGHT);
      }
      for (let y = 20; y < PAD_HEIGHT; y += 20) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(PAD_WIDTH, y + 0.5);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(161, 128, 42, 0.28)';
      ctx.beginPath();
      for (let x = 100; x < PAD_WIDTH; x += 100) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, PAD_HEIGHT);
      }
      for (let y = 100; y < PAD_HEIGHT; y += 100) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(PAD_WIDTH, y + 0.5);
      }
      ctx.stroke();
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = STROKE_WIDTH;

    for (const s of strokesRef.current) {
      ctx.strokeStyle = s.color;
      ctx.fillStyle = s.color;
      drawSmoothStroke(ctx, s);
    }

    if (activeStrokeRef.current) {
      ctx.strokeStyle = activeStrokeRef.current.color;
      ctx.fillStyle = activeStrokeRef.current.color;
      drawSmoothStroke(ctx, activeStrokeRef.current);
    }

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
  }, [tool, eraserCursor]);

  useEffect(() => {
    if (isOpen) {
      redrawSketchCanvas();
    }
  }, [isOpen, strokes, uploadedImage, tool, eraserCursor, redrawSketchCanvas]);

  // Evaluate & render the clean converted geometry diagram in right-side preview canvas
  const evaluatedPreview = useMemo(
    () => (recognizedDoc ? evaluateSketch(recognizedDoc) : null),
    [recognizedDoc]
  );

  const livePreviewRelations = useMemo(
    () =>
      recognizedDoc && evaluatedPreview
        ? computeLiveGeometryRelations(recognizedDoc, evaluatedPreview, false)
        : [],
    [recognizedDoc, evaluatedPreview]
  );

  const measurableParts = useMemo(
    () => (recognizedDoc ? extractGspMeasurableParts(recognizedDoc) : []),
    [recognizedDoc]
  );

  useEffect(() => {
    if (measurableParts.length === 0) {
      setDimensionInputs({});
      return;
    }
    const next: Record<string, string> = {};
    for (const part of measurableParts) {
      next[part.id] = Number(part.lengthCm.toFixed(2)).toString();
    }
    setDimensionInputs(next);
  }, [measurableParts]);

  useEffect(() => {
    if (!isOpen || !recognizedDoc || !evaluatedPreview) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = GSP_CANVAS_WIDTH * dpr;
    canvas.height = GSP_CANVAS_HEIGHT * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isZoomedOrPanned =
      Math.abs(previewZoom - 1) > 0.001 ||
      Math.abs(previewPan.x) > 0.5 ||
      Math.abs(previewPan.y) > 0.5;
    if (isZoomedOrPanned) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(0, 0, GSP_CANVAS_WIDTH, GSP_CANVAS_HEIGHT);
    }

    ctx.save();
    ctx.translate(GSP_CANVAS_WIDTH / 2 + previewPan.x, GSP_CANVAS_HEIGHT / 2 + previewPan.y);
    ctx.scale(previewZoom, previewZoom);
    ctx.translate(-GSP_CANVAS_WIDTH / 2, -GSP_CANVAS_HEIGHT / 2);

    const previewDoc =
      recognizedDoc.showGrid === exportWithGrid
        ? recognizedDoc
        : { ...recognizedDoc, showGrid: exportWithGrid };
    renderSketchToCanvas(ctx, previewDoc, evaluatedPreview, {
      selectedIds: new Set(selectedPreviewIds),
      hoveredId: hoveredPreviewId,
      forExport: false,
      showHidden: false,
    });

    if (isZoomedOrPanned) {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1 / previewZoom;
      ctx.strokeRect(0, 0, GSP_CANVAS_WIDTH, GSP_CANVAS_HEIGHT);
      ctx.restore();
    }

    drawLiveGeometryRelations(ctx, livePreviewRelations, activeSnapPoint);
    drawSelectedFixedCircleResizeHandle(
      ctx,
      recognizedDoc,
      evaluatedPreview,
      selectedPreviewIds,
      false
    );
    ctx.restore();
  }, [
    isOpen,
    recognizedDoc,
    evaluatedPreview,
    exportWithGrid,
    selectedPreviewIds,
    hoveredPreviewId,
    livePreviewRelations,
    activeSnapPoint,
    previewZoom,
    previewPan,
  ]);

  const toPreviewViewportPt = (e: { clientX: number; clientY: number }): Pt => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * GSP_CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * GSP_CANVAS_HEIGHT,
    };
  };

  const toPreviewPoint = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const sv = toPreviewViewportPt(e);
    return {
      x: (sv.x - GSP_CANVAS_WIDTH / 2 - previewPan.x) / previewZoom + GSP_CANVAS_WIDTH / 2,
      y: (sv.y - GSP_CANVAS_HEIGHT / 2 - previewPan.y) / previewZoom + GSP_CANVAS_HEIGHT / 2,
    };
  };

  const zoomPreviewAt = (nextZoomRaw: number, centerViewportPt?: Pt) => {
    const nextZoom = Math.max(0.5, Math.min(2.6, Number(nextZoomRaw.toFixed(2))));
    const cx = centerViewportPt ? centerViewportPt.x : GSP_CANVAS_WIDTH / 2;
    const cy = centerViewportPt ? centerViewportPt.y : GSP_CANVAS_HEIGHT / 2;
    const wx = (cx - GSP_CANVAS_WIDTH / 2 - previewPan.x) / previewZoom + GSP_CANVAS_WIDTH / 2;
    const wy = (cy - GSP_CANVAS_HEIGHT / 2 - previewPan.y) / previewZoom + GSP_CANVAS_HEIGHT / 2;
    setPreviewZoom(nextZoom);
    if (nextZoom === 1 && !centerViewportPt) {
      setPreviewPan({ x: 0, y: 0 });
    } else {
      setPreviewPan({
        x: cx - GSP_CANVAS_WIDTH / 2 - (wx - GSP_CANVAS_WIDTH / 2) * nextZoom,
        y: cy - GSP_CANVAS_HEIGHT / 2 - (wy - GSP_CANVAS_HEIGHT / 2) * nextZoom,
      });
    }
  };

  const handleScalePreviewFigure = (factor: number) => {
    if (!recognizedDoc) return;
    const scaled = scaleGspDocument(recognizedDoc, factor);
    if (scaled === recognizedDoc) return;
    setDocUndoStack((prev) => [
      ...prev.slice(-14),
      {
        doc: recognizedDoc,
        summary: recognizedSummaryRef.current,
        steps: stepHistoryRef.current,
      },
    ]);
    setRecognizedDoc(scaled);
  };

  const commitRecognizedDoc = (nextDoc: GspDocument, nextSummary?: string) => {
    if (!recognizedDoc || nextDoc === recognizedDoc) return;
    setDocUndoStack((prev) => [
      ...prev.slice(-14),
      {
        doc: recognizedDoc,
        summary: recognizedSummaryRef.current,
        steps: stepHistoryRef.current,
      },
    ]);
    setRecognizedDoc(nextDoc);
    if (nextSummary) setRecognizedSummary(nextSummary);
  };

  const handleApplyDimensionInputs = (singlePartId?: string) => {
    if (!recognizedDoc || measurableParts.length === 0) return;
    const constraints: GspDimensionConstraint[] = [];
    for (const part of measurableParts) {
      if (singlePartId && part.id !== singlePartId) continue;
      const raw = (dimensionInputs[part.id] ?? '').trim().replace(',', '.');
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 45) continue;
      if (!singlePartId && Math.abs(parsed - part.lengthCm) < 0.005) continue;
      if (part.kind === 'segment' && part.p1Id && part.p2Id) {
        constraints.push({
          kind: 'segment',
          p1Id: part.p1Id,
          p2Id: part.p2Id,
          targetCm: parsed,
        });
      } else if (part.kind === 'circle' && part.circleId) {
        constraints.push({
          kind: 'circle',
          circleId: part.circleId,
          targetCm: parsed,
        });
      }
    }
    if (constraints.length === 0) return;
    const updated = calibrateGspDimensions(recognizedDoc, constraints, {
      mode: singlePartId ? 'adjustSegments' : 'auto',
    });
    commitRecognizedDoc(updated, 'Đã cập nhật độ dài kích thước hình đúng theo số đo đã nhập.');
  };

  const handleScaleToPartLength = (partId: string) => {
    if (!recognizedDoc) return;
    const part = measurableParts.find((p) => p.id === partId);
    if (!part) return;
    const raw = (dimensionInputs[part.id] ?? '').trim().replace(',', '.');
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 45) return;
    const updated =
      part.kind === 'segment' && part.p1Id && part.p2Id
        ? setGspSegmentLength(recognizedDoc, part.p1Id, part.p2Id, parsed, 'scaleAll')
        : part.kind === 'circle' && part.circleId
        ? setGspCircleRadius(recognizedDoc, part.circleId, parsed, 'scaleAll')
        : recognizedDoc;
    commitRecognizedDoc(
      updated,
      `Đã thu phóng hình theo tỉ lệ sao cho ${part.label} = ${parsed} cm.`
    );
  };

  const handlePreviewWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const sv = toPreviewViewportPt(e);
    const factor = e.deltaY > 0 ? 0.9 : 1.11;
    zoomPreviewAt(previewZoom * factor, sv);
  };

  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        previewPanRef.current = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          origPan: { ...previewPan },
          scaleX: GSP_CANVAS_WIDTH / Math.max(1, rect.width),
          scaleY: GSP_CANVAS_HEIGHT / Math.max(1, rect.height),
        };
        setIsPreviewPanning(true);
        canvas.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!recognizedDoc || !evaluatedPreview) return;
    const pt = toPreviewPoint(e);

    const resizeCircle = hitTestFixedCircleResizeHandle(
      recognizedDoc,
      evaluatedPreview,
      pt,
      selectedPreviewIds,
      false
    );
    if (resizeCircle) {
      const session = createResizeCircleDragSession(recognizedDoc, pt, resizeCircle);
      previewDragRef.current = session;
      setIsPreviewDragging(true);
      setSelectedPreviewIds([resizeCircle.id]);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const hit = hitTestDocumentObject(recognizedDoc, evaluatedPreview, pt, {
      showHidden: false,
    });
    if (!hit) {
      setSelectedPreviewIds([]);
      if (
        (previewZoom !== 1 || previewPan.x !== 0 || previewPan.y !== 0) &&
        canvas
      ) {
        const rect = canvas.getBoundingClientRect();
        previewPanRef.current = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          origPan: { ...previewPan },
          scaleX: GSP_CANVAS_WIDTH / Math.max(1, rect.width),
          scaleY: GSP_CANVAS_HEIGHT / Math.max(1, rect.height),
        };
        setIsPreviewPanning(true);
        canvas.setPointerCapture(e.pointerId);
      }
      return;
    }

    setSelectedPreviewIds([hit.id]);
    const session = createDragSessionForHit(recognizedDoc, evaluatedPreview, pt, hit);
    if (session) {
      previewDragRef.current = session;
      setIsPreviewDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pan = previewPanRef.current;
    if (pan) {
      const dx = (e.clientX - pan.startClientX) * pan.scaleX;
      const dy = (e.clientY - pan.startClientY) * pan.scaleY;
      setPreviewPan({
        x: pan.origPan.x + dx,
        y: pan.origPan.y + dy,
      });
      return;
    }

    if (!recognizedDoc || !evaluatedPreview) return;
    const pt = toPreviewPoint(e);
    const drag = previewDragRef.current;

    if (drag && drag.active) {
      if (dist(pt, drag.startPt) >= 1.5) {
        drag.moved = true;
      }
      const res = applyDragWithRelations(drag, pt, { snapRelations: true });
      setRecognizedDoc(res.nextDoc);
      setActiveSnapPoint(res.snapPoint);
      setSnapBadgeText(res.snapNotice);
      return;
    }

    const resizeCircle = hitTestFixedCircleResizeHandle(
      recognizedDoc,
      evaluatedPreview,
      pt,
      selectedPreviewIds,
      false
    );
    if (resizeCircle) {
      setHoveredPreviewId(resizeCircle.id);
      setIsHoveringResizeHandle(true);
      return;
    }
    setIsHoveringResizeHandle(false);

    const hit = hitTestDocumentObject(recognizedDoc, evaluatedPreview, pt, {
      showHidden: false,
    });
    setHoveredPreviewId(hit ? hit.id : null);
  };

  const handlePreviewPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer release errors
    }

    if (previewPanRef.current) {
      previewPanRef.current = null;
      setIsPreviewPanning(false);
    }

    const drag = previewDragRef.current;
    previewDragRef.current = null;
    setIsPreviewDragging(false);
    setActiveSnapPoint(null);
    setSnapBadgeText(null);

    if (drag && drag.moved) {
      setDocUndoStack((prev) => [
        ...prev.slice(-14),
        {
          doc: drag.origDoc,
          summary: recognizedSummaryRef.current,
          steps: stepHistoryRef.current,
        },
      ]);
    }
  };

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): SketchPoint => {
    const canvas = sketchCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = PAD_WIDTH / rect.width;
    const scaleY = PAD_HEIGHT / rect.height;
    return {
      x: Math.max(0, Math.min(PAD_WIDTH, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(PAD_HEIGHT, (e.clientY - rect.top) * scaleY)),
    };
  };

  const pushHistory = (prev: SketchStroke[]) => {
    setUndoStack((u) => [...u.slice(-29), prev]);
    setRedoStack([]);
  };

  const eraseAtPoint = (pt: SketchPoint) => {
    const cur = strokesRef.current;
    const remaining = cur.filter((s) => !hitTestStroke(s, pt, 14));
    if (remaining.length !== cur.length) {
      if (!eraseSnapshotTakenRef.current) {
        pushHistory(cur);
        eraseSnapshotTakenRef.current = true;
      }
      strokesRef.current = remaining;
      setStrokes(remaining);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);

    if (tool === 'draw') {
      isDrawingRef.current = true;
      activeStrokeRef.current = {
        id: `geo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        points: [pt],
        bbox: computeBBox([pt]),
        color: penColor,
        dashed: strokeStyle === 'dashed',
      };
      redrawSketchCanvas();
      return;
    }

    if (tool === 'erase') {
      isErasingRef.current = true;
      eraseSnapshotTakenRef.current = false;
      setEraserCursor(pt);
      eraseAtPoint(pt);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);

    if (tool === 'erase') {
      setEraserCursor(pt);
      if (isErasingRef.current) {
        eraseAtPoint(pt);
      }
      return;
    }

    if (tool === 'draw' && isDrawingRef.current && activeStrokeRef.current) {
      const coalesced =
        typeof e.nativeEvent.getCoalescedEvents === 'function'
          ? e.nativeEvent.getCoalescedEvents()
          : null;

      const pts = activeStrokeRef.current.points;
      if (coalesced && coalesced.length > 0) {
        const canvas = sketchCanvasRef.current;
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          const scaleX = PAD_WIDTH / rect.width;
          const scaleY = PAD_HEIGHT / rect.height;
          for (const ce of coalesced) {
            const cx = Math.max(0, Math.min(PAD_WIDTH, (ce.clientX - rect.left) * scaleX));
            const cy = Math.max(0, Math.min(PAD_HEIGHT, (ce.clientY - rect.top) * scaleY));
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
      redrawSketchCanvas();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer release errors
    }

    if (tool === 'draw' && isDrawingRef.current) {
      isDrawingRef.current = false;
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (finished && finished.points.length > 0) {
        const prev = strokesRef.current;
        pushHistory(prev);
        const next = [...prev, finished];
        strokesRef.current = next;
        setStrokes(next);
      }
      return;
    }

    if (tool === 'erase') {
      isErasingRef.current = false;
      eraseSnapshotTakenRef.current = false;
    }
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, strokesRef.current]);
    setUndoStack((u) => u.slice(0, -1));
    setStrokes(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, strokesRef.current]);
    setRedoStack((r) => r.slice(0, -1));
    setStrokes(next);
  };

  const handleClearAll = () => {
    if (strokesRef.current.length === 0 && !uploadedImageRef.current && !recognizedDoc) return;
    if (strokesRef.current.length > 0) {
      pushHistory(strokesRef.current);
    }
    setStrokes([]);
    setUploadedImage(null);
    uploadedImageRef.current = null;
    setRecognizedDoc(null);
    setRecognizedSummary('');
    setRecognizeError('');
    setStepInstruction('');
    setStepHistory([]);
    setDocUndoStack([]);
    setSelectedPreviewIds([]);
    setHoveredPreviewId(null);
    setIsHoveringResizeHandle(false);
    setIsPreviewDragging(false);
    setActiveSnapPoint(null);
    setSnapBadgeText(null);
    previewDragRef.current = null;
    lastRecognizedSigRef.current = '';
    lastStepSigRef.current = '';
  };

  const handleRemoveUploadedImage = () => {
    setUploadedImage(null);
    uploadedImageRef.current = null;
    lastRecognizedSigRef.current = '';
    if (strokesRef.current.length > 0) {
      void runGeometryRecognition(strokesRef.current, { force: true, uploaded: null });
    } else if (stepHistoryRef.current.length === 0) {
      setRecognizedDoc(null);
      setRecognizedSummary('');
    }
  };

  const handleUndoStepDoc = () => {
    if (docUndoStack.length === 0) return;
    const prev = docUndoStack[docUndoStack.length - 1];
    setDocUndoStack((s) => s.slice(0, -1));
    setRecognizedDoc(prev.doc);
    setRecognizedSummary(prev.summary);
    setStepHistory(prev.steps);
    setRecognizeError('');
  };

  const renderCleanExportBlob = (): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const offscreen = document.createElement('canvas');
      const scale = 2;

      if (workspaceMode === 'graph') {
        offscreen.width = GRAPH_CANVAS_WIDTH * scale;
        offscreen.height = GRAPH_CANVAS_HEIGHT * scale;
        const ctx = offscreen.getContext('2d');
        if (!ctx) {
          reject(new Error('Không thể khởi tạo bộ xuất ảnh PNG.'));
          return;
        }
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        renderInteractiveGraphToCanvas(ctx, { ...graphDoc, showGrid: exportWithGrid }, {
          forExport: true,
        });
        offscreen.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Không thể tạo tệp ảnh PNG từ đồ thị.'));
        }, 'image/png');
        return;
      }

      if (workspaceMode === 'solid3d') {
        offscreen.width = SOLID3D_CANVAS_WIDTH * scale;
        offscreen.height = SOLID3D_CANVAS_HEIGHT * scale;
        const ctx = offscreen.getContext('2d');
        if (!ctx) {
          reject(new Error('Không thể khởi tạo bộ xuất ảnh PNG.'));
          return;
        }
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        renderSolid3dToCanvas(ctx, solid3dDoc, { forExport: true });
        offscreen.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Không thể tạo tệp ảnh PNG từ hình 3D.'));
        }, 'image/png');
        return;
      }

      if (!recognizedDoc || !evaluatedPreview) {
        reject(new Error('Chưa có hình hình học để xuất ảnh.'));
        return;
      }
      offscreen.width = GSP_CANVAS_WIDTH * scale;
      offscreen.height = GSP_CANVAS_HEIGHT * scale;
      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        reject(new Error('Không thể khởi tạo bộ xuất ảnh PNG.'));
        return;
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      renderSketchToCanvas(ctx, recognizedDoc, evaluatedPreview, {
        forExport: !exportWithGrid,
        showHidden: false,
      });
      offscreen.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Không thể tạo tệp ảnh PNG từ hình hình học.'));
      }, 'image/png');
    });
  };

  const canExportCurrentMode =
    workspaceMode === 'graph'
      ? graphDoc.curves.some((c) => c.visible)
      : workspaceMode === 'solid3d'
      ? true
      : Boolean(recognizedDoc);

  const handleDownloadPng = async () => {
    try {
      const blob = await renderCleanExportBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `hinh-hoc-${workspaceMode}-${Date.now().toString().slice(-4)}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setRecognizeError(err instanceof Error ? err.message : 'Lỗi tải ảnh PNG.');
    }
  };

  const handleAttachCleanImage = async () => {
    if (!questionId || !canExportCurrentMode) return;
    setIsAttaching(true);
    setRecognizeError('');
    try {
      const blob = await renderCleanExportBlob();
      const file = new File(
        [blob],
        `hinh-${workspaceMode}-${Date.now().toString().slice(-5)}.png`,
        { type: 'image/png' }
      );
      await onAttachImageFile(questionId, file);
      handleClearAll();
      onClose();
    } catch (err) {
      setRecognizeError(
        err instanceof Error ? err.message : 'Không thể đính kèm hình vào bài làm.'
      );
    } finally {
      setIsAttaching(false);
    }
  };

  if (!isOpen) return null;

  const modalSizeClasses =
    panelSize === 'full'
      ? 'max-w-[96vw] w-[96vw] h-[94vh]'
      : panelSize === 'expanded'
      ? 'max-w-6xl w-full max-h-[94vh]'
      : 'max-w-5xl w-full max-h-[94vh]';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-label="Bảng vẽ tay hình hình học"
    >
      <div
        ref={panelRef}
        style={{
          transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
        }}
        className={`bg-white border border-slate-300 rounded-xl shadow-2xl flex flex-col overflow-hidden transition-[max-width] duration-150 ${modalSizeClasses}`}
      >
        {/* Draggable Title Bar */}
        <div
          onPointerDown={startDrag}
          onDoubleClick={() => setDragOffset({ x: 0, y: 0 })}
          title="Kéo giữ để di chuyển bảng vẽ (nhấp đúp để căn giữa)"
          className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50 cursor-move select-none touch-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
            <Shapes className="w-4 h-4 text-sky-700 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                  Vẽ Tay Hình Hình Học &amp; Dựng Hình Tự Động
                </h3>
                {questionLabel && (
                  <span className="text-[11px] font-semibold text-sky-800 bg-sky-100 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
                    {questionLabel}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                Phác thảo bằng tay (tam giác, đường tròn, góc vuông, tên điểm A, B, C...) để tự động dựng lại hình chuẩn xác
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            {/* Interactive Workspace Mode Switcher */}
            <div className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50/70 p-0.5 text-[11px]">
              {(
                [
                  { id: 'plane2d', label: 'Hình phẳng 2D' },
                  { id: 'graph', label: 'Đồ thị hàm số' },
                  { id: 'solid3d', label: 'Hình không gian 3D' },
                ] as const
              ).map((modeOpt) => (
                <button
                  key={modeOpt.id}
                  type="button"
                  onClick={() => {
                    setWorkspaceMode(modeOpt.id);
                    lastRecognizedSigRef.current = '';
                    setRecognizeError('');
                  }}
                  className={`px-2 py-1 rounded font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    workspaceMode === modeOpt.id
                      ? 'bg-sky-700 text-white shadow-xs'
                      : 'text-sky-900 hover:bg-white/80'
                  }`}
                >
                  {modeOpt.label}
                </button>
              ))}
            </div>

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
                  onClick={() => {
                    setPanelSize(opt.id);
                    if (opt.id === 'full') setDragOffset({ x: 0, y: 0 });
                  }}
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
              onClick={() =>
                setPanelSize((prev) => (prev === 'compact' ? 'expanded' : 'compact'))
              }
              title={panelSize === 'compact' ? 'Mở rộng khung nhìn' : 'Thu gọn kích thước vừa'}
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
              aria-label="Đóng bảng vẽ tay hình học"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Two-Zone Split Workspace: Hand Sketch Left | Clean Vector Geometry Right */}
        <div className="p-3 sm:p-4 space-y-3 overflow-y-auto flex-1">
          {recognizeError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{recognizeError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
            {/* LEFT ZONE: Hand-Drawn Drafting Canvas */}
            <div className="flex flex-col rounded-lg border-2 border-amber-300/90 bg-[#FEFCE8] overflow-hidden">
              <div className="px-3 py-2 bg-amber-100/75 border-b border-amber-300/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-amber-950 flex items-center gap-1.5">
                  <PenTool className="w-3.5 h-3.5 text-amber-800" />
                  1. Vùng phác thảo hình vẽ tay
                </span>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <label
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                      isPreparingUpload
                        ? 'border-amber-200 bg-amber-50 text-amber-500 cursor-wait'
                        : 'border-sky-600 bg-white text-sky-800 hover:bg-sky-50'
                    }`}
                    title="Tải ảnh chụp hình vẽ tay từ vở/máy tính để tự động dựng hình chuẩn"
                  >
                    {isPreparingUpload ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Upload className="w-3 h-3" />
                    )}
                    <span>{uploadedImage ? 'Đổi ảnh' : 'Tải ảnh vẽ tay'}</span>
                    <input
                      type="file"
                      accept="image/*,.png,.jpg,.jpeg,.webp"
                      disabled={isPreparingUpload}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          void handleUploadSketchFile(file);
                        }
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>

                  <div className="inline-flex items-center rounded border border-amber-300 bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        setTool('draw');
                        setStrokeStyle('solid');
                      }}
                      className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                        tool === 'draw' && strokeStyle === 'solid'
                          ? 'bg-sky-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Nét liền
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTool('draw');
                        setStrokeStyle('dashed');
                      }}
                      className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                        tool === 'draw' && strokeStyle === 'dashed'
                          ? 'bg-sky-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      Nét đứt
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 pl-1">
                    {[
                      { hex: '#0F172A', label: 'Đen' },
                      { hex: '#0284C7', label: 'Xanh' },
                    ].map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        title={`Màu mực ${c.label}`}
                        onClick={() => {
                          setPenColor(c.hex);
                          setTool('draw');
                        }}
                        style={{ backgroundColor: c.hex }}
                        className={`w-4 h-4 rounded-full border cursor-pointer ${
                          penColor === c.hex && tool === 'draw'
                            ? 'ring-2 ring-offset-1 ring-sky-600 border-white'
                            : 'border-white/80 opacity-80 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              {uploadedImage && (
                <div className="px-3 py-1.5 bg-sky-50/90 border-b border-sky-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-sky-900 font-medium truncate max-w-[230px]" title={uploadedImage.name}>
                    Ảnh: {uploadedImage.name}
                    {uploadedImage.prepared.processedBytes > 0
                      ? ` (${formatCompactBytes(uploadedImage.prepared.processedBytes)})`
                      : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={enhanceUploadContrast}
                        onChange={(e) => {
                          const nextVal = e.target.checked;
                          setEnhanceUploadContrast(nextVal);
                          if (uploadedImageRef.current) {
                            void handleUploadSketchFile(uploadedImageRef.current.file, {
                              contrastBoost: nextVal,
                            });
                          }
                        }}
                        className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                      />
                      <span>Lọc sáng nét mực</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleRemoveUploadedImage}
                      className="px-2 py-0.5 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50 font-medium cursor-pointer"
                    >
                      Xoá ảnh
                    </button>
                  </div>
                </div>
              )}

              <div
                className={`relative flex-1 ${uploadedImage ? 'bg-white' : 'bg-[#FEFCE8]'}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isDragOverUpload) setIsDragOverUpload(true);
                }}
                onDragLeave={() => setIsDragOverUpload(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOverUpload(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file && file.type.startsWith('image/')) {
                    void handleUploadSketchFile(file);
                  }
                }}
              >
                <canvas
                  ref={sketchCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={() => setEraserCursor(null)}
                  onPointerCancel={handlePointerUp}
                  style={{ aspectRatio: `${PAD_WIDTH} / ${PAD_HEIGHT}` }}
                  className={`w-full block touch-none select-none ${
                    tool === 'draw' ? 'cursor-crosshair' : 'cursor-cell'
                  }`}
                />

                {isDragOverUpload && (
                  <div className="pointer-events-none absolute inset-2 rounded-lg border-2 border-dashed border-sky-600 bg-sky-50/85 flex flex-col items-center justify-center text-sky-900 font-semibold text-xs sm:text-sm">
                    <Upload className="w-6 h-6 text-sky-700 mb-1" />
                    Thả ảnh vẽ tay vào đây để dựng hình ngay
                  </div>
                )}

                {strokes.length === 0 && !uploadedImage && !isDragOverUpload && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-amber-900/55 px-5 text-center space-y-1">
                    <span className="text-xs sm:text-sm font-medium">
                      {workspaceMode === 'graph'
                        ? 'Viết tay các phương trình hàm số (VD: y = x² - 3, y = A sin x + B) hoặc tải ảnh chụp'
                        : workspaceMode === 'solid3d'
                        ? 'Vẽ phác thảo khối 3D (lập phương, chóp S.ABCD, lăng trụ, trụ, nón...) hoặc tải ảnh'
                        : 'Vẽ phác thảo tại đây, hoặc tải/kéo thả/dán (Ctrl+V) ảnh vẽ tay từ giấy'}
                    </span>
                    <span className="text-[11px] text-amber-900/50">
                      {workspaceMode === 'graph'
                        ? 'Hệ thống tự động chuyển thành đồ thị tương tác kèm thanh trượt tham số A, B...'
                        : workspaceMode === 'solid3d'
                        ? 'Tự động dựng khối 3D xoay 360°, cắt mặt phẳng động và trích xuất mặt cắt 2D'
                        : 'Ví dụ: Chụp ảnh hình tam giác ABC có đường cao AH, đường tròn tâm O... để dựng lại hình chuẩn xác ngay lập tức.'}
                    </span>
                  </div>
                )}
              </div>

              <div className="px-3 py-2 bg-amber-50/90 border-t border-amber-300/60 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setTool('draw')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer ${
                      tool === 'draw'
                        ? 'border-sky-700 bg-sky-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    Vẽ nét
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('erase')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer ${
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
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-medium cursor-pointer"
                    title="Hoàn tác"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-medium cursor-pointer"
                    title="Làm lại"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    disabled={strokes.length === 0 && !uploadedImage && !recognizedDoc}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:border-red-300 hover:text-red-700 disabled:opacity-40 text-xs font-medium cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Xoá hết
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-950 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoRecognize}
                    onChange={(e) => setAutoRecognize(e.target.checked)}
                    className="rounded border-amber-400 text-sky-700 focus:ring-sky-600"
                  />
                  <span>Tự động dựng hình</span>
                </label>
              </div>
            </div>

            {/* RIGHT ZONE: Clean Rendered Geometric Diagram + Step-by-Step Auto Draw */}
            <div className="flex flex-col rounded-lg border-2 border-slate-200 bg-white overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-slate-800">
                  <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                  <span>
                    {workspaceMode === 'graph'
                      ? '2. Đồ thị hàm số & thanh trượt tương tác'
                      : workspaceMode === 'solid3d'
                      ? '2. Hình không gian 3D & mặt cắt tương tác'
                      : '2. Hình hình học tương ứng'}
                  </span>
                  {(isRecognizing || isStepDrawing || isPreparingUpload) && (
                    <span className="inline-flex items-center gap-1 text-sky-700 font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {isPreparingUpload
                        ? 'Đang tối ưu ảnh...'
                        : isStepDrawing
                        ? 'Đang vẽ tiếp...'
                        : 'Đang dựng hình...'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {workspaceMode === 'plane2d' && docUndoStack.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUndoStepDoc}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-[11px] font-medium cursor-pointer"
                      title="Hoàn tác bước vẽ tiếp vừa rồi"
                    >
                      <Undo2 className="w-3 h-3" />
                      Hoàn tác bước
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={
                      (strokes.length === 0 && !uploadedImage) ||
                      isRecognizing ||
                      isPreparingUpload ||
                      cooldownSecondsLeft > 0
                    }
                    onClick={() => void runGeometryRecognition(strokes, { force: true })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-sky-600 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:opacity-40 text-[11px] font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRecognizing ? 'animate-spin' : ''}`} />
                    {cooldownSecondsLeft > 0
                      ? `Chờ ${cooldownSecondsLeft}s`
                      : uploadedImage && strokes.length === 0
                      ? 'Dựng lại từ ảnh'
                      : 'Dựng từ nét vẽ'}
                  </button>
                </div>
              </div>

              {/* Step-by-Step Auto Drawing Bar */}
              <div className="px-3 py-2 bg-sky-50/70 border-b border-sky-200/80 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <input
                    type="text"
                    value={stepInstruction}
                    onChange={(e) => setStepInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isStepDrawing && stepInstruction.trim()) {
                        if (stepDebounceTimerRef.current) {
                          window.clearTimeout(stepDebounceTimerRef.current);
                          stepDebounceTimerRef.current = null;
                        }
                        void runStepGeometryDraw(stepInstruction, { force: true });
                      }
                    }}
                    placeholder={
                      workspaceMode === 'graph'
                        ? 'Nhập nhanh hàm số (VD: y = A*sin(x) + B hoặc parabol x^2 - 3)...'
                        : workspaceMode === 'solid3d'
                        ? 'Nhập khối 3D / mặt cắt (VD: Hình lập phương cắt lục giác đều, chóp S.ABCD)...'
                        : recognizedDoc
                        ? 'Nhập nội dung vẽ tiếp lên hình (VD: Kẻ đường cao AH, Lấy M trung điểm BC)...'
                        : 'Hoặc nhập yêu cầu vẽ từng bước (VD: Vẽ tam giác ABC nhọn)...'
                    }
                    className="flex-1 min-w-[190px] px-2.5 py-1 text-xs bg-white border border-sky-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                  <label className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-900 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={autoStepDraw}
                      onChange={(e) => setAutoStepDraw(e.target.checked)}
                      className="rounded border-sky-300 text-sky-700 focus:ring-sky-600"
                    />
                    <span>Tự động vẽ tiếp</span>
                  </label>
                  <button
                    type="button"
                    disabled={!stepInstruction.trim() || isStepDrawing || cooldownSecondsLeft > 0}
                    onClick={() => {
                      if (stepDebounceTimerRef.current) {
                        window.clearTimeout(stepDebounceTimerRef.current);
                        stepDebounceTimerRef.current = null;
                      }
                      void runStepGeometryDraw(stepInstruction, { force: true });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-800 text-white disabled:opacity-45 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {isStepDrawing ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {cooldownSecondsLeft > 0
                      ? `Chờ ${cooldownSecondsLeft}s`
                      : workspaceMode === 'plane2d' && recognizedDoc
                      ? 'Vẽ tiếp'
                      : 'Vẽ hình'}
                  </button>
                </div>

                {stepHistory.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[10px] text-sky-900/80">
                    <span className="font-semibold">Đã vẽ:</span>
                    {stepHistory.map((stepText, idx) => (
                      <span
                        key={`${idx}-${stepText}`}
                        className="px-1.5 py-0.5 rounded bg-white border border-sky-200 text-slate-700"
                      >
                        {idx + 1}. {stepText}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative flex-1 bg-white flex flex-col justify-center p-2.5">
                {workspaceMode === 'graph' ? (
                  <InteractiveGraphWorkspace
                    doc={graphDoc}
                    onChangeDoc={setGraphDoc}
                    showGrid={exportWithGrid}
                  />
                ) : workspaceMode === 'solid3d' ? (
                  <InteractiveSolid3dWorkspace doc={solid3dDoc} onChangeDoc={setSolid3dDoc} />
                ) : recognizedDoc ? (
                  <div className="relative flex-1 flex items-center justify-center">
                    <canvas
                      ref={previewCanvasRef}
                      onPointerDown={handlePreviewPointerDown}
                      onPointerMove={handlePreviewPointerMove}
                      onPointerUp={handlePreviewPointerUp}
                      onPointerCancel={handlePreviewPointerUp}
                      onWheel={handlePreviewWheel}
                      onPointerLeave={() => {
                        if (!previewDragRef.current?.active) {
                          setHoveredPreviewId(null);
                          setIsHoveringResizeHandle(false);
                        }
                      }}
                      style={{ aspectRatio: `${GSP_CANVAS_WIDTH} / ${GSP_CANVAS_HEIGHT}` }}
                      className={`w-full max-h-full object-contain rounded border border-slate-100 touch-none select-none ${
                        isPreviewDragging || isPreviewPanning
                          ? 'cursor-grabbing'
                          : isHoveringResizeHandle
                          ? 'cursor-ew-resize'
                          : hoveredPreviewId
                          ? 'cursor-grab'
                          : 'cursor-default'
                      }`}
                    />
                    {/* Floating Zoom & Scale Controls on Preview */}
                    <div className="absolute top-2 right-2 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
                      <button
                        type="button"
                        onClick={() => handleScalePreviewFigure(0.88)}
                        title="Thu nhỏ kích thước hình đã vẽ (88%)"
                        className="p-1 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Minimize2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleScalePreviewFigure(1.14)}
                        title="Phóng to kích thước hình đã vẽ (114%)"
                        className="p-1 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                      <div className="w-px h-3.5 bg-slate-200 mx-0.5" />
                      <button
                        type="button"
                        onClick={() => zoomPreviewAt(previewZoom - 0.2)}
                        disabled={previewZoom <= 0.5}
                        title="Thu nhỏ khung nhìn (-20%)"
                        className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewZoom(1);
                          setPreviewPan({ x: 0, y: 0 });
                        }}
                        title="Đặt lại khung nhìn 100%"
                        className="px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-slate-700 hover:bg-slate-100 rounded cursor-pointer min-w-[40px] text-center"
                      >
                        {Math.round(previewZoom * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() => zoomPreviewAt(previewZoom + 0.2)}
                        disabled={previewZoom >= 2.6}
                        title="Phóng to khung nhìn (+20%)"
                        className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      {(Math.abs(previewZoom - 1) > 0.01 ||
                        Math.abs(previewPan.x) > 1 ||
                        Math.abs(previewPan.y) > 1) && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewZoom(1);
                            setPreviewPan({ x: 0, y: 0 });
                          }}
                          title="Đưa hình về giữa (100%)"
                          className="p-1 rounded text-sky-700 hover:bg-sky-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {(snapBadgeText || livePreviewRelations.length > 0) && (
                      <div className="pointer-events-none absolute top-2 left-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                        {snapBadgeText && (
                          <span className="px-2 py-0.5 rounded bg-emerald-600 text-white shadow-sm">
                            Bắt dính: {snapBadgeText}
                          </span>
                        )}
                        {!snapBadgeText &&
                          (() => {
                            const tangents = livePreviewRelations.filter(
                              (r) => r.kind === 'tangent'
                            ).length;
                            const intersections = livePreviewRelations.filter(
                              (r) => r.kind === 'intersection'
                            ).length;
                            return (
                              <>
                                {tangents > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                                    {tangents} tiếp xúc
                                  </span>
                                )}
                                {intersections > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                                    {intersections} giao điểm
                                  </span>
                                )}
                              </>
                            );
                          })()}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    style={{ aspectRatio: `${GSP_CANVAS_WIDTH} / ${GSP_CANVAS_HEIGHT}` }}
                    className="w-full flex flex-col items-center justify-center text-center px-6 py-8 text-slate-400 space-y-2 border border-dashed border-slate-200 rounded-lg bg-slate-50/40"
                  >
                    <Shapes className="w-8 h-8 text-slate-300" />
                    <span className="text-xs sm:text-sm font-medium text-slate-500">
                      Vẽ phác thảo bên trái hoặc nhập yêu cầu từng bước ở trên — hình hình học chuẩn sẽ tự động hiển thị và vẽ tiếp tại đây.
                    </span>
                  </div>
                )}
              </div>

              {workspaceMode === 'plane2d' && recognizedDoc && measurableParts.length > 0 && (
                <div className="px-3 py-2 bg-sky-50/50 border-t border-slate-200 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShowDimensionEditor((v) => !v)}
                      className="inline-flex items-center gap-1.5 font-semibold text-slate-800 hover:text-sky-800 cursor-pointer"
                    >
                      <Ruler className="w-3.5 h-3.5 text-sky-700" />
                      <span>
                        Chỉnh kích thước đúng số đo ({measurableParts.length} cạnh/bán kính · 1 cm = 40 px)
                      </span>
                      <span className="text-[10px] font-normal text-slate-500">
                        {showDimensionEditor ? '▾ Thu gọn' : '▸ Mở rộng'}
                      </span>
                    </button>

                    {showDimensionEditor && (
                      <button
                        type="button"
                        onClick={() => handleApplyDimensionInputs()}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-sky-700 hover:bg-sky-800 text-white font-semibold cursor-pointer"
                        title="Cập nhật toàn bộ các cạnh/bán kính đã sửa về đúng số đo"
                      >
                        <Check className="w-3 h-3" />
                        Cập nhật đúng kích thước
                      </button>
                    )}
                  </div>

                  {showDimensionEditor && (
                    <div className="flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto pt-0.5">
                      {measurableParts.map((part) => (
                        <div
                          key={part.id}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px]"
                        >
                          <span className="font-semibold text-slate-700">{part.label} =</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.2"
                            max="45"
                            value={dimensionInputs[part.id] ?? ''}
                            onChange={(e) =>
                              setDimensionInputs((prev) => ({
                                ...prev,
                                [part.id]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleApplyDimensionInputs();
                              }
                            }}
                            aria-label={`Độ dài ${part.label} (cm)`}
                            className="w-14 px-1 py-0.5 text-right font-mono-tabular text-[11px] font-semibold text-slate-900 border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-sky-600"
                          />
                          <span className="text-slate-500">cm</span>
                          <button
                            type="button"
                            onClick={() => handleScaleToPartLength(part.id)}
                            title={`Giữ nguyên góc/tỉ lệ hình và thu phóng sao cho ${part.label} đúng bằng số đo vừa nhập`}
                            className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-sky-100 text-sky-800 font-medium text-[10px] cursor-pointer"
                          >
                            Tỉ lệ
                          </button>
                          {part.kind === 'segment' && part.p1Id && part.p2Id && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!recognizedDoc) return;
                                const next = toggleGspLengthMeasure(
                                  recognizedDoc,
                                  part.p1Id!,
                                  part.p2Id!
                                );
                                commitRecognizedDoc(next);
                              }}
                              title={
                                part.hasLengthMeasure
                                  ? 'Ẩn nhãn số đo trên hình'
                                  : 'Hiện nhãn số đo (cm) lên hình'
                              }
                              className={`p-0.5 rounded cursor-pointer ${
                                part.hasLengthMeasure
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <Ruler className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-600 truncate max-w-full sm:max-w-[58%]">
                  {workspaceMode === 'graph'
                    ? 'Mẹo: Kéo để dịch chuyển đồ thị, cuộn chuột để thu phóng, rà chuột lên đường cong để đọc tọa độ.'
                    : workspaceMode === 'solid3d'
                    ? 'Mẹo: Kéo vùng trống để xoay 3D tự do, bật vòng xoay 3 trục hoặc kéo 3 nút xanh để đổi thiết diện.'
                    : snapBadgeText
                    ? `Đang bắt dính: ${snapBadgeText}`
                    : recognizedDoc
                    ? 'Mẹo: Rê kéo trực tiếp điểm, đoạn/đường thẳng, đường tròn hoặc hình để di chuyển tiếp xúc, cắt nhau.'
                    : recognizedSummary || 'Chưa có hình được dựng.'}
                </span>

                <div className="flex items-center gap-2 ml-auto">
                  {workspaceMode !== 'solid3d' && (
                    <label className="inline-flex items-center gap-1 text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={exportWithGrid}
                        onChange={(e) => setExportWithGrid(e.target.checked)}
                        className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                      />
                      <span>Hiện ô ly</span>
                    </label>
                  )}

                  {canExportCurrentMode && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadPng()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-medium cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      Tải PNG
                    </button>
                  )}

                  {workspaceMode === 'plane2d' && recognizedDoc && questionId && onOpenInSketchpad && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenInSketchpad(questionId, recognizedDoc);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 font-semibold cursor-pointer"
                      title="Mở hình vừa dựng trên bảng Geometer's Sketchpad để kéo điểm hoặc thêm phép dựng động"
                    >
                      <Compass className="w-3 h-3" />
                      Sửa trong Sketchpad
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-[11px] text-slate-500">
            {workspaceMode === 'graph'
              ? 'Mẹo: Có thể viết nhiều hàm số chồng nhau để tìm giao điểm trực tiếp trên đồ thị.'
              : workspaceMode === 'solid3d'
              ? 'Mẹo: Chọn "Trích xuất mặt cắt 2D" để xem hình dạng thực tế và số đo góc không bị méo phối cảnh.'
              : 'Mẹo: Vẽ rõ các đỉnh và ghi tên điểm A, B, C, H, O... bên cạnh để giữ nguyên ký hiệu trên hình chuẩn.'}
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs sm:text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!canExportCurrentMode || !questionId || isAttaching}
              onClick={() => void handleAttachCleanImage()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs sm:text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {isAttaching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              {isAttaching ? 'Đang đính kèm...' : 'Đính kèm hình vào bài làm'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
