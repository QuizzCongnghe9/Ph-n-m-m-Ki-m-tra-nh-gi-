import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Circle,
  Compass,
  Download,
  Eye,
  EyeOff,
  Grid3X3,
  Loader2,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  MoveRight,
  Pentagon,
  Redo2,
  RotateCcw,
  Ruler,
  Slash,
  Sparkles,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildGspPreset,
  calibrateGspDimensions,
  collectDependentIds,
  computeAngleDegrees,
  createEmptyGspDocument,
  dist,
  distancePointToCircle,
  distancePointToLinear,
  evaluateSketch,
  extractGspMeasurableParts,
  GRID_STEP,
  GSP_CANVAS_HEIGHT,
  GSP_CANVAS_WIDTH,
  GspAngleMark,
  GspCircle,
  GspDimensionConstraint,
  GspDocument,
  GspLinear,
  GspObject,
  GspPoint,
  GspPresetKey,
  GspStrokeStyle,
  GspTextLabel,
  intersectCircles,
  intersectLinearCircle,
  intersectLinears,
  nextPointLabel,
  projectOntoEvaluatedLinear,
  Pt,
  PX_PER_CM,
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
import { prepareGeometryImageForAi } from '../utils/geometryImagePrep';

export interface SketchpadEssayTarget {
  id: string;
  number: number;
  typeLabel?: string;
}

interface SketchpadModalProps {
  isOpen: boolean;
  examId: string;
  initialQuestionId?: string | null;
  essayTargets: SketchpadEssayTarget[];
  allowAiGeometryDraw?: boolean;
  autoAiDrawNonce?: number;
  getAuthToken?: () => Promise<string>;
  questionPrompts?: Record<string, string>;
  onClose: () => void;
  onAttachImageFile: (questionId: string, file: File) => Promise<void>;
}

type GspTool =
  | 'select'
  | 'point'
  | 'segment'
  | 'ray'
  | 'line'
  | 'circle'
  | 'polygon'
  | 'text'
  | 'construct_midpoint'
  | 'construct_perp'
  | 'construct_parallel'
  | 'construct_perp_bisector'
  | 'construct_angle_bisector'
  | 'construct_intersection'
  | 'measure_length'
  | 'measure_angle';

const COLORS = [
  { hex: '#0F172A', name: 'Đen' },
  { hex: '#0284C7', name: 'Xanh dương' },
  { hex: '#DC2626', name: 'Đỏ' },
  { hex: '#059669', name: 'Xanh lá' },
  { hex: '#D97706', name: 'Cam' },
];

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getStorageKey(examId: string, qId: string): string {
  return `eduexam_gsp_v1_${examId}_${qId || 'scratch'}`;
}

