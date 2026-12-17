import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  Eye,
  PenTool,
  Sigma,
} from 'lucide-react';
import { MathText } from './MathText';

interface MathAnswerEditorProps {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  hoverHint?: string;
  rows?: number;
  compact?: boolean;
  showCursorControls?: boolean;
  onChange: (nextVal: string) => void;
  onOpenMathType: (insertAtCursor: (snippet: string) => void) => void;
  onOpenHandwritingMath?: (insertAtCursor: (snippet: string) => void) => void;
}

const QUICK_MATH_SYMBOLS = [
  { label: '$\\frac{a}{b}$', tex: '$\\frac{}{}$', cursorBack: 4, title: 'Phân số' },
  { label: '$\\sqrt{x}$', tex: '$\\sqrt{}$', cursorBack: 2, title: 'Căn bậc hai' },
  { label: '$x^2$', tex: '$x^2$', cursorBack: 0, title: 'Bình phương' },
  { label: '$\\Leftrightarrow$', tex: '$\\Leftrightarrow$', cursorBack: 0, title: 'Tương đương' },
  { label: '$\\Rightarrow$', tex: '$\\Rightarrow$', cursorBack: 0, title: 'Suy ra' },
  { label: '$\\le$', tex: '$\\le$', cursorBack: 0, title: 'Nhỏ hơn hoặc bằng' },
  { label: '$\\ge$', tex: '$\\ge$', cursorBack: 0, title: 'Lớn hơn hoặc bằng' },
  { label: '$\\neq$', tex: '$\\neq$', cursorBack: 0, title: 'Khác' },
  { label: '$\\perp$', tex: '$\\perp$', cursorBack: 0, title: 'Vuông góc' },
  { label: '$\\widehat{ABC}$', tex: '$\\widehat{ABC}$', cursorBack: 0, title: 'Góc' },
];

function computeLineCol(text: string, index: number): { line: number; col: number } {
  const clamped = Math.max(0, Math.min(text.length, index));
  const prefix = text.slice(0, clamped);
  const lines = prefix.split('\n');
  return {
    line: lines.length,
    col: lines[lines.length - 1].length + 1,
  };
}

