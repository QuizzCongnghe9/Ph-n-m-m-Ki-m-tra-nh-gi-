export const GRAPH_CANVAS_WIDTH = 860;
export const GRAPH_CANVAS_HEIGHT = 520;

export interface GraphCurve {
  id: string;
  rawExpr: string;
  color: string;
  visible: boolean;
  label?: string;
}

export interface GraphParam {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
}

export interface GraphViewBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface GraphTracePoint {
  x: number;
  y: number;
  curveId: string;
  color: string;
  expr: string;
}

export interface InteractiveGraphDoc {
  curves: GraphCurve[];
  params: GraphParam[];
  view: GraphViewBounds;
  showGrid: boolean;
  tracePoint?: GraphTracePoint | null;
}

export const GRAPH_CURVE_PALETTE = [
  '#2563EB', // Royal blue
  '#DC2626', // Crimson red
  '#059669', // Emerald
  '#D97706', // Amber
  '#7C3AED', // Violet
  '#0891B2', // Cyan
];

// --- Safe Recursive-Descent Math Expression Parser ---

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' };

type AstNode =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '+' | '-'; arg: AstNode }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: AstNode; right: AstNode }
  | { kind: 'call'; fn: string; arg: AstNode };

const KNOWN_FUNCS = new Set([
  'sin',
  'cos',
  'tan',
  'cot',
  'sqrt',
  'abs',
  'ln',
  'log',
  'exp',
  'asin',
  'acos',
  'atan',
]);

const RESERVED_CONSTANTS = new Set(['x', 'pi', 'e']);

export function normalizeRawMathInput(raw: string): string {
  let s = raw.trim();
  // Strip optional LHS like "y = ..." or "f(x) = ..." or "g(x)="
  const eqIdx = s.indexOf('=');
  if (eqIdx !== -1) {
    const lhs = s.slice(0, eqIdx).trim();
    if (/^(y|[a-zA-Z]\s*\(\s*x\s*\)|[a-zA-Z]\d*)$/i.test(lhs)) {
      s = s.slice(eqIdx + 1).trim();
    }
  }
  s = s
    .replace(/\$/g, '')
    .replace(/\\left|\\right/g, '')
    .replace(/\\cdot|\\times|×|·/g, '*')
    .replace(/\\div|÷/g, '/')
    .replace(/−|–/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π|\\pi\b/gi, 'pi')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))')
    .replace(/\\(sin|cos|tan|cot|ln|log|exp|asin|acos|atan)\b/g, '$1')
    .replace(/\|([^|]+)\|/g, 'abs($1)')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')');

  // Expand shorthand trig without parens like "sinx", "cosx", "sin2x"
  s = s.replace(/\b(sin|cos|tan|cot|ln|log|sqrt|abs|exp)\s*x\b/g, '$1(x)');
  return s.trim();
}

function tokenizeMath(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = expr.length;

  while (i < n) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < n && /\d/.test(expr[i + 1]))) {
      let end = i;
      let seenDot = false;
      while (end < n) {
        const c = expr[end];
        if (c >= '0' && c <= '9') {
          end++;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          end++;
        } else {
          break;
        }
      }
      const val = Number(expr.slice(i, end));
      if (!Number.isFinite(val)) throw new Error('Số không hợp lệ');
      tokens.push({ type: 'num', value: val });
      i = end;
      continue;
    }

    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      let end = i;
      while (end < n && /[a-zA-Z]/.test(expr[end])) {
        end++;
      }
      const word = expr.slice(i, end);
      const lower = word.toLowerCase();
      if (KNOWN_FUNCS.has(lower) || lower === 'pi') {
        tokens.push({ type: 'id', value: lower });
      } else if (word.length > 1) {
        // Check if word ends with a known function like "Asin" -> "A", "sin"
        let matchedPrefix = false;
        for (const fn of KNOWN_FUNCS) {
          if (lower.endsWith(fn) && lower.length > fn.length) {
            const prefix = word.slice(0, word.length - fn.length);
            for (const c of prefix) {
              tokens.push({ type: 'id', value: c });
            }
            tokens.push({ type: 'id', value: fn });
            matchedPrefix = true;
            break;
          }
        }
        if (!matchedPrefix) {
          for (const c of word) {
            tokens.push({ type: 'id', value: c });
          }
        }
      } else {
        tokens.push({ type: 'id', value: word });
      }
      i = end;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (ch === '(' || ch === '[') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }

    if (ch === ')' || ch === ']') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }

    throw new Error(`Ký tự không hợp lệ: "${ch}"`);
  }

  // Insert implicit multiplication tokens
  const withMul: Token[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const curr = tokens[k];
    if (k > 0) {
      const prev = tokens[k - 1];
      const prevCanEndValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'id' && !KNOWN_FUNCS.has(prev.value));
      const currCanStartValue =
        curr.type === 'num' || curr.type === 'lparen' || curr.type === 'id';

      if (prevCanEndValue && currCanStartValue) {
        withMul.push({ type: 'op', value: '*' });
      }
    }
    withMul.push(curr);
  }
  return withMul;
}

