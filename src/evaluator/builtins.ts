/** Eager built-in functions (Layer 1 core HEOR + Layer 2 modern Excel). Lazy ones live in evaluator.ts. */
import { compareScalars, dims, flat, lift1, lift2, num1, scalarOf, toBool, toMatrix, toNumber, toText, VALUE } from './coerce';
import { XlError, isError, isMatrix, type Matrix, type Scalar, type Value } from './types';

export type Builtin = (args: Value[]) => Value;

const NA = () => new XlError('#N/A');

/** Numbers for aggregate functions: matrices contribute only numeric cells; direct scalars are coerced. */
function numbers(args: Value[]): number[] | XlError {
  const out: number[] = [];
  for (const a of args) {
    if (isMatrix(a)) {
      for (const x of a.flat()) {
        if (isError(x)) return x;
        if (typeof x === 'number') out.push(x);
      }
    } else {
      if (a === null) continue;
      const n = toNumber(a);
      if (isError(n)) return n;
      out.push(n);
    }
  }
  return out;
}

const agg = (f: (xs: number[]) => number | XlError): Builtin => (args) => {
  const xs = numbers(args);
  return isError(xs) ? xs : f(xs);
};

function argNum(v: Value | undefined, d?: number): number | XlError {
  if (v === undefined || v === null) return d === undefined ? VALUE() : d;
  return toNumber(v);
}

function roundHalfAway(x: number, digits: number): number {
  const f = Math.pow(10, digits);
  // toPrecision(15) removes binary noise (2.675*100 = 267.4999…) before rounding half away from zero
  return (Math.sign(x) * Math.round(Number((Math.abs(x) * f).toPrecision(15)))) / f;
}

function logicalValues(args: Value[]): boolean[] | XlError {
  const out: boolean[] = [];
  for (const a of args) {
    for (const x of flat(a)) {
      if (isError(x)) return x;
      if (x === null || (typeof x === 'string' && isMatrix(a))) continue;
      const b = toBool(x);
      if (isError(b)) return b;
      out.push(b);
    }
  }
  return out;
}

function wildcardRegex(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '~' && i + 1 < pattern.length) re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (c === '*') re += '.*';
    else if (c === '?') re += '.';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i');
}

/** Build a predicate for SUMIFS/COUNTIFS criteria (">=5", "<>x", "a*", 3, TRUE). */
export function criteria(c: Scalar): (x: Scalar) => boolean {
  if (typeof c === 'number' || typeof c === 'boolean') return (x) => x !== null && compareScalars(x, c) === 0 && typeof x === typeof c;
  if (c === null) return (x) => x === null || x === '';
  if (isError(c)) return (x) => isError(x) && x.code === c.code;
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(c)!;
  const op = m[1] ?? '=', raw = m[2];
  const n = raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null;
  const cmp = (x: Scalar): number | null => {
    if (n !== null) return typeof x === 'number' ? compareScalars(x, n) : null;
    if (typeof x !== 'string') return null;
    return compareScalars(x, raw);
  };
  if (op === '=' || op === '<>') {
    const eq = (x: Scalar) => {
      if (n !== null) return typeof x === 'number' && x === n;
      if (raw === '') return x === null || x === '';
      return typeof x === 'string' && wildcardRegex(raw).test(x);
    };
    return op === '=' ? eq : (x) => !eq(x);
  }
  return (x) => {
    const r = cmp(x);
    if (r === null) return false;
    return op === '<' ? r < 0 : op === '>' ? r > 0 : op === '<=' ? r <= 0 : r >= 0;
  };
}

function ifsMask(pairs: Value[], shape: readonly [number, number]): boolean[] | XlError {
  if (pairs.length % 2 !== 0) return VALUE();
  const mask = new Array<boolean>(shape[0] * shape[1]).fill(true);
  for (let p = 0; p < pairs.length; p += 2) {
    const range = toMatrix(pairs[p]);
    const d = dims(range);
    if (d[0] !== shape[0] || d[1] !== shape[1]) return VALUE();
    const pred = criteria(scalarOf(pairs[p + 1]));
    range.flat().forEach((x, i) => { if (!pred(x)) mask[i] = false; });
  }
  return mask;
}

function vectorOf(m: Matrix): { values: Scalar[]; vertical: boolean } | null {
  const [r, c] = dims(m);
  if (c === 1) return { values: m.map((row) => row[0]), vertical: true };
  if (r === 1) return { values: m[0], vertical: false };
  return null;
}

