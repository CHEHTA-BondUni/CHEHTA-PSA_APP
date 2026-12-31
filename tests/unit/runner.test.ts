import { describe, expect, it, vi } from 'vitest';
import { buildModel } from '../../src/evaluator/model';
import { ModelEngine } from '../../src/evaluator/engine';
import { runPreflight, classifyOutput } from '../../src/validation/preflight';
import {
  PreflightBlockedError, runSimulation, SimulationCancelledError, type CellSnapshot, type WorkbookAdapter,
} from '../../src/engine/runner';
import { spearman } from '../../src/engine/correlation';
import { demoModel } from '../../src/examples/demoModel';
import type { Scalar } from '../../src/evaluator/types';

/** Two-strategy cost/QALY model with a 2-scenario Simtable on the discount rate. */
const twoStrategy = () => buildModel({
  P: {
    B1: '=CHEHTA.PSA_GAMMAMEANSE(5000, 800)', // drug cost
    B2: '=CHEHTA.PSA_BETAMEANSE(0.75, 0.05)', // utility comparator
    B3: '=CHEHTA.PSA_NORMAL(0.08, 0.02)', // utility gain
    B4: '=CHEHTA.PSA_SIMTABLE({0.05, 0.035})', // discount rate
    B5: 1000,
  },
  R: {
    A1: '=CHEHTA.PSA_OUTPUT(NPV(P!B4, P!B5, P!B5), "Cost - Comparator")',
    A2: '=CHEHTA.PSA_OUTPUT(NPV(P!B4, P!B2, P!B2), "QALY - Comparator")',
    A3: '=CHEHTA.PSA_OUTPUT(NPV(P!B4, P!B5+P!B1, P!B5+P!B1), "Cost - New")',
    A4: '=CHEHTA.PSA_OUTPUT(NPV(P!B4, P!B2+P!B3, P!B2+P!B3), "QALY - New")',
  },
});
const annuity = (r: number) => 1 / (1 + r) + 1 / (1 + r) ** 2;

describe('pre-flight validator', () => {
  it('passes a valid model', () => {
    const r = runPreflight(twoStrategy(), { iterations: 5000 });
    expect(r.canRun).toBe(true);
    expect(r.errors).toBe(0);
    expect(r.summary).toMatchObject({ inputs: 3, outputs: 4, scenarios: 2 });
  });
  it('catches bad parameters with cell locations', () => {
    const r = runPreflight(buildModel({ S: { A1: '=CHEHTA.PSA_NORMAL(1, -1)', A2: '=CHEHTA.PSA_TRIANGULAR(5, 3, 8)', A3: '=CHEHTA.PSA_BETA(2, 2, 1, 0)', A4: '=CHEHTA.PSA_OUTPUT(A1)' } }));
    expect(r.canRun).toBe(false);
    const bad = r.issues.filter((i) => i.code === 'distribution-parameters');
    expect(bad.map((i) => i.cell)).toEqual(['S!A1', 'S!A2', 'S!A3']);
    expect(bad[0].message).toMatch(/sd must be ≥ 0/);
    expect(bad[1].message).toMatch(/min \(5\) must be ≤ mode \(3\)/);
    expect(bad[2].message).toMatch(/min \(1\) must be < max \(0\)/);
  });
  it('catches non-PSD / non-symmetric correlation and unknown inputs', () => {
    const r = runPreflight(twoStrategy(), {
      correlations: [
        { name: 'bad', inputs: ['P!B1', 'P!B2', 'P!B3'], matrix: [[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]] },
        { name: 'asym', inputs: ['P!B1', 'P!B2'], matrix: [[1, 0.5], [0.4, 1]] },
        { name: 'missing', inputs: ['P!B1', 'P!B5'], matrix: [[1, 0.2], [0.2, 1]] },
      ],
    });
    const msgs = r.issues.filter((i) => i.code.startsWith('correlation')).map((i) => i.message).join('\n');
    expect(msgs).toMatch(/bad.*positive semi-definite/);
    expect(msgs).toMatch(/asym.*symmetric/);
    expect(msgs).toMatch(/missing.*P!B5 is not a univariate/);
    expect(r.canRun).toBe(false);
  });
  it('catches circular references and missing/unpaired outputs', () => {
    const r = runPreflight(buildModel({ S: { A1: '=B1', B1: '=A1+CHEHTA.PSA_UNIFORM(0,1)' } }));
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['circular-reference', 'no-outputs']));
    const u = runPreflight(buildModel({ S: { A1: '=CHEHTA.PSA_OUTPUT(1, "Cost - A")', A2: '=CHEHTA.PSA_OUTPUT(1, "QALY - B")' } }));
    expect(u.issues.filter((i) => i.code === 'unpaired-output')).toHaveLength(2);
    expect(u.canRun).toBe(true);
  });
  it('flags unsupported formulas as warnings that require the fallback', () => {
    const m = twoStrategy();
    m.sheets.R.A5 = { formula: '=VLOOKUP(1, P!B1:B2, 1, FALSE)', value: 0 };
    m.sheets.R.A6 = { formula: '=NOW()', value: 0 };
    const r = runPreflight(m);
    expect(r.canRun).toBe(true);
    expect(r.requiresFallback).toBe(true);
    expect(r.issues.filter((i) => i.severity === 'warning').map((i) => i.cell)).toEqual(expect.arrayContaining(['R!A5', 'R!A6']));
  });
  it('classifies output names', () => {
    expect(classifyOutput('Cost - New')).toMatchObject({ role: 'cost', strategy: 'new' });
    expect(classifyOutput('Usual care QALYs')).toMatchObject({ role: 'effect', strategy: 'usual care' });
    expect(classifyOutput('ICER')).toBeNull();
  });
});

