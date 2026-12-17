export type AngleMode = 'DEG' | 'RAD';

export interface CalcMemory {
  Ans: number;
  M: number;
  A: number;
  B: number;
  C: number;
  D: number;
  E: number;
  F: number;
  X: number;
  Y: number;
}

export const INITIAL_CALC_MEMORY: CalcMemory = {
  Ans: 0,
  M: 0,
  A: 0,
  B: 0,
  C: 0,
  D: 0,
  E: 0,
  F: 0,
  X: 0,
  Y: 0,
};

type CalcToken =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

const CONST_AND_VARS = new Set([
  'π',
  'pi',
  'e',
  'Ans',
  'M',
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'X',
  'Y',
]);

const FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sqrt',
  'cbrt',
  'log',
  'ln',
  'abs',
  'logbase',
  'nroot',
]);

function isDigitOrDot(ch: string): boolean {
  return (ch >= '0' && ch <= '9') || ch === '.';
}

function isAlpha(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === 'π';
}

function tokenize(expr: string): CalcToken[] {
  const tokens: CalcToken[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1;
      continue;
    }

    if (isDigitOrDot(ch)) {
      let end = i;
      while (end < expr.length && isDigitOrDot(expr[end])) {
        end += 1;
      }
      // Scientific notation like 1e-5 if followed by digit
      if (
        (expr[end] === 'E' || expr[end] === 'e') &&
        end + 1 < expr.length &&
        (isDigitOrDot(expr[end + 1]) || expr[end + 1] === '-' || expr[end + 1] === '+')
      ) {
        const afterE = expr[end + 1];
        if (
          isDigitOrDot(afterE) ||
          (end + 2 < expr.length && isDigitOrDot(expr[end + 2]))
        ) {
          end += 1;
          if (expr[end] === '-' || expr[end] === '+') end += 1;
          while (end < expr.length && expr[end] >= '0' && expr[end] <= '9') {
            end += 1;
          }
        }
      }
      const numStr = expr.slice(i, end);
      const val = Number(numStr);
      if (Number.isNaN(val)) {
        throw new Error('Lỗi cú pháp số');
      }
      tokens.push({ type: 'num', value: val });
      i = end;
      continue;
    }

    if (expr.startsWith('×10^', i)) {
      tokens.push({ type: 'op', op: '*' });
      tokens.push({ type: 'num', value: 10 });
      tokens.push({ type: 'op', op: '^' });
      i += 4;
      continue;
    }

    if (expr.startsWith('Ans', i)) {
      tokens.push({ type: 'ident', name: 'Ans' });
      i += 3;
      continue;
    }

    if (expr.startsWith('nPr', i) || expr.startsWith('nCr', i)) {
      const opName = expr.slice(i, i + 3);
      tokens.push({ type: 'op', op: opName });
      i += 3;
      continue;
    }

    if (isAlpha(ch)) {
      let end = i;
      while (end < expr.length && isAlpha(expr[end])) {
        end += 1;
      }
      const word = expr.slice(i, end);
      if (FUNCTIONS.has(word) || CONST_AND_VARS.has(word)) {
        tokens.push({ type: 'ident', name: word });
      } else {
        // Split single-letter variables/constants if typed adjacent like 2π or XY
        for (const c of word) {
          tokens.push({ type: 'ident', name: c });
        }
      }
      i = end;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }

    if (ch === '×' || ch === '*') {
      tokens.push({ type: 'op', op: '*' });
      i += 1;
      continue;
    }

    if (ch === '÷' || ch === '/') {
      tokens.push({ type: 'op', op: '/' });
      i += 1;
      continue;
    }

    if (ch === '−' || ch === '-') {
      tokens.push({ type: 'op', op: '-' });
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '^' || ch === '!' || ch === '%') {
      tokens.push({ type: 'op', op: ch });
      i += 1;
      continue;
    }

    if (ch === '√') {
      tokens.push({ type: 'ident', name: 'sqrt' });
      i += 1;
      continue;
    }

    if (ch === '³' && expr[i + 1] === '√') {
      tokens.push({ type: 'ident', name: 'cbrt' });
      i += 2;
      continue;
    }

    if (ch === '²') {
      tokens.push({ type: 'op', op: '^' });
      tokens.push({ type: 'num', value: 2 });
      i += 1;
      continue;
    }

    if (ch === '³') {
      tokens.push({ type: 'op', op: '^' });
      tokens.push({ type: 'num', value: 3 });
      i += 1;
      continue;
    }

    throw new Error(`Ký tự không hợp lệ: ${ch}`);
  }

  // Insert implicit multiplication where appropriate
  const out: CalcToken[] = [];
  for (let k = 0; k < tokens.length; k++) {
    const cur = tokens[k];
    const prev = out[out.length - 1];
    if (prev) {
      const prevEndsValue =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !FUNCTIONS.has(prev.name)) ||
        (prev.type === 'op' && (prev.op === '!' || prev.op === '%'));

      const curStartsValue =
        cur.type === 'num' ||
        cur.type === 'lparen' ||
        cur.type === 'ident';

      if (prevEndsValue && curStartsValue) {
        out.push({ type: 'op', op: '*' });
      }
    }
    out.push(cur);
  }

  return out;
}

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error('Math ERROR');
  }
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