export interface CompiledMathExpr {
  ast: AstNode | null;
  params: string[];
  error?: string;
}

export function compileMathExpression(rawExpr: string): CompiledMathExpr {
  const normalized = normalizeRawMathInput(rawExpr);
  if (!normalized) {
    return { ast: null, params: [], error: 'Biểu thức trống' };
  }

  try {
    const tokens = tokenizeMath(normalized);
    if (tokens.length === 0) {
      return { ast: null, params: [], error: 'Biểu thức trống' };
    }

    let pos = 0;
    const discoveredParams = new Set<string>();

    const peek = (): Token | undefined => tokens[pos];
    const consume = (): Token => tokens[pos++];

    const parseExpr = (): AstNode => parseAddSub();

    const parseAddSub = (): AstNode => {
      let node = parseMulDiv();
      while (true) {
        const t = peek();
        if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
          consume();
          const right = parseMulDiv();
          node = { kind: 'bin', op: t.value, left: node, right };
        } else {
          break;
        }
      }
      return node;
    };

    const parseMulDiv = (): AstNode => {
      let node = parseUnary();
      while (true) {
        const t = peek();
        if (t && t.type === 'op' && (t.value === '*' || t.value === '/')) {
          consume();
          const right = parseUnary();
          node = { kind: 'bin', op: t.value, left: node, right };
        } else {
          break;
        }
      }
      return node;
    };

    const parseUnary = (): AstNode => {
      const t = peek();
      if (t && t.type === 'op' && (t.value === '+' || t.value === '-')) {
        consume();
        return { kind: 'unary', op: t.value, arg: parseUnary() };
      }
      return parsePower();
    };

    const parsePower = (): AstNode => {
      const base = parsePrimary();
      const t = peek();
      if (t && t.type === 'op' && t.value === '^') {
        consume();
        const exponent = parseUnary();
        return { kind: 'bin', op: '^', left: base, right: exponent };
      }
      return base;
    };

    const parsePrimary = (): AstNode => {
      const t = peek();
      if (!t) throw new Error('Thiếu toán hạng');

      if (t.type === 'num') {
        consume();
        return { kind: 'num', value: t.value };
      }

      if (t.type === 'lparen') {
        consume();
        const inner = parseExpr();
        const close = peek();
        if (!close || close.type !== 'rparen') {
          throw new Error('Thiếu dấu ngoặc đóng ")"');
        }
        consume();
        return inner;
      }

      if (t.type === 'id') {
        consume();
        if (KNOWN_FUNCS.has(t.value)) {
          const next = peek();
          if (next && next.type === 'lparen') {
            consume();
            const arg = parseExpr();
            const close = peek();
            if (!close || close.type !== 'rparen') {
              throw new Error(`Thiếu ")" sau hàm ${t.value}`);
            }
            consume();
            return { kind: 'call', fn: t.value, arg };
          }
          // Support "sin x" without parens
          const arg = parsePower();
          return { kind: 'call', fn: t.value, arg };
        }
        const name = t.value === 'X' ? 'x' : t.value;
        if (!RESERVED_CONSTANTS.has(name.toLowerCase())) {
          discoveredParams.add(name);
        }
        return { kind: 'var', name };
      }

      throw new Error('Cú pháp biểu thức chưa hợp lệ');
    };

    const ast = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Dư ký tự trong biểu thức');
    }

    return {
      ast,
      params: Array.from(discoveredParams),
    };
  } catch (err) {
    return {
      ast: null,
      params: [],
      error: err instanceof Error ? err.message : 'Lỗi phân tích hàm số',
    };
  }
}

