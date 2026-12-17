import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  compileMathExpression,
  GRAPH_CANVAS_HEIGHT,
  GRAPH_CANVAS_WIDTH,
  GRAPH_CURVE_PALETTE,
  findNearestCurveTrace,
  graphScreenToWorld,
  InteractiveGraphDoc,
  renderInteractiveGraphToCanvas,
  syncParamsForCurves,
} from '../utils/interactiveGraphEngine';

interface InteractiveGraphWorkspaceProps {
  doc: InteractiveGraphDoc;
  onChangeDoc: React.Dispatch<React.SetStateAction<InteractiveGraphDoc>>;
  showGrid: boolean;
}

export const InteractiveGraphWorkspace: React.FC<InteractiveGraphWorkspaceProps> = ({
  doc,
  onChangeDoc,
  showGrid,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [animatingParam, setAnimatingParam] = useState<string | null>(null);
  const panStartRef = useRef<{
    sx: number;
    sy: number;
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
  } | null>(null);

  // Sync grid flag
  useEffect(() => {
    if (doc.showGrid !== showGrid) {
      onChangeDoc((prev) => ({ ...prev, showGrid }));
    }
  }, [showGrid, doc.showGrid, onChangeDoc]);

  // Draw canvas
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(GRAPH_CANVAS_WIDTH * dpr);
    const targetH = Math.round(GRAPH_CANVAS_HEIGHT * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderInteractiveGraphToCanvas(ctx, doc, { forExport: false });
  }, [doc]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  // Optional smooth slider animation
  useEffect(() => {
    if (!animatingParam) return;
    let rafId = 0;
    let lastTs = performance.now();
    let dir = 1;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      onChangeDoc((prev) => {
        const idx = prev.params.findIndex((p) => p.name === animatingParam);
        if (idx === -1) return prev;
        const p = prev.params[idx];
        const span = Math.max(1, p.max - p.min);
        let nextVal = p.value + dir * span * 0.22 * dt;
        if (nextVal >= p.max) {
          nextVal = p.max;
          dir = -1;
        } else if (nextVal <= p.min) {
          nextVal = p.min;
          dir = 1;
        }
        const snapped = Math.round(nextVal / Math.max(0.01, p.step)) * p.step;
        const nextParams = prev.params.slice();
        nextParams[idx] = { ...p, value: Number(snapped.toFixed(3)) };
        return { ...prev, params: nextParams };
      });
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [animatingParam, onChangeDoc]);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * GRAPH_CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / rect.height) * GRAPH_CANVAS_HEIGHT,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = toCanvasCoords(e);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture error
    }
    panStartRef.current = {
      sx: pt.x,
      sy: pt.y,
      xMin: doc.view.xMin,
      xMax: doc.view.xMax,
      yMin: doc.view.yMin,
      yMax: doc.view.yMax,
    };
    setIsPanning(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e);
    if (panStartRef.current) {
      const st = panStartRef.current;
      const dxPx = pt.x - st.sx;
      const dyPx = pt.y - st.sy;
      const spanX = st.xMax - st.xMin;
      const spanY = st.yMax - st.yMin;
      const dxWorld = -(dxPx / GRAPH_CANVAS_WIDTH) * spanX;
      const dyWorld = (dyPx / GRAPH_CANVAS_HEIGHT) * spanY;
      onChangeDoc((prev) => ({
        ...prev,
        view: {
          xMin: st.xMin + dxWorld,
          xMax: st.xMax + dxWorld,
          yMin: st.yMin + dyWorld,
          yMax: st.yMax + dyWorld,
        },
        tracePoint: null,
      }));
      return;
    }

    const trace = findNearestCurveTrace(doc, pt.x, pt.y);
    onChangeDoc((prev) => {
      if (
        prev.tracePoint?.curveId === trace?.curveId &&
        Math.abs((prev.tracePoint?.x ?? 999) - (trace?.x ?? 999)) < 0.01
      ) {
        return prev;
      }
      return { ...prev, tracePoint: trace };
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    panStartRef.current = null;
    setIsPanning(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const zoomAt = (factor: number, centerPx?: { x: number; y: number }) => {
    onChangeDoc((prev) => {
      const c = centerPx
        ? graphScreenToWorld(centerPx.x, centerPx.y, prev.view)
        : {
            x: (prev.view.xMin + prev.view.xMax) / 2,
            y: (prev.view.yMin + prev.view.yMax) / 2,
          };
      const newSpanX = Math.max(0.5, Math.min(200, (prev.view.xMax - prev.view.xMin) * factor));
      const newSpanY = Math.max(0.4, Math.min(160, (prev.view.yMax - prev.view.yMin) * factor));
      const rx = (c.x - prev.view.xMin) / (prev.view.xMax - prev.view.xMin);
      const ry = (prev.view.yMax - c.y) / (prev.view.yMax - prev.view.yMin);
      return {
        ...prev,
        view: {
          xMin: c.x - rx * newSpanX,
          xMax: c.x + (1 - rx) * newSpanX,
          yMax: c.y + ry * newSpanY,
          yMin: c.y - (1 - ry) * newSpanY,
        },
      };
    });
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const pt = toCanvasCoords(e);
    const factor = e.deltaY > 0 ? 1.14 : 0.88;
    zoomAt(factor, pt);
  };

  const updateCurveExpr = (id: string, rawExpr: string) => {
    onChangeDoc((prev) => {
      const nextCurves = prev.curves.map((c) => (c.id === id ? { ...c, rawExpr } : c));
      const nextParams = syncParamsForCurves(nextCurves, prev.params);
      return { ...prev, curves: nextCurves, params: nextParams };
    });
  };

  const addCurve = () => {
    onChangeDoc((prev) => {
      const color = GRAPH_CURVE_PALETTE[prev.curves.length % GRAPH_CURVE_PALETTE.length];
      const nextCurves = [
        ...prev.curves,
        {
          id: `c-${Date.now().toString(36)}`,
          rawExpr: 'y = a*x + b',
          color,
          visible: true,
        },
      ];
      return {
        ...prev,
        curves: nextCurves,
        params: syncParamsForCurves(nextCurves, prev.params),
      };
    });
  };

  const removeCurve = (id: string) => {
    onChangeDoc((prev) => {
      const nextCurves = prev.curves.filter((c) => c.id !== id);
      return {
        ...prev,
        curves: nextCurves,
        params: syncParamsForCurves(nextCurves, prev.params),
      };
    });
  };

  const toggleCurveVisible = (id: string) => {
    onChangeDoc((prev) => ({
      ...prev,
      curves: prev.curves.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c)),
    }));
  };

  return (
    <div className="flex flex-col gap-2.5 h-full">
      {/* Interactive Graph Canvas */}
      <div className="relative rounded-lg border border-slate-200 bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            panStartRef.current = null;
            setIsPanning(false);
            onChangeDoc((prev) => (prev.tracePoint ? { ...prev, tracePoint: null } : prev));
          }}
          onWheel={handleWheel}
          style={{ aspectRatio: `${GRAPH_CANVAS_WIDTH} / ${GRAPH_CANVAS_HEIGHT}` }}
          className={`w-full block touch-none select-none ${
            isPanning ? 'cursor-grabbing' : 'cursor-crosshair'
          }`}
        />

        {/* Subtle Floating Viewport Zoom Controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
          <button
            type="button"
            onClick={() => zoomAt(0.8)}
            title="Phóng to đồ thị"
            className="p-1 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomAt(1.25)}
            title="Thu nhỏ đồ thị"
            className="p-1 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeDoc((prev) => ({
                ...prev,
                view: { xMin: -6.5, xMax: 6.5, yMin: -4.2, yMax: 4.2 },
              }))
            }
            title="Đưa trục tọa độ về giữa"
            className="p-1 rounded text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Equations Editor + Interactive Parameter Sliders */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {/* Curve list */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
              Phương trình đồ thị
            </span>
            <button
              type="button"
              onClick={addCurve}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-sky-300 bg-white text-sky-800 hover:bg-sky-50 text-[11px] font-semibold cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Thêm hàm
            </button>
          </div>

          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
            {doc.curves.map((curve) => {
              const compiled = compileMathExpression(curve.rawExpr);
              return (
                <div key={curve.id} className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-3 h-3 rounded-full shrink-0 border border-black/15"
                      style={{ backgroundColor: curve.color }}
                    />
                    <input
                      type="text"
                      value={curve.rawExpr}
                      onChange={(e) => updateCurveExpr(curve.id, e.target.value)}
                      placeholder="VD: y = A*sin(x) + B"
                      className={`flex-1 min-w-0 px-2 py-1 text-xs font-mono bg-white border rounded focus:outline-none focus:ring-2 ${
                        compiled.error
                          ? 'border-red-300 focus:ring-red-500 text-red-700'
                          : 'border-slate-200 focus:ring-sky-600 text-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => toggleCurveVisible(curve.id)}
                      title={curve.visible ? 'Ẩn đường đồ thị' : 'Hiện đường đồ thị'}
                      className="p-1 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      {curve.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                    {doc.curves.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeCurve(curve.id)}
                        title="Xoá hàm số"
                        className="p-1 rounded border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {compiled.error && (
                    <p className="text-[10px] text-red-600 pl-5">{compiled.error}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Parameter Sliders */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 inline-flex items-center gap-1">
              <SlidersHorizontal className="w-3 h-3 text-sky-700" />
              Thanh trượt tham số
            </span>
            {doc.params.length > 0 && (
              <span className="text-[10px] text-slate-500">Kéo để đổi đồ thị tức thì</span>
            )}
          </div>

          {doc.params.length === 0 ? (
            <div className="text-[11px] text-slate-500 py-3 px-2 bg-white rounded border border-dashed border-slate-200 text-center">
              Thêm tham số như <span className="font-mono font-semibold">A, B, a, b</span> vào phương trình (vd: <span className="font-mono">y = A*sin(x) + B</span>) để xuất hiện thanh trượt tương tác.
            </div>
          ) : (
            <div className="space-y-2 max-h-36 overflow-y-auto pr-0.5">
              {doc.params.map((p) => {
                const isPlaying = animatingParam === p.name;
                return (
                  <div
                    key={p.name}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1.5 space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-slate-900">
                        {p.name} = {Number(p.value.toFixed(2))}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono text-slate-400">
                          [{p.min} .. {p.max}]
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAnimatingParam((curr) => (curr === p.name ? null : p.name))
                          }
                          title={isPlaying ? 'Dừng chạy tự động' : 'Chạy thử biến thiên tham số'}
                          className={`p-1 rounded border cursor-pointer ${
                            isPlaying
                              ? 'border-sky-600 bg-sky-50 text-sky-700'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {isPlaying ? (
                            <Pause className="w-3 h-3" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={p.min}
                      max={p.max}
                      step={p.step}
                      value={p.value}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onChangeDoc((prev) => ({
                          ...prev,
                          params: prev.params.map((item) =>
                            item.name === p.name ? { ...item, value: val } : item
                          ),
                        }));
                      }}
                      className="w-full accent-sky-700 cursor-pointer h-1.5"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
