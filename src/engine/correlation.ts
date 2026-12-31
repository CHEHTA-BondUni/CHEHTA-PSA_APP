/** Matrix utilities, Cholesky, PSD checks and Iman–Conover rank-correlation induction. */
import { invNormalCdf, permutation, type Rng } from './rng';

export type Matrix = number[][];

export class CorrelationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CorrelationError';
  }
}

const TOL = 1e-10;

export function isSquare(m: Matrix): boolean {
  return Array.isArray(m) && m.length > 0 && m.every((r) => Array.isArray(r) && r.length === m.length);
}

export function isSymmetric(m: Matrix, tol = 1e-9): boolean {
  if (!isSquare(m)) return false;
  for (let i = 0; i < m.length; i++)
    for (let j = 0; j < i; j++) {
      const scale = Math.max(1, Math.abs(m[i][j]), Math.abs(m[j][i]));
      if (Math.abs(m[i][j] - m[j][i]) > tol * scale) return false;
    }
  return true;
}

function factor(m: Matrix, allowSemi: boolean): Matrix {
  if (!isSquare(m)) throw new CorrelationError('Matrix must be square and non-empty.');
  if (!isSymmetric(m)) throw new CorrelationError('Matrix must be symmetric.');
  const n = m.length;
  const L: Matrix = Array.from({ length: n }, () => new Array(n).fill(0));
  const scale = Math.max(...m.map((r, i) => Math.abs(r[i])), 1);
  for (let j = 0; j < n; j++) {
    let d = m[j][j];
    for (let k = 0; k < j; k++) d -= L[j][k] * L[j][k];
    if (d < -TOL * scale || (!allowSemi && d <= TOL * scale)) {
      throw new CorrelationError(
        `Matrix is not positive ${allowSemi ? 'semi-' : ''}definite (pivot ${j + 1} = ${d.toPrecision(4)}). ` +
          'Check for inconsistent correlations or use nearestCorrelationMatrix().',
      );
    }
    if (d <= TOL * scale) continue; // semi-definite: zero column
    const ljj = Math.sqrt(d);
    L[j][j] = ljj;
    for (let i = j + 1; i < n; i++) {
      let s = m[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = s / ljj;
    }
  }
  return L;
}

/** Cholesky factor L (A = L Lᵀ) of a symmetric positive-definite matrix; throws if not PD. */
export function cholesky(m: Matrix): Matrix {
  return factor(m, false);
}
/** Cholesky tolerating rank deficiency (PSD); used for covariance matrices. */
export function choleskySemiDefinite(m: Matrix): Matrix {
  return factor(m, true);
}

/** Cyclic Jacobi eigen-decomposition of a symmetric matrix. Returns eigenvalues and column eigenvectors. */
export function symmetricEigen(m: Matrix): { values: number[]; vectors: Matrix } {
  const n = m.length;
  const a = m.map((r) => [...r]);
  const v: Matrix = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p], vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  return { values: a.map((r, i) => r[i]), vectors: v };
}

export function minEigenvalue(m: Matrix): number {
  return Math.min(...symmetricEigen(m).values);
}

export function isPositiveSemiDefinite(m: Matrix, tol = 1e-10): boolean {
  return isSymmetric(m) && minEigenvalue(m) >= -tol;
}

export interface CorrelationValidation {
  valid: boolean;
  psd: boolean;
  minEigenvalue: number;
  errors: string[];
}

/** Full validation of a correlation matrix: square, symmetric, unit diagonal, |r| ≤ 1, PSD. */
export function validateCorrelationMatrix(m: Matrix): CorrelationValidation {
  const errors: string[] = [];
  if (!isSquare(m)) return { valid: false, psd: false, minEigenvalue: NaN, errors: ['Matrix must be square.'] };
  m.forEach((r, i) => r.forEach((v, j) => {
    if (!Number.isFinite(v)) errors.push(`Entry (${i + 1},${j + 1}) is not a number.`);
    else if (i === j && Math.abs(v - 1) > 1e-12) errors.push(`Diagonal (${i + 1},${i + 1}) must equal 1.`);
    else if (Math.abs(v) > 1) errors.push(`Entry (${i + 1},${j + 1}) = ${v} is outside [−1, 1].`);
  }));
  if (!isSymmetric(m)) errors.push('Matrix must be symmetric.');
  if (errors.length) return { valid: false, psd: false, minEigenvalue: NaN, errors };
  const ev = minEigenvalue(m);
  const psd = ev >= -1e-10;
  if (!psd) errors.push(`Matrix is not positive semi-definite (smallest eigenvalue ${ev.toFixed(4)}).`);
  return { valid: psd, psd, minEigenvalue: ev, errors };
}