export function evalMathAst(
  node: AstNode,
  x: number,
  paramMap: Record<string, number>
): number {
  switch (node.kind) {
    case 'num':
      return node.value;
    case 'var': {
      const lower = node.name.toLowerCase();
      if (lower === 'x') return x;
      if (lower === 'pi') return Math.PI;
      if (node.name === 'e') return Math.E;
      if (node.name in paramMap) return paramMap[node.name];
      if (lower in paramMap) return paramMap[lower];
      return 1;
    }
    case 'unary': {
      const v = evalMathAst(node.arg, x, paramMap);
      return node.op === '-' ? -v : v;
    }
    case 'bin': {
      const l = evalMathAst(node.left, x, paramMap);
      const r = evalMathAst(node.right, x, paramMap);
      if (!Number.isFinite(l) || !Number.isFinite(r)) return NaN;
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return Math.abs(r) < 1e-12 ? NaN : l / r;
        case '^': {
          // Handle odd integer roots of negative numbers cleanly like x^(1/3)
          if (l < 0 && !Number.isInteger(r)) {
            return NaN;
          }
          return Math.pow(l, r);
        }
      }
      return NaN;
    }
    case 'call': {
      const a = evalMathAst(node.arg, x, paramMap);
      if (!Number.isFinite(a)) return NaN;
      switch (node.fn) {
        case 'sin':
          return Math.sin(a);
        case 'cos':
          return Math.cos(a);
        case 'tan': {
          const c = Math.cos(a);
          return Math.abs(c) < 1e-7 ? NaN : Math.tan(a);
        }
        case 'cot': {
          const s = Math.sin(a);
          return Math.abs(s) < 1e-7 ? NaN : Math.cos(a) / s;
        }
        case 'sqrt':
          return a < 0 ? NaN : Math.sqrt(a);
        case 'abs':
          return Math.abs(a);
        case 'ln':
          return a <= 0 ? NaN : Math.log(a);
        case 'log':
          return a <= 0 ? NaN : Math.log10(a);
        case 'exp':
          return Math.exp(a);
        case 'asin':
          return Math.asin(a);
        case 'acos':
          return Math.acos(a);
        case 'atan':
          return Math.atan(a);
      }
      return NaN;
    }
  }
}

export function syncParamsForCurves(
  curves: GraphCurve[],
  existingParams: GraphParam[]
): GraphParam[] {
  const map = new Map<string, GraphParam>();
  for (const p of existingParams) {
    map.set(p.name, p);
  }
  const usedNames: string[] = [];
  const seen = new Set<string>();
  for (const c of curves) {
    const compiled = compileMathExpression(c.rawExpr);
    for (const pName of compiled.params) {
      if (!seen.has(pName)) {
        seen.add(pName);
        usedNames.push(pName);
      }
    }
  }
  return usedNames.map((name) => {
    const existing = map.get(name);
    if (existing) return existing;
    return {
      name,
      value: name === 'B' || name === 'b' || name === 'c' ? 0 : 1,
      min: -10,
      max: 10,
      step: 0.1,
    };
  });
}

