import {
  collectDependentIds,
  dist,
  distancePointToCircle,
  distancePointToLinear,
  EvaluatedCircle,
  EvaluatedLinear,
  EvaluatedSketch,
  evaluateSketch,
  GSP_CANVAS_HEIGHT,
  GSP_CANVAS_WIDTH,
  GspCircle,
  GspDocument,
  GspLinear,
  GspObject,
  GspPoint,
  GspPolygon,
  GspTextLabel,
  intersectCircles,
  intersectLinearCircle,
  intersectLinears,
  projectOntoEvaluatedLinear,
  Pt,
} from './gspEngine';

export interface DragSession {
  active: boolean;
  dragKind:
    | 'freePoint'
    | 'onLinear'
    | 'onCircle'
    | 'textLabel'
    | 'moveGroup'
    | 'resizeFixedCircle';
  primaryId: string;
  movableFreeIds: string[];
  origFreePositions: Record<string, Pt>;
  dependentIds: Set<string>;
  startPt: Pt;
  origDoc: GspDocument;
  moved: boolean;
  circleId?: string;
}

export interface LiveRelationPoint {
  kind: 'tangent' | 'intersection';
  pos: Pt;
  label: string;
}

export interface DragUpdateResult {
  nextDoc: GspDocument;
  snapNotice: string | null;
  snapPoint: Pt | null;
}

export function pointInPolygon(pt: Pt, vertices: Pt[]): boolean {
  if (vertices.length < 3) return false;
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function hitTestFixedCircleResizeHandle(
  doc: GspDocument,
  evaluated: EvaluatedSketch,
  pt: Pt,
  selectedIds: string[],
  showHidden = false
): GspCircle | null {
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const obj = doc.objects[i];
    if (obj.kind !== 'circle' || obj.circleMode !== 'fixedRadius') continue;
    if (obj.hidden && !showHidden) continue;
    if (!selectedIds.includes(obj.id)) continue;
    const cir = evaluated.circles[obj.id];
    if (!cir || !cir.valid) continue;
    const handlePt = { x: cir.center.x + cir.radius, y: cir.center.y };
    if (dist(pt, handlePt) <= 10) return obj;
  }
  return null;
}

export function hitTestDocumentObject(
  doc: GspDocument,
  evaluated: EvaluatedSketch,
  pt: Pt,
  options: { showHidden?: boolean } = {}
): GspObject | null {
  const showHidden = Boolean(options.showHidden);

  // 1. Points
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const obj = doc.objects[i];
    if (obj.kind !== 'point') continue;
    if (obj.hidden && !showHidden) continue;
    const pos = evaluated.points[obj.id];
    if (pos && dist(pt, pos) <= 12) return obj;
  }

  // 2. Text labels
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

  // 3. Length measurement badges
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const obj = doc.objects[i];
    if (obj.kind === 'lengthMeasure' && obj.showOnCanvas && !obj.hidden) {
      const p1 = evaluated.points[obj.p1Id];
      const p2 = evaluated.points[obj.p2Id];
      if (p1 && p2) {
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2 - 12;
        if (Math.abs(pt.x - mx) <= 32 && Math.abs(pt.y - my) <= 12) return obj;
      }
    }
  }

  // 4. Curves (lines, segments, rays, circles)
  let bestCurve: { obj: GspLinear | GspCircle; d: number } | null = null;
  for (const obj of doc.objects) {
    if (obj.hidden && !showHidden) continue;
    if (obj.kind === 'linear') {
      const lin = evaluated.linears[obj.id];
      if (!lin || !lin.valid) continue;
      const d = distancePointToLinear(pt, lin);
      if (d <= 10 && (!bestCurve || d < bestCurve.d)) {
        bestCurve = { obj, d };
      }
    } else if (obj.kind === 'circle') {
      const cir = evaluated.circles[obj.id];
      if (!cir || !cir.valid) continue;
      const d = distancePointToCircle(pt, cir);
      if (d <= 10 && (!bestCurve || d < bestCurve.d)) {
        bestCurve = { obj, d };
      }
    }
  }
  if (bestCurve) return bestCurve.obj;

  // 5. Polygon interior (lets students drag an entire triangle/quadrilateral smoothly)
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const obj = doc.objects[i];
    if (obj.kind !== 'polygon') continue;
    if (obj.hidden && !showHidden) continue;
    const verts = obj.pointIds
      .map((id) => evaluated.points[id])
      .filter((p): p is Pt => Boolean(p));
    if (pointInPolygon(pt, verts)) return obj;
  }

  // 6. Angle marks (around arc/box area, checking angular sector too)
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const obj = doc.objects[i];
    if (obj.kind !== 'angleMark') continue;
    if (obj.hidden && !showHidden) continue;
    const p1 = evaluated.points[obj.p1Id];
    const v = evaluated.points[obj.vertexId];
    const p3 = evaluated.points[obj.p3Id];
    if (!p1 || !v || !p3) continue;
    const dV = dist(pt, v);
    const a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
    const a2 = Math.atan2(p3.y - v.y, p3.x - v.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    let rel = Math.atan2(pt.y - v.y, pt.x - v.x) - a1;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const padAngle = 0.14;
    const inSector =
      diff >= 0
        ? rel >= -padAngle && rel <= diff + padAngle
        : rel <= padAngle && rel >= diff - padAngle;
    if (!inSector) continue;

    if (obj.isRightAngle) {
      if (dV >= 4 && dV <= 24) return obj;
    } else {
      const deg = (Math.abs(diff) * 180) / Math.PI;
      const baseR =
        deg < 42 ? Math.min(44, Math.max(24, Math.round(780 / Math.max(16, deg)))) : 24;
      const outerR = baseR + (Math.max(1, Math.min(3, obj.arcCount ?? 1)) - 1) * 5;
      if (dV >= baseR - 10 && dV <= outerR + 14) return obj;
    }
  }

  return null;
}

