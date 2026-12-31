/** Deterministic, lockable PRNG and uniform sampling designs (LHS / MC). */
import { normalCdf } from './special';

export type SamplingMethod = 'LHS' | 'MC';

export interface Rng {
  readonly seed: number;
  /** Uniform draw in [0, 1). */
  next(): number;
}

/**
 * Mulberry32: 32-bit state, period 2^32. Chosen for a simple, exactly-portable
 * algorithm that the R validation bundle can re-implement bit-for-bit.
 */
export class Mulberry32 implements Rng {
  private state: number;
  constructor(public readonly seed: number) {
    this.state = seed >>> 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

/** Create a PRNG; `null` seed draws a random seed (recorded on the returned Rng). */
export function createRng(seed: number | null = null): Rng {
  const s = seed ?? Math.floor(Math.random() * 4294967296);
  return new Mulberry32(s >>> 0);
}

/** Fisher–Yates permutation of 0..n-1. */
export function permutation(n: number, rng: Rng): number[] {
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

/** One LHS column: one draw in each of n equal strata, randomly permuted. */
export function lhsColumn(n: number, rng: Rng): number[] {
  const perm = permutation(n, rng);
  return perm.map((stratum) => (stratum + rng.next()) / n);
}

export function mcColumn(n: number, rng: Rng): number[] {
  return Array.from({ length: n }, () => rng.next());
}

/** Uniform design: returns `k` columns of `n` draws each (column-major). */
export function sampleUniforms(n: number, k: number, method: SamplingMethod, rng: Rng): number[][] {
  if (!Number.isInteger(n) || n < 1) throw new Error(`Iterations must be a positive integer (got ${n}).`);
  const col = method === 'LHS' ? lhsColumn : mcColumn;
  return Array.from({ length: k }, () => col(n, rng));
}

/** Clamp a uniform away from {0, 1} so quantile functions stay finite. */
export function clampU(u: number): number {
  return Math.min(1 - 1e-16, Math.max(1e-300, u));
}

const A = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
const B = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
const C = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
const D = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];

/**
 * Inverse standard normal CDF: Acklam's rational approximation (rel. error 1.15e-9)
 * refined by one Halley step against a high-precision CDF (≈ machine precision).
 */
export function invNormalCdf(p: number): number {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    throw new Error(`invNormalCdf: p must be in (0, 1) (got ${p}).`);
  }
  const plow = 0.02425;
  let x: number;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1);
  } else if (p <= 1 - plow) {
    const q = p - 0.5, r = q * q;
    x = ((((((A[0] * r + A[1]) * r + A[2]) * r + A[3]) * r + A[4]) * r + A[5]) * q) /
      (((((B[0] * r + B[1]) * r + B[2]) * r + B[3]) * r + B[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((C[0] * q + C[1]) * q + C[2]) * q + C[3]) * q + C[4]) * q + C[5]) / ((((D[0] * q + D[1]) * q + D[2]) * q + D[3]) * q + 1);
  }
  const e = normalCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}