export function createDefaultGraphDoc(): InteractiveGraphDoc {
  return {
    curves: [
      { id: 'c1', rawExpr: 'y = x^2 - 3', color: GRAPH_CURVE_PALETTE[0], visible: true },
      { id: 'c2', rawExpr: 'y = A sin(x) + B', color: GRAPH_CURVE_PALETTE[1], visible: true },
    ],
    params: [
      { name: 'A', value: 1.5, min: -5, max: 5, step: 0.1 },
      { name: 'B', value: 0, min: -5, max: 5, step: 0.1 },
    ],
    view: { xMin: -6.5, xMax: 6.5, yMin: -4.2, yMax: 4.2 },
    showGrid: true,
    tracePoint: null,
  };
}

// --- Coordinate Transforms & Nice Grid Step ---

export function graphWorldToScreen(
  wx: number,
  wy: number,
  view: GraphViewBounds,
  width = GRAPH_CANVAS_WIDTH,
  height = GRAPH_CANVAS_HEIGHT
): { x: number; y: number } {
  const x = ((wx - view.xMin) / (view.xMax - view.xMin)) * width;
  const y = ((view.yMax - wy) / (view.yMax - view.yMin)) * height;
  return { x, y };
}

export function graphScreenToWorld(
  sx: number,
  sy: number,
  view: GraphViewBounds,
  width = GRAPH_CANVAS_WIDTH,
  height = GRAPH_CANVAS_HEIGHT
): { x: number; y: number } {
  const x = view.xMin + (sx / width) * (view.xMax - view.xMin);
  const y = view.yMax - (sy / height) * (view.yMax - view.yMin);
  return { x, y };
}

function chooseNiceStep(range: number, targetTicks: number): number {
  const raw = Math.abs(range) / Math.max(1, targetTicks);
  const pow10 = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow10;
  let stepNorm = 1;
  if (norm >= 5) stepNorm = 5;
  else if (norm >= 2) stepNorm = 2;
  else if (norm >= 1) stepNorm = 1;
  return stepNorm * pow10;
}

function formatAxisNumber(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  const rounded = Math.round(v * 1000) / 1000;
  return String(rounded);
}

export function findNearestCurveTrace(
  doc: InteractiveGraphDoc,
  sx: number,
  sy: number,
  maxPixelDist = 28
): GraphTracePoint | null {
  const { view } = doc;
  const paramMap: Record<string, number> = {};
  for (const p of doc.params) paramMap[p.name] = p.value;

  const worldPt = graphScreenToWorld(sx, sy, view);
  let best: GraphTracePoint | null = null;
  let bestDist = maxPixelDist;

  for (const curve of doc.curves) {
    if (!curve.visible) continue;
    const compiled = compileMathExpression(curve.rawExpr);
    if (!compiled.ast) continue;
    const wy = evalMathAst(compiled.ast, worldPt.x, paramMap);
    if (!Number.isFinite(wy)) continue;
    const sp = graphWorldToScreen(worldPt.x, wy, view);
    const d = Math.abs(sp.y - sy);
    if (d <= bestDist) {
      bestDist = d;
      best = {
        x: worldPt.x,
        y: wy,
        curveId: curve.id,
        color: curve.color,
        expr: curve.rawExpr,
      };
    }
  }
  return best;
}