/**
 * Nearest valid correlation matrix by eigenvalue clipping then unit-diagonal rescaling.
 * (Simple and robust; not the Higham alternating-projections optimum.)
 */
export function nearestCorrelationMatrix(m: Matrix, minEig = 1e-8): { matrix: Matrix; adjusted: boolean } {
  if (!isSymmetric(m)) throw new CorrelationError('Matrix must be symmetric.');
  const { values, vectors } = symmetricEigen(m);
  if (Math.min(...values) >= 0) return { matrix: m.map((r) => [...r]), adjusted: false };
  const n = m.length;
  const clipped = values.map((v) => Math.max(v, minEig));
  const b: Matrix = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      let s = 0;
      for (let k = 0; k < n; k++) s += vectors[i][k] * clipped[k] * vectors[j][k];
      return s;
    }),
  );
  const d = b.map((r, i) => Math.sqrt(r[i]));
  const out = b.map((r, i) => r.map((v, j) => (i === j ? 1 : v / (d[i] * d[j]))));
  return { matrix: out, adjusted: true };
}

/** Ranks (1-based, ties averaged). */
export function ranks(x: number[]): number[] {
  const idx = x.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const r = new Array<number>(x.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

export function pearson(x: number[], y: number[]): number {
  const n = x.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxy / Math.sqrt(sxx * syy);
}

export const spearman = (x: number[], y: number[]) => pearson(ranks(x), ranks(y));

/** Correlation matrix of columns (Pearson or Spearman). */
export function correlationMatrix(columns: number[][], method: 'pearson' | 'spearman' = 'pearson'): Matrix {
  const cols = method === 'spearman' ? columns.map(ranks) : columns;
  return cols.map((a, i) => cols.map((b, j) => (i === j ? 1 : pearson(a, b))));
}

function invertLower(L: Matrix): Matrix {
  const n = L.length;
  const inv: Matrix = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    inv[i][i] = 1 / L[i][i];
    for (let j = 0; j < i; j++) {
      let s = 0;
      for (let k = j; k < i; k++) s -= L[i][k] * inv[k][j];
      inv[i][j] = s / L[i][i];
    }
  }
  return inv;
}

/**
 * Iman–Conover (1982): reorder each column of `columns` (column-major, k × n) so their rank
 * correlation approximates `target`. Values within each column are only permuted, so every
 * marginal distribution is preserved exactly.
 */
export function applyImanConover(columns: number[][], target: Matrix, rng: Rng): number[][] {
  const k = columns.length;
  if (k === 0) return [];
  const n = columns[0].length;
  if (!columns.every((c) => c.length === n)) throw new CorrelationError('All sample columns must have equal length.');
  if (!isSquare(target) || target.length !== k) throw new CorrelationError(`Target matrix must be ${k}×${k}.`);
  const v = validateCorrelationMatrix(target);
  if (!v.valid) throw new CorrelationError(`Invalid target correlation matrix: ${v.errors.join(' ')}`);
  if (n < k + 2) throw new CorrelationError('Need more iterations than correlated inputs.');

  // van der Waerden scores, independently permuted per column
  const base = Array.from({ length: n }, (_, i) => invNormalCdf((i + 1) / (n + 1)));
  const S = Array.from({ length: k }, () => permutation(n, rng).map((p) => base[p]));
  const Q = cholesky(correlationMatrix(S));
  const P = choleskySemiDefinite(target);
  const Qi = invertLower(Q);
  // M = P · Q⁻¹ (lower triangular); T_row = M · S_row
  const M: Matrix = P.map((row, i) => Qi[0].map((_, j) => {
    let s = 0;
    for (let t = j; t <= i; t++) s += row[t] * Qi[t][j];
    return s;
  }));
  const T = Array.from({ length: k }, (_, i) => {
    const out = new Array<number>(n).fill(0);
    for (let j = 0; j <= i; j++) {
      const mij = M[i][j];
      if (mij === 0) continue;
      const sj = S[j];
      for (let r = 0; r < n; r++) out[r] += mij * sj[r];
    }
    return out;
  });
  return columns.map((col, j) => {
    const sorted = [...col].sort((a, b) => a - b);
    const order = T[j].map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const out = new Array<number>(n);
    order.forEach(([, row], rank) => (out[row] = sorted[rank]));
    return out;
  });
}
