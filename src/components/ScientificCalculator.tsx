import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, GripHorizontal, X } from 'lucide-react';
import {
  AngleMode,
  CalcMemory,
  evaluateExpression,
  formatDecimal,
  formatExactSymbolic,
  formatMixedFraction,
  INITIAL_CALC_MEMORY,
} from '../utils/calcEngine';

interface ScientificCalculatorProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModifierMode = 'NONE' | 'SHIFT' | 'ALPHA' | 'STO';

interface CalcHistoryEntry {
  expr: string;
  value: number;
}

export const ScientificCalculator: React.FC<ScientificCalculatorProps> = ({
  isOpen,
  onClose,
}) => {
  const [expr, setExpr] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [resultVal, setResultVal] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [displayFormat, setDisplayFormat] = useState<'exact' | 'decimal' | 'mixed'>('exact');
  const [angleMode, setAngleMode] = useState<AngleMode>('DEG');
  const [modifier, setModifier] = useState<ModifierMode>('NONE');
  const [memory, setMemory] = useState<CalcMemory>(INITIAL_CALC_MEMORY);
  const [history, setHistory] = useState<CalcHistoryEntry[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [copiedResult, setCopiedResult] = useState(false);

  // Draggable dock offset on desktop
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ dragging: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!dragStateRef.current.dragging) return;
      const dx = e.clientX - dragStateRef.current.startX;
      const dy = e.clientY - dragStateRef.current.startY;
      setDragOffset({
        x: dragStateRef.current.origX + dx,
        y: dragStateRef.current.origY + dy,
      });
    };
    const onPointerUp = () => {
      dragStateRef.current.dragging = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  if (!isOpen) return null;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: dragOffset.x,
      origY: dragOffset.y,
    };
  };

  const insertToken = (token: string, cursorBack = 0) => {
    setErrorText(null);
    setShowModeMenu(false);
    const next = expr.slice(0, cursorPos) + token + expr.slice(cursorPos);
    const nextPos = cursorPos + token.length - cursorBack;
    setExpr(next);
    setCursorPos(Math.max(0, nextPos));
    setModifier('NONE');
  };

  const handleDelete = () => {
    setErrorText(null);
    if (cursorPos === 0) return;
    const next = expr.slice(0, cursorPos - 1) + expr.slice(cursorPos);
    setExpr(next);
    setCursorPos(cursorPos - 1);
  };

  const handleAC = () => {
    setExpr('');
    setCursorPos(0);
    setResultVal(null);
    setErrorText(null);
    setModifier('NONE');
    setShowModeMenu(false);
    setHistoryIdx(-1);
  };

  const handleEvaluate = () => {
    if (!expr.trim()) return;
    setShowModeMenu(false);
    setModifier('NONE');
    try {
      const val = evaluateExpression(expr, angleMode, memory);
      setResultVal(val);
      setErrorText(null);
      setDisplayFormat('exact');
      setMemory((prev) => ({ ...prev, Ans: val }));
      setHistory((prev) => [{ expr, value: val }, ...prev.slice(0, 19)]);
      setHistoryIdx(-1);
    } catch (err) {
      setResultVal(null);
      setErrorText(err instanceof Error ? err.message : 'Syntax ERROR');
    }
  };

  const handleStoVariable = (varName: keyof CalcMemory) => {
    let targetVal = resultVal;
    if (targetVal === null && expr.trim()) {
      try {
        targetVal = evaluateExpression(expr, angleMode, memory);
        setResultVal(targetVal);
      } catch {
        setErrorText('Syntax ERROR');
        setModifier('NONE');
        return;
      }
    }
    if (targetVal === null) targetVal = memory.Ans;
    setMemory((prev) => ({ ...prev, [varName]: targetVal as number }));
    setErrorText(null);
    setModifier('NONE');
  };

  const handleVarOrFunction = (
    normalAction: () => void,
    shiftAction?: () => void,
    alphaVar?: keyof CalcMemory
  ) => {
    if (modifier === 'STO' && alphaVar) {
      handleStoVariable(alphaVar);
      return;
    }
    if (modifier === 'ALPHA' && alphaVar) {
      insertToken(alphaVar);
      return;
    }
    if (modifier === 'SHIFT' && shiftAction) {
      shiftAction();
      return;
    }
    normalAction();
  };

  const handleSToD = () => {
    if (modifier === 'STO') {
      handleStoVariable('Y');
      return;
    }
    if (modifier === 'ALPHA') {
      insertToken('Y');
      return;
    }
    if (modifier === 'SHIFT') {
      // a b/c <-> d/c
      setDisplayFormat((prev) => (prev === 'mixed' ? 'exact' : 'mixed'));
      setModifier('NONE');
      return;
    }
    setDisplayFormat((prev) => (prev === 'decimal' ? 'exact' : 'decimal'));
  };

  const handleMPlus = () => {
    if (modifier === 'ALPHA') {
      insertToken('M');
      return;
    }
    let val = resultVal;
    if (val === null && expr.trim()) {
      try {
        val = evaluateExpression(expr, angleMode, memory);
        setResultVal(val);
      } catch {
        setErrorText('Syntax ERROR');
        setModifier('NONE');
        return;
      }
    }
    if (val === null) val = memory.Ans;
    const delta = modifier === 'SHIFT' ? -val : val;
    setMemory((prev) => ({ ...prev, M: prev.M + delta, Ans: val as number }));
    setModifier('NONE');
  };

  const getDisplayOutput = (): string => {
    if (errorText) return errorText;
    if (resultVal === null) return '';
    if (displayFormat === 'mixed') {
      return formatMixedFraction(resultVal) || formatDecimal(resultVal);
    }
    if (displayFormat === 'exact') {
      return formatExactSymbolic(resultVal) || formatDecimal(resultVal);
    }
    return formatDecimal(resultVal);
  };

  const handleCopyResult = async () => {
    const out = resultVal !== null ? formatDecimal(resultVal).replace('.', ',') : '';
    if (!out) return;
    try {
      await navigator.clipboard.writeText(out);
      setCopiedResult(true);
      window.setTimeout(() => setCopiedResult(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const moveHistory = (dir: 'up' | 'down') => {
    if (history.length === 0) return;
    const nextIdx =
      dir === 'up'
        ? Math.min(history.length - 1, historyIdx + 1)
        : Math.max(-1, historyIdx - 1);
    setHistoryIdx(nextIdx);
    if (nextIdx === -1) {
      setExpr('');
      setCursorPos(0);
      setResultVal(null);
    } else {
      const entry = history[nextIdx];
      setExpr(entry.expr);
      setCursorPos(entry.expr.length);
      setResultVal(entry.value);
      setErrorText(null);
    }
  };

  const renderedOutput = getDisplayOutput();

  return (
    <div
      className="fixed bottom-4 right-4 z-40 w-[336px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] overflow-y-auto select-none"
      style={{
        transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
      }}
      role="dialog"
      aria-label="Máy tính khoa học cầm tay mô phỏng"
    >
      <div className="bg-[#16171A] border border-slate-700 rounded-2xl shadow-2xl p-3.5 space-y-2.5 text-white">
        {/* Draggable Header */}
        <div
          onPointerDown={startDrag}
          className="flex items-center justify-between gap-2 cursor-move px-0.5 pt-0.5"
          title="Kéo để di chuyển vị trí máy tính"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-[11px] font-semibold tracking-wide text-slate-200 truncate">
              MÁY TÍNH KHOA HỌC · mô phỏng
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-mono text-slate-400">COMP</span>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Đóng máy tính cầm tay"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* White LCD Screen */}
        <div className="bg-[#F4F6F8] border border-slate-700 rounded-xl px-3 py-2.5 min-h-[104px] flex flex-col justify-between text-slate-900 relative">
          {/* LCD Top Indicators */}
          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-700">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAngleMode((m) => (m === 'DEG' ? 'RAD' : 'DEG'))}
                className="px-1 bg-slate-200/80 rounded hover:bg-slate-300 cursor-pointer"
                title="Nhấn để đổi Độ (D) / Radian (R)"
              >
                {angleMode === 'DEG' ? 'D' : 'R'}
              </button>
              <span>Math</span>
              {modifier !== 'NONE' && (
                <span className="px-1 rounded bg-amber-500 text-white text-[9px]">
                  {modifier}
                </span>
              )}
              {Math.abs(memory.M) > 1e-12 && (
                <span className="text-[9px] text-slate-600">M</span>
              )}
            </div>
            {resultVal !== null && !errorText && (
              <button
                type="button"
                onClick={handleCopyResult}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-700 hover:text-sky-900 cursor-pointer"
                title="Sao chép kết quả (dạng dấu phẩy VN)"
              >
                {copiedResult ? (
                  <>
                    <Check className="w-3 h-3" />
                    Đã chép
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Chép số
                  </>
                )}
              </button>
            )}
          </div>

          {showModeMenu ? (
            <div className="my-1.5 text-xs space-y-1 font-medium text-slate-800">
              <div className="text-[10px] text-slate-500">CHỌN ĐƠN VỊ GÓC:</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAngleMode('DEG');
                    setShowModeMenu(false);
                  }}
                  className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                    angleMode === 'DEG'
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white border-slate-300'
                  }`}
                >
                  1: Deg (Độ)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAngleMode('RAD');
                    setShowModeMenu(false);
                  }}
                  className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                    angleMode === 'RAD'
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-white border-slate-300'
                  }`}
                >
                  2: Rad (Radian)
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Expression Input Line */}
              <div className="font-mono-tabular text-sm text-slate-900 break-all min-h-[24px] py-1 leading-snug">
                <span>{expr.slice(0, cursorPos)}</span>
                <span className="inline-block w-[1.5px] h-4 bg-sky-700 align-middle mx-[0.5px] animate-pulse" />
                <span>{expr.slice(cursorPos)}</span>
              </div>

              {/* Result Output Line */}
              <div
                className={`text-right font-mono-tabular text-lg font-bold leading-tight min-h-[26px] truncate ${
                  errorText ? 'text-red-600 text-sm' : 'text-slate-900'
                }`}
              >
                {renderedOutput}
              </div>
            </>
          )}
        </div>

        {/* Row 0: SHIFT, ALPHA, D-Pad */}
        <div className="grid grid-cols-6 gap-1.5">
          <button
            type="button"
            onClick={() => setModifier((m) => (m === 'SHIFT' ? 'NONE' : 'SHIFT'))}
            className={`h-7 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
              modifier === 'SHIFT'
                ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-200'
                : 'bg-[#EAB308] hover:bg-amber-400 text-slate-950'
            }`}
          >
            SHIFT
          </button>
          <button
            type="button"
            onClick={() => setModifier((m) => (m === 'ALPHA' ? 'NONE' : 'ALPHA'))}
            className={`h-7 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
              modifier === 'ALPHA'
                ? 'bg-white text-slate-950 ring-2 ring-sky-300'
                : 'bg-[#D1D5DB] hover:bg-white text-slate-900'
            }`}
          >
            ALPHA
          </button>
          <button
            type="button"
            onClick={() => setCursorPos((p) => Math.max(0, p - 1))}
            className="h-7 rounded-md bg-[#2A2C32] hover:bg-[#363940] text-xs text-slate-200 cursor-pointer"
            aria-label="Di chuyển con trỏ sang trái"
          >
            ◀
          </button>
          <button
            type="button"
            onClick={() => moveHistory('up')}
            className="h-7 rounded-md bg-[#2A2C32] hover:bg-[#363940] text-xs text-slate-200 cursor-pointer"
            aria-label="Xem phép tính trước"
          >
            ▲
          </button>
          <button
            type="button"
            onClick={() => moveHistory('down')}
            className="h-7 rounded-md bg-[#2A2C32] hover:bg-[#363940] text-xs text-slate-200 cursor-pointer"
            aria-label="Xem phép tính sau"
          >
            ▼
          </button>
          <button
            type="button"
            onClick={() => setCursorPos((p) => Math.min(expr.length, p + 1))}
            className="h-7 rounded-md bg-[#2A2C32] hover:bg-[#363940] text-xs text-slate-200 cursor-pointer"
            aria-label="Di chuyển con trỏ sang phải"
          >
            ▶
          </button>
        </div>

        {/* Function Rows (4 rows x 5 cols) */}
        <div className="space-y-1">
          {/* Fn Row 1 */}
          <div className="grid grid-cols-5 gap-1.5">
            <CalcSubKey
              shiftLabel="SETUP"
              label="MODE"
              onClick={() => {
                setShowModeMenu((v) => !v);
                setModifier('NONE');
              }}
            />
            <CalcSubKey
              label="OPTN"
              onClick={() => {
                setShowModeMenu((v) => !v);
                setModifier('NONE');
              }}
            />
            <CalcSubKey
              shiftLabel="STO"
              label="RCL"
              onClick={() => {
                if (modifier === 'SHIFT') {
                  setModifier('STO');
                } else {
                  setModifier('ALPHA');
                }
              }}
            />
            <CalcSubKey
              shiftLabel="aᵇ/c⇔d/c"
              alphaLabel="Y"
              label="S⇔D"
              onClick={handleSToD}
            />
            <CalcSubKey
              shiftLabel="M−"
              alphaLabel="M"
              label="M+"
              onClick={handleMPlus}
            />
          </div>

          {/* Fn Row 2 */}
          <div className="grid grid-cols-5 gap-1.5">
            <CalcSubKey
              shiftLabel="□/□"
              label="□/□"
              onClick={() => insertToken('/')}
            />
            <CalcSubKey
              shiftLabel="³√□"
              label="√□"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('√(', 0),
                  () => insertToken('³√(', 0)
                )
              }
            />
            <CalcSubKey
              shiftLabel="x³"
              label="x²"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('²'),
                  () => insertToken('³')
                )
              }
            />
            <CalcSubKey
              shiftLabel="ⁿ√□"
              label="xⁿ"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('^'),
                  () => insertToken('nroot(,)', 2)
                )
              }
            />
            <CalcSubKey
              label="logₐb"
              onClick={() => insertToken('logbase(,)', 2)}
            />
          </div>

          {/* Fn Row 3 */}
          <div className="grid grid-cols-5 gap-1.5">
            <CalcSubKey
              shiftLabel="x!"
              alphaLabel="C"
              label="x⁻¹"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('^(-1)'),
                  () => insertToken('!'),
                  'C'
                )
              }
            />
            <CalcSubKey
              shiftLabel="10ˣ"
              label="log"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('log('),
                  () => insertToken('10^(')
                )
              }
            />
            <CalcSubKey
              shiftLabel="eˣ"
              label="ln"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('ln('),
                  () => insertToken('e^(')
                )
              }
            />
            <CalcSubKey
              alphaLabel="B"
              label="Abs"
              onClick={() =>
                handleVarOrFunction(() => insertToken('abs('), undefined, 'B')
              }
            />
            <CalcSubKey
              alphaLabel="A"
              label="(−)"
              onClick={() =>
                handleVarOrFunction(() => insertToken('-'), undefined, 'A')
              }
            />
          </div>

          {/* Fn Row 4 */}
          <div className="grid grid-cols-5 gap-1.5">
            <CalcSubKey
              shiftLabel="sin⁻¹"
              alphaLabel="D"
              label="sin"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('sin('),
                  () => insertToken('asin('),
                  'D'
                )
              }
            />
            <CalcSubKey
              shiftLabel="cos⁻¹"
              alphaLabel="E"
              label="cos"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('cos('),
                  () => insertToken('acos('),
                  'E'
                )
              }
            />
            <CalcSubKey
              shiftLabel="tan⁻¹"
              alphaLabel="F"
              label="tan"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('tan('),
                  () => insertToken('atan('),
                  'F'
                )
              }
            />
            <CalcSubKey
              shiftLabel="%"
              label="("
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('('),
                  () => insertToken('%')
                )
              }
            />
            <CalcSubKey
              alphaLabel="X"
              label=")"
              onClick={() =>
                handleVarOrFunction(() => insertToken(')'), undefined, 'X')
              }
            />
          </div>
        </div>

        {/* Numeric Keypad (4 rows x 5 cols) */}
        <div className="space-y-1.5 pt-1">
          {/* Row 1: 7 8 9 DEL AC */}
          <div className="grid grid-cols-5 gap-1.5">
            <NumKey label="7" onClick={() => insertToken('7')} />
            <NumKey label="8" onClick={() => insertToken('8')} />
            <NumKey
              shiftLabel="CLR"
              label="9"
              onClick={() => {
                if (modifier === 'SHIFT') {
                  setMemory(INITIAL_CALC_MEMORY);
                  setHistory([]);
                  handleAC();
                } else {
                  insertToken('9');
                }
              }}
            />
            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={handleDelete}
                className="h-9 rounded-lg bg-[#3A3D45] hover:bg-[#494D57] text-xs font-bold text-white cursor-pointer transition-colors"
              >
                DEL
              </button>
            </div>
            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={handleAC}
                className="h-9 rounded-lg bg-[#3A3D45] hover:bg-[#494D57] text-xs font-bold text-white cursor-pointer transition-colors"
              >
                AC
              </button>
            </div>
          </div>

          {/* Row 2: 4 5 6 × ÷ */}
          <div className="grid grid-cols-5 gap-1.5">
            <NumKey label="4" onClick={() => insertToken('4')} />
            <NumKey label="5" onClick={() => insertToken('5')} />
            <NumKey label="6" onClick={() => insertToken('6')} />
            <NumKey
              shiftLabel="nPr"
              label="×"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('×'),
                  () => insertToken('nPr')
                )
              }
            />
            <NumKey
              shiftLabel="nCr"
              label="÷"
              onClick={() =>
                handleVarOrFunction(
                  () => insertToken('÷'),
                  () => insertToken('nCr')
                )
              }
            />
          </div>

          {/* Row 3: 1 2 3 + − */}
          <div className="grid grid-cols-5 gap-1.5">
            <NumKey label="1" onClick={() => insertToken('1')} />
            <NumKey label="2" onClick={() => insertToken('2')} />
            <NumKey label="3" onClick={() => insertToken('3')} />
            <NumKey label="+" onClick={() => insertToken('+')} />
            <NumKey label="−" onClick={() => insertToken('−')} />
          </div>

          {/* Row 4: 0 . ×10^x Ans = */}
          <div className="grid grid-cols-5 gap-1.5">
            <NumKey label="0" onClick={() => insertToken('0')} />
            <NumKey label="." onClick={() => insertToken('.')} />
            <NumKey
              shiftLabel="π"
              alphaLabel="e"
              label="×10ˣ"
              textClass="text-xs"
              onClick={() => {
                if (modifier === 'SHIFT') insertToken('π');
                else if (modifier === 'ALPHA') insertToken('e');
                else insertToken('×10^');
              }}
            />
            <NumKey
              label="Ans"
              textClass="text-xs"
              onClick={() => insertToken('Ans')}
            />
            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={handleEvaluate}
                className="h-9 rounded-lg bg-[#EAB308] hover:bg-amber-400 text-base font-bold text-slate-950 cursor-pointer transition-colors"
              >
                =
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface CalcSubKeyProps {
  label: string;
  shiftLabel?: string;
  alphaLabel?: string;
  onClick: () => void;
}

