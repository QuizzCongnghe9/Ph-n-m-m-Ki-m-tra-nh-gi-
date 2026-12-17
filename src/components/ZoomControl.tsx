import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { useScreenZoom } from '../hooks/useScreenZoom';

export const ZoomControl: React.FC = () => {
  const { zoomPercent, zoomIn, zoomOut, resetZoom, canZoomIn, canZoomOut } =
    useScreenZoom();

  return (
    <div
      className="inline-flex items-center border border-slate-200 bg-slate-50 rounded-lg overflow-hidden shrink-0"
      role="group"
      aria-label="Phóng to hoặc thu nhỏ màn hình"
    >
      <button
        type="button"
        onClick={zoomOut}
        disabled={!canZoomOut}
        title="Thu nhỏ màn hình (-10%)"
        aria-label="Thu nhỏ màn hình"
        className="px-2 py-1.5 text-slate-700 hover:bg-white hover:text-sky-700 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={resetZoom}
        title="Nhấn để đặt lại tỷ lệ 100%"
        aria-label={`Tỷ lệ màn hình hiện tại ${zoomPercent}%, nhấn để đặt lại 100%`}
        className="px-2 py-1.5 text-xs font-mono-tabular font-semibold text-slate-700 hover:bg-white hover:text-sky-700 border-x border-slate-200 transition-colors whitespace-nowrap cursor-pointer min-w-[3.25rem] text-center"
      >
        {zoomPercent}%
      </button>

      <button
        type="button"
        onClick={zoomIn}
        disabled={!canZoomIn}
        title="Phóng to màn hình (+10%)"
        aria-label="Phóng to màn hình"
        className="px-2 py-1.5 text-slate-700 hover:bg-white hover:text-sky-700 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