function exactIndex(values: Scalar[], v: Scalar, reverse = false): number {
  const n = values.length;
  for (let k = 0; k < n; k++) {
    const i = reverse ? n - 1 - k : k;
    const x = values[i];
    if (typeof v === 'string' && typeof x === 'string') {
      if (wildcardRegex(v).test(x)) return i;
    } else if (x !== null && typeof x === typeof v && compareScalars(x, v) === 0) return i;
  }
  return -1;
}

export const BUILTINS: Record<string, Builtin> = {
  SUM: agg((xs) => xs.reduce((a, b) => a + b, 0)),
  AVERAGE: agg((xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : new XlError('#DIV/0!'))),
  MIN: agg((xs) => (xs.length ? Math.min(...xs) : 0)),
  MAX: agg((xs) => (xs.length ? Math.max(...xs) : 0)),
  COUNT: (args) => args.reduce<number>((n, a) => n + flat(a).filter((x) => typeof x === 'number').length, 0),
  COUNTA: (args) => args.reduce<number>((n, a) => n + flat(a).filter((x) => x !== null && x !== '').length, 0),
  AND: (args) => { const b = logicalValues(args); return isError(b) ? b : b.length ? b.every(Boolean) : VALUE(); },
  OR: (args) => { const b = logicalValues(args); return isError(b) ? b : b.length ? b.some(Boolean) : VALUE(); },
  NOT: ([a]) => lift1(a ?? null, (x) => { const b = toBool(x); return isError(b) ? b : !b; }),
  ABS: ([a]) => num1(a, Math.abs),
  EXP: ([a]) => num1(a, Math.exp),
  LN: ([a]) => num1(a, (x) => (x <= 0 ? new XlError('#NUM!') : Math.log(x))),
  LOG10: ([a]) => num1(a, (x) => (x <= 0 ? new XlError('#NUM!') : Math.log10(x))),
  LOG: ([a, b]) => lift2(a, b ?? 10, (x, y) => {
    const n = toNumber(x), base = toNumber(y);
    if (isError(n)) return n;
    if (isError(base)) return base;
    return n <= 0 || base <= 0 || base === 1 ? new XlError('#NUM!') : Math.log(n) / Math.log(base);
  }),
  SQRT: ([a]) => num1(a, (x) => (x < 0 ? new XlError('#NUM!') : Math.sqrt(x))),
  POWER: ([a, b]) => lift2(a, b, (x, y) => {
    const n = toNumber(x), p = toNumber(y);
    if (isError(n)) return n;
    if (isError(p)) return p;
    const r = Math.pow(n, p);
    return Number.isFinite(r) ? r : new XlError(n === 0 ? '#DIV/0!' : '#NUM!');
  }),
  ROUND: ([a, d]) => lift2(a, d ?? 0, (x, y) => {
    const n = toNumber(x), k = toNumber(y);
    if (isError(n)) return n;
    if (isError(k)) return k;
    return roundHalfAway(n, Math.trunc(k));
  }),
  SUMPRODUCT: (args) => {
    if (!args.length) return VALUE();
    const ms = args.map(toMatrix);
    const [r, c] = dims(ms[0]);
    if (!ms.every((m) => dims(m)[0] === r && dims(m)[1] === c)) return VALUE();
    let s = 0;
    for (let i = 0; i < r; i++)
      for (let j = 0; j < c; j++) {
        let p = 1;
        for (const m of ms) {
          const x = m[i][j];
          if (isError(x)) return x;
          p *= typeof x === 'number' ? x : typeof x === 'boolean' && !isMatrix(args[0]) ? Number(x) : 0;
        }
        s += p;
      }
    return s;
  },
  INDEX: ([arr, rowV, colV]) => {
    const m = toMatrix(arr);
    const [R, C] = dims(m);
    let r = argNum(rowV, 0), c = argNum(colV, 0);
    if (isError(r)) return r;
    if (isError(c)) return c;
    r = Math.trunc(r); c = Math.trunc(c);
    if (colV === undefined && R === 1 && C > 1) { c = r; r = 1; }
    if (colV === undefined && C === 1) c = 1;
    if (r < 0 || c < 0 || r > R || c > C) return new XlError('#REF!');
    if (r === 0 && c === 0) return m;
    if (r === 0) return m.map((row) => [row[c - 1]]);
    if (c === 0) return [m[r - 1]];
    return m[r - 1][c - 1];
  },
  MATCH: ([v, arr, t]) => {
    const vec = vectorOf(toMatrix(arr));
    if (!vec) return NA();
    const value = scalarOf(v);
    if (isError(value)) return value;
    const type = argNum(t, 1);
    if (isError(type)) return type;
    if (type === 0) { const i = exactIndex(vec.values, value); return i < 0 ? NA() : i + 1; }
    let best = -1;
    vec.values.forEach((x, i) => {
      if (x === null || typeof x !== typeof value) return;
      const c = compareScalars(x, value);
      if (type > 0 ? c <= 0 : c >= 0) best = i;
    });
    return best < 0 ? NA() : best + 1;
  },
  MMULT: ([a, b]) => {
    const A = toMatrix(a), B = toMatrix(b);
    const [ar, ac] = dims(A), [br, bc] = dims(B);
    if (ac !== br) return VALUE();
    const out: Matrix = [];
    for (let i = 0; i < ar; i++) {
      const row: Scalar[] = [];
      for (let j = 0; j < bc; j++) {
        let s = 0;
        for (let k = 0; k < ac; k++) {
          const x = A[i][k], y = B[k][j];
          if (typeof x !== 'number' || typeof y !== 'number') return VALUE();
          s += x * y;
        }
        row.push(s);
      }
      out.push(row);
    }
    return out;
  },
  TRANSPOSE: ([a]) => {
    const m = toMatrix(a);
    const [r, c] = dims(m);
    return Array.from({ length: c }, (_, j) => Array.from({ length: r }, (_, i) => m[i][j]));
  },
  NPV: ([rate, ...vals]) => {
    const r = toNumber(rate ?? null);
    if (isError(r)) return r;
    const xs = numbers(vals);
    if (isError(xs)) return xs;
    return xs.reduce((s, x, i) => s + x / Math.pow(1 + r, i + 1), 0);
  },
  SUMIFS: ([sumRange, ...pairs]) => {
    const S = toMatrix(sumRange);
    const mask = ifsMask(pairs, dims(S));
    if (isError(mask)) return mask;
    let s = 0;
    const xs = S.flat();
    for (let i = 0; i < xs.length; i++) {
      if (!mask[i]) continue;
      const x = xs[i];
      if (isError(x)) return x;
      if (typeof x === 'number') s += x;
    }
    return s;
  },
  COUNTIFS: (pairs) => {
    if (!pairs.length) return VALUE();
    const mask = ifsMask(pairs, dims(toMatrix(pairs[0])));
    return isError(mask) ? mask : mask.filter(Boolean).length;
  },
  XLOOKUP: ([v, lookup, ret, notFound, mm, sm]) => {
    const vec = vectorOf(toMatrix(lookup));
    if (!vec) return VALUE();
    const value = scalarOf(v);
    if (isError(value)) return value;
    const matchMode = argNum(mm, 0), searchMode = argNum(sm, 1);
    if (isError(matchMode)) return matchMode;
    if (isError(searchMode)) return searchMode;
    let idx = exactIndex(vec.values, value, searchMode < 0);
    if (idx < 0 && (matchMode === -1 || matchMode === 1)) {
      let best = -1;
      vec.values.forEach((x, i) => {
        if (x === null || typeof x !== typeof value) return;
        const c = compareScalars(x, value);
        if (matchMode === -1 ? c < 0 && (best < 0 || compareScalars(x, vec.values[best]) > 0) : c > 0 && (best < 0 || compareScalars(x, vec.values[best]) < 0)) best = i;
      });
      idx = best;
    }
    if (idx < 0) return notFound === undefined || notFound === null ? NA() : notFound;
    const R = toMatrix(ret);
    const [rr, rc] = dims(R);
    if (vec.vertical) {
      if (rr !== vec.values.length) return VALUE();
      return rc === 1 ? R[idx][0] : [R[idx]];
    }
    if (rc !== vec.values.length) return VALUE();
    return rr === 1 ? R[0][idx] : R.map((row) => [row[idx]]);
  },
  CONCAT: (args) => {
    let s = '';
    for (const a of args) for (const x of flat(a)) { const t = toText(x); if (isError(t)) return t; s += t; }
    return s;
  },
};
// Small, commonly used extras.
BUILTINS.CONCATENATE = BUILTINS.CONCAT;