const CalcSubKey: React.FC<CalcSubKeyProps> = ({
  label,
  shiftLabel,
  alphaLabel,
  onClick,
}) => (
  <div className="flex flex-col">
    <div className="flex items-center justify-between px-0.5 h-3 text-[8.5px] leading-none font-semibold">
      <span className="text-[#FBBF24] truncate">{shiftLabel || ''}</span>
      <span className="text-slate-400">{alphaLabel || ''}</span>
    </div>
    <button
      type="button"
      onClick={onClick}
      className="h-7 rounded-md bg-[#2A2C32] hover:bg-[#373A42] text-[11px] font-semibold text-white transition-colors cursor-pointer truncate px-1"
    >
      {label}
    </button>
  </div>
);

interface NumKeyProps {
  label: string;
  shiftLabel?: string;
  alphaLabel?: string;
  textClass?: string;
  onClick: () => void;
}

const NumKey: React.FC<NumKeyProps> = ({
  label,
  shiftLabel,
  alphaLabel,
  textClass = 'text-sm',
  onClick,
}) => (
  <div className="flex flex-col justify-end">
    {(shiftLabel || alphaLabel) && (
      <div className="flex items-center justify-between px-0.5 h-3 text-[8.5px] leading-none font-semibold">
        <span className="text-[#FBBF24]">{shiftLabel || ''}</span>
        <span className="text-slate-400">{alphaLabel || ''}</span>
      </div>
    )}
    <button
      type="button"
      onClick={onClick}
      className={`h-9 rounded-lg bg-white hover:bg-slate-100 font-bold text-slate-900 transition-colors cursor-pointer ${textClass}`}
    >
      {label}
    </button>
  </div>
);
