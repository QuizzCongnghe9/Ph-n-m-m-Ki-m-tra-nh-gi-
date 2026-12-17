import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  Compass,
  Maximize,
  RotateCcw,
  Scissors,
  SplitSquareVertical,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildSolidMesh,
  computeCrossSection,
  createCubePresetAnchors,
  defaultIsoMatrix,
  getDefaultSliceAnchors,
  GizmoAxis,
  hitTestGizmoAxis,
  hitTestSliceAnchor,
  mat3Mul,
  mat3RotAxis,
  mat3RotX,
  mat3RotY,
  renderSolid3dToCanvas,
  SOLID3D_CANVAS_HEIGHT,
  SOLID3D_CANVAS_WIDTH,
  Solid3dDoc,
  Solid3dKind,
  transformVec3,
  updateSliceAnchorFromPointer,
} from '../utils/solid3dEngine';

interface InteractiveSolid3dWorkspaceProps {
  doc: Solid3dDoc;
  onChangeDoc: React.Dispatch<React.SetStateAction<Solid3dDoc>>;
}

const SOLID_KIND_OPTIONS: Array<{ id: Solid3dKind; label: string }> = [
  { id: 'cube', label: 'Lập phương' },
  { id: 'cuboid', label: 'Hộp chữ nhật' },
  { id: 'pyramid4', label: 'Chóp tứ giác' },
  { id: 'pyramid3', label: 'Chóp tam giác' },
  { id: 'prism3', label: 'Lăng trụ tam giác' },
  { id: 'cylinder', label: 'Hình trụ' },
  { id: 'cone', label: 'Hình nón' },
];