describe('fast path runner', () => {
  const opts = { iterations: 5000, samplingMethod: 'LHS' as const, seed: 2026 };

  it('runs 5,000 LHS iterations × 2 Simtable scenarios with correct means', async () => {
    const res = await runSimulation(twoStrategy(), opts);
    expect(res.path).toBe('fast');
    expect(res.scenarios).toHaveLength(2);
    expect(res.inputs).toHaveLength(3);
    expect(res.outputs.map((o) => o.name)).toEqual(['Cost - Comparator', 'QALY - Comparator', 'Cost - New', 'QALY - New']);
    for (const [k, r] of [[0, 0.05], [1, 0.035]] as const) {
      const sc = res.scenarios[k];
      expect(sc.X).toHaveLength(5000);
      expect(sc.Y[0]).toHaveLength(4);
      const a = annuity(r);
      expect(sc.summaries['Cost - Comparator'].mean).toBeCloseTo(1000 * a, 8);
      expect(sc.summaries['Cost - New'].mean / (6000 * a)).toBeCloseTo(1, 3);
      expect(sc.summaries['QALY - New'].mean / (0.83 * a)).toBeCloseTo(1, 3);
    }
    // common random numbers across scenarios
    expect(res.scenarios[0].X).toEqual(res.scenarios[1].X);
    expect(res.scenarios[1].summaries['Cost - New'].mean).toBeGreaterThan(res.scenarios[0].summaries['Cost - New'].mean);
    expect(res.invalidIterations).toBe(0);
  });

  it('is reproducible with a locked seed and differs with another seed', async () => {
    const a = await runSimulation(twoStrategy(), { ...opts, iterations: 500 });
    const b = await runSimulation(twoStrategy(), { ...opts, iterations: 500 });
    const c = await runSimulation(twoStrategy(), { ...opts, iterations: 500, seed: 7 });
    expect(b.scenarios[0].Y).toEqual(a.scenarios[0].Y);
    expect(c.scenarios[0].Y).not.toEqual(a.scenarios[0].Y);
    expect(a.seed).toBe(2026);
  });

  it('applies Iman–Conover correlation between inputs', async () => {
    const res = await runSimulation(twoStrategy(), { ...opts, iterations: 3000, correlations: [{ name: 'c', inputs: ['P!B1', 'P!B3'], matrix: [[1, 0.7], [0.7, 1]] }] });
    const X = res.scenarios[0].X;
    expect(spearman(X.map((r) => r[0]), X.map((r) => r[2]))).toBeCloseTo(0.7, 1);
  });

  it('respects AbortSignal mid-run and reports progress', async () => {
    const ac = new AbortController();
    const seen: number[] = [];
    const p = runSimulation(twoStrategy(), {
      ...opts, signal: ac.signal, yieldEvery: 100,
      onProgress: (pr) => { seen.push(pr.iteration); if (pr.iteration >= 1000) ac.abort(); },
    });
    await expect(p).rejects.toBeInstanceOf(SimulationCancelledError);
    expect(Math.max(...seen)).toBeLessThan(5000);
  });

  it('blocks on pre-flight errors', async () => {
    await expect(runSimulation(buildModel({ S: { A1: '=CHEHTA.PSA_NORMAL(1,-1)' } }), opts)).rejects.toBeInstanceOf(PreflightBlockedError);
  });

  it('runs the demo model', async () => {
    const res = await runSimulation(demoModel(), { ...opts, iterations: 1000 });
    expect(res.scenarios).toHaveLength(2);
    expect(Object.keys(res.scenarios[0].summaries)).toHaveLength(4);
    expect(res.invalidIterations).toBe(0);
  });
});

