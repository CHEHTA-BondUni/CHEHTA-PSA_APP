/** EVPI (per patient) and population EVPI with constant or year-by-year population streams. */
import { nmbMatrix } from './nmb';
import type { PsaData } from './psaData';

/** EVPI = E[max_d NMB] − max_d E[NMB] from an NMB matrix. Always ≥ 0. */
export function evpiFromNmb(nmb: number[][]): number {
  if (!nmb.length) return 0;
  const k = nmb[0].length;
  let eMax = 0;
  const sums = new Array<number>(k).fill(0);
  for (const r of nmb) {
    let m = -Infinity;
    for (let j = 0; j < k; j++) { sums[j] += r[j]; if (r[j] > m) m = r[j]; }
    eMax += m;
  }
  const n = nmb.length;
  return Math.max(0, eMax / n - Math.max(...sums.map((s) => s / n)));
}

export function evpi(d: PsaData, wtp: number): number {
  return evpiFromNmb(nmbMatrix(d, wtp));
}

export interface PopulationSpec {
  mode: 'constant' | 'range';
  /** Annual patients (constant mode). */
  value?: number;
  /** Years (constant mode). */
  horizon?: number;
  /** Patients per year 1..T (range mode). */
  stream?: number[];
  /** Annual discount rate; year t (1-based) is discounted by (1+r)^-(t-1). */
  discountRate?: number;
}

/** Discounted effective population Σ_t N_t / (1+r)^(t−1). */
export function effectivePopulation(spec: PopulationSpec): number {
  const r = spec.discountRate ?? 0;
  if (r < 0) throw new Error('Population discount rate must be ≥ 0.');
  const stream = spec.mode === 'range'
    ? spec.stream ?? []
    : new Array<number>(Math.max(1, Math.round(spec.horizon ?? 1))).fill(spec.value ?? 0);
  if (stream.some((x) => !Number.isFinite(x) || x < 0)) throw new Error('Population values must be finite and ≥ 0.');
  return stream.reduce((s, n, t) => s + n / Math.pow(1 + r, t), 0);
}

export function populationEvpi(perPatient: number, spec: PopulationSpec): number {
  return perPatient * effectivePopulation(spec);
}