export const InteractiveSolid3dWorkspace: React.FC<InteractiveSolid3dWorkspaceProps> = ({
  doc,
  onChangeDoc,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredAnchorIdx, setHoveredAnchorIdx] = useState<number | null>(null);
  const [activeAnchorIdx, setActiveAnchorIdx] = useState<number | null>(null);
  const [hoveredGizmoAxis, setHoveredGizmoAxis] = useState<GizmoAxis | null>(null);
  const [activeGizmoAxis, setActiveGizmoAxis] = useState<GizmoAxis | null>(null);
  const [crossSectionSummary, setCrossSectionSummary] = useState<string>('');

  const dragStateRef = useRef<{
    mode: 'orbit' | 'gizmo' | 'slice';
    lastX: number;
    lastY: number;
    anchorIdx?: number;
    gizmoAxis?: GizmoAxis;
  } | null>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(SOLID3D_CANVAS_WIDTH * dpr);
    const targetH = Math.round(SOLID3D_CANVAS_HEIGHT * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cs = renderSolid3dToCanvas(ctx, doc, {
      forExport: false,
      hoveredAnchorIdx,
      activeAnchorIdx,
      hoveredGizmoAxis,
      activeGizmoAxis,
    });
    if (cs) {
      setCrossSectionSummary(cs.polygonNameVi);
    } else {
      setCrossSectionSummary('');
    }
  }, [doc, hoveredAnchorIdx, activeAnchorIdx, hoveredGizmoAxis, activeGizmoAxis]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SOLID3D_CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * SOLID3D_CANVAS_HEIGHT,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = toCanvasCoords(e);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const mesh = buildSolidMesh(doc.solidKind, doc.dimensions);
    const hitAnchor = hitTestSliceAnchor(doc, mesh, pt.x, pt.y);
    if (hitAnchor !== null) {
      dragStateRef.current = {
        mode: 'slice',
        lastX: pt.x,
        lastY: pt.y,
        anchorIdx: hitAnchor,
      };
      setActiveAnchorIdx(hitAnchor);
      return;
    }

    const hitAxis = hitTestGizmoAxis(doc, pt.x, pt.y);
    if (hitAxis) {
      dragStateRef.current = {
        mode: 'gizmo',
        lastX: pt.x,
        lastY: pt.y,
        gizmoAxis: hitAxis,
      };
      setActiveGizmoAxis(hitAxis);
      return;
    }

    dragStateRef.current = {
      mode: 'orbit',
      lastX: pt.x,
      lastY: pt.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e);
    const drag = dragStateRef.current;

    if (!drag) {
      const mesh = buildSolidMesh(doc.solidKind, doc.dimensions);
      const hitAnchor = hitTestSliceAnchor(doc, mesh, pt.x, pt.y);
      setHoveredAnchorIdx(hitAnchor);
      if (hitAnchor === null) {
        setHoveredGizmoAxis(hitTestGizmoAxis(doc, pt.x, pt.y));
      } else {
        setHoveredGizmoAxis(null);
      }
      return;
    }

    const dx = pt.x - drag.lastX;
    const dy = pt.y - drag.lastY;
    drag.lastX = pt.x;
    drag.lastY = pt.y;

    if (drag.mode === 'slice' && drag.anchorIdx !== undefined) {
      onChangeDoc((prev) => {
        const mesh = buildSolidMesh(prev.solidKind, prev.dimensions);
        const nextAnchors = updateSliceAnchorFromPointer(
          prev,
          mesh,
          drag.anchorIdx!,
          pt.x,
          pt.y
        );
        return { ...prev, sliceAnchors: nextAnchors };
      });
      return;
    }

    if (drag.mode === 'gizmo' && drag.gizmoAxis) {
      const deltaAngle = (dx - dy * 0.5) * 0.012;
      onChangeDoc((prev) => {
        const localAxis =
          drag.gizmoAxis === 'x'
            ? { x: 1, y: 0, z: 0 }
            : drag.gizmoAxis === 'y'
            ? { x: 0, y: 1, z: 0 }
            : { x: 0, y: 0, z: 1 };
        const worldAxis = transformVec3(prev.rotMatrix, localAxis);
        const deltaMat = mat3RotAxis(worldAxis, deltaAngle);
        return {
          ...prev,
          rotMatrix: mat3Mul(deltaMat, prev.rotMatrix),
        };
      });
      return;
    }

    // Free 3D Orbit drag
    onChangeDoc((prev) => {
      const rotY = mat3RotY(dx * 0.009);
      const rotX = mat3RotX(dy * 0.009);
      return {
        ...prev,
        rotMatrix: mat3Mul(rotX, mat3Mul(rotY, prev.rotMatrix)),
      };
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragStateRef.current = null;
    setActiveAnchorIdx(null);
    setActiveGizmoAxis(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleSelectSolidKind = (kind: Solid3dKind) => {
    onChangeDoc((prev) => ({
      ...prev,
      solidKind: kind,
      dimensions:
        kind === 'cube'
          ? { width: 2.2, height: 2.2, depth: 2.2 }
          : kind === 'cuboid'
          ? { width: 2.8, height: 1.9, depth: 1.7 }
          : prev.dimensions,
      sliceAnchors: getDefaultSliceAnchors(kind),
    }));
  };

  const zoomSolid = (nextZoomRaw: number) => {
    const nextZoom = Math.max(0.45, Math.min(2.6, Number(nextZoomRaw.toFixed(2))));
    onChangeDoc((prev) => ({ ...prev, zoom: nextZoom }));
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const curZoom = doc.zoom ?? 1;
    const factor = e.deltaY > 0 ? 0.9 : 1.11;
    zoomSolid(curZoom * factor);
  };

  const isCurved = doc.solidKind === 'cylinder' || doc.solidKind === 'cone';
  const currentMesh = buildSolidMesh(doc.solidKind, doc.dimensions);
  const currentCross = doc.showSlicePlane ? computeCrossSection(doc, currentMesh) : null;
  const currentZoom = doc.zoom ?? 1;

  return (
    <div className="flex flex-col gap-2.5 h-full">
      {/* Shape Selector Strip */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1.5">
        {SOLID_KIND_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => handleSelectSolidKind(opt.id)}
            className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
              doc.solidKind === opt.id
                ? 'bg-sky-700 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Interactive 3D + Extracted Cross-Section Stage */}
      <div className="relative rounded-lg border border-slate-200 bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!dragStateRef.current) {
              setHoveredAnchorIdx(null);
              setHoveredGizmoAxis(null);
            }
          }}
          onWheel={handleWheel}
          style={{ aspectRatio: `${SOLID3D_CANVAS_WIDTH} / ${SOLID3D_CANVAS_HEIGHT}` }}
          className={`w-full block touch-none select-none ${
            activeAnchorIdx !== null || hoveredAnchorIdx !== null
              ? 'cursor-pointer'
              : activeGizmoAxis || hoveredGizmoAxis
              ? 'cursor-ew-resize'
              : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Floating 3D Zoom Controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
          <button
            type="button"
            onClick={() => zoomSolid(currentZoom * 1.18)}
            disabled={currentZoom >= 2.6}
            title="Phóng to hình 3D"
            className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomSolid(1)}
            title="Đặt lại tỷ lệ 100%"
            className="px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-slate-700 hover:bg-slate-100 rounded cursor-pointer min-w-[40px] text-center"
          >
            {Math.round(currentZoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => zoomSolid(currentZoom * 0.84)}
            disabled={currentZoom <= 0.45}
            title="Thu nhỏ hình 3D"
            className="p-1 rounded text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeDoc((prev) => ({
                ...prev,
                zoom: 1,
                rotMatrix: defaultIsoMatrix(),
              }))
            }
            title="Đặt lại góc nhìn & tỷ lệ chuẩn"
            className="p-1 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {doc.showSlicePlane && crossSectionSummary && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-white/90 border border-sky-200 text-[11px] font-semibold text-sky-900 shadow-xs">
            Thiết diện: {crossSectionSummary}
            {currentCross && !currentMesh.isCurved && doc.showAngles
              ? ` · Tổng góc = ${Math.round(
                  currentCross.interiorAnglesDeg.reduce((a, b) => a + b, 0)
                )}°`
              : ''}
          </div>
        )}
      </div>

      {/* Interactive Toolbar + Cross-Section Presets */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChangeDoc((prev) => ({ ...prev, showGizmo: !prev.showGizmo }))
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
              doc.showGizmo
                ? 'border-sky-700 bg-sky-700 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            Vòng xoay 3 trục
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeDoc((prev) => ({ ...prev, showSlicePlane: !prev.showSlicePlane }))
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
              doc.showSlicePlane
                ? 'border-sky-700 bg-sky-700 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            Mặt phẳng cắt
          </button>

          {doc.showSlicePlane && (
            <>
              <button
                type="button"
                onClick={() =>
                  onChangeDoc((prev) => ({
                    ...prev,
                    extractCrossSection: !prev.extractCrossSection,
                  }))
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                  doc.extractCrossSection
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <SplitSquareVertical className="w-3.5 h-3.5" />
                Trích xuất mặt cắt 2D
              </button>

              {!isCurved && doc.extractCrossSection && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeDoc((prev) => ({ ...prev, showAngles: !prev.showAngles }))
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                    doc.showAngles
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Maximize className="w-3.5 h-3.5" />
                  Số đo góc (°)
                </button>
              )}
            </>
          )}

          {!isCurved && (
            <button
              type="button"
              onClick={() =>
                onChangeDoc((prev) => ({
                  ...prev,
                  showVertexLabels: !prev.showVertexLabels,
                }))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                doc.showVertexLabels
                  ? 'border-sky-600 bg-sky-50 text-sky-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              Tên đỉnh
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onChangeDoc((prev) => ({
                ...prev,
                rotMatrix: defaultIsoMatrix(),
              }))
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-[11px] font-medium cursor-pointer ml-auto"
          >
            <RotateCcw className="w-3 h-3" />
            Góc nhìn chuẩn
          </button>
        </div>

        {/* Cube Cross-Section Quick Presets + Dimension Adjustments */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80 text-[11px]">
          {doc.solidKind === 'cube' && doc.showSlicePlane ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-600 inline-flex items-center gap-1">
                <Box className="w-3.5 h-3.5 text-sky-700" />
                Mẫu mặt cắt nhanh:
              </span>
              {([3, 4, 5, 6] as const).map((sides) => (
                <button
                  key={sides}
                  type="button"
                  onClick={() =>
                    onChangeDoc((prev) => ({
                      ...prev,
                      showSlicePlane: true,
                      sliceAnchors: createCubePresetAnchors(sides),
                    }))
                  }
                  className="px-2 py-0.5 rounded border border-sky-200 bg-white text-sky-800 hover:bg-sky-50 font-semibold cursor-pointer"
                >
                  {sides === 3
                    ? 'Tam giác'
                    : sides === 4
                    ? 'Tứ giác'
                    : sides === 5
                    ? 'Ngũ giác'
                    : 'Lục giác đều'}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-slate-700">
              <label className="inline-flex items-center gap-1.5">
                <span className="font-medium">Rộng:</span>
                <input
                  type="range"
                  min={1.2}
                  max={3.2}
                  step={0.1}
                  value={doc.dimensions.width}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeDoc((prev) => ({
                      ...prev,
                      dimensions: { ...prev.dimensions, width: val },
                    }));
                  }}
                  className="w-20 accent-sky-700 cursor-pointer"
                />
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span className="font-medium">Cao:</span>
                <input
                  type="range"
                  min={1.2}
                  max={3.2}
                  step={0.1}
                  value={doc.dimensions.height}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeDoc((prev) => ({
                      ...prev,
                      dimensions: { ...prev.dimensions, height: val },
                    }));
                  }}
                  className="w-20 accent-sky-700 cursor-pointer"
                />
              </label>
              {doc.solidKind !== 'pyramid3' && doc.solidKind !== 'prism3' && (
                <label className="inline-flex items-center gap-1.5">
                  <span className="font-medium">Sâu:</span>
                  <input
                    type="range"
                    min={1.2}
                    max={3.2}
                    step={0.1}
                    value={doc.dimensions.depth}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onChangeDoc((prev) => ({
                        ...prev,
                        dimensions: { ...prev.dimensions, depth: val },
                      }));
                    }}
                    className="w-20 accent-sky-700 cursor-pointer"
                  />
                </label>
              )}
            </div>
          )}

          <span className="text-[10.5px] text-slate-500">
            Rê vùng trống để xoay 3D · Kéo nút xanh để đổi mặt cắt
          </span>
        </div>
      </div>
    </div>
  );
};