function loadSavedDocument(examId: string, qId: string): GspDocument {
  try {
    const raw = window.localStorage.getItem(getStorageKey(examId, qId));
    if (!raw) return createEmptyGspDocument();
    const parsed = JSON.parse(raw) as GspDocument;
    if (parsed && parsed.version === 1 && Array.isArray(parsed.objects)) {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return createEmptyGspDocument();
}

export const SketchpadModal: React.FC<SketchpadModalProps> = ({
  isOpen,
  examId,
  initialQuestionId,
  essayTargets,
  allowAiGeometryDraw = false,
  autoAiDrawNonce = 0,
  getAuthToken,
  questionPrompts = {},
  onClose,
  onAttachImageFile,
}) => {
  const defaultTargetId =
    initialQuestionId && essayTargets.some((t) => t.id === initialQuestionId)
      ? initialQuestionId
      : essayTargets[0]?.id || 'scratch';

  const [targetQuestionId, setTargetQuestionId] = useState<string>(defaultTargetId);
  const [doc, setDoc] = useState<GspDocument>(() =>
    loadSavedDocument(examId, defaultTargetId)
  );
  const [history, setHistory] = useState<GspDocument[]>([]);
  const [redoStack, setRedoStack] = useState<GspDocument[]>([]);

  const [tool, setTool] = useState<GspTool>('select');
  const [activeColor, setActiveColor] = useState<string>('#0F172A');
  const [activeStrokeStyle, setActiveStrokeStyle] = useState<GspStrokeStyle>('solid');
  const [showHidden, setShowHidden] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [cursorPt, setCursorPt] = useState<Pt | null>(null);

  const [textModalPos, setTextModalPos] = useState<Pt | null>(null);
  const [textModalValue, setTextModalValue] = useState('');
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isUploadingGeoImage, setIsUploadingGeoImage] = useState(false);
  const [isAiDrawing, setIsAiDrawing] = useState(false);
  const [aiExtraNote, setAiExtraNote] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [stepInstruction, setStepInstruction] = useState('');
  const [autoStepDraw, setAutoStepDraw] = useState(true);
  const [isStepDrawing, setIsStepDrawing] = useState(false);
  const [stepHistory, setStepHistory] = useState<string[]>([]);
  const [stepCooldownSeconds, setStepCooldownSeconds] = useState(0);
  const lastAutoNonceRef = useRef<number>(0);
  const docRef = useRef<GspDocument>(doc);
  docRef.current = doc;
  const stepDebounceRef = useRef<number | null>(null);
  const stepAbortRef = useRef<AbortController | null>(null);
  const stepCooldownUntilRef = useRef<number>(0);
  const lastSubmittedStepRef = useRef<string>('');

  const [activeSnapPoint, setActiveSnapPoint] = useState<Pt | null>(null);
  const [snapBadgeText, setSnapBadgeText] = useState<string | null>(null);
  const [viewZoom, setViewZoom] = useState<number>(1);
  const [viewPan, setViewPan] = useState<Pt>({ x: 0, y: 0 });
  const [isPanningCanvas, setIsPanningCanvas] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const panSessionRef = useRef<{
    startClientX: number;
    startClientY: number;
    origPan: Pt;
    scaleX: number;
    scaleY: number;
  } | null>(null);

  // Sync target question & reload saved document when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const nextId =
      initialQuestionId && essayTargets.some((t) => t.id === initialQuestionId)
        ? initialQuestionId
        : essayTargets[0]?.id || 'scratch';
    setTargetQuestionId(nextId);
    setDoc(loadSavedDocument(examId, nextId));
    setHistory([]);
    setRedoStack([]);
    setSelectedIds([]);
    setPendingIds([]);
    setTool('select');
    setViewZoom(1);
    setViewPan({ x: 0, y: 0 });
    setAiError(null);
    setStatusNotice(null);
    setStepInstruction('');
    setStepHistory([]);
    lastSubmittedStepRef.current = '';
  }, [isOpen, examId, initialQuestionId, essayTargets]);

  // Persist current doc to localStorage per exam + question
  useEffect(() => {
    if (!isOpen) return;
    try {
      window.localStorage.setItem(getStorageKey(examId, targetQuestionId), JSON.stringify(doc));
    } catch {
      // Ignore quota issues
    }
  }, [doc, examId, targetQuestionId, isOpen]);

  const evaluated = useMemo(() => evaluateSketch(doc), [doc]);

  const commitDoc = useCallback(
    (updater: (prev: GspDocument) => GspDocument, pushHistory = true) => {
      setDoc((prev) => {
        const next = updater(prev);
        if (pushHistory) {
          setHistory((h) => [...h.slice(-39), prev]);
          setRedoStack([]);
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setRedoStack((r) => [...r, doc]);
    setDoc(prev);
    setPendingIds([]);
    setSelectedIds([]);
  }, [history, doc]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setHistory((h) => [...h, doc]);
    setDoc(next);
    setPendingIds([]);
    setSelectedIds([]);
  }, [redoStack, doc]);

  // Switch active question tab inside modal
  const handleSwitchTargetQuestion = (nextQId: string) => {
    setTargetQuestionId(nextQId);
    setDoc(loadSavedDocument(examId, nextQId));
    setHistory([]);
    setRedoStack([]);
    setSelectedIds([]);
    setPendingIds([]);
    setViewZoom(1);
    setViewPan({ x: 0, y: 0 });
    setStepInstruction('');
    setStepHistory([]);
    lastSubmittedStepRef.current = '';
  };

  const toViewportPt = (e: { clientX: number; clientY: number }): Pt => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * GSP_CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * GSP_CANVAS_HEIGHT,
    };
  };

  // Convert pointer event to logical document coordinates (accounting for zoom & pan)
  const getLogicalPt = (e: React.PointerEvent<HTMLCanvasElement>): Pt => {
    const sv = toViewportPt(e);
    let x = (sv.x - GSP_CANVAS_WIDTH / 2 - viewPan.x) / viewZoom + GSP_CANVAS_WIDTH / 2;
    let y = (sv.y - GSP_CANVAS_HEIGHT / 2 - viewPan.y) / viewZoom + GSP_CANVAS_HEIGHT / 2;
    if (viewZoom === 1 && viewPan.x === 0 && viewPan.y === 0) {
      x = Math.max(8, Math.min(GSP_CANVAS_WIDTH - 8, x));
      y = Math.max(8, Math.min(GSP_CANVAS_HEIGHT - 8, y));
    }
    if (doc.snapToGrid && tool !== 'select') {
      x = Math.round(x / GRID_STEP) * GRID_STEP;
      y = Math.round(y / GRID_STEP) * GRID_STEP;
    }
    return { x, y };
  };

  const zoomViewportAt = (nextZoomRaw: number, centerViewportPt?: Pt) => {
    const nextZoom = Math.max(0.5, Math.min(2.6, Number(nextZoomRaw.toFixed(2))));
    const cx = centerViewportPt ? centerViewportPt.x : GSP_CANVAS_WIDTH / 2;
    const cy = centerViewportPt ? centerViewportPt.y : GSP_CANVAS_HEIGHT / 2;
    const wx = (cx - GSP_CANVAS_WIDTH / 2 - viewPan.x) / viewZoom + GSP_CANVAS_WIDTH / 2;
    const wy = (cy - GSP_CANVAS_HEIGHT / 2 - viewPan.y) / viewZoom + GSP_CANVAS_HEIGHT / 2;
    setViewZoom(nextZoom);
    if (nextZoom === 1 && !centerViewportPt) {
      setViewPan({ x: 0, y: 0 });
    } else {
      setViewPan({
        x: cx - GSP_CANVAS_WIDTH / 2 - (wx - GSP_CANVAS_WIDTH / 2) * nextZoom,
        y: cy - GSP_CANVAS_HEIGHT / 2 - (wy - GSP_CANVAS_HEIGHT / 2) * nextZoom,
      });
    }
  };

  const handleScaleFigure = (factor: number) => {
    if (doc.objects.length === 0) return;
    commitDoc((prev) => scaleGspDocument(prev, factor));
    setStatusNotice(factor > 1 ? 'Đã phóng to hình đã vẽ.' : 'Đã thu nhỏ hình đã vẽ.');
  };

  // Hit-testing helpers
  const hitTestPoint = useCallback(
    (pt: Pt, radius = 12): GspPoint | null => {
      for (let i = doc.objects.length - 1; i >= 0; i--) {
        const obj = doc.objects[i];
        if (obj.kind !== 'point') continue;
        if (obj.hidden && !showHidden) continue;
        const pos = evaluated.points[obj.id];
        if (pos && dist(pt, pos) <= radius) return obj;
      }
      return null;
    },
    [doc.objects, evaluated.points, showHidden]
  );

  const hitTestText = useCallback(
    (pt: Pt): GspTextLabel | null => {
      for (let i = doc.objects.length - 1; i >= 0; i--) {
        const obj = doc.objects[i];
        if (obj.kind !== 'textLabel') continue;
        if (obj.hidden && !showHidden) continue;
        const approxW = Math.max(24, obj.text.length * 8.5);
        if (
          pt.x >= obj.x - 8 &&
          pt.x <= obj.x + approxW + 8 &&
          Math.abs(pt.y - obj.y) <= 14
        ) {
          return obj;
        }
      }
      return null;
    },
    [doc.objects, showHidden]
  );

  const hitTestCurve = useCallback(
    (pt: Pt, threshold = 9): GspLinear | GspCircle | null => {
      let best: { obj: GspLinear | GspCircle; d: number } | null = null;
      for (const obj of doc.objects) {
        if (obj.hidden && !showHidden) continue;
        if (obj.kind === 'linear') {
          const lin = evaluated.linears[obj.id];
          if (!lin || !lin.valid) continue;
          const d = distancePointToLinear(pt, lin);
          if (d <= threshold && (!best || d < best.d)) {
            best = { obj, d };
          }
        } else if (obj.kind === 'circle') {
          const cir = evaluated.circles[obj.id];
          if (!cir || !cir.valid) continue;
          const d = distancePointToCircle(pt, cir);
          if (d <= threshold && (!best || d < best.d)) {
            best = { obj, d };
          }
        }
      }
      return best ? best.obj : null;
    },
    [doc.objects, evaluated.linears, evaluated.circles, showHidden]
  );

  const hitTestAnyObject = useCallback(
    (pt: Pt): GspObject | null =>
      hitTestDocumentObject(doc, evaluated, pt, { showHidden }),
    [doc, evaluated, showHidden]
  );

  // Find nearby intersection of two curves for smart snapping
  const findNearestIntersection = useCallback(
    (pt: Pt, radius = 12): { objAId: string; objBId: string; rootIndex: 0 | 1; pos: Pt } | null => {
      const curves = doc.objects.filter(
        (o): o is GspLinear | GspCircle =>
          (o.kind === 'linear' || o.kind === 'circle') && (!o.hidden || showHidden)
      );
      let best: { objAId: string; objBId: string; rootIndex: 0 | 1; pos: Pt; d: number } | null =
        null;

      for (let i = 0; i < curves.length; i++) {
        for (let j = i + 1; j < curves.length; j++) {
          const a = curves[i];
          const b = curves[j];
          let pts: Pt[] = [];
          if (a.kind === 'linear' && b.kind === 'linear') {
            pts = intersectLinears(evaluated.linears[a.id], evaluated.linears[b.id]);
          } else if (a.kind === 'linear' && b.kind === 'circle') {
            pts = intersectLinearCircle(evaluated.linears[a.id], evaluated.circles[b.id]);
          } else if (a.kind === 'circle' && b.kind === 'linear') {
            pts = intersectLinearCircle(evaluated.linears[b.id], evaluated.circles[a.id]);
          } else if (a.kind === 'circle' && b.kind === 'circle') {
            pts = intersectCircles(evaluated.circles[a.id], evaluated.circles[b.id]);
          }
          pts.forEach((ip, idx) => {
            const d = dist(pt, ip);
            if (d <= radius && (!best || d < best.d)) {
              best = {
                objAId: a.id,
                objBId: b.id,
                rootIndex: idx === 1 ? 1 : 0,
                pos: ip,
                d,
              };
            }
          });
        }
      }
      return best;
    },
    [doc.objects, evaluated.circles, evaluated.linears, showHidden]
  );

  // Create or pick a point at `pt` (used by Point, Segment, Ray, Line, Circle, Polygon)
  const resolveOrCreatePointAt = (
    pt: Pt,
    existingObjects: GspObject[]
  ): { pointId: string; created: GspPoint | null } => {
    const hitP = hitTestPoint(pt, 12);
    if (hitP) return { pointId: hitP.id, created: null };

    // 1. Snap to curve intersection
    const inter = findNearestIntersection(pt, 12);
    if (inter) {
      const id = uid('pt');
      const newPt: GspPoint = {
        id,
        kind: 'point',
        pointMode: 'intersection',
        label: nextPointLabel(existingObjects),
        objAId: inter.objAId,
        objBId: inter.objBId,
        rootIndex: inter.rootIndex,
        color: activeColor,
      };
      return { pointId: id, created: newPt };
    }

    // 2. Snap onto linear or circle
    const curve = hitTestCurve(pt, 9);
    if (curve?.kind === 'linear') {
      const proj = projectOntoEvaluatedLinear(evaluated.linears[curve.id], pt);
      if (proj) {
        const id = uid('pt');
        const newPt: GspPoint = {
          id,
          kind: 'point',
          pointMode: 'onLinear',
          label: nextPointLabel(existingObjects),
          linearId: curve.id,
          param: proj.param,
          color: activeColor,
        };
        return { pointId: id, created: newPt };
      }
    } else if (curve?.kind === 'circle') {
      const cir = evaluated.circles[curve.id];
      if (cir && cir.valid) {
        const id = uid('pt');
        const newPt: GspPoint = {
          id,
          kind: 'point',
          pointMode: 'onCircle',
          label: nextPointLabel(existingObjects),
          circleId: curve.id,
          angle: Math.atan2(pt.y - cir.center.y, pt.x - cir.center.x),
          color: activeColor,
        };
        return { pointId: id, created: newPt };
      }
    }

    // 3. Free point
    const finalPt = doc.snapToGrid
      ? {
          x: Math.round(pt.x / GRID_STEP) * GRID_STEP,
          y: Math.round(pt.y / GRID_STEP) * GRID_STEP,
        }
      : pt;
    const id = uid('pt');
    const newPt: GspPoint = {
      id,
      kind: 'point',
      pointMode: 'free',
      label: nextPointLabel(existingObjects),
      x: finalPt.x,
      y: finalPt.y,
      color: activeColor,
    };
    return { pointId: id, created: newPt };
  };

  // Immediate Construct / Measure handlers (work both from current selection OR enter guided pick mode)
  const triggerMidpoint = () => {
    const segs = selectedIds
      .map((id) => doc.objects.find((o) => o.id === id))
      .filter(
        (o): o is Extract<GspLinear, { linearMode: 'segment' | 'ray' | 'line' }> =>
          Boolean(o && o.kind === 'linear' && o.linearMode === 'segment')
      );
    const pts = selectedIds
      .map((id) => doc.objects.find((o) => o.id === id))
      .filter((o): o is GspPoint => Boolean(o && o.kind === 'point'));

    if (segs.length === 1) {
      const s = segs[0];
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('mid'),
            kind: 'point',
            pointMode: 'midpoint',
            label: nextPointLabel(prev.objects),
            p1Id: s.p1Id,
            p2Id: s.p2Id,
            color: activeColor,
          },
        ],
      }));
      setStatusNotice('Đã dựng trung điểm đoạn thẳng.');
      setSelectedIds([]);
      return;
    }
    if (pts.length === 2) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('mid'),
            kind: 'point',
            pointMode: 'midpoint',
            label: nextPointLabel(prev.objects),
            p1Id: pts[0].id,
            p2Id: pts[1].id,
            color: activeColor,
          },
        ],
      }));
      setStatusNotice(`Đã dựng trung điểm của ${pts[0].label}${pts[1].label}.`);
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool('construct_midpoint');
  };

  const triggerPerpOrParallel = (mode: 'perpendicular' | 'parallel') => {
    const objs = selectedIds.map((id) => doc.objects.find((o) => o.id === id)).filter(Boolean);
    const pt = objs.find((o): o is GspPoint => o?.kind === 'point');
    const lin = objs.find((o): o is GspLinear => o?.kind === 'linear');
    if (pt && lin) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid(mode === 'perpendicular' ? 'perp' : 'para'),
            kind: 'linear',
            linearMode: mode,
            pointId: pt.id,
            refLinearId: lin.id,
            color: activeColor,
            strokeStyle: activeStrokeStyle,
            strokeWidth: 1.75,
          },
        ],
      }));
      setStatusNotice(
        mode === 'perpendicular'
          ? `Đã dựng đường thẳng qua ${pt.label} vuông góc với đường đã chọn.`
          : `Đã dựng đường thẳng qua ${pt.label} song song với đường đã chọn.`
      );
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool(mode === 'perpendicular' ? 'construct_perp' : 'construct_parallel');
  };

  const triggerPerpBisector = () => {
    const objs = selectedIds.map((id) => doc.objects.find((o) => o.id === id)).filter(Boolean);
    const seg = objs.find(
      (o): o is Extract<GspLinear, { linearMode: 'segment' | 'ray' | 'line' }> =>
        o?.kind === 'linear' && o.linearMode === 'segment'
    );
    const pts = objs.filter((o): o is GspPoint => o?.kind === 'point');
    if (seg) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('pbis'),
            kind: 'linear',
            linearMode: 'perpendicularBisector',
            p1Id: seg.p1Id,
            p2Id: seg.p2Id,
            color: activeColor,
            strokeStyle: activeStrokeStyle,
            strokeWidth: 1.75,
          },
        ],
      }));
      setStatusNotice('Đã dựng đường trung trực của đoạn thẳng.');
      setSelectedIds([]);
      return;
    }
    if (pts.length === 2) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('pbis'),
            kind: 'linear',
            linearMode: 'perpendicularBisector',
            p1Id: pts[0].id,
            p2Id: pts[1].id,
            color: activeColor,
            strokeStyle: activeStrokeStyle,
            strokeWidth: 1.75,
          },
        ],
      }));
      setStatusNotice(`Đã dựng đường trung trực của ${pts[0].label}${pts[1].label}.`);
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool('construct_perp_bisector');
  };

  const triggerAngleBisector = () => {
    const pts = selectedIds
      .map((id) => doc.objects.find((o) => o.id === id))
      .filter((o): o is GspPoint => Boolean(o && o.kind === 'point'));
    if (pts.length === 3) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('abis'),
            kind: 'linear',
            linearMode: 'angleBisector',
            p1Id: pts[0].id,
            vertexId: pts[1].id,
            p3Id: pts[2].id,
            color: activeColor,
            strokeStyle: activeStrokeStyle,
            strokeWidth: 1.75,
          },
        ],
      }));
      setStatusNotice(
        `Đã dựng tia phân giác góc ${pts[0].label}${pts[1].label}${pts[2].label}.`
      );
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool('construct_angle_bisector');
  };

  const triggerIntersection = () => {
    const curves = selectedIds
      .map((id) => doc.objects.find((o) => o.id === id))
      .filter(
        (o): o is GspLinear | GspCircle =>
          Boolean(o && (o.kind === 'linear' || o.kind === 'circle'))
      );
    if (curves.length === 2) {
      const [a, b] = curves;
      let pts: Pt[] = [];
      if (a.kind === 'linear' && b.kind === 'linear') {
        pts = intersectLinears(evaluated.linears[a.id], evaluated.linears[b.id]);
      } else if (a.kind === 'linear' && b.kind === 'circle') {
        pts = intersectLinearCircle(evaluated.linears[a.id], evaluated.circles[b.id]);
      } else if (a.kind === 'circle' && b.kind === 'linear') {
        pts = intersectLinearCircle(evaluated.linears[b.id], evaluated.circles[a.id]);
      } else if (a.kind === 'circle' && b.kind === 'circle') {
        pts = intersectCircles(evaluated.circles[a.id], evaluated.circles[b.id]);
      }
      if (pts.length === 0) {
        setStatusNotice('Hai đối tượng đã chọn hiện không giao nhau.');
        return;
      }
      commitDoc((prev) => {
        const nextObjs = [...prev.objects];
        pts.forEach((_, idx) => {
          nextObjs.push({
            id: uid('int'),
            kind: 'point',
            pointMode: 'intersection',
            label: nextPointLabel(nextObjs),
            objAId: a.id,
            objBId: b.id,
            rootIndex: idx === 1 ? 1 : 0,
            color: activeColor,
          });
        });
        return { ...prev, objects: nextObjs };
      });
      setStatusNotice(`Đã tạo ${pts.length} giao điểm.`);
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool('construct_intersection');
  };

  const triggerMeasureLength = () => {
    const objs = selectedIds.map((id) => doc.objects.find((o) => o.id === id)).filter(Boolean);
    const seg = objs.find(
      (o): o is Extract<GspLinear, { linearMode: 'segment' | 'ray' | 'line' }> =>
        o?.kind === 'linear' && o.linearMode === 'segment'
    );
    const pts = objs.filter((o): o is GspPoint => o?.kind === 'point');
    if (seg) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('len'),
            kind: 'lengthMeasure',
            p1Id: seg.p1Id,
            p2Id: seg.p2Id,
            color: '#0284C7',
            showOnCanvas: true,
          },
        ],
      }));
      setSelectedIds([]);
      return;
    }
    if (pts.length === 2) {
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('len'),
            kind: 'lengthMeasure',
            p1Id: pts[0].id,
            p2Id: pts[1].id,
            color: '#0284C7',
            showOnCanvas: true,
          },
        ],
      }));
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool('measure_length');
  };

  const triggerMeasureAngle = () => {
    const pts = selectedIds
      .map((id) => doc.objects.find((o) => o.id === id))
      .filter((o): o is GspPoint => Boolean(o && o.kind === 'point'));
    if (pts.length === 3) {
      const p1 = evaluated.points[pts[0].id];
      const v = evaluated.points[pts[1].id];
      const p3 = evaluated.points[pts[2].id];
      const deg = p1 && v && p3 ? computeAngleDegrees(p1, v, p3) : null;
      const isRight = deg !== null && Math.abs(deg - 90) < 1.2;
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: uid('ang'),
            kind: 'angleMark',
            p1Id: pts[0].id,
            vertexId: pts[1].id,
            p3Id: pts[2].id,
            isRightAngle: isRight,
            showDegrees: !isRight,
            color: '#0284C7',
          },
        ],
      }));
      setSelectedIds([]);
      return;
    }
    setPendingIds([]);
    setTool('measure_angle');
  };

  // Pointer interaction on Canvas
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        panSessionRef.current = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          origPan: { ...viewPan },
          scaleX: GSP_CANVAS_WIDTH / Math.max(1, rect.width),
          scaleY: GSP_CANVAS_HEIGHT / Math.max(1, rect.height),
        };
        setIsPanningCanvas(true);
        canvas.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (e.button !== 0) return;
    setPresetMenuOpen(false);
    setStatusNotice(null);
    const pt = getLogicalPt(e);

    if (tool === 'select') {
      // Check resize handle on selected fixed-radius circle first
      const resizeCir = hitTestFixedCircleResizeHandle(
        doc,
        evaluated,
        pt,
        selectedIds,
        showHidden
      );
      if (resizeCir) {
        dragSessionRef.current = createResizeCircleDragSession(doc, pt, resizeCir);
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        return;
      }

      const hit = hitTestAnyObject(pt);
      if (!hit) {
        if (!e.shiftKey) setSelectedIds([]);
        if ((viewZoom !== 1 || viewPan.x !== 0 || viewPan.y !== 0) && canvas) {
          const rect = canvas.getBoundingClientRect();
          panSessionRef.current = {
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPan: { ...viewPan },
            scaleX: GSP_CANVAS_WIDTH / Math.max(1, rect.width),
            scaleY: GSP_CANVAS_HEIGHT / Math.max(1, rect.height),
          };
          setIsPanningCanvas(true);
          canvas.setPointerCapture(e.pointerId);
        }
        return;
      }

      if (e.shiftKey) {
        setSelectedIds((prev) =>
          prev.includes(hit.id) ? prev.filter((id) => id !== hit.id) : [...prev, hit.id]
        );
      } else {
        setSelectedIds([hit.id]);
      }

      const session = createDragSessionForHit(doc, evaluated, pt, hit);
      if (session) {
        dragSessionRef.current = session;
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
      }
      return;
    }

    if (tool === 'text') {
      setTextModalPos(pt);
      setTextModalValue('');
      return;
    }

    if (tool === 'point') {
      const res = resolveOrCreatePointAt(pt, doc.objects);
      if (res.created) {
        const created = res.created;
        commitDoc((prev) => ({
          ...prev,
          objects: [...prev.objects, created],
        }));
        setSelectedIds([created.id]);
      } else {
        setSelectedIds([res.pointId]);
      }
      return;
    }

    if (tool === 'segment' || tool === 'ray' || tool === 'line' || tool === 'circle') {
      const res = resolveOrCreatePointAt(pt, doc.objects);

      if (pendingIds.length === 0) {
        if (res.created) {
          const createdPt = res.created;
          commitDoc((prev) => ({ ...prev, objects: [...prev.objects, createdPt] }));
        }
        setPendingIds([res.pointId]);
        return;
      }

      const firstId = pendingIds[0];
      if (firstId === res.pointId) {
        setPendingIds([]);
        return;
      }

      if (tool === 'circle') {
        const newCir: GspCircle = {
          id: uid('cir'),
          kind: 'circle',
          circleMode: 'centerEdge',
          centerId: firstId,
          edgeId: res.pointId,
          color: activeColor,
          strokeStyle: activeStrokeStyle,
          strokeWidth: 2,
        };
        commitDoc((prev) => ({
          ...prev,
          objects: [
            ...prev.objects,
            ...(res.created ? [res.created] : []),
            newCir,
          ],
        }));
        setPendingIds([]);
        setSelectedIds([newCir.id]);
        return;
      }

      let rayLengthPatch: { lengthPx?: number } = {};
      if (tool === 'ray' && res.created === null) {
        const p1Pos = evaluated.points[firstId];
        const p2Pos = evaluated.points[res.pointId];
        if (p1Pos && p2Pos) {
          rayLengthPatch = {
            lengthPx: Math.round(Math.max(48, dist(p1Pos, p2Pos) + 56)),
          };
        }
      }

      const newLin: GspLinear = {
        id: uid('lin'),
        kind: 'linear',
        linearMode: tool,
        p1Id: firstId,
        p2Id: res.pointId,
        ...rayLengthPatch,
        color: activeColor,
        strokeStyle: activeStrokeStyle,
        strokeWidth: 2,
      };
      commitDoc((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          ...(res.created ? [res.created] : []),
          newLin,
        ],
      }));
      setPendingIds([]);
      setSelectedIds([newLin.id]);
      return;
    }

    if (tool === 'polygon') {
      const hitP = hitTestPoint(pt, 12);
      if (hitP && pendingIds.length >= 3 && hitP.id === pendingIds[0]) {
        const closedIds = [...pendingIds];
        commitDoc((prev) => {
          const nextObjs = [...prev.objects];
          for (let i = 0; i < closedIds.length; i++) {
            const p1Id = closedIds[i];
            const p2Id = closedIds[(i + 1) % closedIds.length];
            const exists = nextObjs.some(
              (o) =>
                o.kind === 'linear' &&
                o.linearMode === 'segment' &&
                ((o.p1Id === p1Id && o.p2Id === p2Id) || (o.p1Id === p2Id && o.p2Id === p1Id))
            );
            if (!exists) {
              nextObjs.push({
                id: uid('seg'),
                kind: 'linear',
                linearMode: 'segment',
                p1Id,
                p2Id,
                color: activeColor,
                strokeStyle: activeStrokeStyle,
                strokeWidth: 2,
              });
            }
          }
          nextObjs.unshift({
            id: uid('poly'),
            kind: 'polygon',
            pointIds: closedIds,
            fillColor: 'rgba(2, 132, 199, 0.08)',
          });
          return { ...prev, objects: nextObjs };
        });
        setPendingIds([]);
        return;
      }

      const res = resolveOrCreatePointAt(pt, doc.objects);
      if (res.created) {
        const createdPt = res.created;
        commitDoc((prev) => ({ ...prev, objects: [...prev.objects, createdPt] }));
      }
      setPendingIds((p) => (p.includes(res.pointId) ? p : [...p, res.pointId]));
      return;
    }

    // Guided Construct / Measure tools
    if (tool === 'construct_midpoint' || tool === 'construct_perp_bisector' || tool === 'measure_length') {
      const hitP = hitTestPoint(pt, 12);
      const hitC = !hitP ? hitTestCurve(pt, 9) : null;

      if (hitC && hitC.kind === 'linear' && hitC.linearMode === 'segment' && pendingIds.length === 0) {
        if (tool === 'construct_midpoint') {
          commitDoc((prev) => ({
            ...prev,
            objects: [
              ...prev.objects,
              {
                id: uid('mid'),
                kind: 'point',
                pointMode: 'midpoint',
                label: nextPointLabel(prev.objects),
                p1Id: hitC.p1Id,
                p2Id: hitC.p2Id,
                color: activeColor,
              },
            ],
          }));
        } else if (tool === 'construct_perp_bisector') {
          commitDoc((prev) => ({
            ...prev,
            objects: [
              ...prev.objects,
              {
                id: uid('pbis'),
                kind: 'linear',
                linearMode: 'perpendicularBisector',
                p1Id: hitC.p1Id,
                p2Id: hitC.p2Id,
                color: activeColor,
                strokeStyle: activeStrokeStyle,
                strokeWidth: 1.75,
              },
            ],
          }));
        } else {
          commitDoc((prev) => ({
            ...prev,
            objects: [
              ...prev.objects,
              {
                id: uid('len'),
                kind: 'lengthMeasure',
                p1Id: hitC.p1Id,
                p2Id: hitC.p2Id,
                color: '#0284C7',
                showOnCanvas: true,
              },
            ],
          }));
        }
        setTool('select');
        return;
      }

      if (hitP) {
        if (pendingIds.length === 0) {
          setPendingIds([hitP.id]);
        } else if (pendingIds[0] !== hitP.id) {
          const firstId = pendingIds[0];
          if (tool === 'construct_midpoint') {
            commitDoc((prev) => ({
              ...prev,
              objects: [
                ...prev.objects,
                {
                  id: uid('mid'),
                  kind: 'point',
                  pointMode: 'midpoint',
                  label: nextPointLabel(prev.objects),
                  p1Id: firstId,
                  p2Id: hitP.id,
                  color: activeColor,
                },
              ],
            }));
          } else if (tool === 'construct_perp_bisector') {
            commitDoc((prev) => ({
              ...prev,
              objects: [
                ...prev.objects,
                {
                  id: uid('pbis'),
                  kind: 'linear',
                  linearMode: 'perpendicularBisector',
                  p1Id: firstId,
                  p2Id: hitP.id,
                  color: activeColor,
                  strokeStyle: activeStrokeStyle,
                  strokeWidth: 1.75,
                },
              ],
            }));
          } else {
            commitDoc((prev) => ({
              ...prev,
              objects: [
                ...prev.objects,
                {
                  id: uid('len'),
                  kind: 'lengthMeasure',
                  p1Id: firstId,
                  p2Id: hitP.id,
                  color: '#0284C7',
                  showOnCanvas: true,
                },
              ],
            }));
          }
          setPendingIds([]);
          setTool('select');
        }
      }
      return;
    }

    if (tool === 'construct_perp' || tool === 'construct_parallel') {
      const hitP = hitTestPoint(pt, 12);
      const hitC = !hitP ? hitTestCurve(pt, 9) : null;
      const picked = hitP || (hitC?.kind === 'linear' ? hitC : null);
      if (!picked) return;

      if (pendingIds.length === 0) {
        setPendingIds([picked.id]);
        return;
      }
      const firstObj = doc.objects.find((o) => o.id === pendingIds[0]);
      const ptObj =
        firstObj?.kind === 'point'
          ? firstObj
          : picked.kind === 'point'
          ? picked
          : null;
      const linObj =
        firstObj?.kind === 'linear'
          ? firstObj
          : picked.kind === 'linear'
          ? picked
          : null;

      if (ptObj && linObj) {
        const mode = tool === 'construct_perp' ? 'perpendicular' : 'parallel';
        commitDoc((prev) => ({
          ...prev,
          objects: [
            ...prev.objects,
            {
              id: uid(mode === 'perpendicular' ? 'perp' : 'para'),
              kind: 'linear',
              linearMode: mode,
              pointId: ptObj.id,
              refLinearId: linObj.id,
              color: activeColor,
              strokeStyle: activeStrokeStyle,
              strokeWidth: 1.75,
            },
          ],
        }));
        setPendingIds([]);
        setTool('select');
      } else {
        setPendingIds([picked.id]);
      }
      return;
    }

    if (tool === 'construct_angle_bisector' || tool === 'measure_angle') {
      const hitP = hitTestPoint(pt, 12);
      if (!hitP) return;
      if (pendingIds.includes(hitP.id)) return;
      const next = [...pendingIds, hitP.id];
      if (next.length < 3) {
        setPendingIds(next);
        return;
      }
      const [p1Id, vertexId, p3Id] = next;
      if (tool === 'construct_angle_bisector') {
        commitDoc((prev) => ({
          ...prev,
          objects: [
            ...prev.objects,
            {
              id: uid('abis'),
              kind: 'linear',
              linearMode: 'angleBisector',
              p1Id,
              vertexId,
              p3Id,
              color: activeColor,
              strokeStyle: activeStrokeStyle,
              strokeWidth: 1.75,
            },
          ],
        }));
      } else {
        const p1 = evaluated.points[p1Id];
        const v = evaluated.points[vertexId];
        const p3 = evaluated.points[p3Id];
        const deg = p1 && v && p3 ? computeAngleDegrees(p1, v, p3) : null;
        const isRight = deg !== null && Math.abs(deg - 90) < 1.2;
        commitDoc((prev) => ({
          ...prev,
          objects: [
            ...prev.objects,
            {
              id: uid('ang'),
              kind: 'angleMark',
              p1Id,
              vertexId,
              p3Id,
              isRightAngle: isRight,
              showDegrees: !isRight,
              color: '#0284C7',
            },
          ],
        }));
      }
      setPendingIds([]);
      setTool('select');
      return;
    }

    if (tool === 'construct_intersection') {
      const hitC = hitTestCurve(pt, 9);
      if (!hitC) return;
      if (pendingIds.length === 0) {
        setPendingIds([hitC.id]);
        return;
      }
      if (pendingIds[0] === hitC.id) return;
      const firstCurve = doc.objects.find((o) => o.id === pendingIds[0]);
      if (!firstCurve || (firstCurve.kind !== 'linear' && firstCurve.kind !== 'circle')) {
        setPendingIds([hitC.id]);
        return;
      }
      let pts: Pt[] = [];
      if (firstCurve.kind === 'linear' && hitC.kind === 'linear') {
        pts = intersectLinears(evaluated.linears[firstCurve.id], evaluated.linears[hitC.id]);
      } else if (firstCurve.kind === 'linear' && hitC.kind === 'circle') {
        pts = intersectLinearCircle(evaluated.linears[firstCurve.id], evaluated.circles[hitC.id]);
      } else if (firstCurve.kind === 'circle' && hitC.kind === 'linear') {
        pts = intersectLinearCircle(evaluated.linears[hitC.id], evaluated.circles[firstCurve.id]);
      } else if (firstCurve.kind === 'circle' && hitC.kind === 'circle') {
        pts = intersectCircles(evaluated.circles[firstCurve.id], evaluated.circles[hitC.id]);
      }
      if (pts.length === 0) {
        setStatusNotice('Hai đối tượng này không giao nhau.');
        setPendingIds([]);
        setTool('select');
        return;
      }
      commitDoc((prev) => {
        const nextObjs = [...prev.objects];
        pts.forEach((_, idx) => {
          nextObjs.push({
            id: uid('int'),
            kind: 'point',
            pointMode: 'intersection',
            label: nextPointLabel(nextObjs),
            objAId: firstCurve.id,
            objBId: hitC.id,
            rootIndex: idx === 1 ? 1 : 0,
            color: activeColor,
          });
        });
        return { ...prev, objects: nextObjs };
      });
      setPendingIds([]);
      setTool('select');
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const panSession = panSessionRef.current;
    if (panSession) {
      const dx = (e.clientX - panSession.startClientX) * panSession.scaleX;
      const dy = (e.clientY - panSession.startClientY) * panSession.scaleY;
      setViewPan({
        x: panSession.origPan.x + dx,
        y: panSession.origPan.y + dy,
      });
      return;
    }

    const pt = getLogicalPt(e);
    setCursorPt(pt);

    const session = dragSessionRef.current;
    if (session && session.active) {
      if (!session.moved && dist(pt, session.startPt) > 2) {
        session.moved = true;
      }
      const res = applyDragWithRelations(session, pt, { snapRelations: true });
      setActiveSnapPoint(res.snapPoint);
      setSnapBadgeText(res.snapNotice);
      setDoc(res.nextDoc);
      return;
    }

    const resizeHit =
      tool === 'select'
        ? hitTestFixedCircleResizeHandle(doc, evaluated, pt, selectedIds, showHidden)
        : null;
    if (resizeHit) {
      setHoveredId(resizeHit.id);
      return;
    }

    const hit = hitTestAnyObject(pt);
    setHoveredId(hit ? hit.id : null);
  };

  const handlePointerUp = () => {
    if (panSessionRef.current) {
      panSessionRef.current = null;
      setIsPanningCanvas(false);
    }
    const session = dragSessionRef.current;
    if (session && session.active) {
      if (session.moved && session.origDoc) {
        const snapshot = session.origDoc;
        setHistory((h) => [...h.slice(-39), snapshot]);
        setRedoStack([]);
      }
      dragSessionRef.current = null;
      setActiveSnapPoint(null);
      setSnapBadgeText(null);
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const sv = toViewportPt(e);
    const factor = e.deltaY > 0 ? 0.9 : 1.11;
    zoomViewportAt(viewZoom * factor, sv);
  };

  const liveRelations = useMemo(
    () => computeLiveGeometryRelations(doc, evaluated, showHidden),
    [doc, evaluated, showHidden]
  );

  // Render interactive canvas on every change
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = GSP_CANVAS_WIDTH * dpr;
    canvas.height = GSP_CANVAS_HEIGHT * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isZoomedOrPanned =
      Math.abs(viewZoom - 1) > 0.001 || Math.abs(viewPan.x) > 0.5 || Math.abs(viewPan.y) > 0.5;
    if (isZoomedOrPanned) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(0, 0, GSP_CANVAS_WIDTH, GSP_CANVAS_HEIGHT);
    }

    ctx.save();
    ctx.translate(GSP_CANVAS_WIDTH / 2 + viewPan.x, GSP_CANVAS_HEIGHT / 2 + viewPan.y);
    ctx.scale(viewZoom, viewZoom);
    ctx.translate(-GSP_CANVAS_WIDTH / 2, -GSP_CANVAS_HEIGHT / 2);

    const selSet = new Set(selectedIds);
    renderSketchToCanvas(ctx, doc, evaluated, {
      selectedIds: selSet,
      hoveredId,
      pendingPointIds: pendingIds,
      previewCursor: cursorPt,
      forExport: false,
      showHidden,
    });

    if (isZoomedOrPanned) {
      ctx.save();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1 / viewZoom;
      ctx.strokeRect(0, 0, GSP_CANVAS_WIDTH, GSP_CANVAS_HEIGHT);
      ctx.restore();
    }

    // Live contact (tangent) & intersection indicators + circle resize handle
    drawLiveGeometryRelations(ctx, liveRelations, activeSnapPoint);
    if (tool === 'select') {
      drawSelectedFixedCircleResizeHandle(ctx, doc, evaluated, selectedIds, showHidden);
    }

    // Rubber-band preview when constructing segment/ray/line/circle/polygon
    if (cursorPt && pendingIds.length > 0) {
      if (tool === 'segment' || tool === 'ray' || tool === 'line') {
        const p1 = evaluated.points[pendingIds[0]];
        if (p1) {
          ctx.save();
          ctx.strokeStyle = '#0284C7';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(cursorPt.x, cursorPt.y);
          ctx.stroke();
          ctx.restore();
        }
      } else if (tool === 'circle') {
        const c = evaluated.points[pendingIds[0]];
        if (c) {
          const r = dist(c, cursorPt);
          if (r > 2) {
            ctx.save();
            ctx.strokeStyle = '#0284C7';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else if (tool === 'polygon') {
        const pts = pendingIds
          .map((id) => evaluated.points[id])
          .filter((p): p is Pt => Boolean(p));
        if (pts.length >= 1) {
          ctx.save();
          ctx.strokeStyle = '#0284C7';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.lineTo(cursorPt.x, cursorPt.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Smart snap ring preview when hovering with Point tool
    if (
      cursorPt &&
      (tool === 'point' || tool === 'segment' || tool === 'ray' || tool === 'line' || tool === 'circle' || tool === 'polygon')
    ) {
      const inter = findNearestIntersection(cursorPt, 12);
      if (inter) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(inter.pos.x, inter.pos.y, 7, 0, Math.PI * 2);
        ctx.strokeStyle = '#D97706';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    isOpen,
    doc,
    evaluated,
    selectedIds,
    hoveredId,
    pendingIds,
    cursorPt,
    tool,
    showHidden,
    liveRelations,
    activeSnapPoint,
    findNearestIntersection,
    viewZoom,
    viewPan,
  ]);

  // Export crisp 2x PNG
  const renderExportBlob = (): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const offscreen = document.createElement('canvas');
      const scale = 2;
      offscreen.width = GSP_CANVAS_WIDTH * scale;
      offscreen.height = GSP_CANVAS_HEIGHT * scale;
      const ctx = offscreen.getContext('2d');
      if (!ctx) {
        reject(new Error('Không thể khởi tạo bộ xuất ảnh.'));
        return;
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      renderSketchToCanvas(ctx, doc, evaluated, {
        forExport: true,
        showHidden: false,
      });
      offscreen.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Không thể xuất ảnh PNG từ hình vẽ.'));
      }, 'image/png');
    });
  };

  const handleDownloadPng = async () => {
    try {
      const blob = await renderExportBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        targetQuestionId === 'scratch'
          ? 'geometer-sketchpad.png'
          : `hinh-ve-${targetQuestionId}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Lỗi tải ảnh PNG.');
    }
  };

  const handleSaveAndAttach = async () => {
    if (doc.objects.length === 0) {
      setStatusNotice('Bạn chưa vẽ hình nào trên bảng Geometer’s Sketchpad.');
      return;
    }
    if (!targetQuestionId || targetQuestionId === 'scratch') {
      setStatusNotice('Hãy chọn một câu tự luận để chèn hình vẽ vào bài làm.');
      return;
    }
    setIsExporting(true);
    setStatusNotice(null);
    try {
      const blob = await renderExportBlob();
      const targetMeta = essayTargets.find((t) => t.id === targetQuestionId);
      const qNum = targetMeta ? targetMeta.number : 'tu-luan';
      const fileName = `sketchpad-cau-${qNum}-${Date.now().toString().slice(-4)}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      await onAttachImageFile(targetQuestionId, file);
      onClose();
    } catch (err) {
      setStatusNotice(
        err instanceof Error ? err.message : 'Không thể chèn hình vẽ vào bài làm.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleAiDrawGeometry = useCallback(
    async (questionOverrideId?: string, extraNoteOverride?: string) => {
      if (!allowAiGeometryDraw || !getAuthToken) return;
      const qIdToUse =
        questionOverrideId ||
        (targetQuestionId !== 'scratch' ? targetQuestionId : essayTargets[0]?.id);
      setIsAiDrawing(true);
      setAiError(null);
      setStatusNotice('AI đang đọc đề bài và dựng hình học trên Sketchpad...');
      try {
        const token = await getAuthToken();
        const res = await fetch('/api/ai/draw-geometry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            examId,
            questionId: qIdToUse,
            extraNote: extraNoteOverride !== undefined ? extraNoteOverride : aiExtraNote,
            currentDoc:
              (extraNoteOverride !== undefined ? extraNoteOverride : aiExtraNote).trim() &&
              docRef.current.objects.length > 0
                ? docRef.current
                : undefined,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          doc?: GspDocument;
          summary?: string;
          error?: string;
        };
        if (!res.ok || !data.doc) {
          throw new Error(data.error || 'Không thể vẽ hình theo đề bằng AI.');
        }
        const generatedDoc = data.doc;
        commitDoc(() => generatedDoc);
        setSelectedIds([]);
        setPendingIds([]);
        setTool('select');
        setStatusNotice(
          data.summary
            ? `AI đã dựng hình: ${data.summary} (có thể kéo điểm để chỉnh trước khi chèn vào bài làm)`
            : 'AI đã dựng xong hình vẽ. Bạn có thể chỉnh sửa rồi bấm Lưu & chèn vào bài làm.'
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Không thể vẽ hình theo đề bằng AI.';
        setAiError(msg);
        setStatusNotice(null);
      } finally {
        setIsAiDrawing(false);
      }
    },
    [allowAiGeometryDraw, getAuthToken, targetQuestionId, essayTargets, examId, aiExtraNote, commitDoc]
  );

  const handleUploadHandDrawnImage = useCallback(
    async (file: File) => {
      if (!getAuthToken) return;
      setIsUploadingGeoImage(true);
      setAiError(null);
      setStatusNotice('Đang tối ưu ảnh vẽ tay và dựng thành hình hình học...');
      try {
        const prepared = await prepareGeometryImageForAi(file, {
          enhanceContrast: true,
          maxDimension: 1120,
        });
        const token = await getAuthToken();
        const promptHint =
          targetQuestionId !== 'scratch' ? questionPrompts[targetQuestionId] || '' : '';
        const res = await fetch('/api/ai/recognize-handwritten-geometry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            imageBase64: prepared.base64,
            mimeType: prepared.mimeType,
            sourceType: 'upload',
            questionPrompt: promptHint,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          doc?: GspDocument;
          summary?: string;
          error?: string;
        };
        if (!res.ok || !data.doc) {
          throw new Error(data.error || 'Không thể nhận dạng hình hình học từ ảnh tải lên.');
        }
        const generatedDoc = data.doc;
        commitDoc(() => generatedDoc);
        setSelectedIds([]);
        setPendingIds([]);
        setTool('select');
        setStatusNotice(
          data.summary
            ? `Đã dựng từ ảnh: ${data.summary} (có thể kéo rê điểm/đối tượng để chỉnh sửa)`
            : 'Đã dựng xong hình học từ ảnh vẽ tay. Bạn có thể kéo rê chỉnh sửa trước khi chèn.'
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể dựng hình học từ ảnh vẽ tay vừa tải.';
        setAiError(msg);
        setStatusNotice(null);
      } finally {
        setIsUploadingGeoImage(false);
      }
    },
    [getAuthToken, targetQuestionId, questionPrompts, commitDoc]
  );

  // Cleanup step timers/requests on close & countdown for 429 cooldown
  useEffect(() => {
    if (!isOpen) {
      if (stepDebounceRef.current) {
        window.clearTimeout(stepDebounceRef.current);
        stepDebounceRef.current = null;
      }
      if (stepAbortRef.current) {
        stepAbortRef.current.abort();
        stepAbortRef.current = null;
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (stepCooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((stepCooldownUntilRef.current - Date.now()) / 1000));
      setStepCooldownSeconds(rem);
      if (rem === 0) setAiError(null);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stepCooldownSeconds]);

  const handleStepDraw = useCallback(
    async (rawInstruction?: string, options?: { force?: boolean }) => {
      if (!getAuthToken) return;
      const trimmed = (rawInstruction ?? stepInstruction).trim();
      if (!trimmed) return;

      const sig = `${docRef.current.objects.length}:${trimmed}`;
      if (!options?.force && sig === lastSubmittedStepRef.current) return;

      if (Date.now() < stepCooldownUntilRef.current) {
        const rem = Math.max(1, Math.ceil((stepCooldownUntilRef.current - Date.now()) / 1000));
        setStepCooldownSeconds(rem);
        setAiError(`Hệ thống AI đang tạm giới hạn lượt xử lý. Tự động mở lại sau ${rem} giây...`);
        return;
      }

      if (stepAbortRef.current) {
        stepAbortRef.current.abort();
      }
      const controller = new AbortController();
      stepAbortRef.current = controller;

      setIsStepDrawing(true);
      setAiError(null);
      setStatusNotice(`Đang vẽ tiếp: "${trimmed}"...`);

      try {
        const token = await getAuthToken();
        const res = await fetch('/api/ai/step-draw-geometry', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            instruction: trimmed,
            currentDoc: docRef.current.objects.length > 0 ? docRef.current : undefined,
          }),
          signal: controller.signal,
        });

        const data = (await res.json().catch(() => ({}))) as {
          doc?: GspDocument;
          summary?: string;
          error?: string;
          retryAfterSeconds?: number;
        };

        if (!res.ok || !data.doc) {
          if (res.status === 429) {
            const waitSec =
              typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
                ? Math.min(90, Math.ceil(data.retryAfterSeconds))
                : 25;
            stepCooldownUntilRef.current = Date.now() + waitSec * 1000;
            setStepCooldownSeconds(waitSec);
          }
          throw new Error(data.error || 'Không thể vẽ tiếp yêu cầu vừa nhập.');
        }

        lastSubmittedStepRef.current = sig;
        const nextDoc = data.doc;
        commitDoc(() => nextDoc);
        setSelectedIds([]);
        setPendingIds([]);
        setTool('select');
        setStepHistory((prev) => [...prev.slice(-7), trimmed]);
        setStepInstruction('');
        setStatusNotice(
          data.summary
            ? `Đã vẽ tiếp: ${data.summary} (có thể nhập yêu cầu tiếp theo hoặc bấm Hoàn tác)`
            : 'Đã vẽ tiếp lên hình. Nhập yêu cầu tiếp theo để vẽ thêm.'
        );
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setAiError(err instanceof Error ? err.message : 'Không thể vẽ tiếp hình học.');
        setStatusNotice(null);
      } finally {
        if (stepAbortRef.current === controller) {
          setIsStepDrawing(false);
        }
      }
    },
    [getAuthToken, stepInstruction, commitDoc]
  );

  // Auto-draw step 1.5s after student stops typing a drawing instruction
  useEffect(() => {
    if (!isOpen || !getAuthToken || !autoStepDraw || stepCooldownSeconds > 0) return;
    if (stepDebounceRef.current) {
      window.clearTimeout(stepDebounceRef.current);
      stepDebounceRef.current = null;
    }
    const trimmed = stepInstruction.trim();
    if (trimmed.length < 5 || isStepDrawing || isAiDrawing) return;

    stepDebounceRef.current = window.setTimeout(() => {
      void handleStepDraw(trimmed);
    }, 1500);

    return () => {
      if (stepDebounceRef.current) {
        window.clearTimeout(stepDebounceRef.current);
        stepDebounceRef.current = null;
      }
    };
  }, [
    isOpen,
    getAuthToken,
    autoStepDraw,
    stepCooldownSeconds,
    stepInstruction,
    isStepDrawing,
    isAiDrawing,
    handleStepDraw,
  ]);

  useEffect(() => {
    if (
      isOpen &&
      allowAiGeometryDraw &&
      autoAiDrawNonce > 0 &&
      autoAiDrawNonce !== lastAutoNonceRef.current
    ) {
      lastAutoNonceRef.current = autoAiDrawNonce;
      const qId =
        initialQuestionId && essayTargets.some((t) => t.id === initialQuestionId)
          ? initialQuestionId
          : essayTargets[0]?.id;
      void handleAiDrawGeometry(qId, '');
    }
  }, [
    isOpen,
    allowAiGeometryDraw,
    autoAiDrawNonce,
    initialQuestionId,
    essayTargets,
    handleAiDrawGeometry,
  ]);

  const selectedObj = useMemo(
    () => (selectedIds.length === 1 ? doc.objects.find((o) => o.id === selectedIds[0]) || null : null),
    [doc.objects, selectedIds]
  );

  const measurableParts = useMemo(() => extractGspMeasurableParts(doc), [doc]);
  const [dimDrafts, setDimDrafts] = useState<Record<string, string>>({});
  const [selectedLenDraft, setSelectedLenDraft] = useState<string>('');

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const part of measurableParts) {
      next[part.id] = Number(part.lengthCm.toFixed(2)).toString();
    }
    setDimDrafts(next);
  }, [measurableParts]);

  const selectedMeasuredInfo = useMemo(() => {
    if (!selectedObj) return null;
    if (selectedObj.kind === 'linear' && selectedObj.linearMode === 'segment') {
      const p1 = evaluated.points[selectedObj.p1Id];
      const p2 = evaluated.points[selectedObj.p2Id];
      if (!p1 || !p2) return null;
      return {
        kind: 'segment' as const,
        p1Id: selectedObj.p1Id,
        p2Id: selectedObj.p2Id,
        lengthCm: dist(p1, p2) / PX_PER_CM,
      };
    }
    if (selectedObj.kind === 'lengthMeasure') {
      const p1 = evaluated.points[selectedObj.p1Id];
      const p2 = evaluated.points[selectedObj.p2Id];
      if (!p1 || !p2) return null;
      return {
        kind: 'segment' as const,
        p1Id: selectedObj.p1Id,
        p2Id: selectedObj.p2Id,
        lengthCm: dist(p1, p2) / PX_PER_CM,
      };
    }
    if (selectedObj.kind === 'circle') {
      const cir = evaluated.circles[selectedObj.id];
      if (!cir || !cir.valid) return null;
      return {
        kind: 'circle' as const,
        circleId: selectedObj.id,
        lengthCm: cir.radius / PX_PER_CM,
      };
    }
    return null;
  }, [selectedObj, evaluated.points, evaluated.circles]);

  useEffect(() => {
    if (!selectedMeasuredInfo) {
      setSelectedLenDraft('');
      return;
    }
    setSelectedLenDraft(Number(selectedMeasuredInfo.lengthCm.toFixed(2)).toString());
  }, [selectedMeasuredInfo]);

  const handleApplySelectedLength = (mode: 'single' | 'scaleAll') => {
    if (!selectedMeasuredInfo) return;
    const parsed = Number(selectedLenDraft.trim().replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 45) return;
    if (selectedMeasuredInfo.kind === 'segment') {
      commitDoc((prev) =>
        setGspSegmentLength(
          prev,
          selectedMeasuredInfo.p1Id,
          selectedMeasuredInfo.p2Id,
          parsed,
          mode === 'scaleAll' ? 'scaleAll' : 'adjustSegment'
        )
      );
    } else {
      commitDoc((prev) =>
        setGspCircleRadius(
          prev,
          selectedMeasuredInfo.circleId,
          parsed,
          mode === 'scaleAll' ? 'scaleAll' : 'adjustRadius'
        )
      );
    }
    setStatusNotice(
      mode === 'scaleAll'
        ? `Đã thu phóng hình theo tỉ lệ sao cho kích thước = ${parsed} cm.`
        : `Đã cập nhật độ dài đúng ${parsed} cm.`
    );
  };

  const handleApplyAllDimDrafts = () => {
    const constraints: GspDimensionConstraint[] = [];
    for (const part of measurableParts) {
      const parsed = Number((dimDrafts[part.id] ?? '').trim().replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed < 0.1 || parsed > 45) continue;
      if (Math.abs(parsed - part.lengthCm) < 0.005) continue;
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
    commitDoc((prev) => calibrateGspDimensions(prev, constraints, { mode: 'auto' }));
    setStatusNotice('Đã cập nhật kích thước hình đúng theo các số đo đã nhập.');
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    commitDoc((prev) => {
      const toRemove = collectDependentIds(prev.objects, selectedIds);
      return {
        ...prev,
        objects: prev.objects.filter((o) => !toRemove.has(o.id)),
      };
    });
    setSelectedIds([]);
  };

  const handleUpdateSelected = (patch: Partial<GspObject>) => {
    if (selectedIds.length === 0) return;
    commitDoc((prev) => ({
      ...prev,
      objects: prev.objects.map((o) =>
        selectedIds.includes(o.id) ? ({ ...o, ...patch } as GspObject) : o
      ),
    }));
  };

  const liveMeasurements = useMemo(() => {
    const rows: { id: string; text: string }[] = [];
    for (const obj of doc.objects) {
      if (obj.hidden) continue;
      if (obj.kind === 'lengthMeasure') {
        const p1 = evaluated.points[obj.p1Id];
        const p2 = evaluated.points[obj.p2Id];
        const n1 = doc.objects.find((o): o is GspPoint => o.id === obj.p1Id)?.label || '?';
        const n2 = doc.objects.find((o): o is GspPoint => o.id === obj.p2Id)?.label || '?';
        if (p1 && p2) {
          rows.push({
            id: obj.id,
            text: `${n1}${n2} = ${(dist(p1, p2) / PX_PER_CM).toFixed(2).replace('.', ',')} cm`,
          });
        }
      } else if (obj.kind === 'angleMark') {
        const p1 = evaluated.points[obj.p1Id];
        const v = evaluated.points[obj.vertexId];
        const p3 = evaluated.points[obj.p3Id];
        const n1 = doc.objects.find((o): o is GspPoint => o.id === obj.p1Id)?.label || '?';
        const nv = doc.objects.find((o): o is GspPoint => o.id === obj.vertexId)?.label || '?';
        const n3 = doc.objects.find((o): o is GspPoint => o.id === obj.p3Id)?.label || '?';
        if (p1 && v && p3) {
          const deg = computeAngleDegrees(p1, v, p3);
          if (deg !== null) {
            rows.push({
              id: obj.id,
              text: `∠${n1}${nv}${n3} = ${(Math.round(deg * 10) / 10).toString().replace('.', ',')}°`,
            });
          }
        }
      }
    }
    return rows;
  }, [doc.objects, evaluated.points]);

  const instructionText = useMemo(() => {
    if (snapBadgeText) return `Bắt dính hình học: ${snapBadgeText}`;
    if (statusNotice) return statusNotice;
    switch (tool) {
      case 'select':
        return 'Rê kéo điểm, đoạn/đường thẳng, hình tròn (hoặc ô vuông cạnh phải để đổi bán kính) để di chuyển tiếp xúc hay cắt nhau.';
      case 'point':
        return 'Nhấp chuột lên trang vẽ để đặt điểm (tự động bắt lên đường, đường tròn hoặc giao điểm).';
      case 'segment':
        return pendingIds.length === 0
          ? 'Đoạn thẳng: Nhấp điểm thứ nhất.'
          : 'Đoạn thẳng: Nhấp điểm thứ hai để hoàn thành.';
      case 'ray':
        return pendingIds.length === 0
          ? 'Tia: Nhấp điểm gốc của tia.'
          : 'Tia: Nhấp điểm hướng tia đi qua.';
      case 'line':
        return pendingIds.length === 0
          ? 'Đường thẳng: Nhấp điểm thứ nhất.'
          : 'Đường thẳng: Nhấp điểm thứ hai.';
      case 'circle':
        return pendingIds.length === 0
          ? 'Compa / Đường tròn: Nhấp chọn tâm đường tròn.'
          : 'Compa / Đường tròn: Nhấp điểm nằm trên đường tròn.';
      case 'polygon':
        return pendingIds.length < 3
          ? 'Đa giác: Nhấp chọn lần lượt các đỉnh.'
          : 'Đa giác: Tiếp tục chọn đỉnh hoặc nhấp lại đỉnh đầu tiên để khép kín.';
      case 'text':
        return 'Nhấp vào vị trí bất kỳ trên hình để đặt nhãn tên (x, y, t, a, b, d...) hoặc ghi chú.';
      case 'construct_midpoint':
        return pendingIds.length === 0
          ? 'Dựng Trung điểm: Nhấp chọn 1 đoạn thẳng hoặc lần lượt 2 điểm.'
          : 'Dựng Trung điểm: Nhấp điểm thứ hai.';
      case 'construct_perp':
        return pendingIds.length === 0
          ? 'Dựng Đường vuông góc: Nhấp chọn 1 điểm và 1 đường thẳng/đoạn thẳng.'
          : 'Dựng Đường vuông góc: Nhấp đối tượng còn lại (điểm hoặc đường).';
      case 'construct_parallel':
        return pendingIds.length === 0
          ? 'Dựng Đường song song: Nhấp chọn 1 điểm và 1 đường thẳng/đoạn thẳng.'
          : 'Dựng Đường song song: Nhấp đối tượng còn lại (điểm hoặc đường).';
      case 'construct_perp_bisector':
        return pendingIds.length === 0
          ? 'Dựng Đường trung trực: Nhấp chọn 1 đoạn thẳng hoặc lần lượt 2 điểm.'
          : 'Dựng Đường trung trực: Nhấp điểm thứ hai.';
      case 'construct_angle_bisector':
        return `Dựng Tia phân giác (${pendingIds.length}/3): Nhấp 3 điểm A → đỉnh góc B → C.`;
      case 'construct_intersection':
        return pendingIds.length === 0
          ? 'Tìm Giao điểm: Nhấp đường/tròn thứ nhất.'
          : 'Tìm Giao điểm: Nhấp đường/tròn thứ hai.';
      case 'measure_length':
        return pendingIds.length === 0
          ? 'Đo độ dài: Nhấp 1 đoạn thẳng hoặc lần lượt 2 điểm.'
          : 'Đo độ dài: Nhấp điểm thứ hai.';
      case 'measure_angle':
        return `Đo / Ký hiệu góc (${pendingIds.length}/3): Nhấp 3 điểm A → đỉnh góc B → C.`;
      default:
        return '';
    }
  }, [tool, pendingIds.length, statusNotice]);

  if (!isOpen) return null;

  const activeTarget = essayTargets.find((t) => t.id === targetQuestionId);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-label="Phần mềm vẽ hình Geometer's Sketchpad"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[95vh] flex flex-col overflow-hidden">
        {/* Top GSP Header Bar */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-700 text-white flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                  Geometer’s Sketchpad · Vẽ hình học động
                </h2>
                {activeTarget && (
                  <span className="text-xs font-semibold text-sky-800 bg-sky-100 px-2 py-0.5 rounded-md whitespace-nowrap">
                    Câu {activeTarget.number}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate">{instructionText}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {essayTargets.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span className="hidden sm:inline">Gắn vào:</span>
                <select
                  value={targetQuestionId}
                  onChange={(e) => handleSwitchTargetQuestion(e.target.value)}
                  className="px-2 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
                >
                  {essayTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      Câu {t.number} ({t.typeLabel || 'Tự luận'})
                    </option>
                  ))}
                  <option value="scratch">Bảng nháp chung</option>
                </select>
              </label>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setPresetMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                Mẫu hình
              </button>
              {presetMenuOpen && (
                <div className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-30">
                  {(
                    [
                      ['isosceles_median', 'Tam giác cân ABC (AM ⊥ BC)'],
                      ['angle_bisector', 'Góc xOy và tia phân giác Ot'],
                      ['parallel_transversal', 'Hai đường thẳng // và cát tuyến'],
                      ['circle_tangents', 'Đường tròn (O; R) & 2 tiếp tuyến'],
                      ['blank', 'Trang vẽ trắng mới'],
                    ] as [GspPresetKey, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        commitDoc(() => buildGspPreset(key));
                        setSelectedIds([]);
                        setPendingIds([]);
                        setPresetMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-800 rounded-lg transition-colors cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {getAuthToken && (
              <label
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                  isUploadingGeoImage || isExporting
                    ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-wait'
                    : 'border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer'
                }`}
                title="Tải ảnh chụp hình vẽ tay để tự động dựng lại hình hình học chuẩn trên Sketchpad"
              >
                {isUploadingGeoImage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isUploadingGeoImage ? 'Đang dựng ảnh...' : 'Tải ảnh vẽ tay'}
                </span>
                <input
                  type="file"
                  accept="image/*,.png,.jpg,.jpeg,.webp"
                  disabled={isUploadingGeoImage || isExporting}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleUploadHandDrawnImage(file);
                    }
                    e.target.value = '';
                  }}
                  className="sr-only"
                />
              </label>
            )}

            <button
              type="button"
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              title="Tải hình vẽ dạng ảnh PNG về máy"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Tải PNG</span>
            </button>

            {essayTargets.length > 0 && targetQuestionId !== 'scratch' && (
              <button
                type="button"
                onClick={() => void handleSaveAndAttach()}
                disabled={isExporting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isExporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                {isExporting
                  ? 'Đang chèn...'
                  : `Lưu & chèn vào Câu ${activeTarget?.number ?? ''}`}
              </button>
            )}

            {allowAiGeometryDraw && getAuthToken && (
              <button
                type="button"
                onClick={() => void handleAiDrawGeometry()}
                disabled={isAiDrawing || isExporting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                title="AI tự động đọc nội dung câu hỏi và dựng hình học tương ứng"
              >
                {isAiDrawing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                {isAiDrawing ? 'AI đang vẽ...' : 'AI vẽ theo đề'}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              aria-label="Đóng Geometer's Sketchpad"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Step-by-Step Auto Geometry Bar (Always available for incremental drawing) */}
        {getAuthToken && (
          <div className="px-4 py-2 border-b border-sky-200/80 bg-sky-50/70 space-y-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-semibold text-sky-900 whitespace-nowrap">
                <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                Vẽ theo từng yêu cầu:
              </span>
              <input
                type="text"
                value={stepInstruction}
                onChange={(e) => setStepInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isStepDrawing && stepInstruction.trim()) {
                    if (stepDebounceRef.current) {
                      window.clearTimeout(stepDebounceRef.current);
                      stepDebounceRef.current = null;
                    }
                    void handleStepDraw(stepInstruction, { force: true });
                  }
                }}
                placeholder={
                  doc.objects.length === 0
                    ? 'Nhập yêu cầu vẽ (VD: Vẽ tam giác ABC nhọn, hoặc Đường tròn tâm O)...'
                    : 'Nhập nội dung vẽ tiếp lên hình hiện tại (VD: Kẻ đường cao AH, Lấy M là trung điểm BC)...'
                }
                className="flex-1 min-w-[220px] px-2.5 py-1 text-xs bg-white border border-sky-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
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
                disabled={!stepInstruction.trim() || isStepDrawing || stepCooldownSeconds > 0}
                onClick={() => {
                  if (stepDebounceRef.current) {
                    window.clearTimeout(stepDebounceRef.current);
                    stepDebounceRef.current = null;
                  }
                  void handleStepDraw(stepInstruction, { force: true });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                {isStepDrawing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Wand2 className="w-3 h-3" />
                )}
                {stepCooldownSeconds > 0
                  ? `Chờ ${stepCooldownSeconds}s`
                  : isStepDrawing
                  ? 'Đang vẽ tiếp...'
                  : doc.objects.length > 0
                  ? 'Vẽ tiếp'
                  : 'Vẽ hình'}
              </button>
            </div>

            {stepHistory.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-sky-900/80">
                <span className="font-semibold">Các bước đã vẽ:</span>
                {stepHistory.map((stepText, idx) => (
                  <span
                    key={`${idx}-${stepText}`}
                    className="px-2 py-0.5 rounded bg-white border border-sky-200 text-slate-700"
                  >
                    {idx + 1}. {stepText}
                  </span>
                ))}
              </div>
            )}

            {aiError && !allowAiGeometryDraw && (
              <div className="text-[11px] font-medium text-red-700">{aiError}</div>
            )}
          </div>
        )}

        {/* Teacher-Permitted AI Geometry Prompt & Status Bar */}
        {allowAiGeometryDraw && getAuthToken && (
          <div className="px-4 py-2 border-b border-amber-200/80 bg-amber-50/60 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-amber-900 whitespace-nowrap">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              AI vẽ hình theo đề{activeTarget ? ` (Câu ${activeTarget.number})` : ''}:
            </span>
            {targetQuestionId !== 'scratch' && questionPrompts[targetQuestionId] && (
              <span
                className="text-[11px] text-slate-600 truncate max-w-xs hidden md:inline"
                title={questionPrompts[targetQuestionId]}
              >
                “{questionPrompts[targetQuestionId].replace(/\$+/g, '').slice(0, 75)}…”
              </span>
            )}
            <input
              type="text"
              value={aiExtraNote}
              onChange={(e) => setAiExtraNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isAiDrawing) {
                  void handleAiDrawGeometry();
                }
              }}
              placeholder="Gợi ý thêm cho AI (tuỳ chọn, VD: vẽ thêm đường cao AH...)"
              className="flex-1 min-w-[200px] px-2.5 py-1 text-xs bg-white border border-amber-200 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <button
              type="button"
              disabled={isAiDrawing}
              onClick={() => void handleAiDrawGeometry()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              {isAiDrawing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Wand2 className="w-3 h-3" />
              )}
              {isAiDrawing ? 'Đang dựng hình...' : 'Dựng hình bằng AI'}
            </button>
            {aiError && (
              <span className="w-full text-[11px] font-medium text-red-700">{aiError}</span>
            )}
          </div>
        )}

        {/* Construct & Measure Command Ribbon */}
        <div className="px-4 py-1.5 border-b border-slate-200 bg-white flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] font-semibold text-slate-400 mr-1">Dựng hình:</span>
          <RibbonButton
            active={tool === 'construct_midpoint'}
            onClick={triggerMidpoint}
            label="Trung điểm"
          />
          <RibbonButton
            active={tool === 'construct_perp'}
            onClick={() => triggerPerpOrParallel('perpendicular')}
            label="Vuông góc"
          />
          <RibbonButton
            active={tool === 'construct_parallel'}
            onClick={() => triggerPerpOrParallel('parallel')}
            label="Song song"
          />
          <RibbonButton
            active={tool === 'construct_perp_bisector'}
            onClick={triggerPerpBisector}
            label="Trung trực"
          />
          <RibbonButton
            active={tool === 'construct_angle_bisector'}
            onClick={triggerAngleBisector}
            label="Phân giác"
          />
          <RibbonButton
            active={tool === 'construct_intersection'}
            onClick={triggerIntersection}
            label="Giao điểm"
          />

          <div className="w-px h-4 bg-slate-200 mx-1" />
          <span className="text-[11px] font-semibold text-slate-400 mr-1">Đo &amp; Ký hiệu:</span>
          <RibbonButton
            active={tool === 'measure_length'}
            onClick={triggerMeasureLength}
            icon={<Ruler className="w-3.5 h-3.5" />}
            label="Đo độ dài"
          />
          <RibbonButton
            active={tool === 'measure_angle'}
            onClick={triggerMeasureAngle}
            icon={<Triangle className="w-3.5 h-3.5" />}
            label="Góc / Vuông góc"
          />

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleScaleFigure(0.88)}
              disabled={doc.objects.length === 0}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-[11px] font-medium cursor-pointer"
              title="Thu nhỏ kích thước hình đã vẽ (88%)"
            >
              <Minimize2 className="w-3 h-3" />
              <span className="hidden xl:inline">Thu nhỏ hình</span>
            </button>
            <button
              type="button"
              onClick={() => handleScaleFigure(1.14)}
              disabled={doc.objects.length === 0}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-[11px] font-medium cursor-pointer"
              title="Phóng to kích thước hình đã vẽ (114%)"
            >
              <Maximize2 className="w-3 h-3" />
              <span className="hidden xl:inline">Phóng to hình</span>
            </button>
            <div className="w-px h-4 bg-slate-200 mx-0.5" />
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              title="Hoàn tác (Undo)"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              title="Làm lại (Redo)"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setDoc((prev) => ({ ...prev, showGrid: !prev.showGrid }))
              }
              className={`p-1.5 rounded-md border cursor-pointer ${
                doc.showGrid
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Hiện / Ẩn lưới tọa độ"
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setDoc((prev) => ({ ...prev, snapToGrid: !prev.snapToGrid }))
              }
              className={`p-1.5 rounded-md border cursor-pointer ${
                doc.snapToGrid
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Bắt dính lưới"
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className={`p-1.5 rounded-md border cursor-pointer ${
                showHidden
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              title="Hiện các đối tượng dựng hình đã ẩn"
            >
              {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Main Two-Zone Sketchpad Area */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#F8FAFC] overflow-hidden">
          {/* Classic Left GSP Toolbox + Interactive Canvas */}
          <div className="flex-1 min-w-0 flex overflow-hidden">
            {/* GSP Left Tool Palette */}
            <div className="w-12 sm:w-14 bg-white border-r border-slate-200 py-2 px-1.5 flex flex-col items-center gap-1.5 shrink-0 overflow-y-auto">
              <ToolboxButton
                active={tool === 'select'}
                onClick={() => {
                  setTool('select');
                  setPendingIds([]);
                }}
                title="Chọn & Di chuyển điểm"
                icon={<MousePointer2 className="w-4 h-4" />}
                label="Chọn"
              />
              <ToolboxButton
                active={tool === 'point'}
                onClick={() => {
                  setTool('point');
                  setPendingIds([]);
                }}
                title="Vẽ Điểm (tự bắt giao điểm)"
                icon={<span className="w-2.5 h-2.5 rounded-full bg-current inline-block" />}
                label="Điểm"
              />
              <ToolboxButton
                active={tool === 'circle'}
                onClick={() => {
                  setTool('circle');
                  setPendingIds([]);
                }}
                title="Compa / Đường tròn"
                icon={<Circle className="w-4 h-4" />}
                label="Tròn"
              />
              <ToolboxButton
                active={tool === 'segment'}
                onClick={() => {
                  setTool('segment');
                  setPendingIds([]);
                }}
                title="Đoạn thẳng"
                icon={<Minus className="w-4 h-4 -rotate-45" />}
                label="Đoạn"
              />
              <ToolboxButton
                active={tool === 'ray'}
                onClick={() => {
                  setTool('ray');
                  setPendingIds([]);
                }}
                title="Tia"
                icon={<MoveRight className="w-4 h-4 -rotate-45" />}
                label="Tia"
              />
              <ToolboxButton
                active={tool === 'line'}
                onClick={() => {
                  setTool('line');
                  setPendingIds([]);
                }}
                title="Đường thẳng"
                icon={<Slash className="w-4 h-4" />}
                label="Đường"
              />
              <ToolboxButton
                active={tool === 'polygon'}
                onClick={() => {
                  setTool('polygon');
                  setPendingIds([]);
                }}
                title="Đa giác / Tam giác"
                icon={<Pentagon className="w-4 h-4" />}
                label="Hình"
              />
              <ToolboxButton
                active={tool === 'text'}
                onClick={() => {
                  setTool('text');
                  setPendingIds([]);
                }}
                title="Nhãn chữ / Ký hiệu"
                icon={<Type className="w-4 h-4" />}
                label="Chữ"
              />

              <div className="mt-auto pt-2 border-t border-slate-100 w-full flex flex-col items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (doc.objects.length === 0) return;
                    commitDoc(() => createEmptyGspDocument());
                    setSelectedIds([]);
                    setPendingIds([]);
                  }}
                  className="w-full py-1.5 rounded-lg text-red-600 hover:bg-red-50 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
                  title="Xóa toàn bộ bảng vẽ"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa hết</span>
                </button>
              </div>
            </div>

            {/* Responsive Geometry Canvas Stage */}
            <div className="flex-1 p-2 sm:p-4 flex items-center justify-center overflow-auto">
              <div className="relative bg-white border border-slate-300 rounded-xl shadow-sm overflow-hidden max-w-full">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onWheel={handleCanvasWheel}
                  style={{
                    width: '100%',
                    maxWidth: `${GSP_CANVAS_WIDTH}px`,
                    aspectRatio: `${GSP_CANVAS_WIDTH} / ${GSP_CANVAS_HEIGHT}`,
                  }}
                  className={`block touch-none ${
                    isPanningCanvas
                      ? 'cursor-grabbing'
                      : tool === 'select'
                      ? 'cursor-default'
                      : 'cursor-crosshair'
                  }`}
                />

                {/* Floating Viewport Zoom Controls */}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
                  <button
                    type="button"
                    onClick={() => zoomViewportAt(viewZoom - 0.2)}
                    disabled={viewZoom <= 0.5}
                    title="Thu nhỏ khung nhìn (-20%)"
                    className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewZoom(1);
                      setViewPan({ x: 0, y: 0 });
                    }}
                    title="Đặt lại khung nhìn 100%"
                    className="px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-slate-700 hover:bg-slate-100 rounded cursor-pointer min-w-[42px] text-center"
                  >
                    {Math.round(viewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => zoomViewportAt(viewZoom + 0.2)}
                    disabled={viewZoom >= 2.6}
                    title="Phóng to khung nhìn (+20%)"
                    className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  {(Math.abs(viewZoom - 1) > 0.01 ||
                    Math.abs(viewPan.x) > 1 ||
                    Math.abs(viewPan.y) > 1) && (
                    <button
                      type="button"
                      onClick={() => {
                        setViewZoom(1);
                        setViewPan({ x: 0, y: 0 });
                      }}
                      title="Đưa hình về giữa (100%)"
                      className="p-1 rounded text-sky-700 hover:bg-sky-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Inspector & Live Measurements Deck */}
          <aside className="w-full lg:w-64 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 p-3.5 space-y-4 overflow-y-auto shrink-0">
            {/* Active Style Defaults */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-900">Màu sắc &amp; Nét vẽ</div>
              <div className="flex items-center gap-1.5">
                {COLORS.map((c) => {
                  const isCur = (selectedObj && 'color' in selectedObj ? selectedObj.color : activeColor) === c.hex;
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.name}
                      onClick={() => {
                        setActiveColor(c.hex);
                        if (selectedIds.length > 0) {
                          handleUpdateSelected({ color: c.hex } as Partial<GspObject>);
                        }
                      }}
                      className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                        isCur ? 'border-sky-600 scale-110' : 'border-slate-200'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveStrokeStyle('solid');
                    if (selectedIds.length > 0) {
                      handleUpdateSelected({ strokeStyle: 'solid' } as Partial<GspObject>);
                    }
                  }}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                    (selectedObj && 'strokeStyle' in selectedObj
                      ? selectedObj.strokeStyle
                      : activeStrokeStyle) === 'solid'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Nét liền
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveStrokeStyle('dashed');
                    if (selectedIds.length > 0) {
                      handleUpdateSelected({ strokeStyle: 'dashed' } as Partial<GspObject>);
                    }
                  }}
                  className={`px-2 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                    (selectedObj && 'strokeStyle' in selectedObj
                      ? selectedObj.strokeStyle
                      : activeStrokeStyle) === 'dashed'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Nét đứt
                </button>
              </div>
            </div>

            {/* Selected Object Inspector */}
            {selectedObj && (
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">Đối tượng đang chọn</span>
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:text-red-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Xóa
                  </button>
                </div>

                {(selectedObj.kind === 'point' ||
                  selectedObj.kind === 'linear' ||
                  selectedObj.kind === 'textLabel') && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-500">Tên / Nhãn hiển thị</span>
                    <input
                      type="text"
                      maxLength={24}
                      value={
                        selectedObj.kind === 'textLabel'
                          ? selectedObj.text
                          : selectedObj.label || ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (selectedObj.kind === 'textLabel') {
                          handleUpdateSelected({ text: val } as Partial<GspTextLabel>);
                        } else {
                          handleUpdateSelected({ label: val } as Partial<GspPoint>);
                        }
                      }}
                      placeholder="VD: A, M, x, d..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                  </label>
                )}

                {selectedObj.kind === 'linear' && selectedObj.linearMode === 'segment' && (
                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-500">Ký hiệu đoạn bằng nhau</span>
                    <div className="grid grid-cols-4 gap-1">
                      {([0, 1, 2, 3] as const).map((cnt) => {
                        const existingMark = doc.objects.find(
                          (o) =>
                            o.kind === 'segmentMark' &&
                            ((o.p1Id === selectedObj.p1Id && o.p2Id === selectedObj.p2Id) ||
                              (o.p1Id === selectedObj.p2Id && o.p2Id === selectedObj.p1Id))
                        );
                        const isActive =
                          cnt === 0
                            ? !existingMark
                            : existingMark?.kind === 'segmentMark' &&
                              existingMark.tickCount === cnt;
                        return (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => {
                              commitDoc((prev) => {
                                const without = prev.objects.filter(
                                  (o) =>
                                    !(
                                      o.kind === 'segmentMark' &&
                                      ((o.p1Id === selectedObj.p1Id &&
                                        o.p2Id === selectedObj.p2Id) ||
                                        (o.p1Id === selectedObj.p2Id &&
                                          o.p2Id === selectedObj.p1Id))
                                    )
                                );
                                if (cnt === 0) return { ...prev, objects: without };
                                return {
                                  ...prev,
                                  objects: [
                                    ...without,
                                    {
                                      id: uid('smark'),
                                      kind: 'segmentMark',
                                      p1Id: selectedObj.p1Id,
                                      p2Id: selectedObj.p2Id,
                                      tickCount: cnt,
                                      color: selectedObj.color,
                                    },
                                  ],
                                };
                              });
                            }}
                            className={`px-1.5 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                              isActive
                                ? 'border-sky-600 bg-sky-50 text-sky-800'
                                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {cnt === 0 ? 'Không' : `${cnt} gạch`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedObj.kind === 'linear' &&
                  (selectedObj.linearMode === 'ray' ||
                    selectedObj.linearMode === 'angleBisector') && (() => {
                    const evalRay = evaluated.linears[selectedObj.id];
                    const curPx =
                      selectedObj.lengthPx ?? evalRay?.drawnLengthPx ?? 200;
                    const curCm = Math.max(
                      0.5,
                      Math.min(20, Math.round((curPx / PX_PER_CM) * 10) / 10)
                    );
                    return (
                      <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50/70 p-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-slate-700">
                            Độ dài nét vẽ tia
                          </span>
                          <span className="text-[11px] font-mono-tabular font-semibold text-sky-800">
                            {curCm.toFixed(1).replace('.', ',')} cm
                          </span>
                        </div>
                        <input
                          type="range"
                          min="1"
                          max="18"
                          step="0.1"
                          value={curCm}
                          onChange={(e) => {
                            const cm = Number(e.target.value);
                            if (Number.isFinite(cm)) {
                              handleUpdateSelected({
                                lengthPx: Math.round(cm * PX_PER_CM),
                              } as Partial<GspLinear>);
                            }
                          }}
                          className="w-full accent-sky-700 cursor-pointer"
                        />
                        {typeof selectedObj.lengthPx === 'number' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateSelected({
                                lengthPx: undefined,
                              } as Partial<GspLinear>)
                            }
                            className="w-full px-2 py-1 text-[10px] font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            Khớp lại độ dài mặc định theo hình
                          </button>
                        )}
                      </div>
                    );
                  })()}

                {selectedMeasuredInfo && (
                  <div className="space-y-1.5 rounded-md border border-sky-200 bg-sky-50/60 p-2">
                    <span className="text-[11px] font-semibold text-sky-950 block">
                      {selectedMeasuredInfo.kind === 'circle'
                        ? 'Bán kính chính xác (cm)'
                        : 'Độ dài đoạn thẳng (cm)'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.1"
                        min="0.2"
                        max="45"
                        value={selectedLenDraft}
                        onChange={(e) => setSelectedLenDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleApplySelectedLength('single');
                        }}
                        className="flex-1 min-w-0 px-2 py-1 text-xs font-mono-tabular font-semibold bg-white border border-sky-200 rounded focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                      <span className="text-[11px] font-medium text-slate-600">cm</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => handleApplySelectedLength('single')}
                        className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-semibold cursor-pointer"
                        title="Điều chỉnh đúng đoạn/bán kính đang chọn"
                      >
                        Đặt đúng số đo
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplySelectedLength('scaleAll')}
                        className="px-2 py-1 rounded border border-sky-300 bg-white hover:bg-sky-50 text-sky-900 text-[11px] font-semibold cursor-pointer"
                        title="Giữ nguyên tỉ lệ cả hình và thu phóng theo số đo này"
                      >
                        Tỉ lệ cả hình
                      </button>
                    </div>
                  </div>
                )}

                {selectedObj.kind === 'angleMark' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSelected({
                          isRightAngle: !selectedObj.isRightAngle,
                          showDegrees: selectedObj.isRightAngle,
                        } as Partial<GspAngleMark>)
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 text-left cursor-pointer"
                    >
                      {selectedObj.isRightAngle
                        ? 'Đổi sang cung góc & số đo (°)'
                        : 'Đổi sang ký hiệu góc vuông (┐)'}
                    </button>

                    {!selectedObj.isRightAngle && (
                      <>
                        <div className="space-y-1">
                          <span className="text-[11px] text-slate-500">Số cung ký hiệu góc</span>
                          <div className="grid grid-cols-3 gap-1">
                            {([1, 2, 3] as const).map((arc) => (
                              <button
                                key={arc}
                                type="button"
                                onClick={() =>
                                  handleUpdateSelected({
                                    arcCount: arc,
                                  } as Partial<GspAngleMark>)
                                }
                                className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                                  (selectedObj.arcCount ?? 1) === arc
                                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {arc} cung
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[11px] text-slate-500">Gạch đánh dấu bằng nhau</span>
                          <div className="grid grid-cols-3 gap-1">
                            {([0, 1, 2] as const).map((tk) => (
                              <button
                                key={tk}
                                type="button"
                                onClick={() =>
                                  handleUpdateSelected({
                                    tickCount: tk,
                                  } as Partial<GspAngleMark>)
                                }
                                className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                                  (selectedObj.tickCount ?? 0) === tk
                                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                                    : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {tk === 0 ? 'Không' : `${tk} gạch`}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="block space-y-1">
                          <span className="text-[11px] text-slate-500">Nhãn góc (tuỳ chọn)</span>
                          <input
                            type="text"
                            maxLength={8}
                            value={selectedObj.label || ''}
                            onChange={(e) =>
                              handleUpdateSelected({
                                label: e.target.value,
                              } as Partial<GspAngleMark>)
                            }
                            placeholder="VD: 1, 2, α..."
                            className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
                          />
                        </label>
                      </>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() =>
                    handleUpdateSelected({ hidden: !selectedObj.hidden } as Partial<GspObject>)
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  {selectedObj.hidden ? (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      Hiện lại đối tượng
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      Ẩn nét phụ trợ
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Live Measurements & Dimension Calibration */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              {measurableParts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Kích thước cạnh &amp; bán kính
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyAllDimDrafts}
                      className="px-2 py-0.5 rounded bg-sky-700 hover:bg-sky-800 text-white text-[10px] font-semibold cursor-pointer"
                    >
                      Cập nhật
                    </button>
                  </div>
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
                    {measurableParts.map((part) => (
                      <div
                        key={part.id}
                        className="flex items-center justify-between gap-1.5 px-2 py-1 rounded border border-slate-200 bg-slate-50 text-[11px]"
                      >
                        <span className="font-semibold text-slate-700 truncate">{part.label}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            step="0.1"
                            min="0.2"
                            max="45"
                            value={dimDrafts[part.id] ?? ''}
                            onChange={(e) =>
                              setDimDrafts((prev) => ({ ...prev, [part.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleApplyAllDimDrafts();
                            }}
                            aria-label={`Độ dài ${part.label} (cm)`}
                            className="w-12 px-1 py-0.5 text-right font-mono-tabular text-[11px] font-semibold bg-white border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-sky-600"
                          />
                          <span className="text-[10px] text-slate-500">cm</span>
                          {part.kind === 'segment' && part.p1Id && part.p2Id && (
                            <button
                              type="button"
                              onClick={() =>
                                commitDoc((prev) =>
                                  toggleGspLengthMeasure(prev, part.p1Id!, part.p2Id!)
                                )
                              }
                              title={
                                part.hasLengthMeasure
                                  ? 'Ẩn nhãn số đo trên hình'
                                  : 'Hiện nhãn số đo lên hình'
                              }
                              className={`p-0.5 rounded cursor-pointer ${
                                part.hasLengthMeasure
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'text-slate-400 hover:text-slate-700'
                              }`}
                            >
                              <Ruler className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">Số đo trực tiếp</span>
                <span className="text-[11px] font-mono text-slate-400">
                  {liveMeasurements.length} mục
                </span>
              </div>
              {liveMeasurements.length === 0 ? (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Dùng công cụ <b>Đo độ dài</b> hoặc <b>Góc / Vuông góc</b> để xem số đo thay đổi khi kéo hình.
                </p>
              ) : (
                <ul className="space-y-1">
                  {liveMeasurements.map((m) => (
                    <li
                      key={m.id}
                      className="px-2.5 py-1.5 rounded-md bg-slate-50 border border-slate-200 text-xs font-mono font-semibold text-slate-800"
                    >
                      {m.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Quick Hint */}
            <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 space-y-1 leading-relaxed">
              <div className="font-semibold text-slate-700">Mẹo sử dụng nhanh:</div>
              <p>
                • Chọn <b>Mẫu hình</b> ở góc trên để mở nhanh hình tam giác cân, phân giác, song song hoặc tiếp tuyến rồi kéo chỉnh đỉnh.
              </p>
              <p>
                • Xong hình, bấm <b>Lưu &amp; chèn vào Câu</b> để gắn thẳng ảnh vào bài làm tự luận.
              </p>
            </div>
          </aside>
        </div>

        {/* Inline Text Label Input Modal */}
        {textModalPos && (
          <div className="fixed inset-0 z-50 bg-slate-900/30 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-xs p-4 space-y-3">
              <div className="text-sm font-bold text-slate-900">Thêm nhãn chữ / ghi chú</div>
              <input
                type="text"
                autoFocus
                value={textModalValue}
                onChange={(e) => setTextModalValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && textModalValue.trim()) {
                    const text = textModalValue.trim();
                    commitDoc((prev) => ({
                      ...prev,
                      objects: [
                        ...prev.objects,
                        {
                          id: uid('txt'),
                          kind: 'textLabel',
                          x: textModalPos.x,
                          y: textModalPos.y,
                          text,
                          color: activeColor,
                        },
                      ],
                    }));
                    setTextModalPos(null);
                  }
                }}
                placeholder="VD: x, y, t, a, AB = AC..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTextModalPos(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const text = textModalValue.trim();
                    if (!text) return;
                    commitDoc((prev) => ({
                      ...prev,
                      objects: [
                        ...prev.objects,
                        {
                          id: uid('txt'),
                          kind: 'textLabel',
                          x: textModalPos.x,
                          y: textModalPos.y,
                          text,
                          color: activeColor,
                        },
                      ],
                    }));
                    setTextModalPos(null);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg cursor-pointer"
                >
                  Đặt nhãn
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface ToolboxButtonProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  title: string;
}

const ToolboxButton: React.FC<ToolboxButtonProps> = ({
  active,
  onClick,
  icon,
  label,
  title,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`w-full py-1.5 rounded-lg border transition-colors flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
      active
        ? 'border-sky-600 bg-sky-50 text-sky-800 font-semibold'
        : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`}
  >
    <span className="h-4 flex items-center justify-center">{icon}</span>
    <span className="text-[10px] leading-tight">{label}</span>
  </button>
);

interface RibbonButtonProps {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: React.ReactNode;
}

const RibbonButton: React.FC<RibbonButtonProps> = ({ active, onClick, label, icon }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
      active
        ? 'border-sky-600 bg-sky-50 text-sky-800'
        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
