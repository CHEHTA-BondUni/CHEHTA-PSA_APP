import { describe, expect, it } from 'vitest';
import { createRng, invNormalCdf, sampleUniforms, type SamplingMethod } from '../../src/engine/rng';
import * as D from '../../src/engine/distributions';
import {
  applyImanConover, cholesky, correlationMatrix, isPositiveSemiDefinite, nearestCorrelationMatrix, spearman,
} from '../../src/engine/correlation';
import { covariance, percentile, simtableValue, summaryStats, buildScenarioTable } from '../../src/engine/stats';
import { normalCdf, gammaP, betaI } from '../../src/engine/special';
import * as F from '../../src/functions/functions';
import { PSA_FUNCTIONS } from '../../src/functions/registry';
import meta from '../../src/functions/functions.json';

const N = 10_000;
const METHODS: SamplingMethod[] = ['LHS', 'MC'];

function draws(d: D.UnivariateDistribution, method: SamplingMethod, seed = 42): number[] {
  const [u] = sampleUniforms(N, 1, method, createRng(seed));
  return u.map((x) => d.sample(x));
}
function mvDraws(d: D.MultivariateDistribution, method: SamplingMethod, seed = 7): number[][] {
  const cols = sampleUniforms(N, d.dimension, method, createRng(seed));
  const rows = Array.from({ length: N }, (_, r) => d.sample(cols.map((c) => c[r])));
  return Array.from({ length: d.dimension }, (_, j) => rows.map((r) => r[j])); // column-major
}

/** Mean within 4 SE; variance within 4 SE of the sample variance (uses theoretical kurtosis-free bound + 3%). */
function expectMoments(x: number[], mean: number, variance: number) {
  const s = summaryStats(x, []);
  const sd = Math.sqrt(variance);
  expect(Math.abs(s.mean - mean)).toBeLessThan(4 * (sd / Math.sqrt(N)) + 1e-12);
  expect(Math.abs(s.sd ** 2 - variance) / variance).toBeLessThan(0.06);
}

describe('special functions & inverse normal', () => {
  it('matches reference values', () => {
    expect(invNormalCdf(0.975)).toBeCloseTo(1.959963984540054, 12);
    expect(invNormalCdf(0.5)).toBeCloseTo(0, 14);
    expect(invNormalCdf(1e-10)).toBeCloseTo(-6.361340902404056, 9);
    expect(normalCdf(1.959963984540054)).toBeCloseTo(0.975, 13);
    expect(gammaP(1, 2)).toBeCloseTo(1 - Math.exp(-2), 13);
    expect(betaI(2, 3, 0.4)).toBeCloseTo(0.5248, 12);
  });
  it('round-trips quantiles', () => {
    for (const p of [1e-6, 0.01, 0.3, 0.77, 0.999]) {
      expect(normalCdf(invNormalCdf(p))).toBeCloseTo(p, 12);
      expect(gammaP(0.4, D.Gamma(0.4, 1).quantile(p))).toBeCloseTo(p, 10);
      expect(betaI(0.7, 3.2, D.Beta(0.7, 3.2).quantile(p))).toBeCloseTo(p, 10);
    }
  });
});

describe('RNG & sampling designs', () => {
  it('same seed reproduces identical arrays; different seed differs', () => {
    for (const m of METHODS) {
      const a = sampleUniforms(1000, 3, m, createRng(123));
      expect(sampleUniforms(1000, 3, m, createRng(123))).toEqual(a);
      expect(sampleUniforms(1000, 3, m, createRng(124))).not.toEqual(a);
    }
    const d = D.GammaMeanSE(1200, 300);
    expect(draws(d, 'LHS', 9)).toEqual(draws(d, 'LHS', 9));
  });
  it('LHS has exactly one draw per stratum', () => {
    const [u] = sampleUniforms(N, 1, 'LHS', createRng(1));
    const strata = new Set(u.map((x) => Math.floor(x * N)));
    expect(strata.size).toBe(N);
    expect(Math.min(...u)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...u)).toBeLessThan(1);
  });
  it('rejects invalid iteration counts', () => {
    expect(() => sampleUniforms(0, 1, 'LHS', createRng(1))).toThrow(/positive integer/);
  });
});

const UNIVARIATE: [string, D.UnivariateDistribution, number, number][] = [
  ['Normal', D.Normal(10, 2), 10, 4],
  ['LogNormal', D.LogNormal(0.5, 0.4), Math.exp(0.5 + 0.08), (Math.exp(0.16) - 1) * Math.exp(1 + 0.16)],
  ['LogNormalMeanSE', D.LogNormalMeanSE(2500, 600), 2500, 600 ** 2],
  ['Triangular', D.Triangular(1, 3, 8), 4, (1 + 9 + 64 - 3 - 8 - 24) / 18],
  ['Uniform', D.Uniform(-2, 6), 2, 64 / 12],
  ['Beta', D.Beta(2, 5), 2 / 7, 10 / (49 * 8)],
  ['Beta scaled', D.Beta(3, 3, 10, 20), 15, (100 * 9) / (36 * 7)],
  ['BetaMeanSE', D.BetaMeanSE(0.72, 0.05), 0.72, 0.0025],
  ['BetaMeanSE scaled', D.BetaMeanSE(0.6, 0.08, 0.2, 0.9), 0.6, 0.0064],
  ['Gamma', D.Gamma(2.5, 400), 1000, 2.5 * 160000],
  ['Gamma small shape', D.Gamma(0.5, 2), 1, 2],
  ['GammaMeanSE', D.GammaMeanSE(15000, 4000), 15000, 4000 ** 2],
];

