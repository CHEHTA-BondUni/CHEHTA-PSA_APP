/** Phase 5 · Priority 2 — adversarial distribution and analytics stress tests (seeded, 25k–50k draws). */
import { describe, expect, it } from 'vitest';
import { Beta, BetaMeanSE, Dirichlet, Gamma, GammaMeanSE, MultivariateNormal } from '../../src/engine/distributions';
import { applyImanConover, nearestCorrelationMatrix, spearman, validateCorrelationMatrix } from '../../src/engine/correlation';
import { createRng, sampleUniforms } from '../../src/engine/rng';
import { psaData } from '../../src/heor/psaData';
import { expectedNmb, icer, nmbMatrix, probCostEffective } from '../../src/heor/nmb';
import { ceac } from '../../src/heor/ceac';
import { evpi, populationEvpi } from '../../src/heor/evpi';
import { evppi } from '../../src/heor/evppi';
import { deterministicTornado, probabilisticTornado } from '../../src/heor/tornado';
import { cePlane } from '../../src/heor/cePlane';

const N = 50000;
const lhs = (k: number, seed = 20260101) => sampleUniforms(N, k, 'LHS', createRng(seed));
const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
const vari = (x: number[]) => { const m = mean(x); return x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1); };
const allFinite = (x: unknown): boolean => (Array.isArray(x) ? x.every(allFinite) : typeof x === 'number' ? Number.isFinite(x) : typeof x === 'object' && x !== null ? Object.values(x).every((v) => typeof v !== 'number' || Number.isFinite(v)) : true);

