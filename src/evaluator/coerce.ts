import { XlError, isError, isLambda, isMatrix, type Matrix, type Scalar, type Value } from './types';

export const VALUE = () => new XlError('#VALUE!');

/** Top-left scalar of a value (implicit intersection for matrices). */
export function scalarOf(v: Value): Scalar {
  if (isMatrix(v)) return v.length && v[0].length ? v[0][0] : new XlError('#CALC!');
  if (isLambda(v)) return new XlError('#CALC!');
  return v;
}

export function toNumber(v: Value): number | XlError {
  const s = scalarOf(v);
  if (typeof s === 'number') return s;
  if (s === null) return 0;
  if (typeof s === 'boolean') return s ? 1 : 0;
  if (isError(s)) return s;
  const t = s.trim();
  if (t === '') return VALUE();
  const pct = t.endsWith('%');
  const n = Number(pct ? t.slice(0, -1) : t);
  return Number.isFinite(n) ? (pct ? n / 100 : n) : VALUE();
}

export function toBool(v: Value): boolean | XlError {
  const s = scalarOf(v);
  if (typeof s === 'boolean') return s;
  if (typeof s === 'number') return s !== 0;
  if (s === null) return false;
  if (isError(s)) return s;
  const u = s.toUpperCase();
  if (u === 'TRUE') return true;
  if (u === 'FALSE') return false;
  return VALUE();
}

export function toText(v: Value): string | XlError {
  const s = scalarOf(v);
  if (s === null) return '';
  if (isError(s)) return s;
  if (typeof s === 'boolean') return s ? 'TRUE' : 'FALSE';
  return String(s);
}

export function toMatrix(v: Value): Matrix {
  if (isMatrix(v)) return v;
  if (isLambda(v)) return [[new XlError('#CALC!')]];
  return [[v]];
}

/** All scalars of a value, row-major. */
export function flat(v: Value): Scalar[] {
  return toMatrix(v).flat();
}

export const dims = (m: Matrix) => [m.length, m.length ? m[0].length : 0] as const;

/** Element-wise op with Excel-style broadcasting (scalar, row or column vectors). */
export function lift2(a: Value, b: Value, op: (x: Scalar, y: Scalar) => Scalar): Value {
  if (!isMatrix(a) && !isMatrix(b)) return op(scalarOf(a), scalarOf(b));
  const A = toMatrix(a), B = toMatrix(b);
  const rows = Math.max(A.length, B.length), cols = Math.max(A[0]?.length ?? 0, B[0]?.length ?? 0);
  const get = (M: Matrix, i: number, j: number): Scalar => {
    const r = M.length === 1 ? 0 : i, c = M[0].length === 1 ? 0 : j;
    return r < M.length && c < M[0].length ? M[r][c] : new XlError('#N/A');
  };
  return Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => op(get(A, i, j), get(B, i, j))));
}

export function lift1(a: Value, op: (x: Scalar) => Scalar): Value {
  return isMatrix(a) ? a.map((r) => r.map(op)) : op(scalarOf(a));
}

/** Numeric unary function lifted over matrices. */
export function num1(a: Value, f: (x: number) => number | XlError): Value {
  return lift1(a, (x) => {
    const n = toNumber(x);
    if (isError(n)) return n;
    const r = f(n);
    return typeof r === 'number' && !Number.isFinite(r) ? new XlError('#NUM!') : r;
  });
}

/** Compare two scalars Excel-style: numbers < text < booleans; text case-insensitive. */
export function compareScalars(a: Scalar, b: Scalar): number {
  const rank = (x: Scalar) => (typeof x === 'number' ? 0 : typeof x === 'string' ? 1 : 2);
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : a < b ? -1 : 1;
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.toLowerCase(), y = b.toLowerCase();
    return x === y ? 0 : x < y ? -1 : 1;
  }
  return Number(a) - Number(b);
}