function nPr(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n || n > 170) {
    throw new Error('Math ERROR');
  }
  let res = 1;
  for (let i = 0; i < r; i++) res *= n - i;
  return res;
}

function nCr(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n || n > 170) {
    throw new Error('Math ERROR');
  }
  const k = Math.min(r, n - r);
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (n - k + i)) / i;
  }
  return Math.round(res);
}

export function evaluateExpression(
  rawExpr: string,
  angleMode: AngleMode,
  memory: CalcMemory
): number {
  const cleaned = rawExpr.trim();
  if (!cleaned) {
    throw new Error('Trống');
  }

  // Auto-close unmatched left parentheses like standard Casio calculators
  let openCount = 0;
  for (const ch of cleaned) {
    if (ch === '(') openCount += 1;
    else if (ch === ')') openCount -= 1;
  }
  const balanced = openCount > 0 ? cleaned + ')'.repeat(openCount) : cleaned;

  const tokens = tokenize(balanced);
  let pos = 0;

  const peek = (): CalcToken | undefined => tokens[pos];
  const consume = (): CalcToken => {
    const t = tokens[pos];
    pos += 1;
    return t;
  };

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const fromRad = (rad: number) => (rad * 180) / Math.PI;

  function parseExpression(): number {
    let left = parseTerm();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.op === '+' || t.op === '-')) {
        consume();
        const right = parseTerm();
        left = t.op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseCombinatorics();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.op === '*' || t.op === '/')) {
        consume();
        const right = parseCombinatorics();
        if (t.op === '/') {
          if (Math.abs(right) < 1e-15) throw new Error('Math ERROR');
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseCombinatorics(): number {
    let left = parseUnary();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.op === 'nPr' || t.op === 'nCr')) {
        consume();
        const right = parseUnary();
        left = t.op === 'nPr' ? nPr(left, right) : nCr(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): number {
    const t = peek();
    if (t?.type === 'op' && (t.op === '+' || t.op === '-')) {
      consume();
      const val = parseUnary();
      return t.op === '-' ? -val : val;
    }
    return parsePower();
  }

  function parsePower(): number {
    let base = parsePostfix();
    const t = peek();
    if (t?.type === 'op' && t.op === '^') {
      consume();
      const exp = parseUnary();
      const res = Math.pow(base, exp);
      if (!Number.isFinite(res)) throw new Error('Math ERROR');
      base = res;
    }
    return base;
  }

  function parsePostfix(): number {
    let val = parsePrimary();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && t.op === '!') {
        consume();
        val = factorial(val);
      } else if (t?.type === 'op' && t.op === '%') {
        consume();
        val = val / 100;
      } else {
        break;
      }
    }
    return val;
  }

  function parsePrimary(): number {
    const t = peek();
    if (!t) throw new Error('Syntax ERROR');

    if (t.type === 'num') {
      consume();
      return t.value;
    }

    if (t.type === 'lparen') {
      consume();
      const val = parseExpression();
      const close = peek();
      if (close?.type === 'rparen') {
        consume();
      } else {
        throw new Error('Syntax ERROR');
      }
      return val;
    }

    if (t.type === 'ident') {
      consume();
      const name = t.name;

      if (name === 'π' || name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (name === 'Ans') return memory.Ans;
      if (name in memory) return memory[name as keyof CalcMemory];

      if (FUNCTIONS.has(name)) {
        const next = peek();
        let arg1: number;
        let arg2: number | undefined;

        if (next?.type === 'lparen') {
          consume();
          arg1 = parseExpression();
          if (peek()?.type === 'comma') {
            consume();
            arg2 = parseExpression();
          }
          if (peek()?.type === 'rparen') {
            consume();
          } else {
            throw new Error('Syntax ERROR');
          }
        } else {
          // Support shorthand like √9 or sin 30
          arg1 = parseUnary();
        }

        switch (name) {
          case 'sqrt':
            if (arg1 < 0) throw new Error('Math ERROR');
            return Math.sqrt(arg1);
          case 'cbrt':
            return Math.cbrt(arg1);
          case 'abs':
            return Math.abs(arg1);
          case 'log':
            if (arg1 <= 0) throw new Error('Math ERROR');
            return Math.log10(arg1);
          case 'ln':
            if (arg1 <= 0) throw new Error('Math ERROR');
            return Math.log(arg1);
          case 'logbase': {
            if (arg2 === undefined || arg1 <= 0 || arg1 === 1 || arg2 <= 0) {
              throw new Error('Math ERROR');
            }
            return Math.log(arg2) / Math.log(arg1);
          }
          case 'nroot': {
            if (arg2 === undefined || arg1 === 0) throw new Error('Math ERROR');
            if (arg2 < 0 && (!Number.isInteger(arg1) || Math.abs(arg1) % 2 === 0)) {
              throw new Error('Math ERROR');
            }
            if (arg2 < 0) return -Math.pow(-arg2, 1 / arg1);
            return Math.pow(arg2, 1 / arg1);
          }
          case 'sin': {
            const rad = angleMode === 'DEG' ? toRad(arg1) : arg1;
            const res = Math.sin(rad);
            return Math.abs(res) < 1e-12 ? 0 : res;
          }
          case 'cos': {
            const rad = angleMode === 'DEG' ? toRad(arg1) : arg1;
            const res = Math.cos(rad);
            return Math.abs(res) < 1e-12 ? 0 : res;
          }
          case 'tan': {
            const rad = angleMode === 'DEG' ? toRad(arg1) : arg1;
            if (Math.abs(Math.cos(rad)) < 1e-12) throw new Error('Math ERROR');
            const res = Math.tan(rad);
            return Math.abs(res) < 1e-12 ? 0 : res;
          }
          case 'asin': {
            if (arg1 < -1 || arg1 > 1) throw new Error('Math ERROR');
            const r = Math.asin(arg1);
            return angleMode === 'DEG' ? fromRad(r) : r;
          }
          case 'acos': {
            if (arg1 < -1 || arg1 > 1) throw new Error('Math ERROR');
            const r = Math.acos(arg1);
            return angleMode === 'DEG' ? fromRad(r) : r;
          }
          case 'atan': {
            const r = Math.atan(arg1);
            return angleMode === 'DEG' ? fromRad(r) : r;
          }
          default:
            throw new Error('Syntax ERROR');
        }
      }
    }

    throw new Error('Syntax ERROR');
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Syntax ERROR');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Math ERROR');
  }
  return Math.abs(result) < 1e-13 ? 0 : result;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function approximateFraction(val: number, maxDen = 1000): { num: number; den: number } | null {
  if (!Number.isFinite(val)) return null;
  const sign = val < 0 ? -1 : 1;
  const x = Math.abs(val);

  if (Math.abs(x - Math.round(x)) < 1e-10) {
    return { num: sign * Math.round(x), den: 1 };
  }

  let h1 = 1;
  let h0 = 0;
  let k1 = 0;
  let k0 = 1;
  let b = x;
  for (let i = 0; i < 20; i++) {
    const a = Math.floor(b);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > maxDen) break;
    h0 = h1;
    h1 = h2;
    k0 = k1;
    k1 = k2;
    const frac = b - a;
    if (frac < 1e-11) break;
    b = 1 / frac;
  }

  if (k1 === 0) return null;
  if (Math.abs(x - h1 / k1) < 1e-9) {
    const d = gcd(h1, k1);
    return { num: (sign * h1) / d, den: k1 / d };
  }
  return null;
}