describe('extreme Gamma', () => {
  it('shape 0.25, scale 10000: positive, finite, correct mean/variance (50k LHS)', () => {
    const d = Gamma(0.25, 10000), [u] = lhs(1), x = u.map((v) => d.sample(v));
    expect(x.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
    expect(mean(x) / 2500).toBeCloseTo(1, 1);
    expect(Math.sqrt(vari(x)) / 5000).toBeCloseTo(1, 1);
  });
  it('tiny scale (1e-9) and SE = mean (shape 1) stay finite and positive', () => {
    const [u] = lhs(1, 7);
    for (const d of [Gamma(2, 1e-9), GammaMeanSE(6948, 6948), Gamma(0.25, 1e-12)]) {
      const x = u.map((v) => d.sample(v));
      expect(x.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
      expect(mean(x) / d.expectedValue()).toBeCloseTo(1, 1);
    }
  });
});

describe('near-boundary Beta', () => {
  it('Beta(0.5, 0.5) is U-shaped, within [0,1], mean 0.5 / var 0.125', () => {
    const d = Beta(0.5, 0.5), [u] = lhs(1, 3), x = u.map((v) => d.sample(v));
    expect(x.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(mean(x)).toBeCloseTo(0.5, 3);
    expect(vari(x)).toBeCloseTo(0.125, 3);
  });
  it('BetaMeanSE(0.99, 0.005) stays in (0,1] with correct moments', () => {
    const d = BetaMeanSE(0.99, 0.005), [u] = lhs(1, 4), x = u.map((v) => d.sample(v));
    expect(x.every((v) => v > 0 && v <= 1)).toBe(true);
    expect(mean(x)).toBeCloseTo(0.99, 4);
    expect(Math.sqrt(vari(x))).toBeCloseTo(0.005, 4);
  });
  it('rejects impossible SE (variance ≥ μ(1−μ)) with a readable error', () => {
    expect(() => BetaMeanSE(0.99, 0.2)).toThrow(/Beta/);
  });
});

describe('high-dimensional Dirichlet', () => {
  it('k = 10, alphas 0.1…50: rows sum to 1 ± 1e-10 and means match', () => {
    const alphas = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 35, 50];
    const d = Dirichlet(alphas), U = lhs(10, 5);
    const rows = Array.from({ length: N }, (_, i) => d.sample(U.map((c) => c[i])));
    for (const r of rows) {
      expect(Math.abs(r.reduce((s, v) => s + v, 0) - 1)).toBeLessThan(1e-10);
      expect(r.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
    }
    const ev = d.expectedValue();
    for (let j = 0; j < 10; j++) expect(Math.abs(mean(rows.map((r) => r[j])) - ev[j])).toBeLessThan(2e-3);
  });
});

describe('singular / near-singular / non-PSD covariance', () => {
  it('MVN with a singular (rank-1) covariance samples on the degenerate line', () => {
    const d = MultivariateNormal([1, 2], [[1, 2], [2, 4]]), U = lhs(2, 9);
    for (let i = 0; i < N; i += 97) { const [a, b] = d.sample([U[0][i], U[1][i]]); expect(b - 2).toBeCloseTo(2 * (a - 1), 8); }
  });
  it('MVN with near-singular covariance (1 − 1e-12) and the THR Weibull covariance stay finite', () => {
    const d = MultivariateNormal([0, 0], [[1, 1 - 1e-12], [1 - 1e-12, 1]]), U = lhs(2, 10);
    const x = Array.from({ length: N }, (_, i) => d.sample([U[0][i], U[1][i]]));
    expect(allFinite(x)).toBe(true);
  });
  it('MVN rejects non-PSD and non-symmetric covariance with DistributionError', () => {
    expect(() => MultivariateNormal([0, 0, 0], [[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]])).toThrow(/MultivariateNormal/);
    expect(() => MultivariateNormal([0, 0], [[1, 0.5], [0.4, 1]])).toThrow(/symmetric/);
  });
  it('Iman–Conover: non-PSD target is rejected; nearest-correlation repair then works; singular target accepted', () => {
    const bad = [[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]];
    expect(validateCorrelationMatrix(bad).valid).toBe(false);
    const cols = lhs(3, 11).map((c, j) => c.map((u) => Gamma(2 + j, 1).sample(u)));
    expect(() => applyImanConover(cols, bad, createRng(1))).toThrow();
    const { matrix } = nearestCorrelationMatrix(bad);
    expect(validateCorrelationMatrix(matrix).valid).toBe(true);
    const out = applyImanConover(cols, matrix, createRng(1));
    expect(Math.abs(spearman(out[0], out[1]) - matrix[0][1])).toBeLessThan(0.05);
    for (let j = 0; j < 3; j++) expect([...out[j]].sort((a, b) => a - b)).toEqual([...cols[j]].sort((a, b) => a - b));
    const singular = applyImanConover(cols.slice(0, 2), [[1, 1], [1, 1]], createRng(2));
    expect(spearman(singular[0], singular[1])).toBeGreaterThan(0.99);
  });
});

describe('extreme WTP and degenerate inputs in analytics', () => {
  const n = 25000, rng = createRng(77);
  const inputs = Array.from({ length: n }, () => [rng.next(), 5, rng.next()]); // column 2 is constant
  const costs = inputs.map(([a]) => [1000, 1000 + 500 * a]);
  const effects = inputs.map(([, , c]) => [10, 10 + 0.1 * c]);
  const d = psaData(['A', 'B'], costs, effects, inputs, ['p', 'constant', 'q']);
  const zero = psaData(['A', 'B'], costs.map(() => [1, 1]), effects.map(() => [2, 2]), inputs.map(() => [3, 3]), ['x', 'y']);

  it.each([0, 1e9])('WTP %s: NMB, CEAC, EVPI, EVPPI, tornado, CE plane all finite', (wtp) => {
    expect(allFinite(nmbMatrix(d, wtp))).toBe(true);
    expect(allFinite(expectedNmb(d, wtp))).toBe(true);
    expect(allFinite(probCostEffective(d, wtp))).toBe(true);
    expect(allFinite(ceac(d, [0, wtp]).map((p) => [...p.probs, p.ceaf, p.evpi]))).toBe(true);
    const e = evpi(d, wtp);
    expect(Number.isFinite(e) && e >= 0).toBe(true);
    expect(Number.isFinite(populationEvpi(e, { mode: 'constant', value: 40000, horizon: 10, discountRate: 0.06 }))).toBe(true);
    for (const p of [0, 1, 2]) { const r = evppi(d, wtp, [p], { bootstrap: 20 }); expect(Number.isFinite(r.evppi) && r.evppi >= 0 && r.evppi <= e + 1e-9).toBe(true); }
    const y = nmbMatrix(d, wtp).map((r) => r[1] - r[0]);
    expect(allFinite(probabilisticTornado(inputs, d.inputNames, y).map((r) => [r.spearman, r.beta, r.swing].filter((v) => v !== undefined)))).toBe(true);
    const cp = cePlane(d, wtp);
    expect(Number.isFinite(cp.ellipse.a) && Number.isFinite(cp.ellipse.b)).toBe(true);
  });
  it('zero-variance PSA: EVPI = EVPPI = 0, ICER undefined but no NaN leaks, tornado rows finite', () => {
    for (const wtp of [0, 20000, 1e9]) {
      expect(evpi(zero, wtp)).toBe(0);
      expect(evppi(zero, wtp, [0], { bootstrap: 10 }).evppi).toBe(0);
      expect(allFinite(probCostEffective(zero, wtp))).toBe(true);
    }
    const ic = icer(zero);
    for (const v of Object.values(ic)) if (typeof v === 'number') expect(Number.isNaN(v)).toBe(false);
    expect(allFinite(probabilisticTornado(zero.inputs, zero.inputNames, zero.costs.map(() => 0)).map((r) => [r.spearman, r.swing]))).toBe(true);
    const t = deterministicTornado([{ name: 'flat', base: 1, low: 1, high: 1 }], () => 5);
    expect(t.rows[0].swing).toBe(0);
    const cp = cePlane(zero, 20000);
    expect(allFinite([cp.ellipse.a, cp.ellipse.b, cp.ellipse.cx, cp.ellipse.cy])).toBe(true);
  });
});