function collectFreePointsForObject(
  objects: GspObject[],
  target: GspObject
): string[] {
  const isFree = (id: string): boolean => {
    const found = objects.find((o): o is GspPoint => o.kind === 'point' && o.id === id);
    return Boolean(found && found.pointMode === 'free');
  };

  const candidates: string[] = [];
  if (target.kind === 'circle') {
    candidates.push(target.centerId);
    if (target.circleMode === 'centerEdge') candidates.push(target.edgeId);
  } else if (target.kind === 'linear') {
    if (
      target.linearMode === 'segment' ||
      target.linearMode === 'ray' ||
      target.linearMode === 'line' ||
      target.linearMode === 'perpendicularBisector'
    ) {
      candidates.push(target.p1Id, target.p2Id);
    } else if (
      target.linearMode === 'perpendicular' ||
      target.linearMode === 'parallel'
    ) {
      candidates.push(target.pointId);
    } else if (target.linearMode === 'angleBisector') {
      candidates.push(target.p1Id, target.vertexId, target.p3Id);
    }
  } else if (target.kind === 'polygon') {
    candidates.push(...target.pointIds);
  } else if (target.kind === 'point' && target.pointMode === 'free') {
    candidates.push(target.id);
  }

  const unique: string[] = [];
  for (const id of candidates) {
    if (isFree(id) && !unique.includes(id)) unique.push(id);
  }
  return unique;
}

export function createDragSessionForHit(
  doc: GspDocument,
  evaluated: EvaluatedSketch,
  pt: Pt,
  hit: GspObject
): DragSession | null {
  if (hit.kind === 'textLabel') {
    return {
      active: true,
      dragKind: 'textLabel',
      primaryId: hit.id,
      movableFreeIds: [],
      origFreePositions: {},
      dependentIds: new Set([hit.id]),
      startPt: pt,
      origDoc: doc,
      moved: false,
    };
  }

  if (hit.kind === 'point') {
    if (hit.pointMode === 'free') {
      const pos = evaluated.points[hit.id];
      if (!pos) return null;
      return {
        active: true,
        dragKind: 'freePoint',
        primaryId: hit.id,
        movableFreeIds: [hit.id],
        origFreePositions: { [hit.id]: { ...pos } },
        dependentIds: collectDependentIds(doc.objects, [hit.id]),
        startPt: pt,
        origDoc: doc,
        moved: false,
      };
    }
    if (hit.pointMode === 'onLinear' || hit.pointMode === 'onCircle') {
      return {
        active: true,
        dragKind: hit.pointMode,
        primaryId: hit.id,
        movableFreeIds: [],
        origFreePositions: {},
        dependentIds: collectDependentIds(doc.objects, [hit.id]),
        startPt: pt,
        origDoc: doc,
        moved: false,
      };
    }
    return null;
  }

  if (hit.kind === 'circle' || hit.kind === 'linear' || hit.kind === 'polygon') {
    const movableFreeIds = collectFreePointsForObject(doc.objects, hit);
    if (movableFreeIds.length === 0) return null;
    const origFreePositions: Record<string, Pt> = {};
    for (const id of movableFreeIds) {
      const pos = evaluated.points[id];
      if (pos) origFreePositions[id] = { ...pos };
    }
    const dependentIds = collectDependentIds(doc.objects, movableFreeIds);
    dependentIds.add(hit.id);
    return {
      active: true,
      dragKind: 'moveGroup',
      primaryId: hit.id,
      movableFreeIds,
      origFreePositions,
      dependentIds,
      startPt: pt,
      origDoc: doc,
      moved: false,
      circleId: hit.kind === 'circle' ? hit.id : undefined,
    };
  }

  return null;
}

