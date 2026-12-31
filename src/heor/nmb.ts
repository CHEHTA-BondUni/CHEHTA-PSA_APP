/** Net monetary benefit, incremental NMB, ICER and probability cost-effective. */
import type { PsaData } from './psaData';

/** NMB[i][d] = QALY·λ − Cost. */
export function nmbMatrix(d: PsaData, wtp: number): number[][] {
  return d.costs.map((c, i) => c.map((cost, k) => d.effects[i][k] * wtp - cost));
}

export const colMeans = (m: number[][]): number[] => {
  const k = m[0]?.length ?? 0;
  const s = new Array<number>(k).fill(0);
  for (const r of m) for (let j = 0; j < k; j++) s[j] += r[j];
  return s.map((x) => x / Math.max(1, m.length));
};

export const argmax = (xs: number[]) => xs.reduce((b, x, i) => (x > xs[b] ? i : b), 0);

export function expectedNmb(d: PsaData, wtp: number): number[] {
  return colMeans(nmbMatrix(d, wtp));
}

/** INMB per iteration of strategy b (intervention) vs a (comparator). */
export function inmb(d: PsaData, wtp: number, a = 0, b = 1): number[] {
  return d.costs.map((c, i) => (d.effects[i][b] - d.effects[i][a]) * wtp - (c[b] - c[a]));
}

export function meanInmb(d: PsaData, wtp: number, a = 0, b = 1): number {
  const x = inmb(d, wtp, a, b);
  return x.reduce((s, v) => s + v, 0) / x.length;
}

export interface IcerResult {
  deltaCost: number;
  deltaEffect: number;
  /** Null when undefined (no mean effect difference) so NaN never reaches the UI or Excel. */
  icer: number | null;
  /** 'equivalent' (identical mean cost and effect), 'dominant', 'dominated', or 'ratio'. */
  kind: 'ratio' | 'dominant' | 'dominated' | 'equivalent';
}

export function icer(d: PsaData, a = 0, b = 1): IcerResult {
  const c = colMeans(d.costs), e = colMeans(d.effects);
  const dc = c[b] - c[a], de = e[b] - e[a];
  const kind = dc === 0 && de === 0 ? 'equivalent' : de >= 0 && dc <= 0 ? 'dominant' : de <= 0 && dc >= 0 ? 'dominated' : 'ratio';
  return { deltaCost: dc, deltaEffect: de, icer: de === 0 ? null : dc / de, kind };
}

/** P(strategy d has the highest NMB) for each strategy; sums to 1. Ties go to the first strategy. */
export function probCostEffective(d: PsaData, wtp: number): number[] {
  const k = d.strategies.length;
  const counts = new Array<number>(k).fill(0);
  for (let i = 0; i < d.n; i++) {
    let best = 0, bv = -Infinity;
    for (let j = 0; j < k; j++) {
      const v = d.effects[i][j] * wtp - d.costs[i][j];
      if (v > bv) { bv = v; best = j; }
    }
    counts[best]++;
  }
  return counts.map((c) => c / Math.max(1, d.n));
}
