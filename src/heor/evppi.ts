/**
 * EVPPI by non-parametric regression (Strong, Oakley & Brennan 2014):
 * incremental NB of each strategy vs the first is regressed on the parameter(s) of interest using
 * a penalised cubic B-spline basis (single parameter) or additive splines + pairwise interactions
 * (groups). The ridge penalty is chosen by K-fold cross-validation and the basis size is capped by
 * the number of iterations / distinct values to prevent overfitting. Bootstrap SEs resample rows.
 */
import { createRng } from '../engine/rng';
import { nmbMatrix } from './nmb';
import { evpiFromNmb } from './evpi';
import type { PsaData } from './psaData';
import { gram, ridgeSolve, standardize } from './linalg';

export interface EvppiOptions {
  /** Max interior knots per parameter (single-parameter fits). */
  maxKnots?: number;
  folds?: number;
  /** Ridge penalties to search (relative to n). */
  lambdas?: number[];
  bootstrap?: number;
  seed?: number;
}

export interface EvppiResult {
  params: number[];
  label: string;
  evppi: number;
  se: number;
  basisSize: number;
  lambda: number;
  /** In-sample R² of each incremental-NB regression. */
  r2: number[];
  /** Raw (unclamped) estimate. */
  raw: number;
  /** True when the estimate exceeded EVPI (regression noise) and was capped at EVPI. */
  cappedAtEvpi: boolean;
}

const DEFAULT_LAMBDAS = [1e-6, 1e-4, 1e-3, 1e-2, 0.03, 0.1, 0.3, 1, 3, 10];

/** Clamped cubic B-spline basis (Cox–de Boor) with interior knots at quantiles. */
export function bsplineBasis(x: number[], interior: number): number[][] {
  const sorted = [...x].sort((a, b) => a - b);
  const lo = sorted[0], hi = sorted[sorted.length - 1];
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  const inner = Array.from({ length: interior }, (_, k) => q((k + 1) / (interior + 1))).filter((v, i, a) => v > lo && v < hi && (i === 0 || v > a[i - 1]));
  const t = [lo, lo, lo, lo, ...inner, hi, hi, hi, hi];
  const nb = t.length - 4;
  return x.map((v) => {
    const xv = Math.min(Math.max(v, lo), hi);
    // degree-0
    let B = new Array<number>(t.length - 1).fill(0);
    let span = t.length - 5; // last non-degenerate interval
    for (let i = 3; i < t.length - 4; i++) if (xv >= t[i] && xv < t[i + 1]) { span = i; break; }
    B[span] = 1;
    for (let k = 1; k <= 3; k++) {
      const N = new Array<number>(t.length - 1 - k).fill(0);
      for (let i = 0; i < N.length; i++) {
        const d1 = t[i + k] - t[i], d2 = t[i + k + 1] - t[i + 1];
        N[i] = (d1 > 0 ? ((xv - t[i]) / d1) * B[i] : 0) + (d2 > 0 ? ((t[i + k + 1] - xv) / d2) * B[i + 1] : 0);
      }
      B = N;
    }
    return B.slice(0, nb);
  });
}

function distinctCount(x: number[], cap = 1000): number {
  const s = new Set<number>();
  for (const v of x) { s.add(v); if (s.size >= cap) break; }
  return s.size;
}

/** Design matrix for a parameter group, with basis capping. */
export function designMatrix(cols: number[][], n: number, maxKnots = 6): number[][] {
  const single = cols.length === 1;
  const knotsCap = Math.max(0, Math.min(single ? maxKnots : Math.min(3, maxKnots), Math.floor(n / (single ? 60 : 120 * cols.length))));
  const blocks: number[][][] = cols.map((x) => {
    const u = distinctCount(x);
    if (u <= 2) return x.map((v) => [v]);
    if (u < 8) return x.map((v) => [v, v * v].slice(0, Math.min(2, u - 1)));
    return bsplineBasis(x, Math.min(knotsCap, u - 4)).map((r) => r.slice(1)); // drop one (partition of unity)
  });
  // pairwise interactions of standardised linear terms (groups only)
  const inter: number[][] = Array.from({ length: n }, () => []);
  if (!single && cols.length <= 8) {
    const z = cols.map((x) => {
      const m = x.reduce((a, b) => a + b, 0) / n;
      const s = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)) || 1;
      return x.map((v) => (v - m) / s);
    });
    for (let a = 0; a < z.length; a++) for (let b = a + 1; b < z.length; b++) for (let i = 0; i < n; i++) inter[i].push(z[a][i] * z[b][i]);
  }
  return Array.from({ length: n }, (_, i) => [...blocks.flatMap((bl) => bl[i]), ...inter[i]]);
}