export function createResizeCircleDragSession(
  doc: GspDocument,
  pt: Pt,
  circle: GspCircle
): DragSession {
  const dependentIds = collectDependentIds(doc.objects, [circle.id]);
  return {
    active: true,
    dragKind: 'resizeFixedCircle',
    primaryId: circle.id,
    movableFreeIds: [],
    origFreePositions: {},
    dependentIds,
    startPt: pt,
    origDoc: doc,
    moved: false,
    circleId: circle.id,
  };
}

function clampPtToCanvas(pt: Pt): Pt {
  return {
    x: Math.max(10, Math.min(GSP_CANVAS_WIDTH - 10, pt.x)),
    y: Math.max(10, Math.min(GSP_CANVAS_HEIGHT - 10, pt.y)),
  };
}

function distToInfiniteLine(pt: Pt, lin: EvaluatedLinear): { d: number; normal: Pt; foot: Pt } | null {
  if (!lin.valid) return null;
  const vx = pt.x - lin.origin.x;
  const vy = pt.y - lin.origin.y;
  const projLen = vx * lin.dir.x + vy * lin.dir.y;
  const foot = {
    x: lin.origin.x + lin.dir.x * projLen,
    y: lin.origin.y + lin.dir.y * projLen,
  };
  const dx = pt.x - foot.x;
  const dy = pt.y - foot.y;
  const d = Math.hypot(dx, dy);
  const normal = d > 1e-6 ? { x: dx / d, y: dy / d } : { x: -lin.dir.y, y: lin.dir.x };
  return { d, normal, foot };
}

function buildTranslatedDoc(
  origDoc: GspDocument,
  movableIds: string[],
  origPositions: Record<string, Pt>,
  dx: number,
  dy: number
): GspDocument {
  // Clamp delta so all moved points stay inside canvas
  let clampedDx = dx;
  let clampedDy = dy;
  for (const id of movableIds) {
    const p = origPositions[id];
    if (!p) continue;
    if (p.x + clampedDx < 12) clampedDx = 12 - p.x;
    if (p.x + clampedDx > GSP_CANVAS_WIDTH - 12) clampedDx = GSP_CANVAS_WIDTH - 12 - p.x;
    if (p.y + clampedDy < 12) clampedDy = 12 - p.y;
    if (p.y + clampedDy > GSP_CANVAS_HEIGHT - 12) clampedDy = GSP_CANVAS_HEIGHT - 12 - p.y;
  }

  const moveSet = new Set(movableIds);
  return {
    ...origDoc,
    objects: origDoc.objects.map((o) => {
      if (o.kind === 'point' && o.pointMode === 'free' && moveSet.has(o.id)) {
        const orig = origPositions[o.id];
        if (!orig) return o;
        return {
          ...o,
          x: Math.round((orig.x + clampedDx) * 10) / 10,
          y: Math.round((orig.y + clampedDy) * 10) / 10,
        };
      }
      return o;
    }),
  };
}

