/** Summary statistics for PSA outputs and Simtable scenario helpers. */

export const DEFAULT_PERCENTILES = [2.5, 5, 25, 50, 75, 95, 97.5] as const;

export interface SummaryStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  /** Sample SD (n − 1). */
  sd: number;
  /** Standard error of the mean. */
  se: number;
  median: number;
  /** Moment skewness g1. */
  skewness: number;
  /** Excess kurtosis g2 (normal = 0). */
  kurtosis: number;
  percentiles: Record<string, number>;
}

/** Percentile (0–100) of pre-sorted data, linear interpolation (R type 7 / Excel PERCENTILE.INC). */
export function percentileSorted(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  if (p < 0 || p > 100) throw new Error(`Percentile must be in [0, 100] (got ${p}).`);
  const h = (sorted.length - 1) * (p / 100);
  const lo = Math.floor(h), hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export function percentile(values: number[], p: number): number {
  return percentileSorted([...values].sort((a, b) => a - b), p);
}

export const percentileKey = (p: number) => `p${p}`;

export function summaryStats(values: number[], percentiles: readonly number[] = DEFAULT_PERCENTILES): SummaryStats {
  const x = values.filter((v) => Number.isFinite(v));
  const n = x.length;
  if (n === 0) throw new Error('summaryStats: no finite values.');
  const sorted = [...x].sort((a, b) => a - b);
  let mean = 0;
  for (const v of x) mean += v;
  mean /= n;
  let m2 = 0, m3 = 0, m4 = 0;
  for (const v of x) {
    const d = v - mean, d2 = d * d;
    m2 += d2; m3 += d2 * d; m4 += d2 * d2;
  }
  const sd = n > 1 ? Math.sqrt(m2 / (n - 1)) : 0;
  const pm2 = m2 / n;
  const pct: Record<string, number> = {};
  for (const p of percentiles) pct[percentileKey(p)] = percentileSorted(sorted, p);
  return {
    count: n,
    min: sorted[0],
    max: sorted[n - 1],
    mean,
    sd,
    se: sd / Math.sqrt(n),
    median: percentileSorted(sorted, 50),
    skewness: pm2 > 0 ? m3 / n / Math.pow(pm2, 1.5) : 0,
    kurtosis: pm2 > 0 ? m4 / n / (pm2 * pm2) - 3 : 0,
    percentiles: pct,
  };
}

export function variance(values: number[]): number {
  return summaryStats(values, []).sd ** 2;
}

export function covariance(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length < 2) throw new Error('covariance: arrays must have equal length ≥ 2.');
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let s = 0;
  for (let i = 0; i < n; i++) s += (x[i] - mx) * (y[i] - my);
  return s / (n - 1);
}

/** Value for a 1-based scenario index from a Simtable value list. */
export function simtableValue(values: number[], scenario = 1): number {
  if (!values.length) throw new Error('Simtable: values must not be empty.');
  if (!Number.isInteger(scenario) || scenario < 1 || scenario > values.length)
    throw new Error(`Simtable: scenario ${scenario} is out of range 1–${values.length}.`);
  return values[scenario - 1];
}

export interface ScenarioRow { scenario: number; label: string; value: number }

/** Expand a Simtable into its scenario rows (Sim 1, Sim 2, …). */
export function buildScenarioTable(values: number[]): ScenarioRow[] {
  return values.map((value, i) => ({ scenario: i + 1, label: `Sim ${i + 1}`, value }));
}
