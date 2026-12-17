export interface Pt {
  x: number;
  y: number;
}

export type GspStrokeStyle = 'solid' | 'dashed';

export type GspPoint =
  | {
      id: string;
      kind: 'point';
      pointMode: 'free';
      label: string;
      x: number;
      y: number;
      color: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'point';
      pointMode: 'midpoint';
      label: string;
      p1Id: string;
      p2Id: string;
      color: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'point';
      pointMode: 'onLinear';
      label: string;
      linearId: string;
      param: number; // for segment: [0,1]; for ray: >=0 (px); for line: signed distance (px)
      color: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'point';
      pointMode: 'onCircle';
      label: string;
      circleId: string;
      angle: number; // radians
      color: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'point';
      pointMode: 'intersection';
      label: string;
      objAId: string;
      objBId: string;
      rootIndex: 0 | 1;
      color: string;
      hidden?: boolean;
    };

export type GspLinear =
  | {
      id: string;
      kind: 'linear';
      linearMode: 'segment' | 'ray' | 'line';
      p1Id: string;
      p2Id: string;
      lengthPx?: number;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      label?: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'linear';
      linearMode: 'perpendicular' | 'parallel';
      pointId: string;
      refLinearId: string;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      label?: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'linear';
      linearMode: 'perpendicularBisector';
      p1Id: string;
      p2Id: string;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      label?: string;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'linear';
      linearMode: 'angleBisector';
      p1Id: string;
      vertexId: string;
      p3Id: string;
      lengthPx?: number;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      label?: string;
      hidden?: boolean;
    };

export type GspCircle =
  | {
      id: string;
      kind: 'circle';
      circleMode: 'centerEdge';
      centerId: string;
      edgeId: string;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'circle';
      circleMode: 'compass';
      centerId: string;
      rP1Id: string;
      rP2Id: string;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      hidden?: boolean;
    }
  | {
      id: string;
      kind: 'circle';
      circleMode: 'fixedRadius';
      centerId: string;
      radiusPx: number;
      color: string;
      strokeStyle: GspStrokeStyle;
      strokeWidth: number;
      hidden?: boolean;
    };

export interface GspPolygon {
  id: string;
  kind: 'polygon';
  pointIds: string[];
  fillColor: string;
  strokeColor?: string;
  hidden?: boolean;
}

export interface GspAngleMark {
  id: string;
  kind: 'angleMark';
  p1Id: string;
  vertexId: string;
  p3Id: string;
  isRightAngle: boolean;
  showDegrees: boolean;
  arcCount?: 1 | 2 | 3;
  tickCount?: 0 | 1 | 2;
  label?: string;
  color: string;
  hidden?: boolean;
}

export interface GspSegmentMark {
  id: string;
  kind: 'segmentMark';
  p1Id: string;
  p2Id: string;
  tickCount: 1 | 2 | 3;
  color: string;
  hidden?: boolean;
}

export interface GspLengthMeasure {
  id: string;
  kind: 'lengthMeasure';
  p1Id: string;
  p2Id: string;
  color: string;
  showOnCanvas: boolean;
  hidden?: boolean;
}

export interface GspTextLabel {
  id: string;
  kind: 'textLabel';
  x: number;
  y: number;
  text: string;
  color: string;
  hidden?: boolean;
}

export type GspObject =
  | GspPoint
  | GspLinear
  | GspCircle
  | GspPolygon
  | GspAngleMark
  | GspSegmentMark
  | GspLengthMeasure
  | GspTextLabel;

export interface GspDocument {
  version: 1;
  width: number;
  height: number;
  showGrid: boolean;
  snapToGrid: boolean;
  objects: GspObject[];
}

export interface EvaluatedLinear {
  valid: boolean;
  drawKind: 'segment' | 'ray' | 'line';
  origin: Pt;
  dir: Pt; // unit vector
  p1?: Pt;
  p2?: Pt;
  lengthPx?: number;
  drawnLengthPx?: number;
  drawnEnd?: Pt;
}

export interface EvaluatedCircle {
  valid: boolean;
  center: Pt;
  radius: number;
}

export interface EvaluatedSketch {
  points: Record<string, Pt | null>;
  linears: Record<string, EvaluatedLinear>;
  circles: Record<string, EvaluatedCircle>;
}

export const GSP_CANVAS_WIDTH = 860;
export const GSP_CANVAS_HEIGHT = 520;
export const PX_PER_CM = 40;
export const GRID_STEP = 20;

const EPS = 1e-6;

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function normalize(v: Pt): Pt | null {
  const len = Math.hypot(v.x, v.y);
  if (len < EPS) return null;
  return { x: v.x / len, y: v.y / len };
}

export function createEmptyGspDocument(): GspDocument {
  return {
    version: 1,
    width: GSP_CANVAS_WIDTH,
    height: GSP_CANVAS_HEIGHT,
    showGrid: true,
    snapToGrid: false,
    objects: [],
  };
}