export function applyDragWithRelations(
  session: DragSession,
  pt: Pt,
  options: { snapRelations?: boolean } = {}
): DragUpdateResult {
  const snapEnabled = options.snapRelations !== false;
  const origDoc = session.origDoc;
  const dx = pt.x - session.startPt.x;
  const dy = pt.y - session.startPt.y;

  if (session.dragKind === 'textLabel') {
    const clamped = clampPtToCanvas(pt);
    const nextDoc: GspDocument = {
      ...origDoc,
      objects: origDoc.objects.map((o) =>
        o.id === session.primaryId && o.kind === 'textLabel'
          ? { ...(o as GspTextLabel), x: clamped.x, y: clamped.y }
          : o
      ),
    };
    return { nextDoc, snapNotice: null, snapPoint: null };
  }

  if (session.dragKind === 'onLinear' || session.dragKind === 'onCircle') {
    const origEval = evaluateSketch(origDoc);
    const nextDoc: GspDocument = {
      ...origDoc,
      objects: origDoc.objects.map((o) => {
        if (o.id !== session.primaryId || o.kind !== 'point') return o;
        if (o.pointMode === 'onLinear') {
          const lin = origEval.linears[o.linearId];
          const proj = lin ? projectOntoEvaluatedLinear(lin, pt) : null;
          return proj ? { ...o, param: proj.param } : o;
        }
        if (o.pointMode === 'onCircle') {
          const cir = origEval.circles[o.circleId];
          return cir && cir.valid
            ? { ...o, angle: Math.atan2(pt.y - cir.center.y, pt.x - cir.center.x) }
            : o;
        }
        return o;
      }),
    };
    return { nextDoc, snapNotice: null, snapPoint: null };
  }

  if (session.dragKind === 'resizeFixedCircle') {
    const origEval = evaluateSketch(origDoc);
    const cirEval = origEval.circles[session.primaryId];
    if (!cirEval || !cirEval.valid) {
      return { nextDoc: origDoc, snapNotice: null, snapPoint: null };
    }
    let nextR = Math.max(14, Math.min(260, dist(cirEval.center, pt)));
    let snapNotice: string | null = null;
    let snapPoint: Pt | null = null;

    if (snapEnabled) {
      for (const obj of origDoc.objects) {
        if (session.dependentIds.has(obj.id)) continue;
        if (obj.kind === 'circle') {
          const other = origEval.circles[obj.id];
          if (!other || !other.valid) continue;
          const d = dist(cirEval.center, other.center);
          if (d < 1) continue;
          const ux = (other.center.x - cirEval.center.x) / d;
          const uy = (other.center.y - cirEval.center.y) / d;
          // External tangency: r1 + r2 = d
          if (d > other.radius && Math.abs(nextR - (d - other.radius)) <= 7) {
            nextR = d - other.radius;
            snapNotice = 'Tiếp xúc ngoài';
            snapPoint = { x: cirEval.center.x + ux * nextR, y: cirEval.center.y + uy * nextR };
            break;
          }
          // Internal tangency: |r1 - r2| = d
          if (Math.abs(nextR - (d + other.radius)) <= 7) {
            nextR = d + other.radius;
            snapNotice = 'Tiếp xúc trong';
            snapPoint = { x: cirEval.center.x + ux * nextR, y: cirEval.center.y + uy * nextR };
            break;
          }
          if (other.radius > d && Math.abs(nextR - (other.radius - d)) <= 7) {
            nextR = other.radius - d;
            snapNotice = 'Tiếp xúc trong';
            snapPoint = { x: cirEval.center.x - ux * nextR, y: cirEval.center.y - uy * nextR };
            break;
          }
        } else if (obj.kind === 'linear') {
          const lin = origEval.linears[obj.id];
          const info = lin ? distToInfiniteLine(cirEval.center, lin) : null;
          if (info && Math.abs(info.d - nextR) <= 7) {
            nextR = info.d;
            snapNotice = 'Tiếp xúc đường thẳng';
            snapPoint = info.foot;
            break;
          }
        }
      }
    }

    const nextDoc: GspDocument = {
      ...origDoc,
      objects: origDoc.objects.map((o) =>
        o.id === session.primaryId && o.kind === 'circle' && o.circleMode === 'fixedRadius'
          ? { ...o, radiusPx: Math.round(nextR * 10) / 10 }
          : o
      ),
    };
    return { nextDoc, snapNotice, snapPoint };
  }

  // freePoint or moveGroup
  let rawDoc = buildTranslatedDoc(
    origDoc,
    session.movableFreeIds,
    session.origFreePositions,
    dx,
    dy
  );

  if (!snapEnabled) {
    return { nextDoc: rawDoc, snapNotice: null, snapPoint: null };
  }

  const candidateEval = evaluateSketch(rawDoc);
  const primaryObj = rawDoc.objects.find((o) => o.id === session.primaryId);

  // Snap for dragging a free point (vertex, endpoint, circle center/edge)
  if (session.dragKind === 'freePoint') {
    const movedPos = candidateEval.points[session.primaryId];
    if (movedPos) {
      // Check if this free point is the edgeId of a centerEdge circle (tangent resize snap!)
      const parentEdgeCircle = rawDoc.objects.find(
        (o): o is Extract<GspCircle, { circleMode: 'centerEdge' }> =>
          o.kind === 'circle' && o.circleMode === 'centerEdge' && o.edgeId === session.primaryId
      );
      if (parentEdgeCircle) {
        const cirEval = candidateEval.circles[parentEdgeCircle.id];
        if (cirEval && cirEval.valid) {
          const curR = cirEval.radius;
          const dirAngle = Math.atan2(movedPos.y - cirEval.center.y, movedPos.x - cirEval.center.x);
          for (const otherObj of rawDoc.objects) {
            if (otherObj.id === parentEdgeCircle.id || session.dependentIds.has(otherObj.id)) continue;
            if (otherObj.kind === 'circle') {
              const other = candidateEval.circles[otherObj.id];
              if (!other || !other.valid) continue;
              const d = dist(cirEval.center, other.center);
              let snappedR: number | null = null;
              let notice = '';
              if (d > other.radius && Math.abs(curR - (d - other.radius)) <= 7) {
                snappedR = d - other.radius;
                notice = 'Tiếp xúc ngoài';
              } else if (Math.abs(curR - (d + other.radius)) <= 7) {
                snappedR = d + other.radius;
                notice = 'Tiếp xúc trong';
              } else if (other.radius > d && Math.abs(curR - (other.radius - d)) <= 7) {
                snappedR = other.radius - d;
                notice = 'Tiếp xúc trong';
              }
              if (snappedR !== null) {
                const sx = cirEval.center.x + Math.cos(dirAngle) * snappedR;
                const sy = cirEval.center.y + Math.sin(dirAngle) * snappedR;
                const finalDoc = buildTranslatedDoc(
                  origDoc,
                  session.movableFreeIds,
                  session.origFreePositions,
                  dx + (sx - movedPos.x),
                  dy + (sy - movedPos.y)
                );
                return { nextDoc: finalDoc, snapNotice: notice, snapPoint: { x: sx, y: sy } };
              }
            } else if (otherObj.kind === 'linear') {
              const lin = candidateEval.linears[otherObj.id];
              const info = lin ? distToInfiniteLine(cirEval.center, lin) : null;
              if (info && Math.abs(info.d - curR) <= 7) {
                const sx = cirEval.center.x + Math.cos(dirAngle) * info.d;
                const sy = cirEval.center.y + Math.sin(dirAngle) * info.d;
                const finalDoc = buildTranslatedDoc(
                  origDoc,
                  session.movableFreeIds,
                  session.origFreePositions,
                  dx + (sx - movedPos.x),
                  dy + (sy - movedPos.y)
                );
                return {
                  nextDoc: finalDoc,
                  snapNotice: 'Tiếp xúc đường thẳng',
                  snapPoint: info.foot,
                };
              }
            }
          }
        }
      }

      // Snap onto another existing point (touching vertex)
      for (const obj of rawDoc.objects) {
        if (obj.kind !== 'point' || session.dependentIds.has(obj.id)) continue;
        const otherPos = candidateEval.points[obj.id];
        if (otherPos && dist(movedPos, otherPos) <= 8) {
          const finalDoc = buildTranslatedDoc(
            origDoc,
            session.movableFreeIds,
            session.origFreePositions,
            dx + (otherPos.x - movedPos.x),
            dy + (otherPos.y - movedPos.y)
          );
          return {
            nextDoc: finalDoc,
            snapNotice: obj.label ? `Chạm điểm ${obj.label}` : 'Chạm điểm',
            snapPoint: otherPos,
          };
        }
      }

      // Snap onto non-dependent line or circle (touching curve)
      for (const obj of rawDoc.objects) {
        if (session.dependentIds.has(obj.id)) continue;
        if (obj.kind === 'linear') {
          const lin = candidateEval.linears[obj.id];
          if (!lin || !lin.valid) continue;
          if (distancePointToLinear(movedPos, lin) <= 7) {
            const proj = projectOntoEvaluatedLinear(lin, movedPos);
            if (proj) {
              const finalDoc = buildTranslatedDoc(
                origDoc,
                session.movableFreeIds,
                session.origFreePositions,
                dx + (proj.projected.x - movedPos.x),
                dy + (proj.projected.y - movedPos.y)
              );
              return {
                nextDoc: finalDoc,
                snapNotice: 'Chạm đường thẳng',
                snapPoint: proj.projected,
              };
            }
          }
        } else if (obj.kind === 'circle') {
          const cir = candidateEval.circles[obj.id];
          if (!cir || !cir.valid) continue;
          if (distancePointToCircle(movedPos, cir) <= 7) {
            const d = dist(movedPos, cir.center);
            if (d > 1) {
              const sx = cir.center.x + ((movedPos.x - cir.center.x) / d) * cir.radius;
              const sy = cir.center.y + ((movedPos.y - cir.center.y) / d) * cir.radius;
              const finalDoc = buildTranslatedDoc(
                origDoc,
                session.movableFreeIds,
                session.origFreePositions,
                dx + (sx - movedPos.x),
                dy + (sy - movedPos.y)
              );
              return {
                nextDoc: finalDoc,
                snapNotice: 'Nằm trên đường tròn',
                snapPoint: { x: sx, y: sy },
              };
            }
          }
        }
      }
    }
  }

  // Snap for dragging a whole Circle -> tangent to another circle or line
  if (session.dragKind === 'moveGroup' && primaryObj?.kind === 'circle') {
    const cir = candidateEval.circles[primaryObj.id];
    if (cir && cir.valid) {
      for (const obj of rawDoc.objects) {
        if (session.dependentIds.has(obj.id)) continue;
        if (obj.kind === 'circle') {
          const other = candidateEval.circles[obj.id];
          if (!other || !other.valid) continue;
          const d = dist(cir.center, other.center);
          if (d < 0.5) continue;
          const ux = (cir.center.x - other.center.x) / d;
          const uy = (cir.center.y - other.center.y) / d;
          const sumR = cir.radius + other.radius;
          const diffR = Math.abs(cir.radius - other.radius);

          if (Math.abs(d - sumR) <= 7) {
            const targetC = { x: other.center.x + ux * sumR, y: other.center.y + uy * sumR };
            const sdx = targetC.x - cir.center.x;
            const sdy = targetC.y - cir.center.y;
            rawDoc = buildTranslatedDoc(
              origDoc,
              session.movableFreeIds,
              session.origFreePositions,
              dx + sdx,
              dy + sdy
            );
            return {
              nextDoc: rawDoc,
              snapNotice: 'Tiếp xúc ngoài',
              snapPoint: { x: other.center.x + ux * other.radius, y: other.center.y + uy * other.radius },
            };
          }
          if (diffR > 6 && Math.abs(d - diffR) <= 7) {
            const targetC = { x: other.center.x + ux * diffR, y: other.center.y + uy * diffR };
            const sdx = targetC.x - cir.center.x;
            const sdy = targetC.y - cir.center.y;
            rawDoc = buildTranslatedDoc(
              origDoc,
              session.movableFreeIds,
              session.origFreePositions,
              dx + sdx,
              dy + sdy
            );
            const sign = cir.radius >= other.radius ? -1 : 1;
            return {
              nextDoc: rawDoc,
              snapNotice: 'Tiếp xúc trong',
              snapPoint: {
                x: other.center.x + ux * other.radius * sign,
                y: other.center.y + uy * other.radius * sign,
              },
            };
          }
        } else if (obj.kind === 'linear') {
          const lin = candidateEval.linears[obj.id];
          const info = lin ? distToInfiniteLine(cir.center, lin) : null;
          if (info && Math.abs(info.d - cir.radius) <= 7) {
            const targetC = {
              x: info.foot.x + info.normal.x * cir.radius,
              y: info.foot.y + info.normal.y * cir.radius,
            };
            rawDoc = buildTranslatedDoc(
              origDoc,
              session.movableFreeIds,
              session.origFreePositions,
              dx + (targetC.x - cir.center.x),
              dy + (targetC.y - cir.center.y)
            );
            return {
              nextDoc: rawDoc,
              snapNotice: 'Tiếp xúc đường thẳng',
              snapPoint: info.foot,
            };
          }
        }
      }
    }
  }

  // Snap for dragging a Linear (segment/ray/line) -> tangent to a circle
  if (session.dragKind === 'moveGroup' && primaryObj?.kind === 'linear') {
    const lin = candidateEval.linears[primaryObj.id];
    if (lin && lin.valid) {
      for (const obj of rawDoc.objects) {
        if (obj.kind !== 'circle' || session.dependentIds.has(obj.id)) continue;
        const cir = candidateEval.circles[obj.id];
        if (!cir || !cir.valid) continue;
        const info = distToInfiniteLine(cir.center, lin);
        if (info && Math.abs(info.d - cir.radius) <= 7) {
          // Move line along normal from foot toward tangent point on circle
          const tangentPt = {
            x: cir.center.x - info.normal.x * cir.radius,
            y: cir.center.y - info.normal.y * cir.radius,
          };
          const sdx = tangentPt.x - info.foot.x;
          const sdy = tangentPt.y - info.foot.y;
          rawDoc = buildTranslatedDoc(
            origDoc,
            session.movableFreeIds,
            session.origFreePositions,
            dx + sdx,
            dy + sdy
          );
          return {
            nextDoc: rawDoc,
            snapNotice: 'Tiếp xúc đường tròn',
            snapPoint: tangentPt,
          };
        }
      }
    }
  }

  return { nextDoc: rawDoc, snapNotice: null, snapPoint: null };
}