export function formatDecimal(val: number): string {
  if (!Number.isFinite(val)) return 'Math ERROR';
  if (Math.abs(val) < 1e-13) return '0';
  if (Math.abs(val) >= 1e10 || (Math.abs(val) > 0 && Math.abs(val) < 1e-6)) {
    return val.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Number(val.toPrecision(10));
  return String(rounded);
}

export function formatExactSymbolic(val: number): string | null {
  if (!Number.isFinite(val) || Math.abs(val) < 1e-13) return null;

  // Check clean fraction p/q
  const frac = approximateFraction(val, 500);
  if (frac) {
    if (frac.den === 1) return null; // Integer already clean
    return `${frac.num}/${frac.den}`;
  }

  // Check clean radical k*sqrt(m)/d for common classroom radicals
  const radicals = [2, 3, 5, 6, 7, 10, 11, 13, 15];
  for (const m of radicals) {
    const ratio = val / Math.sqrt(m);
    const rf = approximateFraction(ratio, 48);
    if (rf && rf.num !== 0) {
      const signStr = rf.num < 0 ? '-' : '';
      const absNum = Math.abs(rf.num);
      const coef = absNum === 1 ? '' : String(absNum);
      if (rf.den === 1) {
        return `${signStr}${coef}√${m}`;
      }
      return `${signStr}${coef}√${m}/${rf.den}`;
    }
  }

  // Check multiples of pi
  const piFrac = approximateFraction(val / Math.PI, 48);
  if (piFrac && piFrac.num !== 0) {
    const signStr = piFrac.num < 0 ? '-' : '';
    const absNum = Math.abs(piFrac.num);
    const coef = absNum === 1 ? '' : String(absNum);
    if (piFrac.den === 1) return `${signStr}${coef}π`;
    return `${signStr}${coef}π/${piFrac.den}`;
  }

  return null;
}

export function formatMixedFraction(val: number): string | null {
  const frac = approximateFraction(val, 500);
  if (!frac || frac.den === 1) return null;
  if (Math.abs(frac.num) > frac.den) {
    const sign = frac.num < 0 ? '-' : '';
    const absNum = Math.abs(frac.num);
    const whole = Math.floor(absNum / frac.den);
    const rem = absNum % frac.den;
    if (rem === 0) return `${sign}${whole}`;
    return `${sign}${whole} ${rem}/${frac.den}`;
  }
  return `${frac.num}/${frac.den}`;
}