/** Fake workbook: stores formulas, "recalculates" by evaluating in memory. */
function fakeAdapter(model: ReturnType<typeof twoStrategy>, failAt?: number) {
  const formulas = new Map<string, string>();
  for (const [s, cells] of Object.entries(model.sheets)) for (const [a1, c] of Object.entries(cells)) if (c.formula) formulas.set(`${s}!${a1}`, c.formula);
  const original = new Map(formulas);
  let calls = 0;
  const adapter: WorkbookAdapter & { formulas: Map<string, string>; original: Map<string, string> } = {
    formulas, original,
    snapshot: vi.fn(async (keys: string[]): Promise<CellSnapshot[]> => keys.map((key) => ({ key, formula: formulas.get(key)! }))),
    writeAndRecalc: vi.fn(async (updates: { key: string; formula: string }[], read: string[]): Promise<Scalar[]> => {
      calls++;
      for (const u of updates) formulas.set(u.key, u.formula);
      if (failAt && calls === failAt) throw new Error('Excel calc failed');
      const m = structuredClone(model);
      for (const [k, f] of formulas) { const i = k.lastIndexOf('!'); m.sheets[k.slice(0, i)][k.slice(i + 1)] = { formula: f, value: null }; }
      const e = new ModelEngine(m);
      return read.map((k) => e.getValue(k));
    }),
    restore: vi.fn(async (snap: CellSnapshot[]) => { for (const s of snap) formulas.set(s.key, s.formula as string); }),
  };
  return adapter;
}

describe('Excel fallback path', () => {
  const base = { iterations: 20, samplingMethod: 'LHS' as const, seed: 11, yieldEvery: 5 };

  it('writes draws, matches the fast path, and restores formulas', async () => {
    const m = twoStrategy();
    const ad = fakeAdapter(m);
    const res = await runSimulation(m, { ...base, path: 'excel', adapter: ad });
    const fast = await runSimulation(twoStrategy(), base);
    expect(res.path).toBe('excel');
    res.scenarios.forEach((sc, k) => sc.Y.forEach((row, i) => row.forEach((v, j) => expect(v).toBeCloseTo(fast.scenarios[k].Y[i][j], 9))));
    expect(ad.snapshot).toHaveBeenCalledTimes(1);
    expect(ad.restore).toHaveBeenCalledTimes(1);
    expect([...ad.formulas]).toEqual([...ad.original]);
  });

  it('snapshots before the first write and restores in finally when an error is thrown', async () => {
    const m = twoStrategy();
    const ad = fakeAdapter(m, 3);
    await expect(runSimulation(m, { ...base, path: 'excel', adapter: ad })).rejects.toThrow('Excel calc failed');
    const snapOrder = (ad.snapshot as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    const firstWrite = (ad.writeAndRecalc as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(snapOrder).toBeLessThan(firstWrite);
    expect(ad.restore).toHaveBeenCalledTimes(1);
    expect([...ad.formulas]).toEqual([...ad.original]);
  });

  it('restores formulas when cancelled mid-run', async () => {
    const m = twoStrategy();
    const ad = fakeAdapter(m);
    const ac = new AbortController();
    const p = runSimulation(m, { ...base, path: 'excel', adapter: ad, signal: ac.signal, onProgress: (pr) => { if (pr.iteration >= 10) ac.abort(); } });
    await expect(p).rejects.toBeInstanceOf(SimulationCancelledError);
    expect(ad.restore).toHaveBeenCalledTimes(1);
    expect([...ad.formulas]).toEqual([...ad.original]);
  });

  it('asks before using the fallback for unsupported formulas', async () => {
    const m = twoStrategy();
    m.sheets.R.A9 = { formula: '=NOW()', value: 0 };
    const choose = vi.fn(async () => 'cancel' as const);
    await expect(runSimulation(m, { ...base, chooseFallback: choose })).rejects.toBeInstanceOf(SimulationCancelledError);
    expect(choose).toHaveBeenCalledTimes(1);
    const ad = fakeAdapter(m);
    const res = await runSimulation(m, { ...base, chooseFallback: async () => 'excel', adapter: ad });
    expect(res.path).toBe('excel');
  });

  it('engine snapshot covers every PSA input and Simtable cell', () => {
    const e = new ModelEngine(twoStrategy());
    expect(e.stochasticSites.map((s) => s.cellKey)).toEqual(['P!B1', 'P!B2', 'P!B3']);
    expect(e.simtableSites.map((s) => s.cellKey)).toEqual(['P!B4']);
  });
});