function pointOnEvaluatedLinear(pt: Pt, lin: EvaluatedLinear): boolean {
  if (!lin.valid) return false;
  if (lin.drawKind === 'line') return true;
  if (lin.drawKind === 'ray') {
    const dx = pt.x - lin.origin.x;
    const dy = pt.y - lin.origin.y;
    return dx * lin.dir.x + dy * lin.dir.y >= -1.5;
  }
  if (lin.drawKind === 'segment' && lin.p1 && lin.p2) {
    const segLen = dist(lin.p1, lin.p2);
    if (segLen < 1e-6) return false;
    const t = ((pt.x - lin.p1.x) * (lin.p2.x - lin.p1.x) + (pt.y - lin.p1.y) * (lin.p2.y - lin.p1.y)) / (segLen * segLen);
    return t >= -0.01 && t <= 1.01;
  }
  return false;
}

export function computeLiveGeometryRelations(
  doc: GspDocument,
  evaluated: EvaluatedSketch,
  showHidden = false
): LiveRelationPoint[] {
  const curves = doc.objects.filter(
    (o): o is GspLinear | GspCircle =>
      (o.kind === 'linear' || o.kind === 'circle') && (!o.hidden || showHidden)
  );
  const relations: LiveRelationPoint[] = [];

  const shareEndpoint = (a: GspLinear, b: GspLinear): boolean => {
    const idsA = new Set<string>();
    const idsB = new Set<string>();
    if ('p1Id' in a && 'p2Id' in a) {
      idsA.add(a.p1Id);
      idsA.add(a.p2Id);
    }
    if ('pointId' in a) idsA.add(a.pointId);
    if ('vertexId' in a) idsA.add(a.vertexId);
    if ('p1Id' in b && 'p2Id' in b) {
      idsB.add(b.p1Id);
      idsB.add(b.p2Id);
    }
    if ('pointId' in b) idsB.add(b.pointId);
    if ('vertexId' in b) idsB.add(b.vertexId);
    for (const id of idsA) {
      if (idsB.has(id)) return true;
    }
    return false;
  };

  for (let i = 0; i < curves.length; i++) {
    for (let j = i + 1; j < curves.length; j++) {
      const a = curves[i];
      const b = curves[j];

      if (a.kind === 'circle' && b.kind === 'circle') {
        const ca = evaluated.circles[a.id];
        const cb = evaluated.circles[b.id];
        if (!ca?.valid || !cb?.valid) continue;
        const d = dist(ca.center, cb.center);
        if (d < 1e-3) continue;
        const ux = (cb.center.x - ca.center.x) / d;
        const uy = (cb.center.y - ca.center.y) / d;
        if (Math.abs(d - (ca.radius + cb.radius)) <= 1.6) {
          relations.push({
            kind: 'tangent',
            pos: { x: ca.center.x + ux * ca.radius, y: ca.center.y + uy * ca.radius },
            label: 'Tiếp xúc ngoài',
          });
        } else if (Math.abs(ca.radius - cb.radius) > 4 && Math.abs(d - Math.abs(ca.radius - cb.radius)) <= 1.6) {
          const sign = ca.radius >= cb.radius ? 1 : -1;
          relations.push({
            kind: 'tangent',
            pos: {
              x: ca.center.x + ux * ca.radius * sign,
              y: ca.center.y + uy * ca.radius * sign,
            },
            label: 'Tiếp xúc trong',
          });
        } else {
          const pts = intersectCircles(ca, cb);
          pts.forEach((p) =>
            relations.push({ kind: 'intersection', pos: p, label: 'Cắt nhau' })
          );
        }
      } else if (
        (a.kind === 'linear' && b.kind === 'circle') ||
        (a.kind === 'circle' && b.kind === 'linear')
      ) {
        const linObj = a.kind === 'linear' ? a : (b as GspLinear);
        const cirObj = a.kind === 'circle' ? a : (b as GspCircle);
        const lin = evaluated.linears[linObj.id];
        const cir = evaluated.circles[cirObj.id];
        if (!lin?.valid || !cir?.valid) continue;
        const info = distToInfiniteLine(cir.center, lin);
        if (info && Math.abs(info.d - cir.radius) <= 1.6 && pointOnEvaluatedLinear(info.foot, lin)) {
          relations.push({
            kind: 'tangent',
            pos: info.foot,
            label: 'Tiếp xúc',
          });
        } else {
          const pts = intersectLinearCircle(lin, cir);
          pts.forEach((p) =>
            relations.push({ kind: 'intersection', pos: p, label: 'Cắt nhau' })
          );
        }
      } else if (a.kind === 'linear' && b.kind === 'linear') {
        if (shareEndpoint(a, b)) continue;
        const la = evaluated.linears[a.id];
        const lb = evaluated.linears[b.id];
        if (!la?.valid || !lb?.valid) continue;
        const pts = intersectLinears(la, lb);
        pts.forEach((p) =>
          relations.push({ kind: 'intersection', pos: p, label: 'Cắt nhau' })
        );
      }
    }
  }

  return relations;
}

