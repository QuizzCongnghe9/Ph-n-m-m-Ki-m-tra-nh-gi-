import React, { useEffect, useState } from 'react';
import { Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ExamDiagramType } from '../types/exam';

interface GeometryDiagramProps {
  type?: ExamDiagramType;
}

interface DiagramSpec {
  viewBox: string;
  baseWidth: number;
  baseHeight: number;
  ariaLabel: string;
  caption: string;
  svgClassName?: string;
  content: React.ReactNode;
}

export const GeometryDiagram: React.FC<GeometryDiagramProps> = ({
  type = 'two_tangents_circle',
}) => {
  const [zoom, setZoom] = useState(1);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [modalZoom, setModalZoom] = useState(1.4);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  if (type === 'none') return null;

  let spec: DiagramSpec;

  if (type === 'angle_bisector_70') {
    spec = {
      viewBox: '0 0 300 165',
      baseWidth: 256,
      baseHeight: 144,
      ariaLabel: 'Hình vẽ tia Ot là tia phân giác của góc xOy',
      caption: 'Hình minh hoạ: Tia Ot là tia phân giác của góc xOy',
      svgClassName: 'text-slate-800',
      content: (
        <>
          {/* Red arc xOt (0 to 35 deg) */}
          <path
            d="M 118 130 A 33 33 0 0 0 112 111.1"
            fill="none"
            stroke="#DC2626"
            strokeWidth="2"
          />
          {/* Blue arc tOy (35 to 70 deg) */}
          <path
            d="M 118.6 106.5 A 41 41 0 0 0 99 91.5"
            fill="none"
            stroke="#2563EB"
            strokeWidth="2"
          />

          {/* Rays Ox, Ot, Oy */}
          <line x1="85" y1="130" x2="262" y2="130" stroke="#0F172A" strokeWidth="1.75" />
          <line x1="85" y1="130" x2="222" y2="34" stroke="#0F172A" strokeWidth="1.75" />
          <line x1="85" y1="130" x2="136" y2="16" stroke="#0F172A" strokeWidth="1.75" />

          {/* Vertex O */}
          <circle cx="85" cy="130" r="2.8" fill="#0F172A" />

          {/* Labels */}
          <text x="69" y="135" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            O
          </text>
          <text x="267" y="134" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            x
          </text>
          <text x="227" y="34" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            t
          </text>
          <text x="139" y="18" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            y
          </text>
        </>
      ),
    };
  } else if (type === 'parallel_transversal_ab') {
    spec = {
      viewBox: '0 0 300 170',
      baseWidth: 256,
      baseHeight: 144,
      ariaLabel: 'Đường thẳng c cắt hai đường thẳng song song a và b',
      caption: 'Hình minh hoạ: Đường thẳng c cắt hai đường thẳng song song a và b',
      svgClassName: 'text-slate-800',
      content: (
        <>
          {/* Parallel lines a and b */}
          <line x1="28" y1="55" x2="265" y2="55" stroke="#0F172A" strokeWidth="1.75" />
          <line x1="28" y1="120" x2="265" y2="120" stroke="#0F172A" strokeWidth="1.75" />

          {/* Transversal c */}
          <line x1="220" y1="22" x2="82" y2="152" stroke="#0F172A" strokeWidth="1.75" />

          {/* Intersection points A and B */}
          <circle cx="185" cy="55" r="2.5" fill="#0F172A" />
          <circle cx="116" cy="120" r="2.5" fill="#0F172A" />

          {/* Labels */}
          <text x="271" y="59" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            a
          </text>
          <text x="271" y="124" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            b
          </text>
          <text x="224" y="24" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            c
          </text>
          <text x="172" y="47" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            A
          </text>
          <text x="103" y="112" fontSize="13" fontStyle="italic" fontWeight="600" fill="#0F172A">
            B
          </text>
          <text x="184" y="72" fontSize="12" fontWeight="600" fill="#0284C7">
            1
          </text>
          <text x="115" y="137" fontSize="12" fontWeight="600" fill="#0284C7">
            1
          </text>
        </>
      ),
    };
  } else if (type === 'farm_pie_chart') {
    spec = {
      viewBox: '0 0 320 220',
      baseWidth: 288,
      baseHeight: 192,
      ariaLabel: 'Biểu đồ hình quạt tròn cơ cấu diện tích đất trang trại bác Ba',
      caption: 'Biểu đồ cơ cấu diện tích sử dụng đất trang trại bác Ba (tổng 800 m²)',
      content: (
        <>
          {/* Legend */}
          <g fontSize="10.5" fill="#334155">
            <rect x="26" y="10" width="14" height="8" rx="1.5" fill="#4E79A7" />
            <text x="44" y="18">Trồng rau (40%)</text>

            <rect x="132" y="10" width="14" height="8" rx="1.5" fill="#F28E2B" />
            <text x="150" y="18">Cây ăn quả (35%)</text>

            <rect x="242" y="10" width="14" height="8" rx="1.5" fill="#E15759" />
            <text x="260" y="18">Ao cá (15%)</text>

            <rect x="122" y="26" width="14" height="8" rx="1.5" fill="#76B7B2" />
            <text x="140" y="34">Lối đi (10%)</text>
          </g>

          {/* Pie slices around (160, 130), r = 74 */}
          <path
            d="M 160 130 L 160 56 A 74 74 0 0 1 219.9 173.5 Z"
            fill="#4E79A7"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <path
            d="M 160 130 L 219.9 173.5 A 74 74 0 0 1 86 130 Z"
            fill="#F28E2B"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <path
            d="M 160 130 L 86 130 A 74 74 0 0 1 116.5 70.1 Z"
            fill="#E15759"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />
          <path
            d="M 160 130 L 116.5 70.1 A 74 74 0 0 1 160 56 Z"
            fill="#76B7B2"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />

          <text x="198" y="122" fontSize="11.5" fontWeight="600" fill="#1E293B" textAnchor="middle">
            40%
          </text>
          <text x="148" y="176" fontSize="11.5" fontWeight="600" fill="#1E293B" textAnchor="middle">
            35%
          </text>
          <text x="115" y="112" fontSize="11.5" fontWeight="600" fill="#1E293B" textAnchor="middle">
            15%
          </text>
          <text x="145" y="88" fontSize="11.5" fontWeight="600" fill="#1E293B" textAnchor="middle">
            10%
          </text>
        </>
      ),
    };
  } else {
    spec = {
      viewBox: '0 0 300 190',
      baseWidth: 256,
      baseHeight: 160,
      ariaLabel: 'Hình vẽ minh hoạ hai tiếp tuyến AB và AC của đường tròn (O; R)',
      caption: 'Hình minh hoạ: Hai tiếp tuyến AB, AC cắt nhau tại A và dây BC vuông góc AO tại H',
      svgClassName: 'text-slate-800',
      content: (
        <>
          <circle cx="210" cy="95" r="60" fill="none" stroke="#0F172A" strokeWidth="1.75" />
          <line
            x1="45"
            y1="95"
            x2="210"
            y2="95"
            stroke="#475569"
            strokeWidth="1.25"
            strokeDasharray="4 3"
          />
          <line x1="45" y1="95" x2="188.18" y2="39.11" stroke="#0284C7" strokeWidth="1.75" />
          <line x1="45" y1="95" x2="188.18" y2="150.89" stroke="#0284C7" strokeWidth="1.75" />
          <line x1="210" y1="95" x2="188.18" y2="39.11" stroke="#64748B" strokeWidth="1.35" />
          <line x1="210" y1="95" x2="188.18" y2="150.89" stroke="#64748B" strokeWidth="1.35" />
          <line x1="188.18" y1="39.11" x2="188.18" y2="150.89" stroke="#0F172A" strokeWidth="1.5" />
          <polyline
            points="188.18,86 197.18,86 197.18,95"
            fill="none"
            stroke="#0F172A"
            strokeWidth="1.2"
          />
          <circle cx="45" cy="95" r="3" fill="#0F172A" />
          <circle cx="210" cy="95" r="3" fill="#0F172A" />
          <circle cx="188.18" cy="39.11" r="3" fill="#0284C7" />
          <circle cx="188.18" cy="150.89" r="3" fill="#0284C7" />
          <circle cx="188.18" cy="95" r="2.5" fill="#0F172A" />
          <text x="29" y="99" fontSize="13" fontWeight="600" fill="#0F172A">A</text>
          <text x="217" y="99" fontSize="13" fontWeight="600" fill="#0F172A">O</text>
          <text x="184" y="29" fontSize="13" fontWeight="600" fill="#0284C7">B</text>
          <text x="184" y="169" fontSize="13" fontWeight="600" fill="#0284C7">C</text>
          <text x="174" y="109" fontSize="12" fontWeight="600" fill="#0F172A">H</text>
        </>
      ),
    };
  }

  const inlineWidth = Math.round(spec.baseWidth * zoom);
  const inlineHeight = Math.round(spec.baseHeight * zoom);
  const modalWidth = Math.round(spec.baseWidth * modalZoom);
  const modalHeight = Math.round(spec.baseHeight * modalZoom);

  return (
    <>
      <div className="my-3 inline-flex max-w-full flex-col items-center rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="mb-1.5 flex w-full items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            title="Thu nhỏ hình"
            className="rounded border border-slate-200 bg-slate-50 p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Đưa về kích thước mặc định (100%)"
            className="min-w-[42px] rounded px-1.5 py-0.5 text-center font-mono-tabular text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            title="Phóng to hình"
            className="rounded border border-slate-200 bg-slate-50 p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setModalZoom(Math.max(1.4, zoom));
              setLightboxOpen(true);
            }}
            title="Mở lớn hình minh hoạ"
            className="ml-0.5 rounded border border-slate-200 bg-slate-50 p-1 text-slate-600 hover:bg-sky-50 hover:text-sky-700 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-w-full overflow-auto">
          <svg
            viewBox={spec.viewBox}
            width={inlineWidth}
            height={inlineHeight}
            className={`${spec.svgClassName ?? ''} transition-all duration-150`}
            role="img"
            aria-label={spec.ariaLabel}
          >
            {spec.content}
          </svg>
        </div>

        <span className="mt-1.5 text-center text-xs text-slate-500">{spec.caption}</span>
      </div>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900">{spec.caption}</div>
                <div className="text-xs text-slate-500">Cuộn chuột hoặc bấm nút để thu nhỏ / phóng to hình</div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setModalZoom((z) => Math.max(0.6, Number((z - 0.25).toFixed(2))))}
                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Thu nhỏ"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setModalZoom(1.4)}
                  title="Đặt lại mức thu phóng"
                  className="min-w-[48px] rounded-md px-1.5 py-1 text-center font-mono-tabular text-xs font-semibold text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  {Math.round(modalZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setModalZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}
                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Phóng to"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  className="ml-1 rounded-md p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                  aria-label="Đóng"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div
              className="flex min-h-[380px] flex-1 overflow-auto bg-slate-50 p-6"
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.2 : -0.2;
                setModalZoom((z) => Math.max(0.6, Math.min(3.5, Number((z + delta).toFixed(2)))));
              }}
            >
              <div className="m-auto rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                <svg
                  viewBox={spec.viewBox}
                  width={modalWidth}
                  height={modalHeight}
                  className={spec.svgClassName ?? ''}
                  role="img"
                  aria-label={spec.ariaLabel}
                >
                  {spec.content}
                </svg>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