describe.each(METHODS)('univariate moments (%s, 10,000 draws)', (method) => {
  it.each(UNIVARIATE)('%s', (_n, d, mean, variance) => {
    expect(d.expectedValue()).toBeCloseTo(mean, 8);
    expect(d.variance()).toBeCloseTo(variance, 6);
    expectMoments(draws(d, method), mean, variance);
  });
});

describe.each(METHODS)('multivariate moments (%s, 10,000 draws)', (method) => {
  it('Dirichlet mean, variance and covariance', () => {
    const alphas = [20, 50, 30];
    const d = D.Dirichlet(alphas);
    const cols = mvDraws(d, method);
    const ev = d.expectedValue(), cov = d.covariance();
    expect(ev.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
    for (let r = 0; r < 25; r++) expect(cols.reduce((s, c) => s + c[r], 0)).toBeCloseTo(1, 12);
    for (let i = 0; i < 3; i++) {
      expectMoments(cols[i], ev[i], cov[i][i]);
      for (let j = 0; j < i; j++) {
        const sdProd = Math.sqrt(cov[i][i] * cov[j][j]);
        expect(Math.abs(covariance(cols[i], cols[j]) - cov[i][j]) / sdProd).toBeLessThan(0.05);
      }
    }
  });
  it('MultivariateNormal mean, variance and covariance', () => {
    const means = [1000, 0.3, -5];
    const cov = [[400, 2, -30], [2, 0.04, 0.1], [-30, 0.1, 9]];
    const d = D.MultivariateNormal(means, cov);
    const cols = mvDraws(d, method);
    for (let i = 0; i < 3; i++) {
      expectMoments(cols[i], means[i], cov[i][i]);
      for (let j = 0; j < i; j++) {
        const sdProd = Math.sqrt(cov[i][i] * cov[j][j]);
        expect(Math.abs(covariance(cols[i], cols[j]) - cov[i][j]) / sdProd).toBeLessThan(0.05);
      }
    }
  });
});

describe('parameter validation', () => {
  it('throws descriptive errors', () => {
    expect(() => D.Normal(0, -1)).toThrow(/Normal: sd must be ≥ 0/);
    expect(() => D.Triangular(5, 3, 8)).toThrow(/min \(5\) must be ≤ mode \(3\)/);
    expect(() => D.Triangular(1, 9, 8)).toThrow(/mode \(9\) must be ≤ max \(8\)/);
    expect(() => D.Uniform(3, 3)).toThrow(/min \(3\) must be < max/);
    expect(() => D.Beta(0, 1)).toThrow(/alpha must be > 0/);
    expect(() => D.BetaMeanSE(0.5, 0.6)).toThrow(/too large/);
    expect(() => D.BetaMeanSE(1.2, 0.1)).toThrow(/strictly within/);
    expect(() => D.Gamma(1, 0)).toThrow(/scale must be > 0/);
    expect(() => D.GammaMeanSE(-1, 1)).toThrow(/mean must be > 0/);
    expect(() => D.LogNormalMeanSE(0, 1)).toThrow(/mean must be > 0/);
    expect(() => D.Normal(NaN, 1)).toThrow(/finite number/);
    expect(() => D.Dirichlet([1])).toThrow(/at least 2/);
    expect(() => D.Dirichlet([1, -2])).toThrow(/alpha\[2\] must be > 0/);
    expect(() => D.MultivariateNormal([0, 0], [[1, 2], [2, 1]])).toThrow(/not positive semi-definite/);
    expect(() => D.MultivariateNormal([0, 0], [[1, 0.5], [0.4, 1]])).toThrow(/symmetric/);
    expect(() => D.MultivariateNormal([0], [[1, 0], [0, 1]])).toThrow(/1×1/);
  });
  it('accepts singular (PSD) covariance', () => {
    const d = D.MultivariateNormal([0, 0], [[1, 1], [1, 1]]);
    const x = d.sample([0.2, 0.9]);
    expect(x[0]).toBeCloseTo(x[1], 12);
  });
});

describe('Cholesky, PSD and nearest correlation', () => {
  const bad = [[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]];
  it('cholesky reconstructs A = L Lᵀ', () => {
    const A = [[4, 2, 0.4], [2, 3, 0.5], [0.4, 0.5, 1]];
    const L = cholesky(A);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += L[i][k] * L[j][k];
      expect(s).toBeCloseTo(A[i][j], 12);
    }
  });
  it('detects non-PSD and repairs it', () => {
    expect(isPositiveSemiDefinite(bad)).toBe(false);
    expect(() => cholesky(bad)).toThrow(/not positive definite/);
    const { matrix, adjusted } = nearestCorrelationMatrix(bad);
    expect(adjusted).toBe(true);
    expect(isPositiveSemiDefinite(matrix)).toBe(true);
    matrix.forEach((r, i) => expect(r[i]).toBe(1));
  });
});