export function drawLiveGeometryRelations(
  ctx: CanvasRenderingContext2D,
  relations: LiveRelationPoint[],
  activeSnapPoint?: Pt | null
): void {
  for (const rel of relations) {
    ctx.save();
    if (rel.kind === 'tangent') {
      ctx.beginPath();
      ctx.arc(rel.pos.x, rel.pos.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(5, 150, 105, 0.20)';
      ctx.fill();
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(rel.pos.x, rel.pos.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#059669';
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(rel.pos.x, rel.pos.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(217, 119, 6, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  if (activeSnapPoint) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(activeSnapPoint.x, activeSnapPoint.y, 11, 0, Math.PI * 2);
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawSelectedFixedCircleResizeHandle(
  ctx: CanvasRenderingContext2D,
  doc: GspDocument,
  evaluated: EvaluatedSketch,
  selectedIds: string[],
  showHidden = false
): void {
  for (const obj of doc.objects) {
    if (obj.kind !== 'circle' || obj.circleMode !== 'fixedRadius') continue;
    if (obj.hidden && !showHidden) continue;
    if (!selectedIds.includes(obj.id)) continue;
    const cir = evaluated.circles[obj.id];
    if (!cir || !cir.valid) continue;
    const hx = cir.center.x + cir.radius;
    const hy = cir.center.y;
    ctx.save();
    ctx.fillStyle = '#0284C7';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.rect(hx - 5, hy - 5, 10, 10);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

export type { EvaluatedCircle, EvaluatedLinear, GspPolygon };
