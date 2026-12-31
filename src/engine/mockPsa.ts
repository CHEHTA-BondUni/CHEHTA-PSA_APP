/** Phase 1 mock PSA data + basic VOI summaries (illustrative only; real engine arrives in Phase 2–4). */

/** Mulberry32 seeded PRNG. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(r: () => number): number {
  const u = Math.max(r(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

export interface Iteration { dCost: number; dQaly: number }

export function generateMockIterations(n = 5000, seed = 20261231): Iteration[] {
  const r = rng(seed);
  const out: Iteration[] = [];
  for (let i = 0; i < n; i++) {
    const z1 = normal(r);
    const z2 = 0.4 * z1 + Math.sqrt(1 - 0.16) * normal(r);
    out.push({ dCost: 12000 + 6000 * z1, dQaly: 0.32 + 0.18 * z2 });
  }
  return out;
}

export const inmb = (it: Iteration, wtp: number) => wtp * it.dQaly - it.dCost;

export function summarize(its: Iteration[], wtp: number) {
  let sum = 0, pos = 0, evpi = 0;
  for (const it of its) {
    const nb = inmb(it, wtp);
    sum += nb;
    if (nb > 0) pos++;
  }
  const mean = sum / its.length;
  // EVPI (two strategies, NB relative to comparator): E[max(0,INMB)] - max(0,E[INMB])
  for (const it of its) evpi += Math.max(0, inmb(it, wtp));
  evpi = evpi / its.length - Math.max(0, mean);
  return { meanInmb: mean, probCE: pos / its.length, evpi };
}

export function ceacCurve(its: Iteration[], wtpMax: number, steps = 60) {
  return Array.from({ length: steps + 1 }, (_, k) => {
    const wtp = (wtpMax * k) / steps;
    const s = summarize(its, wtp);
    return { wtp, pNew: s.probCE, pComparator: 1 - s.probCE, frontier: s.meanInmb > 0 ? s.probCE : 1 - s.probCE, evpi: s.evpi };
  });
}

export const mockTornado = [
  { param: 'Utility (PD state)', low: -8200, high: 9100 },
  { param: 'Drug cost / cycle', low: -7400, high: 6900 },
  { param: 'HR overall survival', low: -5200, high: 6100 },
  { param: 'Discount rate', low: -2600, high: 2100 },
  { param: 'AE management cost', low: -1200, high: 1300 },
];

export const mockEvppi = [
  { group: 'Survival (HR OS/PFS)', value: 410 },
  { group: 'Utilities', value: 265 },
  { group: 'Drug & admin costs', value: 140 },
  { group: 'Adverse events', value: 35 },
];

export function histogram(values: number[], bins = 30) {
  const min = Math.min(...values), max = Math.max(...values);
  const w = (max - min) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - min) / w))]++;
  return counts.map((c, i) => ({ x: min + (i + 0.5) * w, count: c }));
}