/** Ridge regression with K-fold CV over λ; returns fitted values. */
export function ridgeFitCV(X: number[][], y: number[], folds = 5, lambdas = DEFAULT_LAMBDAS): { fitted: number[]; lambda: number; r2: number } {
  const n = y.length;
  const ym = y.reduce((a, b) => a + b, 0) / n;
  const yc = y.map((v) => v - ym);
  const { Z } = standardize(X);
  if (!Z[0]?.length) return { fitted: new Array(n).fill(ym), lambda: NaN, r2: 0 };
  const full = gram(Z, yc);
  const foldRows = Array.from({ length: folds }, (_, f) => [...Array(n).keys()].filter((i) => i % folds === f));
  const foldGram = foldRows.map((rows) => gram(Z, yc, rows));
  let best = lambdas[0], bestErr = Infinity;
  for (const rel of lambdas) {
    const lam = rel * n;
    let err = 0;
    for (let f = 0; f < folds; f++) {
      const G = full.G.map((r, a) => r.map((x, b) => x - foldGram[f].G[a][b]));
      const v = full.v.map((x, a) => x - foldGram[f].v[a]);
      let beta: number[];
      try { beta = ridgeSolve(G, v, lam); } catch { err = Infinity; break; }
      for (const i of foldRows[f]) {
        let p = 0;
        for (let k = 0; k < beta.length; k++) p += Z[i][k] * beta[k];
        err += (yc[i] - p) ** 2;
      }
    }
    if (err < bestErr) { bestErr = err; best = rel; }
  }
  const beta = ridgeSolve(full.G, full.v, best * n);
  const fitted = Z.map((z) => ym + z.reduce((s, x, k) => s + x * beta[k], 0));
  const sst = yc.reduce((s, v) => s + v * v, 0);
  const sse = y.reduce((s, v, i) => s + (v - fitted[i]) ** 2, 0);
  return { fitted, lambda: best * n, r2: sst > 0 ? 1 - sse / sst : 0 };
}

/** EVPPI from fitted incremental NB columns g[d][i] (baseline strategy has g ≡ 0). */
function evppiFromFitted(g: number[][], rows: number[]): number {
  const D = g.length;
  let eMax = 0;
  const sums = new Array<number>(D).fill(0);
  for (const i of rows) {
    let m = 0;
    for (let d = 0; d < D; d++) { const v = g[d][i]; sums[d] += v; if (v > m) m = v; }
    eMax += m;
  }
  const n = rows.length;
  return eMax / n - Math.max(0, ...sums.map((s) => s / n));
}

export function evppi(data: PsaData, wtp: number, params: number[], opts: EvppiOptions = {}): EvppiResult {
  const n = data.n;
  const label = params.map((p) => data.inputNames[p] ?? `X${p + 1}`).join(' + ');
  if (data.strategies.length < 2 || !params.length) return { params, label, evppi: 0, se: 0, basisSize: 0, lambda: NaN, r2: [], raw: 0, cappedAtEvpi: false };
  for (const p of params) if (p < 0 || p >= (data.inputs[0]?.length ?? 0)) throw new Error(`EVPPI: parameter index ${p} out of range.`);
  const nmb = nmbMatrix(data, wtp);
  const cols = params.map((p) => data.inputs.map((r) => r[p]));
  const X = designMatrix(cols, n, opts.maxKnots ?? 6);
  const fits = Array.from({ length: data.strategies.length - 1 }, (_, k) =>
    ridgeFitCV(X, nmb.map((r) => r[k + 1] - r[0]), opts.folds ?? 5, opts.lambdas ?? DEFAULT_LAMBDAS));
  const g = fits.map((f) => f.fitted);
  const all = [...Array(n).keys()];
  const raw = evppiFromFitted(g, all);
  const B = opts.bootstrap ?? 200;
  const rng = createRng(opts.seed ?? 1);
  const boots: number[] = [];
  for (let b = 0; b < B; b++) {
    const rows = Array.from({ length: n }, () => Math.floor(rng.next() * n));
    boots.push(Math.max(0, evppiFromFitted(g, rows)));
  }
  const bm = boots.reduce((a, v) => a + v, 0) / Math.max(1, B);
  const se = B > 1 ? Math.sqrt(boots.reduce((a, v) => a + (v - bm) ** 2, 0) / (B - 1)) : 0;
  // EVPPI ≤ EVPI by definition: clamp negative artefacts to 0 and cap regression noise at EVPI.
  const total = evpiFromNmb(nmb);
  const clamped = Math.max(0, raw);
  return {
    params, label, evppi: Math.min(clamped, total), se, basisSize: X[0]?.length ?? 0, lambda: fits[0]?.lambda ?? NaN,
    r2: fits.map((f) => f.r2), raw, cappedAtEvpi: clamped > total,
  };
}

/** EVPPI for each single parameter. */
export function evppiAll(data: PsaData, wtp: number, opts?: EvppiOptions): EvppiResult[] {
  return data.inputNames.map((_, j) => evppi(data, wtp, [j], opts));
}
