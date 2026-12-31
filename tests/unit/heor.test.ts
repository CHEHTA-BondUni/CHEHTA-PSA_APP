import { describe, expect, it } from 'vitest';
import { createRng, invNormalCdf, sampleUniforms } from '../../src/engine/rng';
import {
  CHI2_2_95, ceac, cePlane, confidenceEllipse, deterministicTornado, effectivePopulation, evpi, evppi, expectedNmb, icer, inmb,
  insideEllipse, meanInmb, nmbMatrix, populationEvpi, probCostEffective, probabilisticTornado, psaData, wtpGrid, bsplineBasis,
  fromScenario, type PsaData,
} from '../../src/heor';
import { engineOneWay } from '../../src/heor/oneWay';
import { ModelEngine } from '../../src/evaluator/engine';
import { runSimulation } from '../../src/engine/runner';
import { BRIGGS_EXAMPLES } from '../../src/examples/briggs-2007';
import { voiTreeExample } from '../../src/examples/briggs-2007/voiTree';
import { hivExample } from '../../src/examples/briggs-2007/hiv';
import { groupsToParams } from '../../src/office/dialogBridge';

const normals = (n: number, k: number, seed: number) => sampleUniforms(n, k, 'LHS', createRng(seed)).map((c) => c.map(invNormalCdf));

/** Two strategies; INB(λ) = λ·ΔQ − ΔC with ΔQ = 0.1 + sQ·z1, ΔC = 1000·(1 + sC·z2). */
function twoStrategyData(n: number, sQ: number, sC: number, seed = 1): PsaData {
  const [z1, z2, z3] = normals(n, 3, seed);
  const costs = z1.map((_, i) => [1000, 2000 + 1000 * sC * z2[i]]);
  const effects = z1.map((_, i) => [1, 1.1 + sQ * z1[i]]);
  return psaData(['A', 'B'], costs, effects, z1.map((_, i) => [z1[i], z2[i], z3[i]]), ['q', 'c', 'noise']);
}

describe('NMB / INMB / ICER', () => {
  const d = psaData(['A', 'B'], [[100, 300], [200, 100]], [[1, 1.5], [1, 0.8]]);
  it('computes NMB and INMB', () => {
    expect(nmbMatrix(d, 1000)).toEqual([[900, 1200], [800, 700]]);
    inmb(d, 1000).forEach((v, i) => expect(v).toBeCloseTo([300, -100][i], 9));
    expect(meanInmb(d, 1000)).toBeCloseTo(100, 9);
    expect(expectedNmb(d, 1000)).toEqual([850, 950]);
    expect(probCostEffective(d, 1000)).toEqual([0.5, 0.5]);
  });
  it('computes ICER and dominance', () => {
    const r = icer(d);
    expect(r.deltaCost).toBe(50);
    expect(r.deltaEffect).toBeCloseTo(0.15, 12);
    expect(r.icer).toBeCloseTo(50 / 0.15, 9);
    expect(icer(psaData(['A', 'B'], [[100, 50]], [[1, 2]])).kind).toBe('dominant');
  });
});