export function renderInteractiveGraphToCanvas(
  ctx: CanvasRenderingContext2D,
  doc: InteractiveGraphDoc,
  options?: { forExport?: boolean; width?: number; height?: number }
): void {
  const W = options?.width ?? GRAPH_CANVAS_WIDTH;
  const H = options?.height ?? GRAPH_CANVAS_HEIGHT;
  const { view, showGrid, curves, params, tracePoint } = doc;

  const paramMap: Record<string, number> = {};
  for (const p of params) paramMap[p.name] = p.value;

  // Background
  ctx.save();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  const majorStepX = chooseNiceStep(view.xMax - view.xMin, 9);
  const majorStepY = chooseNiceStep(view.yMax - view.yMin, 7);

  // Minor & Major Grid
  if (showGrid) {
    const minorStepX = majorStepX / 4;
    const minorStepY = majorStepY / 4;

    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const startMinorX = Math.floor(view.xMin / minorStepX) * minorStepX;
    for (let x = startMinorX; x <= view.xMax; x += minorStepX) {
      const sx = graphWorldToScreen(x, 0, view, W, H).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, H);
    }
    const startMinorY = Math.floor(view.yMin / minorStepY) * minorStepY;
    for (let y = startMinorY; y <= view.yMax; y += minorStepY) {
      const sy = graphWorldToScreen(0, y, view, W, H).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(W, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const startMajorX = Math.floor(view.xMin / majorStepX) * majorStepX;
    for (let x = startMajorX; x <= view.xMax; x += majorStepX) {
      const sx = graphWorldToScreen(x, 0, view, W, H).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, H);
    }
    const startMajorY = Math.floor(view.yMin / majorStepY) * majorStepY;
    for (let y = startMajorY; y <= view.yMax; y += majorStepY) {
      const sy = graphWorldToScreen(0, y, view, W, H).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(W, sy);
    }
    ctx.stroke();
  }

  // Coordinate Axes (Ox & Oy)
  const origin = graphWorldToScreen(0, 0, view, W, H);
  const axisXClamped = Math.max(18, Math.min(W - 18, origin.x));
  const axisYClamped = Math.max(18, Math.min(H - 18, origin.y));
  const showOxLine = origin.y >= -10 && origin.y <= H + 10;
  const showOyLine = origin.x >= -10 && origin.x <= W + 10;

  ctx.strokeStyle = '#334155';
  ctx.fillStyle = '#334155';
  ctx.lineWidth = 1.6;

  if (showOxLine) {
    ctx.beginPath();
    ctx.moveTo(0, origin.y);
    ctx.lineTo(W - 4, origin.y);
    ctx.stroke();
    // Arrow X
    ctx.beginPath();
    ctx.moveTo(W - 2, origin.y);
    ctx.lineTo(W - 10, origin.y - 4);
    ctx.lineTo(W - 10, origin.y + 4);
    ctx.closePath();
    ctx.fill();
  }

  if (showOyLine) {
    ctx.beginPath();
    ctx.moveTo(origin.x, H);
    ctx.lineTo(origin.x, 4);
    ctx.stroke();
    // Arrow Y
    ctx.beginPath();
    ctx.moveTo(origin.x, 2);
    ctx.lineTo(origin.x - 4, 10);
    ctx.lineTo(origin.x + 4, 10);
    ctx.closePath();
    ctx.fill();
  }

  // Axis Ticks & Numbers
  ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#475569';
  const startMajorX = Math.floor(view.xMin / majorStepX) * majorStepX;
  for (let x = startMajorX; x <= view.xMax; x += majorStepX) {
    if (Math.abs(x) < majorStepX * 0.05) continue;
    const sx = graphWorldToScreen(x, 0, view, W, H).x;
    if (sx < 18 || sx > W - 26) continue;
    if (showOxLine) {
      ctx.beginPath();
      ctx.moveTo(sx, origin.y - 3);
      ctx.lineTo(sx, origin.y + 3);
      ctx.stroke();
    }
    const label = formatAxisNumber(x);
    ctx.textAlign = 'center';
    ctx.textBaseline = origin.y > H - 24 ? 'bottom' : 'top';
    const ty = origin.y > H - 24 ? axisYClamped - 6 : axisYClamped + 6;
    ctx.fillText(label, sx, ty);
  }

  const startMajorY = Math.floor(view.yMin / majorStepY) * majorStepY;
  for (let y = startMajorY; y <= view.yMax; y += majorStepY) {
    if (Math.abs(y) < majorStepY * 0.05) continue;
    const sy = graphWorldToScreen(0, y, view, W, H).y;
    if (sy < 24 || sy > H - 18) continue;
    if (showOyLine) {
      ctx.beginPath();
      ctx.moveTo(origin.x - 3, sy);
      ctx.lineTo(origin.x + 3, sy);
      ctx.stroke();
    }
    const label = formatAxisNumber(y);
    ctx.textAlign = origin.x < 34 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    const tx = origin.x < 34 ? axisXClamped + 6 : axisXClamped - 6;
    ctx.fillText(label, tx, sy);
  }

  if (showOxLine && showOyLine) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('O', origin.x - 6, origin.y + 6);
  }
  if (showOxLine) {
    ctx.font = 'italic 700 13px "Times New Roman", serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('x', W - 10, Math.max(20, origin.y - 6));
  }
  if (showOyLine) {
    ctx.font = 'italic 700 13px "Times New Roman", serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('y', Math.min(W - 18, origin.x + 8), 6);
  }

  // Plot Curves
  const sampleCount = Math.max(400, Math.round(W * 1.25));
  for (const curve of curves) {
    if (!curve.visible) continue;
    const compiled = compileMathExpression(curve.rawExpr);
    if (!compiled.ast) continue;

    ctx.save();
    ctx.strokeStyle = curve.color;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();

    let penDown = false;
    let prevSy: number | null = null;
    for (let i = 0; i <= sampleCount; i++) {
      const sx = (i / sampleCount) * W;
      const wx = view.xMin + (i / sampleCount) * (view.xMax - view.xMin);
      const wy = evalMathAst(compiled.ast, wx, paramMap);

      if (!Number.isFinite(wy)) {
        penDown = false;
        prevSy = null;
        continue;
      }

      const sy = ((view.yMax - wy) / (view.yMax - view.yMin)) * H;

      // Guard vertical asymptote jump (e.g. 1/x, tan x)
      if (prevSy !== null && Math.abs(sy - prevSy) > H * 0.72) {
        penDown = false;
      }

      if (sy < -H * 2 || sy > H * 3) {
        penDown = false;
        prevSy = sy;
        continue;
      }

      if (!penDown) {
        ctx.moveTo(sx, sy);
        penDown = true;
      } else {
        ctx.lineTo(sx, sy);
      }
      prevSy = sy;
    }
    ctx.stroke();
    ctx.restore();
  }

  // Trace Cursor Dot & Readout
  if (tracePoint && !options?.forExport) {
    const sp = graphWorldToScreen(tracePoint.x, tracePoint.y, view, W, H);
    if (sp.x >= 0 && sp.x <= W && sp.y >= 0 && sp.y <= H) {
      ctx.save();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sp.x, 0);
      ctx.lineTo(sp.x, H);
      ctx.moveTo(0, sp.y);
      ctx.lineTo(W, sp.y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = tracePoint.color;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const text = `(${tracePoint.x.toFixed(2)}, ${tracePoint.y.toFixed(2)})`;
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      const tw = ctx.measureText(text).width + 14;
      const bx = Math.min(W - tw - 8, Math.max(8, sp.x + 10));
      const by = Math.max(8, sp.y - 28);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 22, 6);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 7, by + 11);
      ctx.restore();
    }
  }

  // Equation Legend Box on PNG Export (or crisp corner badge)
  if (options?.forExport) {
    const visibleCurves = curves.filter((c) => c.visible && compileMathExpression(c.rawExpr).ast);
    if (visibleCurves.length > 0 || params.length > 0) {
      ctx.save();
      ctx.font = '600 12px "IBM Plex Mono", monospace';
      const lines: Array<{ text: string; color: string }> = visibleCurves.map((c) => ({
        text: c.rawExpr.includes('=') ? c.rawExpr : `y = ${c.rawExpr}`,
        color: c.color,
      }));
      if (params.length > 0) {
        lines.push({
          text: params.map((p) => `${p.name} = ${Number(p.value.toFixed(2))}`).join(', '),
          color: '#475569',
        });
      }
      const maxTw = Math.max(...lines.map((l) => ctx.measureText(l.text).width), 80);
      const boxW = Math.min(W - 24, maxTw + 30);
      const boxH = lines.length * 20 + 14;
      const bx = W - boxW - 14;
      const by = 14;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 8);
      ctx.fill();
      ctx.stroke();

      lines.forEach((l, idx) => {
        const ly = by + 17 + idx * 20;
        ctx.fillStyle = l.color;
        ctx.beginPath();
        ctx.arc(bx + 12, ly, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(l.text, bx + 22, ly);
      });
      ctx.restore();
    }
  }

  ctx.restore();
}
