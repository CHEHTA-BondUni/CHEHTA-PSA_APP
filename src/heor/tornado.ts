/** Probabilistic (Spearman / standardised β / mapped swing) and deterministic one-way tornados. */
import { spearman } from '../engine/correlation';
import { percentile } from '../engine/stats';
import { gram, ridgeSolve, standardize } from './linalg';

export interface ProbTornadoRow {
  index: number;
  name: string;
  spearman: number;
  /** Standardised regression coefficient. */
  beta: number;
  /** Mean output when the input is in its lowest / highest decile. */
  low: number;
  high: number;
  swing: number;
}

export type ProbTornadoSort = 'spearman' | 'beta' | 'swing';

export function probabilisticTornado(inputs: number[][], names: string[], y: number[], sortBy: ProbTornadoSort = 'spearman'): ProbTornadoRow[] {
  const p = inputs[0]?.length ?? 0;
  const cols = Array.from({ length: p }, (_, j) => inputs.map((r) => r[j]));
  const { Z, kept } = standardize(inputs);
  const ym = y.reduce((a, b) => a + b, 0) / y.length;
  const ys = Math.sqrt(y.reduce((a, b) => a + (b - ym) ** 2, 0) / Math.max(1, y.length - 1)) || 1;
  const yz = y.map((v) => (v - ym) / ys);
  const betas = new Array<number>(p).fill(0);
  if (kept.length) {
    const { G, v } = gram(Z, yz);
    ridgeSolve(G, v, 1e-8 * y.length).forEach((b, k) => (betas[kept[k]] = b));
  }
  const rows = cols.map((x, j): ProbTornadoRow => {
    const lo = percentile(x, 10), hi = percentile(x, 90);
    const mean = (sel: (v: number) => boolean) => {
      let s = 0, c = 0;
      x.forEach((v, i) => { if (sel(v)) { s += y[i]; c++; } });
      return c ? s / c : ym;
    };
    const constant = !kept.includes(j);
    const low = constant ? ym : mean((v) => v <= lo), high = constant ? ym : mean((v) => v >= hi);
    return { index: j, name: names[j] ?? `X${j + 1}`, spearman: constant ? 0 : spearman(x, y), beta: betas[j], low, high, swing: high - low };
  });
  const key = (r: ProbTornadoRow) => Math.abs(sortBy === 'spearman' ? r.spearman : sortBy === 'beta' ? r.beta : r.swing);
  return rows.sort((a, b) => key(b) - key(a));
}

export interface OneWayParam { name: string; base: number; low: number; high: number }
export interface OneWayRow extends OneWayParam { outLow: number; outHigh: number; swing: number }
export interface DeterministicTornado { baseValue: number; rows: OneWayRow[] }

/** Deterministic one-way tornado: vary each parameter to low/high with others at base. */
export function deterministicTornado(params: OneWayParam[], evaluate: (values: number[]) => number): DeterministicTornado {
  const base = params.map((p) => p.base);
  const baseValue = evaluate(base);
  const rows = params.map((p, j) => {
    const at = (v: number) => evaluate(base.map((b, k) => (k === j ? v : b)));
    const outLow = at(p.low), outHigh = at(p.high);
    return { ...p, outLow, outHigh, swing: Math.abs(outHigh - outLow) };
  });
  return { baseValue, rows: rows.sort((a, b) => b.swing - a.swing) };
}