describe('CEAC / CEAF', () => {
  const [z1, z2, z3] = normals(4000, 3, 3);
  const d = psaData(['A', 'B', 'C'], z1.map((_, i) => [0, 5000 + 2000 * z1[i], 12000 + 3000 * z2[i]]), z1.map((_, i) => [1, 1.2 + 0.1 * z3[i], 1.35 + 0.15 * z1[i]]));
  const pts = ceac(d, wtpGrid(0, 150000, 30));
  it('probabilities sum to 1 at every WTP', () => {
    for (const p of pts) expect(p.probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(pts[0].probs[0]).toBeGreaterThan(0.99); // λ=0 → cheapest (B/C rarely have negative sampled cost)
  });
  it('CEAF follows the strategy with max expected NMB', () => {
    for (const p of pts) {
      const e = expectedNmb(d, p.wtp);
      expect(p.optimal).toBe(e.indexOf(Math.max(...e)));
      expect(p.ceaf).toBe(p.probs[p.optimal]);
    }
    expect(new Set(pts.map((p) => p.optimal)).size).toBe(3);
  });
  it('rejects bad grids', () => expect(() => wtpGrid(10, 0)).toThrow());
});

describe('EVPI / population EVPI', () => {
  it('is ≥ 0, matches the analytic normal result, and increases with uncertainty', () => {
    // At λ = 10,000: INB = 1000·sQ·z1 − 1000·sC·z2 (mean 0) ⇒ EVPI = σ/√(2π)
    const vals = [0.05, 0.1, 0.2, 0.4].map((s) => {
      const d = twoStrategyData(20000, s, 0.5, 11);
      const e = evpi(d, 10000);
      const sigma = Math.sqrt((10000 * s) ** 2 + 500 ** 2);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e / (sigma / Math.sqrt(2 * Math.PI))).toBeCloseTo(1, 1);
      return e;
    });
    for (let i = 1; i < vals.length; i++) expect(vals[i]).toBeGreaterThan(vals[i - 1]);
    expect(evpi(psaData(['A', 'B'], [[1, 2], [1, 2]], [[1, 1], [1, 1]]), 5)).toBe(0);
  });
  it('discounts constant and year-by-year population streams', () => {
    expect(effectivePopulation({ mode: 'constant', value: 1000, horizon: 3, discountRate: 0 })).toBe(3000);
    expect(effectivePopulation({ mode: 'constant', value: 1000, horizon: 2, discountRate: 0.05 })).toBeCloseTo(1000 + 1000 / 1.05, 9);
    expect(effectivePopulation({ mode: 'range', stream: [100, 200, 300], discountRate: 0.035 })).toBeCloseTo(100 + 200 / 1.035 + 300 / 1.035 ** 2, 9);
    expect(populationEvpi(2, { mode: 'range', stream: [10, 10] })).toBe(40);
    expect(() => effectivePopulation({ mode: 'range', stream: [-1] })).toThrow();
  });
});

describe('EVPPI (regression, bootstrap SE)', () => {
  const d = twoStrategyData(5000, 0.2, 0.5, 21);
  const wtp = 10000;
  const total = evpi(d, wtp);
  const q = evppi(d, wtp, [0]);
  const c = evppi(d, wtp, [1]);
  const noise = evppi(d, wtp, [2]);
  const both = evppi(d, wtp, [0, 1]);
  it('EVPPI ≤ EVPI, clamped ≥ 0, with bootstrap SE > 0 for informative parameters', () => {
    for (const r of [q, c, noise, both]) {
      expect(r.evppi).toBeGreaterThanOrEqual(0);
      expect(r.evppi).toBeLessThanOrEqual(total + 1e-9);
    }
    expect(q.se).toBeGreaterThan(0);
    expect(c.se).toBeGreaterThan(0);
    expect(noise.evppi).toBeLessThan(0.05 * total);
  });
  it('matches the analytic linear-normal EVPPI and grouped ≈ EVPI', () => {
    // INB = 2000 z1 − 500 z2: EVPPI(z1) = E[max(0, 2000 z1)] = 2000/√(2π)
    expect(q.evppi / (2000 / Math.sqrt(2 * Math.PI))).toBeCloseTo(1, 1);
    expect(both.evppi / total).toBeGreaterThan(0.97);
    expect(both.evppi).toBeGreaterThanOrEqual(Math.max(q.evppi, c.evppi) - 2 * q.se);
    expect(q.r2[0]).toBeGreaterThan(0.9);
  });
  it('captures non-linear effects with B-splines', () => {
    const [z] = normals(4000, 1, 5);
    const nl = psaData(['A', 'B'], z.map((v) => [0, 1000 * (v * v - 1)]), z.map(() => [0, 0]), z.map((v) => [v]), ['z']);
    // INB = −1000(z²−1): EVPPI = E[max(0, INB)] − max(0, E[INB]) = EVPI (fully determined)
    const r = evppi(nl, 1, [0]);
    expect(r.evppi / evpi(nl, 1)).toBeGreaterThan(0.95);
  });
  it('B-spline basis is a partition of unity', () => {
    const B = bsplineBasis([0, 0.13, 0.5, 0.77, 1], 3);
    for (const row of B) expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(B[0].length).toBe(7);
  });
  it('is reproducible and validates indices', () => {
    expect(evppi(d, wtp, [0]).se).toBe(q.se);
    expect(() => evppi(d, wtp, [9])).toThrow(/out of range/);
  });
});