export function scaleGspDocument(doc: GspDocument, factor: number): GspDocument {
  if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-4) {
    return doc;
  }
  const evaluated = evaluateSketch(doc);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const obj of doc.objects) {
    if (obj.kind === 'point') {
      const p = evaluated.points[obj.id];
      if (p) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    } else if (obj.kind === 'circle') {
      const c = evaluated.circles[obj.id];
      if (c && c.valid) {
        minX = Math.min(minX, c.center.x - c.radius);
        minY = Math.min(minY, c.center.y - c.radius);
        maxX = Math.max(maxX, c.center.x + c.radius);
        maxY = Math.max(maxY, c.center.y + c.radius);
      }
    } else if (obj.kind === 'linear') {
      const lin = evaluated.linears[obj.id];
      if (lin && lin.valid && lin.drawKind === 'ray' && lin.drawnEnd) {
        minX = Math.min(minX, lin.origin.x, lin.drawnEnd.x);
        minY = Math.min(minY, lin.origin.y, lin.drawnEnd.y);
        maxX = Math.max(maxX, lin.origin.x, lin.drawnEnd.x);
        maxY = Math.max(maxY, lin.origin.y, lin.drawnEnd.y);
      }
    } else if (obj.kind === 'textLabel') {
      minX = Math.min(minX, obj.x);
      minY = Math.min(minY, obj.y);
      maxX = Math.max(maxX, obj.x);
      maxY = Math.max(maxY, obj.y);
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return doc;
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const currentSpan = Math.max(maxX - minX, maxY - minY, 1);
  if (factor < 1 && currentSpan * factor < 20) return doc;
  if (factor > 1 && currentSpan * factor > GSP_CANVAS_WIDTH * 6) return doc;

  const linearById = new Map<string, GspLinear>();
  for (const obj of doc.objects) {
    if (obj.kind === 'linear') linearById.set(obj.id, obj);
  }

  const round1 = (v: number) => Math.round(v * 10) / 10;

  return {
    ...doc,
    objects: doc.objects.map((obj) => {
      if (obj.kind === 'point') {
        if (obj.pointMode === 'free') {
          return {
            ...obj,
            x: round1(cx + (obj.x - cx) * factor),
            y: round1(cy + (obj.y - cy) * factor),
          };
        }
        if (obj.pointMode === 'onLinear') {
          const lin = linearById.get(obj.linearId);
          if (lin && lin.linearMode !== 'segment') {
            return {
              ...obj,
              param: obj.param * factor,
            };
          }
        }
        return obj;
      }
      if (
        obj.kind === 'linear' &&
        (obj.linearMode === 'ray' || obj.linearMode === 'angleBisector') &&
        typeof obj.lengthPx === 'number' &&
        Number.isFinite(obj.lengthPx)
      ) {
        return {
          ...obj,
          lengthPx: Math.max(20, round1(obj.lengthPx * factor)),
        };
      }
      if (obj.kind === 'circle' && obj.circleMode === 'fixedRadius') {
        return {
          ...obj,
          radiusPx: Math.max(6, round1(obj.radiusPx * factor)),
        };
      }
      if (obj.kind === 'textLabel') {
        return {
          ...obj,
          x: round1(cx + (obj.x - cx) * factor),
          y: round1(cy + (obj.y - cy) * factor),
        };
      }
      return obj;
    }),
  };
}

export type GspDimensionConstraint =
  | {
      kind: 'segment';
      p1Id: string;
      p2Id: string;
      targetCm: number;
      showOnCanvas?: boolean;
    }
  | {
      kind: 'circle';
      circleId: string;
      targetCm: number;
    };

export interface GspMeasurablePart {
  id: string;
  kind: 'segment' | 'circle';
  label: string;
  lengthCm: number;
  lengthPx: number;
  p1Id?: string;
  p2Id?: string;
  circleId?: string;
  hasLengthMeasure?: boolean;
  canAdjustSingle: boolean;
}

export function fitGspDocumentWithinCanvas(doc: GspDocument, margin = 36): GspDocument {
  const evaluated = evaluateSketch(doc);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const obj of doc.objects) {
    if (obj.hidden) continue;
    if (obj.kind === 'point') {
      const p = evaluated.points[obj.id];
      if (p) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
    } else if (obj.kind === 'circle') {
      const c = evaluated.circles[obj.id];
      if (c && c.valid) {
        minX = Math.min(minX, c.center.x - c.radius);
        minY = Math.min(minY, c.center.y - c.radius);
        maxX = Math.max(maxX, c.center.x + c.radius);
        maxY = Math.max(maxY, c.center.y + c.radius);
      }
    } else if (obj.kind === 'linear') {
      const lin = evaluated.linears[obj.id];
      if (lin && lin.valid && lin.drawKind === 'ray' && lin.drawnEnd) {
        minX = Math.min(minX, lin.origin.x, lin.drawnEnd.x);
        minY = Math.min(minY, lin.origin.y, lin.drawnEnd.y);
        maxX = Math.max(maxX, lin.origin.x, lin.drawnEnd.x);
        maxY = Math.max(maxY, lin.origin.y, lin.drawnEnd.y);
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return doc;

  const spanW = maxX - minX;
  const spanH = maxY - minY;
  const availW = GSP_CANVAS_WIDTH - margin * 2;
  const availH = GSP_CANVAS_HEIGHT - margin * 2;

  let dx = 0;
  let dy = 0;

  if (spanW <= availW) {
    if (minX < margin) dx = margin - minX;
    else if (maxX > GSP_CANVAS_WIDTH - margin) dx = GSP_CANVAS_WIDTH - margin - maxX;
  } else {
    dx = GSP_CANVAS_WIDTH / 2 - (minX + maxX) / 2;
  }

  if (spanH <= availH) {
    if (minY < margin) dy = margin - minY;
    else if (maxY > GSP_CANVAS_HEIGHT - margin) dy = GSP_CANVAS_HEIGHT - margin - maxY;
  } else {
    dy = GSP_CANVAS_HEIGHT / 2 - (minY + maxY) / 2;
  }

  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return doc;
  const round1 = (v: number) => Math.round(v * 10) / 10;

  return {
    ...doc,
    objects: doc.objects.map((obj) => {
      if (obj.kind === 'point' && obj.pointMode === 'free') {
        return { ...obj, x: round1(obj.x + dx), y: round1(obj.y + dy) };
      }
      if (obj.kind === 'textLabel') {
        return { ...obj, x: round1(obj.x + dx), y: round1(obj.y + dy) };
      }
      return obj;
    }),
  };
}

export function extractGspMeasurableParts(doc: GspDocument): GspMeasurablePart[] {
  const evaluated = evaluateSketch(doc);
  const pointById = new Map<string, GspPoint>();
  for (const obj of doc.objects) {
    if (obj.kind === 'point') pointById.set(obj.id, obj);
  }

  const parts: GspMeasurablePart[] = [];
  const seenSegPairs = new Set<string>();

  for (const obj of doc.objects) {
    if (obj.hidden) continue;
    if (obj.kind === 'linear' && obj.linearMode === 'segment') {
      const p1 = evaluated.points[obj.p1Id];
      const p2 = evaluated.points[obj.p2Id];
      if (!p1 || !p2) continue;
      const pairKey = [obj.p1Id, obj.p2Id].sort().join('|');
      if (seenSegPairs.has(pairKey)) continue;
      seenSegPairs.add(pairKey);

      const pt1 = pointById.get(obj.p1Id);
      const pt2 = pointById.get(obj.p2Id);
      const n1 = pt1?.label?.trim() || '';
      const n2 = pt2?.label?.trim() || '';
      const label =
        n1 && n2 ? `${n1}${n2}` : obj.label?.trim() || `${n1 || '?'}${n2 || '?'}`;
      const lengthPx = dist(p1, p2);
      const hasLengthMeasure = doc.objects.some(
        (m) =>
          m.kind === 'lengthMeasure' &&
          m.showOnCanvas &&
          ((m.p1Id === obj.p1Id && m.p2Id === obj.p2Id) ||
            (m.p1Id === obj.p2Id && m.p2Id === obj.p1Id))
      );
      const canAdjustSingle =
        pt1?.pointMode === 'free' ||
        pt2?.pointMode === 'free' ||
        pt1?.pointMode === 'onLinear' ||
        pt2?.pointMode === 'onLinear';

      parts.push({
        id: obj.id,
        kind: 'segment',
        label,
        lengthPx,
        lengthCm: lengthPx / PX_PER_CM,
        p1Id: obj.p1Id,
        p2Id: obj.p2Id,
        hasLengthMeasure,
        canAdjustSingle,
      });
    } else if (obj.kind === 'circle') {
      const cir = evaluated.circles[obj.id];
      if (!cir || !cir.valid) continue;
      const centerPt = pointById.get(obj.centerId);
      const cLabel = centerPt?.label?.trim() || 'O';
      let canAdjustSingle = obj.circleMode === 'fixedRadius';
      if (obj.circleMode === 'centerEdge') {
        const edgePt = pointById.get(obj.edgeId);
        canAdjustSingle =
          edgePt?.pointMode === 'free' || centerPt?.pointMode === 'free';
      } else if (obj.circleMode === 'compass') {
        const rp1 = pointById.get(obj.rP1Id);
        const rp2 = pointById.get(obj.rP2Id);
        canAdjustSingle = rp1?.pointMode === 'free' || rp2?.pointMode === 'free';
      }
      parts.push({
        id: obj.id,
        kind: 'circle',
        label: `R(${cLabel})`,
        lengthPx: cir.radius,
        lengthCm: cir.radius / PX_PER_CM,
        circleId: obj.id,
        canAdjustSingle,
      });
    }
  }

  return parts;
}

export function toggleGspLengthMeasure(
  doc: GspDocument,
  p1Id: string,
  p2Id: string,
  forceShow?: boolean
): GspDocument {
  const existing = doc.objects.find(
    (o): o is GspLengthMeasure =>
      o.kind === 'lengthMeasure' &&
      ((o.p1Id === p1Id && o.p2Id === p2Id) || (o.p1Id === p2Id && o.p2Id === p1Id))
  );

  if (existing) {
    const nextShow = typeof forceShow === 'boolean' ? forceShow : !existing.showOnCanvas;
    if (nextShow === existing.showOnCanvas) return doc;
    return {
      ...doc,
      objects: doc.objects.map((o) =>
        o.id === existing.id ? { ...o, showOnCanvas: nextShow } : o
      ),
    };
  }

  if (forceShow === false) return doc;
  const newId = `len-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    ...doc,
    objects: [
      ...doc.objects,
      {
        id: newId,
        kind: 'lengthMeasure',
        p1Id,
        p2Id,
        color: '#0F172A',
        showOnCanvas: true,
      },
    ],
  };
}

export function calibrateGspDimensions(
  doc: GspDocument,
  constraints: GspDimensionConstraint[],
  options?: { mode?: 'auto' | 'scaleAll' | 'adjustSegments'; addLengthMeasures?: boolean }
): GspDocument {
  const validConstraints = constraints.filter(
    (c) => Number.isFinite(c.targetCm) && c.targetCm >= 0.1 && c.targetCm <= 45
  );
  if (validConstraints.length === 0) return doc;

  const mode = options?.mode ?? 'auto';
  let working: GspDocument = {
    ...doc,
    objects: doc.objects.map((o) => ({ ...o })),
  };

  // 1. Optional proportional pre-scale so overall figure matches the target scale cleanly
  if (mode === 'auto' || mode === 'scaleAll') {
    const evaluated0 = evaluateSketch(working);
    const ratios: number[] = [];
    for (const c of validConstraints) {
      const targetPx = c.targetCm * PX_PER_CM;
      if (c.kind === 'segment') {
        const p1 = evaluated0.points[c.p1Id];
        const p2 = evaluated0.points[c.p2Id];
        if (p1 && p2) {
          const d = dist(p1, p2);
          if (d > 1) ratios.push(targetPx / d);
        }
      } else if (c.kind === 'circle') {
        const cir = evaluated0.circles[c.circleId];
        if (cir && cir.valid && cir.radius > 1) {
          ratios.push(targetPx / cir.radius);
        }
      }
    }

    if (ratios.length > 0) {
      const geoMean = Math.exp(
        ratios.reduce((acc, r) => acc + Math.log(r), 0) / ratios.length
      );
      if (Number.isFinite(geoMean) && Math.abs(geoMean - 1) > 0.002) {
        working = scaleGspDocument(working, geoMean);
      }
    }

    if (mode === 'scaleAll') {
      return fitGspDocumentWithinCanvas(working);
    }
  }

  // 2. Apply exact fixedRadius circle constraints and expand centerEdge/compass circles to segment constraints
  const segConstraints: Array<{ p1Id: string; p2Id: string; targetPx: number }> = [];
  for (const c of validConstraints) {
    const targetPx = c.targetCm * PX_PER_CM;
    if (c.kind === 'circle') {
      const cirObj = working.objects.find(
        (o): o is GspCircle => o.kind === 'circle' && o.id === c.circleId
      );
      if (!cirObj) continue;
      if (cirObj.circleMode === 'fixedRadius') {
        working = {
          ...working,
          objects: working.objects.map((o) =>
            o.id === cirObj.id && o.kind === 'circle' && o.circleMode === 'fixedRadius'
              ? { ...o, radiusPx: Math.max(6, Math.round(targetPx * 10) / 10) }
              : o
          ),
        };
      } else if (cirObj.circleMode === 'centerEdge') {
        segConstraints.push({
          p1Id: cirObj.centerId,
          p2Id: cirObj.edgeId,
          targetPx,
        });
      } else if (cirObj.circleMode === 'compass') {
        segConstraints.push({
          p1Id: cirObj.rP1Id,
          p2Id: cirObj.rP2Id,
          targetPx,
        });
      }
    } else {
      segConstraints.push({
        p1Id: c.p1Id,
        p2Id: c.p2Id,
        targetPx,
      });
    }
  }

  // 3. Iterative distance & orthogonality solver for free / onLinear points
  if (segConstraints.length > 0) {
    const objIndexById = new Map<string, number>();
    working.objects.forEach((o, idx) => objIndexById.set(o.id, idx));

    const rightAngles =
      mode === 'auto'
        ? working.objects.filter(
            (o): o is GspAngleMark => o.kind === 'angleMark' && o.isRightAngle
          )
        : [];

    const maxIters = segConstraints.length === 1 ? 16 : 72;
    for (let iter = 0; iter < maxIters; iter++) {
      const evaluated = evaluateSketch(working);
      let maxErr = 0;

      for (const sc of segConstraints) {
        const p1Pos = evaluated.points[sc.p1Id];
        const p2Pos = evaluated.points[sc.p2Id];
        if (!p1Pos || !p2Pos) continue;

        const idx1 = objIndexById.get(sc.p1Id);
        const idx2 = objIndexById.get(sc.p2Id);
        const obj1 = idx1 !== undefined ? working.objects[idx1] : undefined;
        const obj2 = idx2 !== undefined ? working.objects[idx2] : undefined;
        if (!obj1 || obj1.kind !== 'point' || !obj2 || obj2.kind !== 'point') continue;

        const curDist = dist(p1Pos, p2Pos);
        if (curDist < 1e-4) continue;
        const err = curDist - sc.targetPx;
        maxErr = Math.max(maxErr, Math.abs(err));
        if (Math.abs(err) < 0.05) continue;

        const ux = (p2Pos.x - p1Pos.x) / curDist;
        const uy = (p2Pos.y - p1Pos.y) / curDist;

        const free1 = obj1.pointMode === 'free';
        const free2 = obj2.pointMode === 'free';

        if (free1 && free2) {
          // If only 1 segment constraint is being adjusted directly, anchor p1 and move p2 along p1->p2
          // so the segment's direction and vertex p1 remain predictable; for multi-constraint, balance both
          const w1 = segConstraints.length === 1 ? 0 : 0.5;
          const w2 = 1 - w1;
          if (w1 > 0) {
            working.objects[idx1!] = {
              ...obj1,
              x: obj1.x + err * w1 * ux,
              y: obj1.y + err * w1 * uy,
            };
          }
          if (w2 > 0) {
            working.objects[idx2!] = {
              ...obj2,
              x: obj2.x - err * w2 * ux,
              y: obj2.y - err * w2 * uy,
            };
          }
        } else if (free2) {
          working.objects[idx2!] = {
            ...obj2,
            x: obj2.x - err * ux,
            y: obj2.y - err * uy,
          };
        } else if (free1) {
          working.objects[idx1!] = {
            ...obj1,
            x: obj1.x + err * ux,
            y: obj1.y + err * uy,
          };
        } else if (obj2.pointMode === 'onLinear') {
          const linObj = working.objects.find(
            (o): o is GspLinear => o.kind === 'linear' && o.id === obj2.linearId
          );
          const evalLin = linObj ? evaluated.linears[linObj.id] : undefined;
          if (linObj && evalLin && evalLin.valid) {
            if (
              (linObj.linearMode === 'ray' || linObj.linearMode === 'angleBisector') &&
              dist(evalLin.origin, p1Pos) < 2
            ) {
              working.objects[idx2!] = {
                ...obj2,
                param: Math.max(8, sc.targetPx),
              };
            } else if (linObj.linearMode === 'segment' && evalLin.lengthPx && evalLin.lengthPx > 2) {
              const stepParam = (sc.targetPx - curDist) / evalLin.lengthPx;
              const sign =
                (p2Pos.x - p1Pos.x) * evalLin.dir.x + (p2Pos.y - p1Pos.y) * evalLin.dir.y >= 0
                  ? 1
                  : -1;
              working.objects[idx2!] = {
                ...obj2,
                param: Math.max(0.02, Math.min(0.98, obj2.param + sign * stepParam * 0.6)),
              };
            }
          }
        } else if (obj1.pointMode === 'onLinear') {
          const linObj = working.objects.find(
            (o): o is GspLinear => o.kind === 'linear' && o.id === obj1.linearId
          );
          const evalLin = linObj ? evaluated.linears[linObj.id] : undefined;
          if (linObj && evalLin && evalLin.valid) {
            if (
              (linObj.linearMode === 'ray' || linObj.linearMode === 'angleBisector') &&
              dist(evalLin.origin, p2Pos) < 2
            ) {
              working.objects[idx1!] = {
                ...obj1,
                param: Math.max(8, sc.targetPx),
              };
            }
          }
        }
      }

      // Softly preserve right-angle marks between free points during multi-side fitting
      if (rightAngles.length > 0 && segConstraints.length > 1) {
        const evalAfter = evaluateSketch(working);
        for (const ra of rightAngles) {
          const idx1 = objIndexById.get(ra.p1Id);
          const idx3 = objIndexById.get(ra.p3Id);
          const o1 = idx1 !== undefined ? working.objects[idx1] : undefined;
          const o3 = idx3 !== undefined ? working.objects[idx3] : undefined;
          const p1 = evalAfter.points[ra.p1Id];
          const v = evalAfter.points[ra.vertexId];
          const p3 = evalAfter.points[ra.p3Id];
          if (!p1 || !v || !p3) continue;
          const f1 = o1?.kind === 'point' && o1.pointMode === 'free';
          const f3 = o3?.kind === 'point' && o3.pointMode === 'free';
          if (!f1 && !f3) continue;

          const vx1 = p1.x - v.x;
          const vy1 = p1.y - v.y;
          const vx3 = p3.x - v.x;
          const vy3 = p3.y - v.y;
          const l1 = Math.hypot(vx1, vy1);
          const l3 = Math.hypot(vx3, vy3);
          if (l1 < 5 || l3 < 5) continue;

          const cosA = Math.max(-1, Math.min(1, (vx1 * vx3 + vy1 * vy3) / (l1 * l3)));
          const angle = Math.acos(cosA);
          const errAngle = Math.PI / 2 - angle;
          if (Math.abs(errAngle) > 0.45 || Math.abs(errAngle) < 0.001) continue;

          const cross = vx1 * vy3 - vy1 * vx3;
          const sign = cross >= 0 ? 1 : -1;
          const rot = errAngle * 0.35 * sign;

          if (f1 && o1?.kind === 'point' && o1.pointMode === 'free') {
            const c1 = Math.cos(-rot * (f3 ? 0.5 : 1));
            const s1 = Math.sin(-rot * (f3 ? 0.5 : 1));
            working.objects[idx1!] = {
              ...o1,
              x: v.x + vx1 * c1 - vy1 * s1,
              y: v.y + vx1 * s1 + vy1 * c1,
            };
          }
          if (f3 && o3?.kind === 'point' && o3.pointMode === 'free') {
            const c3 = Math.cos(rot * (f1 ? 0.5 : 1));
            const s3 = Math.sin(rot * (f1 ? 0.5 : 1));
            working.objects[idx3!] = {
              ...o3,
              x: v.x + vx3 * c3 - vy3 * s3,
              y: v.y + vx3 * s3 + vy3 * c3,
            };
          }
        }
      }

      if (maxErr < 0.05) break;
    }

    const round1 = (v: number) => Math.round(v * 10) / 10;
    working = {
      ...working,
      objects: working.objects.map((o) =>
        o.kind === 'point' && o.pointMode === 'free'
          ? { ...o, x: round1(o.x), y: round1(o.y) }
          : o
      ),
    };
  }

  working = fitGspDocumentWithinCanvas(working);

  if (options?.addLengthMeasures) {
    for (const c of validConstraints) {
      if (c.kind === 'segment' && c.showOnCanvas) {
        working = toggleGspLengthMeasure(working, c.p1Id, c.p2Id, true);
      }
    }
  }

  return working;
}

export function setGspSegmentLength(
  doc: GspDocument,
  p1Id: string,
  p2Id: string,
  targetCm: number,
  mode: 'scaleAll' | 'adjustSegment'
): GspDocument {
  return calibrateGspDimensions(
    doc,
    [{ kind: 'segment', p1Id, p2Id, targetCm }],
    { mode: mode === 'scaleAll' ? 'scaleAll' : 'adjustSegments' }
  );
}

export function setGspCircleRadius(
  doc: GspDocument,
  circleId: string,
  targetCm: number,
  mode: 'scaleAll' | 'adjustRadius'
): GspDocument {
  return calibrateGspDimensions(
    doc,
    [{ kind: 'circle', circleId, targetCm }],
    { mode: mode === 'scaleAll' ? 'scaleAll' : 'adjustSegments' }
  );
}

export function nextPointLabel(objects: GspObject[]): string {
  const used = new Set(
    objects
      .filter((o): o is GspPoint => o.kind === 'point')
      .map((p) => p.label.trim())
  );
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const ch of letters) {
    if (!used.has(ch)) return ch;
  }
  for (let suffix = 1; suffix <= 20; suffix++) {
    for (const ch of letters) {
      const candidate = `${ch}${suffix}`;
      if (!used.has(candidate)) return candidate;
    }
  }
  return 'P';
}

function pointOnEvaluatedLinear(lin: EvaluatedLinear, param: number): Pt | null {
  if (!lin.valid) return null;
  if (lin.drawKind === 'segment' && lin.p1 && lin.p2) {
    return {
      x: lin.p1.x + (lin.p2.x - lin.p1.x) * param,
      y: lin.p1.y + (lin.p2.y - lin.p1.y) * param,
    };
  }
  return {
    x: lin.origin.x + lin.dir.x * param,
    y: lin.origin.y + lin.dir.y * param,
  };
}

export function projectOntoEvaluatedLinear(
  lin: EvaluatedLinear,
  pt: Pt,
  options?: { clampRayToDrawn?: boolean }
): { projected: Pt; param: number; distance: number } | null {
  if (!lin.valid) return null;
  if (lin.drawKind === 'segment' && lin.p1 && lin.p2) {
    const vx = lin.p2.x - lin.p1.x;
    const vy = lin.p2.y - lin.p1.y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < EPS) return null;
    const rawT = ((pt.x - lin.p1.x) * vx + (pt.y - lin.p1.y) * vy) / lenSq;
    const t = Math.max(0, Math.min(1, rawT));
    const projected = { x: lin.p1.x + vx * t, y: lin.p1.y + vy * t };
    return { projected, param: t, distance: dist(pt, projected) };
  }
  const rawS = (pt.x - lin.origin.x) * lin.dir.x + (pt.y - lin.origin.y) * lin.dir.y;
  let s = lin.drawKind === 'ray' ? Math.max(0, rawS) : rawS;
  if (
    lin.drawKind === 'ray' &&
    options?.clampRayToDrawn &&
    typeof lin.drawnLengthPx === 'number' &&
    Number.isFinite(lin.drawnLengthPx)
  ) {
    s = Math.min(lin.drawnLengthPx, s);
  }
  const projected = {
    x: lin.origin.x + lin.dir.x * s,
    y: lin.origin.y + lin.dir.y * s,
  };
  return { projected, param: s, distance: dist(pt, projected) };
}

function isParamValidOnLinear(lin: EvaluatedLinear, pt: Pt): boolean {
  if (!lin.valid) return false;
  if (lin.drawKind === 'line') return true;
  if (lin.drawKind === 'ray') {
    const s = (pt.x - lin.origin.x) * lin.dir.x + (pt.y - lin.origin.y) * lin.dir.y;
    return s >= -2;
  }
  if (lin.drawKind === 'segment' && lin.p1 && lin.p2) {
    const vx = lin.p2.x - lin.p1.x;
    const vy = lin.p2.y - lin.p1.y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < EPS) return false;
    const t = ((pt.x - lin.p1.x) * vx + (pt.y - lin.p1.y) * vy) / lenSq;
    return t >= -0.015 && t <= 1.015;
  }
  return false;
}

export function intersectLinears(a: EvaluatedLinear, b: EvaluatedLinear): Pt[] {
  if (!a.valid || !b.valid) return [];
  const det = a.dir.x * (-b.dir.y) - a.dir.y * (-b.dir.x);
  if (Math.abs(det) < 1e-5) return [];
  const dx = b.origin.x - a.origin.x;
  const dy = b.origin.y - a.origin.y;
  const t = (dx * (-b.dir.y) - dy * (-b.dir.x)) / det;
  const pt = { x: a.origin.x + a.dir.x * t, y: a.origin.y + a.dir.y * t };
  if (isParamValidOnLinear(a, pt) && isParamValidOnLinear(b, pt)) {
    return [pt];
  }
  return [];
}

export function intersectLinearCircle(lin: EvaluatedLinear, cir: EvaluatedCircle): Pt[] {
  if (!lin.valid || !cir.valid || cir.radius < EPS) return [];
  const ox = lin.origin.x - cir.center.x;
  const oy = lin.origin.y - cir.center.y;
  const b = 2 * (ox * lin.dir.x + oy * lin.dir.y);
  const c = ox * ox + oy * oy - cir.radius * cir.radius;
  const disc = b * b - 4 * c;
  if (disc < -1e-4) return [];
  const sqrtD = Math.sqrt(Math.max(0, disc));
  const t1 = (-b - sqrtD) / 2;
  const t2 = (-b + sqrtD) / 2;
  const candidates: Pt[] = [{ x: lin.origin.x + lin.dir.x * t1, y: lin.origin.y + lin.dir.y * t1 }];
  if (sqrtD > 1e-3) {
    candidates.push({ x: lin.origin.x + lin.dir.x * t2, y: lin.origin.y + lin.dir.y * t2 });
  }
  return candidates.filter((pt) => isParamValidOnLinear(lin, pt));
}

export function intersectCircles(c1: EvaluatedCircle, c2: EvaluatedCircle): Pt[] {
  if (!c1.valid || !c2.valid) return [];
  const d = dist(c1.center, c2.center);
  if (d < EPS || d > c1.radius + c2.radius + 1e-4 || d < Math.abs(c1.radius - c2.radius) - 1e-4) {
    return [];
  }
  const a = (c1.radius * c1.radius - c2.radius * c2.radius + d * d) / (2 * d);
  const hSq = c1.radius * c1.radius - a * a;
  const h = Math.sqrt(Math.max(0, hSq));
  const ux = (c2.center.x - c1.center.x) / d;
  const uy = (c2.center.y - c1.center.y) / d;
  const px = c1.center.x + a * ux;
  const py = c1.center.y + a * uy;
  if (h < 1e-3) {
    return [{ x: px, y: py }];
  }
  return [
    { x: px + h * (-uy), y: py + h * ux },
    { x: px - h * (-uy), y: py - h * ux },
  ];
}

export function evaluateSketch(doc: GspDocument): EvaluatedSketch {
  const points: Record<string, Pt | null> = {};
  const linears: Record<string, EvaluatedLinear> = {};
  const circles: Record<string, EvaluatedCircle> = {};

  // Multiple relaxation passes handle arbitrary creation order reliably
  const passes = Math.max(2, Math.min(8, doc.objects.length + 1));

  for (let pass = 0; pass < passes; pass++) {
    for (const obj of doc.objects) {
      if (obj.kind === 'point') {
        if (obj.pointMode === 'free') {
          points[obj.id] = { x: obj.x, y: obj.y };
        } else if (obj.pointMode === 'midpoint') {
          const p1 = points[obj.p1Id];
          const p2 = points[obj.p2Id];
          points[obj.id] =
            p1 && p2 ? { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } : null;
        } else if (obj.pointMode === 'onLinear') {
          const lin = linears[obj.linearId];
          points[obj.id] = lin ? pointOnEvaluatedLinear(lin, obj.param) : null;
        } else if (obj.pointMode === 'onCircle') {
          const cir = circles[obj.circleId];
          points[obj.id] =
            cir && cir.valid
              ? {
                  x: cir.center.x + cir.radius * Math.cos(obj.angle),
                  y: cir.center.y + cir.radius * Math.sin(obj.angle),
                }
              : null;
        } else if (obj.pointMode === 'intersection') {
          const aLin = linears[obj.objAId];
          const bLin = linears[obj.objBId];
          const aCir = circles[obj.objAId];
          const bCir = circles[obj.objBId];
          let pts: Pt[] = [];
          if (aLin && bLin) pts = intersectLinears(aLin, bLin);
          else if (aLin && bCir) pts = intersectLinearCircle(aLin, bCir);
          else if (aCir && bLin) pts = intersectLinearCircle(bLin, aCir);
          else if (aCir && bCir) pts = intersectCircles(aCir, bCir);
          points[obj.id] = pts[obj.rootIndex] || pts[0] || null;
        }
      } else if (obj.kind === 'linear') {
        if (
          obj.linearMode === 'segment' ||
          obj.linearMode === 'ray' ||
          obj.linearMode === 'line'
        ) {
          const p1 = points[obj.p1Id];
          const p2 = points[obj.p2Id];
          const dir = p1 && p2 ? normalize({ x: p2.x - p1.x, y: p2.y - p1.y }) : null;
          linears[obj.id] =
            p1 && p2 && dir
              ? {
                  valid: true,
                  drawKind: obj.linearMode,
                  origin: p1,
                  dir,
                  p1,
                  p2,
                  lengthPx: dist(p1, p2),
                }
              : { valid: false, drawKind: obj.linearMode, origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 } };
        } else if (obj.linearMode === 'perpendicular' || obj.linearMode === 'parallel') {
          const pt = points[obj.pointId];
          const ref = linears[obj.refLinearId];
          if (pt && ref && ref.valid) {
            const dir =
              obj.linearMode === 'perpendicular'
                ? { x: -ref.dir.y, y: ref.dir.x }
                : ref.dir;
            linears[obj.id] = {
              valid: true,
              drawKind: 'line',
              origin: pt,
              dir,
            };
          } else {
            linears[obj.id] = {
              valid: false,
              drawKind: 'line',
              origin: { x: 0, y: 0 },
              dir: { x: 1, y: 0 },
            };
          }
        } else if (obj.linearMode === 'perpendicularBisector') {
          const p1 = points[obj.p1Id];
          const p2 = points[obj.p2Id];
          const u = p1 && p2 ? normalize({ x: p2.x - p1.x, y: p2.y - p1.y }) : null;
          if (p1 && p2 && u) {
            linears[obj.id] = {
              valid: true,
              drawKind: 'line',
              origin: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
              dir: { x: -u.y, y: u.x },
            };
          } else {
            linears[obj.id] = {
              valid: false,
              drawKind: 'line',
              origin: { x: 0, y: 0 },
              dir: { x: 1, y: 0 },
            };
          }
        } else if (obj.linearMode === 'angleBisector') {
          const p1 = points[obj.p1Id];
          const v = points[obj.vertexId];
          const p3 = points[obj.p3Id];
          const u1 = p1 && v ? normalize({ x: p1.x - v.x, y: p1.y - v.y }) : null;
          const u2 = p3 && v ? normalize({ x: p3.x - v.x, y: p3.y - v.y }) : null;
          if (v && u1 && u2) {
            const sum = normalize({ x: u1.x + u2.x, y: u1.y + u2.y });
            const dir = sum || { x: -u1.y, y: u1.x };
            linears[obj.id] = {
              valid: true,
              drawKind: 'ray',
              origin: v,
              dir,
            };
          } else {
            linears[obj.id] = {
              valid: false,
              drawKind: 'ray',
              origin: { x: 0, y: 0 },
              dir: { x: 1, y: 0 },
            };
          }
        }
      } else if (obj.kind === 'circle') {
        const center = points[obj.centerId];
        if (!center) {
          circles[obj.id] = { valid: false, center: { x: 0, y: 0 }, radius: 0 };
          continue;
        }
        if (obj.circleMode === 'centerEdge') {
          const edge = points[obj.edgeId];
          const r = edge ? dist(center, edge) : 0;
          circles[obj.id] = { valid: Boolean(edge && r > 1), center, radius: r };
        } else if (obj.circleMode === 'compass') {
          const r1 = points[obj.rP1Id];
          const r2 = points[obj.rP2Id];
          const r = r1 && r2 ? dist(r1, r2) : 0;
          circles[obj.id] = { valid: Boolean(r1 && r2 && r > 1), center, radius: r };
        } else {
          circles[obj.id] = {
            valid: obj.radiusPx > 1,
            center,
            radius: obj.radiusPx,
          };
        }
      }
    }
  }

  // Finalize finite drawn endpoints for rays (so rays match the figure instead of shooting to canvas border)
  const canvasW = doc.width || GSP_CANVAS_WIDTH;
  const canvasH = doc.height || GSP_CANVAS_HEIGHT;
  for (const obj of doc.objects) {
    if (obj.kind !== 'linear') continue;
    const lin = linears[obj.id];
    if (!lin || !lin.valid || lin.drawKind !== 'ray') continue;

    let baseLen: number;
    if (obj.linearMode === 'angleBisector') {
      const p1 = points[obj.p1Id];
      const v = points[obj.vertexId];
      const p3 = points[obj.p3Id];
      const d1 = p1 && v ? dist(v, p1) : 180;
      const d3 = p3 && v ? dist(v, p3) : 180;
      const autoLen = Math.max(110, Math.min(Math.max(d1, d3), Math.max(140, (d1 + d3) * 0.5)));
      baseLen =
        typeof obj.lengthPx === 'number' && Number.isFinite(obj.lengthPx) && obj.lengthPx > 8
          ? obj.lengthPx
          : autoLen;
    } else {
      const p1p2Len = lin.lengthPx ?? 200;
      const explicitLen = obj.linearMode === 'ray' ? obj.lengthPx : undefined;
      baseLen =
        typeof explicitLen === 'number' && Number.isFinite(explicitLen) && explicitLen > 8
          ? explicitLen
          : p1p2Len;
    }

    let neededLen = Math.max(16, baseLen);
    for (const ptObj of doc.objects) {
      if (ptObj.kind !== 'point') continue;
      const isDirectDependentOnRay =
        (ptObj.pointMode === 'onLinear' && ptObj.linearId === obj.id) ||
        (ptObj.pointMode === 'intersection' &&
          (ptObj.objAId === obj.id || ptObj.objBId === obj.id));
      if (!isDirectDependentOnRay) continue;
      const pt = points[ptObj.id];
      if (!pt) continue;
      const s = (pt.x - lin.origin.x) * lin.dir.x + (pt.y - lin.origin.y) * lin.dir.y;
      if (s > 0) {
        const pad = ptObj.hidden ? 6 : 22;
        neededLen = Math.max(neededLen, s + pad);
      }
    }

    const clipped = clipLineToRect(lin.origin, lin.dir, canvasW, canvasH, 'ray');
    const maxClippedLen = clipped ? dist(lin.origin, clipped.b) : neededLen;
    const finalLen =
      maxClippedLen > 12 ? Math.max(12, Math.min(neededLen, maxClippedLen)) : Math.max(12, neededLen);
    lin.drawnLengthPx = finalLen;
    lin.drawnEnd = {
      x: lin.origin.x + lin.dir.x * finalLen,
      y: lin.origin.y + lin.dir.y * finalLen,
    };
  }

  return { points, linears, circles };
}

export function computeAngleDegrees(p1: Pt, vertex: Pt, p3: Pt): number | null {
  const u = normalize({ x: p1.x - vertex.x, y: p1.y - vertex.y });
  const v = normalize({ x: p3.x - vertex.x, y: p3.y - vertex.y });
  if (!u || !v) return null;
  const dot = Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y));
  return (Math.acos(dot) * 180) / Math.PI;
}

export function clipLineToRect(
  origin: Pt,
  dir: Pt,
  width: number,
  height: number,
  drawKind: 'ray' | 'line'
): { a: Pt; b: Pt } | null {
  const ts: number[] = [];
  const checkT = (t: number) => {
    if (drawKind === 'ray' && t < 0) return;
    const x = origin.x + dir.x * t;
    const y = origin.y + dir.y * t;
    if (x >= -1 && x <= width + 1 && y >= -1 && y <= height + 1) {
      ts.push(t);
    }
  };
  if (Math.abs(dir.x) > EPS) {
    checkT((0 - origin.x) / dir.x);
    checkT((width - origin.x) / dir.x);
  }
  if (Math.abs(dir.y) > EPS) {
    checkT((0 - origin.y) / dir.y);
    checkT((height - origin.y) / dir.y);
  }
  if (drawKind === 'ray') {
    if (
      origin.x >= -1 &&
      origin.x <= width + 1 &&
      origin.y >= -1 &&
      origin.y <= height + 1
    ) {
      ts.push(0);
    }
  }
  if (ts.length < 2) return null;
  const tMin = Math.min(...ts);
  const tMax = Math.max(...ts);
  return {
    a: { x: origin.x + dir.x * tMin, y: origin.y + dir.y * tMin },
    b: { x: origin.x + dir.x * tMax, y: origin.y + dir.y * tMax },
  };
}

export function distancePointToLinear(pt: Pt, lin: EvaluatedLinear): number {
  const proj = projectOntoEvaluatedLinear(lin, pt, { clampRayToDrawn: true });
  return proj ? proj.distance : Infinity;
}

export function distancePointToCircle(pt: Pt, cir: EvaluatedCircle): number {
  if (!cir.valid) return Infinity;
  return Math.abs(dist(pt, cir.center) - cir.radius);
}

export function collectDependentIds(objects: GspObject[], seedIds: string[]): Set<string> {
  const removed = new Set(seedIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const obj of objects) {
      if (removed.has(obj.id)) continue;
      let depends = false;
      if (obj.kind === 'point') {
        if (obj.pointMode === 'midpoint') {
          depends = removed.has(obj.p1Id) || removed.has(obj.p2Id);
        } else if (obj.pointMode === 'onLinear') {
          depends = removed.has(obj.linearId);
        } else if (obj.pointMode === 'onCircle') {
          depends = removed.has(obj.circleId);
        } else if (obj.pointMode === 'intersection') {
          depends = removed.has(obj.objAId) || removed.has(obj.objBId);
        }
      } else if (obj.kind === 'linear') {
        if (
          obj.linearMode === 'segment' ||
          obj.linearMode === 'ray' ||
          obj.linearMode === 'line' ||
          obj.linearMode === 'perpendicularBisector'
        ) {
          depends = removed.has(obj.p1Id) || removed.has(obj.p2Id);
        } else if (obj.linearMode === 'perpendicular' || obj.linearMode === 'parallel') {
          depends = removed.has(obj.pointId) || removed.has(obj.refLinearId);
        } else if (obj.linearMode === 'angleBisector') {
          depends =
            removed.has(obj.p1Id) || removed.has(obj.vertexId) || removed.has(obj.p3Id);
        }
      } else if (obj.kind === 'circle') {
        if (obj.circleMode === 'centerEdge') {
          depends = removed.has(obj.centerId) || removed.has(obj.edgeId);
        } else if (obj.circleMode === 'compass') {
          depends =
            removed.has(obj.centerId) || removed.has(obj.rP1Id) || removed.has(obj.rP2Id);
        } else {
          depends = removed.has(obj.centerId);
        }
      } else if (obj.kind === 'polygon') {
        depends = obj.pointIds.some((pid) => removed.has(pid));
      } else if (obj.kind === 'angleMark') {
        depends =
          removed.has(obj.p1Id) || removed.has(obj.vertexId) || removed.has(obj.p3Id);
      } else if (obj.kind === 'segmentMark' || obj.kind === 'lengthMeasure') {
        depends = removed.has(obj.p1Id) || removed.has(obj.p2Id);
      }
      if (depends) {
        removed.add(obj.id);
        changed = true;
      }
    }
  }
  return removed;
}

export type GspPresetKey =
  | 'blank'
  | 'isosceles_median'
  | 'angle_bisector'
  | 'parallel_transversal'
  | 'circle_tangents';

export function buildGspPreset(preset: GspPresetKey): GspDocument {
  const base = createEmptyGspDocument();
  if (preset === 'blank') return base;

  if (preset === 'isosceles_median') {
    base.objects = [
      {
        id: 'p-A',
        kind: 'point',
        pointMode: 'free',
        label: 'A',
        x: 430,
        y: 95,
        color: '#0F172A',
      },
      {
        id: 'p-B',
        kind: 'point',
        pointMode: 'free',
        label: 'B',
        x: 240,
        y: 400,
        color: '#0F172A',
      },
      {
        id: 'p-C',
        kind: 'point',
        pointMode: 'free',
        label: 'C',
        x: 620,
        y: 400,
        color: '#0F172A',
      },
      {
        id: 'p-M',
        kind: 'point',
        pointMode: 'midpoint',
        label: 'M',
        p1Id: 'p-B',
        p2Id: 'p-C',
        color: '#0284C7',
      },
      {
        id: 'poly-ABC',
        kind: 'polygon',
        pointIds: ['p-A', 'p-B', 'p-C'],
        fillColor: 'rgba(2, 132, 199, 0.06)',
      },
      {
        id: 'l-AB',
        kind: 'linear',
        linearMode: 'segment',
        p1Id: 'p-A',
        p2Id: 'p-B',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
      },
      {
        id: 'l-AC',
        kind: 'linear',
        linearMode: 'segment',
        p1Id: 'p-A',
        p2Id: 'p-C',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
      },
      {
        id: 'l-BC',
        kind: 'linear',
        linearMode: 'segment',
        p1Id: 'p-B',
        p2Id: 'p-C',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
      },
      {
        id: 'l-AM',
        kind: 'linear',
        linearMode: 'segment',
        p1Id: 'p-A',
        p2Id: 'p-M',
        color: '#0284C7',
        strokeStyle: 'solid',
        strokeWidth: 2,
      },
      {
        id: 'ang-AMB',
        kind: 'angleMark',
        p1Id: 'p-A',
        vertexId: 'p-M',
        p3Id: 'p-C',
        isRightAngle: true,
        showDegrees: false,
        color: '#0284C7',
      },
    ];
    return base;
  }

  if (preset === 'angle_bisector') {
    base.objects = [
      {
        id: 'p-O',
        kind: 'point',
        pointMode: 'free',
        label: 'O',
        x: 200,
        y: 380,
        color: '#0F172A',
      },
      {
        id: 'p-X',
        kind: 'point',
        pointMode: 'free',
        label: 'x',
        x: 640,
        y: 380,
        color: '#0F172A',
      },
      {
        id: 'p-Y',
        kind: 'point',
        pointMode: 'free',
        label: 'y',
        x: 350,
        y: 110,
        color: '#0F172A',
      },
      {
        id: 'l-Ox',
        kind: 'linear',
        linearMode: 'ray',
        p1Id: 'p-O',
        p2Id: 'p-X',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
      },
      {
        id: 'l-Oy',
        kind: 'linear',
        linearMode: 'ray',
        p1Id: 'p-O',
        p2Id: 'p-Y',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
      },
      {
        id: 'l-Ot',
        kind: 'linear',
        linearMode: 'angleBisector',
        p1Id: 'p-X',
        vertexId: 'p-O',
        p3Id: 'p-Y',
        color: '#0284C7',
        strokeStyle: 'solid',
        strokeWidth: 2,
        label: 't',
      },
      {
        id: 'ang-xOy',
        kind: 'angleMark',
        p1Id: 'p-X',
        vertexId: 'p-O',
        p3Id: 'p-Y',
        isRightAngle: false,
        showDegrees: true,
        color: '#DC2626',
      },
    ];
    return base;
  }

  if (preset === 'parallel_transversal') {
    base.objects = [
      {
        id: 'p-A1',
        kind: 'point',
        pointMode: 'free',
        label: 'A',
        x: 470,
        y: 180,
        color: '#0F172A',
      },
      {
        id: 'p-A2',
        kind: 'point',
        pointMode: 'free',
        label: 'C',
        x: 240,
        y: 180,
        color: '#64748B',
      },
      {
        id: 'p-B1',
        kind: 'point',
        pointMode: 'free',
        label: 'B',
        x: 340,
        y: 340,
        color: '#0F172A',
      },
      {
        id: 'l-a',
        kind: 'linear',
        linearMode: 'line',
        p1Id: 'p-A2',
        p2Id: 'p-A1',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
        label: 'a',
      },
      {
        id: 'l-b',
        kind: 'linear',
        linearMode: 'parallel',
        pointId: 'p-B1',
        refLinearId: 'l-a',
        color: '#0F172A',
        strokeStyle: 'solid',
        strokeWidth: 2,
        label: 'b',
      },
      {
        id: 'l-c',
        kind: 'linear',
        linearMode: 'line',
        p1Id: 'p-B1',
        p2Id: 'p-A1',
        color: '#0284C7',
        strokeStyle: 'solid',
        strokeWidth: 2,
        label: 'c',
      },
    ];
    return base;
  }

  // circle_tangents
  base.objects = [
    {
      id: 'p-O',
      kind: 'point',
      pointMode: 'free',
      label: 'O',
      x: 520,
      y: 260,
      color: '#0F172A',
    },
    {
      id: 'p-R',
      kind: 'point',
      pointMode: 'free',
      label: 'B',
      x: 455,
      y: 135,
      color: '#0284C7',
    },
    {
      id: 'c-O',
      kind: 'circle',
      circleMode: 'centerEdge',
      centerId: 'p-O',
      edgeId: 'p-R',
      color: '#0F172A',
      strokeStyle: 'solid',
      strokeWidth: 2,
    },
    {
      id: 'p-A',
      kind: 'point',
      pointMode: 'free',
      label: 'A',
      x: 180,
      y: 260,
      color: '#0F172A',
    },
    {
      id: 'p-M',
      kind: 'point',
      pointMode: 'midpoint',
      label: 'M',
      p1Id: 'p-A',
      p2Id: 'p-O',
      color: '#94A3B8',
      hidden: true,
    },
    {
      id: 'c-Thales',
      kind: 'circle',
      circleMode: 'centerEdge',
      centerId: 'p-M',
      edgeId: 'p-O',
      color: '#94A3B8',
      strokeStyle: 'dashed',
      strokeWidth: 1.25,
      hidden: true,
    },
    {
      id: 'p-T1',
      kind: 'point',
      pointMode: 'intersection',
      label: 'C',
      objAId: 'c-O',
      objBId: 'c-Thales',
      rootIndex: 0,
      color: '#0284C7',
    },
    {
      id: 'p-T2',
      kind: 'point',
      pointMode: 'intersection',
      label: 'D',
      objAId: 'c-O',
      objBId: 'c-Thales',
      rootIndex: 1,
      color: '#0284C7',
    },
    {
      id: 'l-AT1',
      kind: 'linear',
      linearMode: 'segment',
      p1Id: 'p-A',
      p2Id: 'p-T1',
      color: '#0284C7',
      strokeStyle: 'solid',
      strokeWidth: 2,
    },
    {
      id: 'l-AT2',
      kind: 'linear',
      linearMode: 'segment',
      p1Id: 'p-A',
      p2Id: 'p-T2',
      color: '#0284C7',
      strokeStyle: 'solid',
      strokeWidth: 2,
    },
    {
      id: 'l-OT1',
      kind: 'linear',
      linearMode: 'segment',
      p1Id: 'p-O',
      p2Id: 'p-T1',
      color: '#64748B',
      strokeStyle: 'dashed',
      strokeWidth: 1.5,
    },
    {
      id: 'l-OT2',
      kind: 'linear',
      linearMode: 'segment',
      p1Id: 'p-O',
      p2Id: 'p-T2',
      color: '#64748B',
      strokeStyle: 'dashed',
      strokeWidth: 1.5,
    },
    {
      id: 'l-AO',
      kind: 'linear',
      linearMode: 'segment',
      p1Id: 'p-A',
      p2Id: 'p-O',
      color: '#64748B',
      strokeStyle: 'dashed',
      strokeWidth: 1.5,
    },
    {
      id: 'ang-OT1A',
      kind: 'angleMark',
      p1Id: 'p-O',
      vertexId: 'p-T1',
      p3Id: 'p-A',
      isRightAngle: true,
      showDegrees: false,
      color: '#0F172A',
    },
  ];
  return base;
}

export function renderSketchToCanvas(
  ctx: CanvasRenderingContext2D,
  doc: GspDocument,
  evaluated: EvaluatedSketch,
  options: {
    selectedIds?: Set<string>;
    hoveredId?: string | null;
    pendingPointIds?: string[];
    previewCursor?: Pt | null;
    forExport?: boolean;
    showHidden?: boolean;
  } = {}
): void {
  const { width, height } = doc;
  const {
    selectedIds = new Set<string>(),
    hoveredId = null,
    pendingPointIds = [],
    forExport = false,
    showHidden = false,
  } = options;

  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Subtle geometric grid (suppressed on clean PNG export unless explicitly wanted, kept faint)
  if (doc.showGrid && !forExport) {
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = GRID_STEP; x < width; x += GRID_STEP) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = GRID_STEP; y < height; y += GRID_STEP) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // Accent major gridlines every 100px
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    for (let x = 100; x < width; x += 100) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 100; y < height; y += 100) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  }

  // 1. Polygons (bottom layer)
  for (const obj of doc.objects) {
    if (obj.kind !== 'polygon') continue;
    if (obj.hidden && !showHidden) continue;
    const pts = obj.pointIds.map((id) => evaluated.points[id]).filter((p): p is Pt => Boolean(p));
    if (pts.length < 3) continue;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    ctx.fillStyle = obj.fillColor;
    ctx.fill();
    if (!forExport && selectedIds.has(obj.id)) {
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Angle marks & right-angle symbols
  for (const obj of doc.objects) {
    if (obj.kind !== 'angleMark') continue;
    if (obj.hidden && !showHidden) continue;
    const p1 = evaluated.points[obj.p1Id];
    const v = evaluated.points[obj.vertexId];
    const p3 = evaluated.points[obj.p3Id];
    if (!p1 || !v || !p3) continue;
    const u1 = normalize({ x: p1.x - v.x, y: p1.y - v.y });
    const u2 = normalize({ x: p3.x - v.x, y: p3.y - v.y });
    if (!u1 || !u2) continue;

    ctx.save();
    const isSelected = !forExport && selectedIds.has(obj.id);
    const isHovered = !forExport && hoveredId === obj.id;
    ctx.strokeStyle = isSelected || isHovered ? '#0284C7' : obj.color;
    ctx.lineWidth = isSelected || isHovered ? 2.3 : 1.65;

    const deg = computeAngleDegrees(p1, v, p3);
    if (obj.isRightAngle) {
      const sz = 13.5;
      const a = { x: v.x + u1.x * sz, y: v.y + u1.y * sz };
      const b = {
        x: v.x + (u1.x + u2.x) * sz,
        y: v.y + (u1.y + u2.y) * sz,
      };
      const c = { x: v.x + u2.x * sz, y: v.y + u2.y * sz };
      ctx.beginPath();
      ctx.moveTo(v.x, v.y);
      ctx.lineTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.closePath();
      ctx.save();
      ctx.globalAlpha = 0.09;
      ctx.fillStyle = obj.color;
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.stroke();

      if (obj.label) {
        ctx.font = '600 11.5px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = obj.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const bis = normalize({ x: u1.x + u2.x, y: u1.y + u2.y });
        if (bis) {
          ctx.fillText(obj.label, v.x + bis.x * 26, v.y + bis.y * 26);
        }
      }
    } else {
      const a1 = Math.atan2(u1.y, u1.x);
      const a2 = Math.atan2(u2.y, u2.x);
      let diff = a2 - a1;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      const arcCount = Math.max(1, Math.min(3, obj.arcCount ?? 1));
      const baseR =
        deg !== null && deg < 42
          ? Math.min(44, Math.max(24, Math.round(780 / Math.max(16, deg))))
          : 24;
      const stepR = 5;
      for (let k = 0; k < arcCount; k++) {
        const r = baseR + k * stepR;
        ctx.beginPath();
        ctx.arc(v.x, v.y, r, a1, a1 + diff, diff < 0);
        ctx.stroke();
      }

      const outerR = baseR + (arcCount - 1) * stepR;
      const midAngle = a1 + diff / 2;

      const tickCount = Math.max(0, Math.min(2, obj.tickCount ?? 0));
      if (tickCount > 0) {
        const spread = Math.min(0.11, Math.max(0.045, Math.abs(diff) * 0.22));
        const tickAngles =
          tickCount === 1 ? [midAngle] : [midAngle - spread, midAngle + spread];
        for (const ta of tickAngles) {
          const rIn = baseR - 4;
          const rOut = outerR + 4;
          ctx.beginPath();
          ctx.moveTo(v.x + Math.cos(ta) * rIn, v.y + Math.sin(ta) * rIn);
          ctx.lineTo(v.x + Math.cos(ta) * rOut, v.y + Math.sin(ta) * rOut);
          ctx.stroke();
        }
      }

      if (obj.label) {
        const labelR = outerR + (tickCount > 0 ? 15 : 12);
        const lx = v.x + Math.cos(midAngle) * labelR;
        const ly = v.y + Math.sin(midAngle) * labelR;
        ctx.font = 'italic 700 12.5px "Georgia", serif';
        ctx.fillStyle = obj.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(obj.label, lx, ly);
      }

      if (obj.showDegrees && deg !== null) {
        const degR = outerR + (obj.label ? 28 : tickCount > 0 ? 18 : 15);
        const tx = v.x + Math.cos(midAngle) * degR;
        const ty = v.y + Math.sin(midAngle) * degR;
        ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = obj.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.round(deg * 10) / 10}°`, tx, ty);
      }
    }
    ctx.restore();
  }

  // 3. Circles
  for (const obj of doc.objects) {
    if (obj.kind !== 'circle') continue;
    if (obj.hidden && !showHidden) continue;
    const cir = evaluated.circles[obj.id];
    if (!cir || !cir.valid) continue;
    const isSelected = !forExport && selectedIds.has(obj.id);
    const isHovered = !forExport && hoveredId === obj.id;

    ctx.save();
    if (obj.hidden) ctx.globalAlpha = 0.4;
    if (isSelected || isHovered) {
      ctx.strokeStyle = isSelected ? 'rgba(2, 132, 199, 0.28)' : 'rgba(2, 132, 199, 0.16)';
      ctx.lineWidth = obj.strokeWidth + 6;
      ctx.beginPath();
      ctx.arc(cir.center.x, cir.center.y, cir.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = obj.color;
    ctx.lineWidth = obj.strokeWidth;
    ctx.setLineDash(obj.strokeStyle === 'dashed' ? [6, 5] : []);
    ctx.beginPath();
    ctx.arc(cir.center.x, cir.center.y, cir.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 4. Linears (segments, rays, lines, perpendiculars, parallels, bisectors)
  for (const obj of doc.objects) {
    if (obj.kind !== 'linear') continue;
    if (obj.hidden && !showHidden) continue;
    const lin = evaluated.linears[obj.id];
    if (!lin || !lin.valid) continue;

    let a: Pt | null = null;
    let b: Pt | null = null;
    if (lin.drawKind === 'segment' && lin.p1 && lin.p2) {
      a = lin.p1;
      b = lin.p2;
    } else if (lin.drawKind === 'ray' && lin.drawnEnd) {
      a = lin.origin;
      b = lin.drawnEnd;
    } else if (lin.drawKind === 'ray' || lin.drawKind === 'line') {
      const clipped = clipLineToRect(lin.origin, lin.dir, width, height, lin.drawKind);
      if (clipped) {
        a = clipped.a;
        b = clipped.b;
      }
    }
    if (!a || !b) continue;

    const isSelected = !forExport && selectedIds.has(obj.id);
    const isHovered = !forExport && hoveredId === obj.id;

    ctx.save();
    if (obj.hidden) ctx.globalAlpha = 0.4;
    if (isSelected || isHovered) {
      ctx.strokeStyle = isSelected ? 'rgba(2, 132, 199, 0.28)' : 'rgba(2, 132, 199, 0.16)';
      ctx.lineWidth = obj.strokeWidth + 6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.strokeStyle = obj.color;
    ctx.lineWidth = obj.strokeWidth;
    ctx.setLineDash(obj.strokeStyle === 'dashed' ? [6, 5] : []);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    // Optional lowercase line/ray label near endpoint
    if (obj.label) {
      let skipDuplicateRayTipLabel = false;
      if (obj.linearMode === 'ray') {
        const p2Obj = doc.objects.find((o) => o.kind === 'point' && o.id === obj.p2Id);
        if (
          p2Obj &&
          p2Obj.kind === 'point' &&
          !p2Obj.hidden &&
          p2Obj.label &&
          p2Obj.label.trim() === obj.label.trim() &&
          lin.p2 &&
          dist(lin.p2, b) <= 8
        ) {
          skipDuplicateRayTipLabel = true;
        }
      }
      if (!skipDuplicateRayTipLabel) {
        ctx.setLineDash([]);
        ctx.font = 'italic 600 13px "Georgia", serif';
        ctx.fillStyle = obj.color;
        if (lin.drawKind === 'ray') {
          const atCanvasEdge =
            b.x <= 14 || b.x >= width - 14 || b.y <= 14 || b.y >= height - 14;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const lx = atCanvasEdge
            ? b.x - lin.dir.x * 12 + -lin.dir.y * 12
            : b.x + lin.dir.x * 12;
          const ly = atCanvasEdge
            ? b.y - lin.dir.y * 12 + lin.dir.x * 12
            : b.y + lin.dir.y * 12;
          ctx.fillText(
            obj.label,
            Math.max(12, Math.min(width - 14, lx)),
            Math.max(14, Math.min(height - 12, ly))
          );
        } else {
          const lx = b.x >= width - 2 ? b.x - 16 : b.x + 8;
          const ly = b.y <= 18 ? b.y + 14 : b.y - 8;
          ctx.fillText(
            obj.label,
            Math.max(8, Math.min(width - 18, lx)),
            Math.max(16, Math.min(height - 10, ly))
          );
        }
      }
    }
    ctx.restore();
  }

  // 4b. Equal-segment tick marks (/, //, ///)
  for (const obj of doc.objects) {
    if (obj.kind !== 'segmentMark') continue;
    if (obj.hidden && !showHidden) continue;
    const p1 = evaluated.points[obj.p1Id];
    const p2 = evaluated.points[obj.p2Id];
    if (!p1 || !p2) continue;
    const segLen = dist(p1, p2);
    if (segLen < 14) continue;
    const u = normalize({ x: p2.x - p1.x, y: p2.y - p1.y });
    if (!u) continue;
    const n = { x: -u.y, y: u.x };
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    const count = Math.max(1, Math.min(3, obj.tickCount));
    const spacing = 5.5;
    const halfTick = 6.5;

    ctx.save();
    const isSelected = !forExport && selectedIds.has(obj.id);
    const isHovered = !forExport && hoveredId === obj.id;
    ctx.strokeStyle = isSelected || isHovered ? '#0284C7' : obj.color;
    ctx.lineWidth = isSelected || isHovered ? 2.4 : 1.85;
    ctx.lineCap = 'round';

    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) / 2) * spacing;
      const cx = mx + u.x * off;
      const cy = my + u.y * off;
      ctx.beginPath();
      ctx.moveTo(cx - n.x * halfTick - u.x * 1.4, cy - n.y * halfTick - u.y * 1.4);
      ctx.lineTo(cx + n.x * halfTick + u.x * 1.4, cy + n.y * halfTick + u.y * 1.4);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Length Measurements
  for (const obj of doc.objects) {
    if (obj.kind !== 'lengthMeasure' || !obj.showOnCanvas) continue;
    if (obj.hidden && !showHidden) continue;
    const p1 = evaluated.points[obj.p1Id];
    const p2 = evaluated.points[obj.p2Id];
    if (!p1 || !p2) continue;
    const cm = dist(p1, p2) / PX_PER_CM;
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2 - 12;
    const text = `${cm.toFixed(2).replace('.', ',')} cm`;
    ctx.save();
    ctx.font = '600 11.5px "IBM Plex Mono", monospace';
    const w = ctx.measureText(text).width + 10;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = !forExport && selectedIds.has(obj.id) ? '#0284C7' : '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(mx - w / 2, my - 9, w, 18, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = obj.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, mx, my);
    ctx.restore();
  }

  // 6. Free Text Labels
  for (const obj of doc.objects) {
    if (obj.kind !== 'textLabel') continue;
    if (obj.hidden && !showHidden) continue;
    ctx.save();
    ctx.font = 'italic 600 14px "Georgia", serif';
    ctx.fillStyle = obj.color;
    ctx.textBaseline = 'middle';
    ctx.fillText(obj.text, obj.x, obj.y);
    if (!forExport && (selectedIds.has(obj.id) || hoveredId === obj.id)) {
      const m = ctx.measureText(obj.text);
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 2]);
      ctx.strokeRect(obj.x - 4, obj.y - 10, m.width + 8, 20);
    }
    ctx.restore();
  }

  // 7. Points (top layer)
  for (const obj of doc.objects) {
    if (obj.kind !== 'point') continue;
    if (obj.hidden && !showHidden) continue;
    const pt = evaluated.points[obj.id];
    if (!pt) continue;

    const isSelected = !forExport && selectedIds.has(obj.id);
    const isHovered = !forExport && hoveredId === obj.id;
    const isPending = !forExport && pendingPointIds.includes(obj.id);

    ctx.save();
    if (obj.hidden) ctx.globalAlpha = 0.45;
    if (isSelected || isPending || isHovered) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isPending ? 9 : 8, 0, Math.PI * 2);
      ctx.fillStyle = isPending
        ? 'rgba(217, 119, 6, 0.24)'
        : 'rgba(2, 132, 199, 0.22)';
      ctx.fill();
      ctx.strokeStyle = isPending ? '#D97706' : '#0284C7';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, obj.pointMode === 'free' ? 4 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = obj.color;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (obj.label) {
      const incidentAngles: number[] = [];
      for (const linObj of doc.objects) {
        if (linObj.kind !== 'linear' || (linObj.hidden && !showHidden)) continue;
        const lin = evaluated.linears[linObj.id];
        if (!lin || !lin.valid) continue;
        if (linObj.linearMode === 'segment' && lin.p1 && lin.p2) {
          if (linObj.p1Id === obj.id) {
            incidentAngles.push(Math.atan2(lin.p2.y - pt.y, lin.p2.x - pt.x));
          } else if (linObj.p2Id === obj.id) {
            incidentAngles.push(Math.atan2(lin.p1.y - pt.y, lin.p1.x - pt.x));
          } else if (distancePointToLinear(pt, lin) <= 3) {
            incidentAngles.push(Math.atan2(lin.p1.y - pt.y, lin.p1.x - pt.x));
            incidentAngles.push(Math.atan2(lin.p2.y - pt.y, lin.p2.x - pt.x));
          }
        } else if (lin.drawKind === 'ray') {
          if (dist(pt, lin.origin) <= 3) {
            incidentAngles.push(Math.atan2(lin.dir.y, lin.dir.x));
          } else if (distancePointToLinear(pt, lin) <= 3) {
            incidentAngles.push(Math.atan2(lin.dir.y, lin.dir.x));
            incidentAngles.push(Math.atan2(-lin.dir.y, -lin.dir.x));
          }
        } else if (distancePointToLinear(pt, lin) <= 3) {
          incidentAngles.push(Math.atan2(lin.dir.y, lin.dir.x));
          incidentAngles.push(Math.atan2(-lin.dir.y, -lin.dir.x));
        }
      }

      let labelX = pt.x + 10;
      let labelY = pt.y - 10;
      if (incidentAngles.length > 0) {
        const sorted = incidentAngles
          .map((a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2))
          .sort((a, b) => a - b);
        let bestAngle = -Math.PI / 4;
        let bestScore = -1;
        for (let i = 0; i < sorted.length; i++) {
          const aCur = sorted[i];
          const aNext = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
          const gap = aNext - aCur;
          const mid = aCur + gap / 2;
          // Prefer widest angular gap, with tiny tie-break toward upper side for readability
          const score = gap + (Math.sin(mid) < 0 ? 0.04 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestAngle = mid;
          }
        }
        const labelDist = 14;
        labelX = pt.x + Math.cos(bestAngle) * labelDist;
        labelY = pt.y + Math.sin(bestAngle) * labelDist;
      }

      labelX = Math.max(12, Math.min(width - 14, labelX));
      labelY = Math.max(14, Math.min(height - 12, labelY));

      ctx.font = 'italic 700 14px "Georgia", serif';
      ctx.fillStyle = obj.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(obj.label, labelX, labelY);
    }
    ctx.restore();
  }

  ctx.restore();
}