export const MathAnswerEditor: React.FC<MathAnswerEditorProps> = ({
  id,
  label,
  value,
  placeholder = 'Nhập lời giải tại đây hoặc bấm nút Soạn công thức (MathType) / Viết tay công thức ở trên...',
  hoverHint,
  rows = 4,
  compact = false,
  showCursorControls = false,
  onChange,
  onOpenMathType,
  onOpenHandwritingMath,
}) => {
  const [showPreview, setShowPreview] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number }>({
    start: value.length,
    end: value.length,
  });
  const valueRef = useRef<string>(value);
  valueRef.current = value;

  const [cursorInfo, setCursorInfo] = useState<{ line: number; col: number }>(() =>
    computeLineCol(value, value.length)
  );

  const syncSelectionFromEl = (el: HTMLTextAreaElement | null, currentText = valueRef.current) => {
    if (!el) return;
    const start = el.selectionStart ?? currentText.length;
    const end = el.selectionEnd ?? start;
    selectionRef.current = { start, end };
    setCursorInfo(computeLineCol(currentText, start));
  };

  const insertAtCursor = (snippet: string, cursorBack = 0) => {
    const currentValue = valueRef.current;
    const el = inputRef.current;
    const rawStart = el ? el.selectionStart ?? selectionRef.current.start : selectionRef.current.start;
    const rawEnd = el ? el.selectionEnd ?? selectionRef.current.end : selectionRef.current.end;
    const start = Math.max(0, Math.min(currentValue.length, rawStart));
    const end = Math.max(start, Math.min(currentValue.length, rawEnd));

    const before = currentValue.slice(0, start);
    const after = currentValue.slice(end);
    const startsWithBreak = snippet.startsWith('\n');
    const needSpaceBefore =
      !startsWithBreak &&
      before.length > 0 &&
      !before.endsWith(' ') &&
      !before.endsWith('\n');
    const cleanSnippet =
      startsWithBreak && (before.length === 0 || before.endsWith('\n'))
        ? snippet.slice(1)
        : snippet;
    const finalSnippet = (needSpaceBefore ? ' ' : '') + cleanSnippet;
    const nextVal = before + finalSnippet + after;

    valueRef.current = nextVal;
    onChange(nextVal);
    setShowPreview(true);

    const nextPos = Math.max(0, start + finalSnippet.length - cursorBack);
    selectionRef.current = { start: nextPos, end: nextPos };
    setCursorInfo(computeLineCol(nextVal, nextPos));

    window.requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    });
  };

  const moveCursorBy = (delta: number) => {
    const currentValue = valueRef.current;
    const el = inputRef.current;
    const cur = el
      ? el.selectionStart ?? selectionRef.current.start
      : selectionRef.current.start;
    const nextPos = Math.max(0, Math.min(currentValue.length, cur + delta));
    selectionRef.current = { start: nextPos, end: nextPos };
    setCursorInfo(computeLineCol(currentValue, nextPos));
    window.requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    });
  };

  return (
    <div className="pt-1 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-medium text-slate-600">
          {label}
        </label>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
            showPreview
              ? 'border-sky-600 bg-sky-50 text-sky-800'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          {showPreview ? 'Ẩn xem trước' : 'Xem trước công thức'}
        </button>
      </div>

      {/* MathType & Handwriting Quick Bar */}
      <div className="flex flex-wrap items-center gap-1.5 p-2 bg-slate-50 border border-slate-200 rounded-lg">
        {onOpenHandwritingMath && (
          <button
            type="button"
            onClick={() => onOpenHandwritingMath((snippet) => insertAtCursor(snippet, 0))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-amber-300 hover:bg-amber-400 border border-amber-400 rounded-md transition-colors cursor-pointer whitespace-nowrap mr-0.5"
            title="Mở bảng viết tay nhận dạng công thức toán và chuyển chữ viết tay thành văn bản đánh máy"
          >
            <PenTool className="w-3.5 h-3.5" />
            Viết tay (Toán &amp; Chữ)
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenMathType((snippet) => insertAtCursor(snippet, 0))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors cursor-pointer whitespace-nowrap mr-1"
        >
          <Sigma className="w-3.5 h-3.5" />
          Soạn công thức (MathType)
        </button>

        {QUICK_MATH_SYMBOLS.map((sym, idx) => (
          <button
            key={idx}
            type="button"
            title={`Chèn ${sym.title}`}
            onClick={() => insertAtCursor(sym.tex, sym.cursorBack)}
            className="px-2 py-1 text-xs bg-white border border-slate-200 hover:border-sky-500 hover:bg-sky-50/60 rounded text-slate-800 transition-colors cursor-pointer"
          >
            <MathText text={sym.label} />
          </button>
        ))}
      </div>

      {showCursorControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-600">
          <span className="font-mono-tabular">
            Vị trí con trỏ chèn công thức: Dòng {cursorInfo.line}, Cột {cursorInfo.col}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => moveCursorBy(-1)}
              title="Lùi con trỏ sang trái 1 ký tự"
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Lùi
            </button>
            <button
              type="button"
              onClick={() => moveCursorBy(1)}
              title="Tiến con trỏ sang phải 1 ký tự"
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
            >
              Tiến
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => insertAtCursor('\n', 0)}
              title="Xuống dòng tại vị trí con trỏ"
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer"
            >
              <CornerDownLeft className="w-3 h-3" />
              Xuống dòng
            </button>
          </div>
        </div>
      )}

      <div className="relative group" title={hoverHint}>
        {hoverHint && (
          <div
            role="tooltip"
            className="pointer-events-none absolute -top-9 left-2 z-20 px-2.5 py-1 rounded-md bg-slate-900 text-white text-xs font-medium shadow-md opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0 transition-all duration-150 whitespace-nowrap"
          >
            {hoverHint}
          </div>
        )}
        <textarea
          ref={inputRef}
          id={id}
          rows={compact ? 2 : rows}
          value={value}
          title={hoverHint}
          onChange={(e) => {
            const nextText = e.target.value;
            valueRef.current = nextText;
            onChange(nextText);
            syncSelectionFromEl(e.currentTarget, nextText);
          }}
          onSelect={(e) => syncSelectionFromEl(e.currentTarget)}
          onClick={(e) => syncSelectionFromEl(e.currentTarget)}
          onKeyUp={(e) => syncSelectionFromEl(e.currentTarget)}
          onBlur={(e) => syncSelectionFromEl(e.currentTarget)}
          placeholder={placeholder}
          className={`w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-600 focus:border-sky-600 leading-relaxed ${
            compact ? 'font-mono-tabular' : 'font-mono'
          }`}
        />
      </div>

      {(showPreview || value.includes('$')) && (
        <div className="rounded-lg border border-sky-200 bg-sky-50/40 px-4 py-3 space-y-1">
          <div className="text-[11px] font-semibold text-sky-800">
            Hiển thị bài làm thực tế:
          </div>
          <div className="text-sm text-slate-900 leading-relaxed">
            {value.trim() ? (
              <MathText text={value} />
            ) : (
              <span className="text-slate-400 text-xs">Chưa có nội dung bài làm.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