describe('CE plane', () => {
  const [z1, z2] = normals(10000, 2, 8);
  const d = psaData(['A', 'B'], z1.map((_, i) => [0, 500 + 800 * (0.6 * z1[i] + 0.8 * z2[i])]), z1.map((_, i) => [0, 0.05 + 0.04 * z1[i]]));
  const ce = cePlane(d, 20000);
  it('quadrant counts sum to iterations', () => {
    const q = ce.quadrants;
    expect(q.NE + q.NW + q.SE + q.SW).toBe(10000);
    expect(ce.quadrantPct.NE + ce.quadrantPct.NW + ce.quadrantPct.SE + ce.quadrantPct.SW).toBeCloseTo(1, 12);
  });
  it('95% ellipse covers ≈95% of bivariate-normal points and has correct geometry', () => {
    const inside = ce.points.filter((p) => insideEllipse(ce.ellipse, p)).length / ce.points.length;
    expect(inside).toBeGreaterThan(0.94);
    expect(inside).toBeLessThan(0.96);
    expect(ce.ellipse.cx).toBeCloseTo(0.05, 3);
    const diag = confidenceEllipse(z1.map((v, i) => ({ dQ: 3 * v, dC: z2[i] })));
    expect(diag.a).toBeCloseTo(Math.sqrt(CHI2_2_95 * 9), 1);
    expect(diag.b).toBeCloseTo(Math.sqrt(CHI2_2_95), 1);
    expect(Math.abs(Math.sin(diag.angle))).toBeLessThan(0.05);
    expect(ce.wtpLine[1].dC / ce.wtpLine[1].dQ).toBeCloseTo(20000, 6);
  });
});

describe('Tornado (probabilistic + deterministic)', () => {
  const [x1, x2, x3] = normals(5000, 3, 4);
  const X = x1.map((_, i) => [x2[i], x1[i], x3[i]]);
  const y = x1.map((_, i) => 3 * x1[i] - 1.5 * x2[i] + 0.1 * x3[i]);
  it('sorts by |Spearman|, |β| and |swing|', () => {
    for (const by of ['spearman', 'beta', 'swing'] as const) {
      const rows = probabilisticTornado(X, ['b', 'a', 'c'], y, by);
      expect(rows.map((r) => r.name)).toEqual(['a', 'b', 'c']);
      const key = rows.map((r) => Math.abs(by === 'spearman' ? r.spearman : by === 'beta' ? r.beta : r.swing));
      for (let i = 1; i < key.length; i++) expect(key[i]).toBeLessThanOrEqual(key[i - 1]);
    }
    const r = probabilisticTornado(X, ['b', 'a', 'c'], y);
    expect(r[1].spearman).toBeLessThan(0);
    expect(r[0].beta / r[1].beta).toBeCloseTo(-2, 1);
  });
  it('deterministic one-way sorts by swing', () => {
    const t = deterministicTornado(
      [{ name: 'p', base: 1, low: 0, high: 2 }, { name: 'q', base: 1, low: 0.5, high: 1.5 }, { name: 'r', base: 0, low: -10, high: 10 }],
      ([p, q, r]) => 5 * p + q + 0.01 * r,
    );
    expect(t.baseValue).toBe(6);
    expect(t.rows.map((x) => x.name)).toEqual(['p', 'q', 'r']);
    expect(t.rows[0].swing).toBe(10);
  });
  it('engine one-way varies model inputs across their 95% interval', () => {
    const e = new ModelEngine(voiTreeExample().model);
    const t = engineOneWay(e, (o) => (o['QALY - NP1'] - o['QALY - Standard']) * 2500 - (o['Cost - NP1'] - o['Cost - Standard']));
    expect(t.rows.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < t.rows.length; i++) expect(t.rows[i].swing).toBeLessThanOrEqual(t.rows[i - 1].swing);
    expect(t.rows[0].low).toBeLessThan(t.rows[0].base);
    expect(e.getValue('THR_Inputs!B6')).toBeCloseTo(0.02, 12); // engine restored to deterministic
  });
});