describe('Iman–Conover', () => {
  const target = [[1, 0.6, -0.3], [0.6, 1, 0.2], [-0.3, 0.2, 1]];
  const rng = createRng(2027);
  const n = 5000;
  const u = sampleUniforms(n, 3, 'LHS', rng);
  const cols = [u[0].map((x) => D.GammaMeanSE(1000, 300).sample(x)), u[1].map((x) => D.Beta(2, 8).sample(x)), u[2].map((x) => D.Normal(0, 1).sample(x))];
  const out = applyImanConover(cols, target, createRng(99));
  it('preserves every marginal exactly', () => {
    const sort = (a: number[]) => [...a].sort((x, y) => x - y);
    out.forEach((c, j) => expect(sort(c)).toEqual(sort(cols[j])));
  });
  it('moves Spearman correlation close to target', () => {
    const before = correlationMatrix(cols, 'spearman');
    expect(Math.abs(before[0][1])).toBeLessThan(0.05);
    const after = correlationMatrix(out, 'spearman');
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(Math.abs(after[i][j] - target[i][j])).toBeLessThan(0.03);
    expect(spearman(out[0], out[1])).toBeCloseTo(after[0][1], 12);
  });
  it('is reproducible and rejects invalid targets', () => {
    expect(applyImanConover(cols, target, createRng(99))).toEqual(out);
    expect(() => applyImanConover(cols, [[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]], createRng(1))).toThrow(/positive semi-definite/);
  });
});

describe('summary statistics & Simtable', () => {
  it('computes descriptive statistics', () => {
    const s = summaryStats([1, 2, 3, 4, 5]);
    expect(s).toMatchObject({ count: 5, min: 1, max: 5, mean: 3, median: 3, skewness: 0 });
    expect(s.sd).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(s.se).toBeCloseTo(Math.sqrt(2.5) / Math.sqrt(5), 12);
    expect(s.kurtosis).toBeCloseTo(-1.3, 12);
    expect(s.percentiles['p2.5']).toBeCloseTo(1.1, 12);
    expect(s.percentiles['p97.5']).toBeCloseTo(4.9, 12);
    expect(percentile([10, 20, 30, 40], 25)).toBeCloseTo(17.5, 12);
  });
  it('normal draws have ~0 skew and excess kurtosis', () => {
    const s = summaryStats(draws(D.Normal(0, 1), 'MC', 5));
    expect(Math.abs(s.skewness)).toBeLessThan(0.1);
    expect(Math.abs(s.kurtosis)).toBeLessThan(0.2);
    expect(s.percentiles.p50).toBeCloseTo(s.median, 12);
  });
  it('indexes Simtable scenarios', () => {
    expect(simtableValue([5, 6, 7], 2)).toBe(6);
    expect(() => simtableValue([5, 6], 3)).toThrow(/out of range/);
    expect(buildScenarioTable([1, 2])[1]).toEqual({ scenario: 2, label: 'Sim 2', value: 2 });
  });
});

describe('custom functions', () => {
  it('return deterministic expected values', () => {
    expect(F.PSA_NORMAL(5, 1)).toBe(5);
    expect(F.PSA_GAMMAMEANSE(300, 50)).toBeCloseTo(300, 10);
    expect(F.PSA_BETA(2, 2, null, null)).toBe(0.5);
    expect(F.PSA_BETAMEANSE(15, 2, 10, 20)).toBeCloseTo(15, 10);
    expect(F.PSA_DIRICHLET([[1, 3]])).toEqual([[0.25, 0.75]]);
    expect(F.PSA_DIRICHLET([[1], [3]], 2)).toEqual([[0.75]]);
    expect(F.PSA_MULTIVARIATENORMAL([[1, 2]], [[1, 0], [0, 1]], 1)).toEqual([[1]]);
    expect(F.PSA_SIMTABLE([[0.035, 0.05]])).toBe(0.035);
    expect(F.PSA_OUTPUT(42, 'ICER')).toBe(42);
    expect(() => F.PSA_DIRICHLET([[1, 2]], 5)).toThrow(/index/);
  });
  it('metadata, registry and implementation agree', () => {
    const ids = meta.functions.map((f) => f.id).sort();
    expect(ids).toEqual([...F.FUNCTION_IDS].sort());
    expect(ids).toEqual(Object.keys(PSA_FUNCTIONS).sort());
    expect(ids.every((id) => id.startsWith('PSA_'))).toBe(true);
  });
});