describe('Briggs et al. examples', () => {
  it.each(BRIGGS_EXAMPLES.map((f) => [f().id, f] as const))('%s runs cleanly', async (_id, f) => {
    const ex = f();
    const res = await runSimulation(ex.model, { iterations: 1000, samplingMethod: 'LHS', seed: 7, correlations: ex.correlations });
    expect(res.preflight.errors).toBe(0);
    expect(res.preflight.requiresFallback).toBe(false);
    expect(res.invalidIterations).toBe(0);
    const d = fromScenario(res, 0);
    expect(d.strategies).toHaveLength(2);
    expect(groupsToParams(res, ex.evppiGroups).length).toBe(ex.evppiGroups.length);
  }, 60000);

  it('HIV: Dirichlet rows sum to 1, ICER in the textbook range, two Simtable scenarios', async () => {
    const ex = hivExample();
    const res = await runSimulation(ex.model, { iterations: 2000, samplingMethod: 'LHS', seed: 3, correlations: ex.correlations });
    const dirichletA = res.inputs.map((x, j) => (x.cell === 'HIV_Inputs!B5' ? j : -1)).filter((j) => j >= 0);
    expect(dirichletA).toHaveLength(4);
    for (const row of res.scenarios[0].X.slice(0, 50)) expect(dirichletA.reduce((s, j) => s + row[j], 0)).toBeCloseTo(1, 12);
    expect(res.scenarios).toHaveLength(2);
    const r = icer(fromScenario(res, 0));
    expect(r.icer).toBeGreaterThan(5000);
    expect(r.icer).toBeLessThan(8000);
    expect(icer(fromScenario(res, 1)).deltaCost).toBeGreaterThan(r.deltaCost); // lower discount → higher costs
  }, 60000);

  it('VOI tree reproduces textbook VOI behaviour', async () => {
    const ex = voiTreeExample();
    const res = await runSimulation(ex.model, { iterations: 4000, samplingMethod: 'LHS', seed: 2006 });
    const d = fromScenario(res, 0);
    const ic = icer(d).icer!;
    const curve = ceac(d, wtpGrid(0, 80000, 80));
    const peak = curve.reduce((m, p) => (p.evpi > m.evpi ? p : m));
    expect(Math.abs(peak.wtp - ic) / ic).toBeLessThan(0.3); // EVPI peaks near the ICER
    const groups = groupsToParams(res, ex.evppiGroups);
    const total = evpi(d, ic);
    const eff = evppi(d, ic, groups[0].params);
    const singles = groups[0].params.map((p) => evppi(d, ic, [p]).evppi);
    expect(eff.evppi).toBeLessThanOrEqual(total + 1e-9);
    expect(eff.evppi).toBeGreaterThanOrEqual(Math.max(...singles) - 2 * eff.se);
    expect(eff.evppi / total).toBeGreaterThan(0.5); // efficacy dominates decision uncertainty
  }, 60000);
});
