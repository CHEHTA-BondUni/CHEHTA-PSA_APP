/** Phase 5 · Priority 3 — evaluator, pre-flight and Excel-fallback torture tests. */
import { describe, expect, it, vi } from 'vitest';
import { buildModel } from '../../src/evaluator/model';
import { ModelEngine } from '../../src/evaluator/engine';
import { runPreflight } from '../../src/validation/preflight';
import { runSimulation, SimulationCancelledError, PreflightBlockedError, type CellSnapshot, type WorkbookAdapter } from '../../src/engine/runner';
import type { Scalar } from '../../src/evaluator/types';
import type { WorkbookModel } from '../../src/evaluator/model';

const base = (extra: Record<string, unknown> = {}) => buildModel({
  S: {
    A1: '=CHEHTA.PSA_NORMAL(100, 10)', A2: '=CHEHTA.PSA_BETA(20, 80)',
    B1: '=CHEHTA.PSA_OUTPUT(A1*2, "Cost - A")', B2: '=CHEHTA.PSA_OUTPUT(A1*3, "Cost - B")',
    C1: '=CHEHTA.PSA_OUTPUT(A2, "QALY - A")', C2: '=CHEHTA.PSA_OUTPUT(A2+0.1, "QALY - B")',
    ...extra,
  },
});
const codes = (m: WorkbookModel) => runPreflight(m).issues.map((i) => `${i.severity}:${i.code}:${i.cell ?? ''}`);

describe('circular references', () => {
  it('multi-hop A1→B1→C1→A1 is a hard pre-flight error and blocks the run', async () => {
    const m = buildModel({ S: { A1: '=B1+1', B1: '=C1+1', C1: '=A1+1', D1: '=CHEHTA.PSA_NORMAL(0,1)', E1: '=CHEHTA.PSA_OUTPUT(D1+A1, "Cost - X")' } });
    const r = runPreflight(m);
    expect(r.canRun).toBe(false);
    expect(r.issues.find((i) => i.code === 'circular-reference')?.message).toMatch(/A1.*B1.*C1/);
    await expect(runSimulation(m, { iterations: 10, samplingMethod: 'LHS', seed: 1 })).rejects.toBeInstanceOf(PreflightBlockedError);
  });
  it('self-reference is a hard error', () => {
    expect(codes(base({ D1: '=D1*2' }))).toContain('error:circular-reference:S!D1');
  });
});

describe('#DIV/0! handling', () => {
  it('IFERROR-guarded division is fine; unguarded #DIV/0! output is counted as invalid, never NaN-silent', async () => {
    const guarded = base({ D1: '=IFERROR(IFERROR(1/0, 1/(A1-A1)), 7)', D2: '=CHEHTA.PSA_OUTPUT(D1, "Guard")' });
    const e = new ModelEngine(guarded);
    expect(e.getValue('S!D1')).toBe(7);
    const ok = await runSimulation(guarded, { iterations: 200, samplingMethod: 'LHS', seed: 3 });
    expect(ok.invalidIterations).toBe(0);
    const bad = base({ D1: '=1/(A2-A2)', D2: '=CHEHTA.PSA_OUTPUT(D1, "Unguarded")' });
    const res = await runSimulation(bad, { iterations: 200, samplingMethod: 'LHS', seed: 3 });
    expect(res.invalidIterations).toBe(200);
    expect(res.scenarios[0].summaries['Unguarded']?.count ?? 0).toBe(0);
  });
});

describe('volatile / unsupported functions', () => {
  it.each([['NOW()', 'volatile-function'], ['RAND()', 'volatile-function'], ['OFFSET(S!A1,1,0)', 'volatile-function'], ['INDIRECT("S!A1")', 'volatile-function'], ['VLOOKUP(1,S!A1:B2,2,FALSE)', 'unsupported-formula']])(
    '%s → warning + fallback required, no hard error', (f, code) => {
      const r = runPreflight(base({ D1: `=${f}` }));
      expect(r.canRun).toBe(true);
      expect(r.requiresFallback).toBe(true);
      expect(r.issues.some((i) => i.code === code && i.cell === 'S!D1' && i.severity === 'warning')).toBe(true);
    });
  it('original LSHTM workbook constructs (defined names, VLOOKUP, BETAINV/GAMMAINV/NORMINV + RAND) trigger the warning + fallback', () => {
    const r = runPreflight(base({
      D1: '=IF(male=0,VLOOKUP(cycle+age,lifetable,3,1),IF(male=1,VLOOKUP(cycle+age,lifetable,2,1),"error"))',
      D2: '=BETAINV(RAND(),$G$16,$H$16)', D3: '=GAMMAINV(RAND(),G33,H33)', D4: '=NORMINV(RAND(),0,1)', D5: '=EXP(cons+ageC*age+maleC*male)',
    }));
    expect(r.canRun).toBe(true);
    expect(r.requiresFallback).toBe(true);
    for (const c of ['D1', 'D2', 'D3', 'D4', 'D5']) expect(r.issues.some((i) => i.cell === `S!${c}` && i.severity === 'warning')).toBe(true);
  });
  it('auto path asks before falling back and cancelling the prompt aborts cleanly', async () => {
    const choose = vi.fn(async () => 'cancel' as const);
    await expect(runSimulation(base({ D1: '=NOW()' }), { iterations: 10, samplingMethod: 'LHS', seed: 1, chooseFallback: choose })).rejects.toBeInstanceOf(SimulationCancelledError);
    expect(choose).toHaveBeenCalledOnce();
  });
});

function fakeAdapter(model: WorkbookModel, failAt?: number) {
  const formulas = new Map<string, string>();
  for (const [s, cells] of Object.entries(model.sheets)) for (const [a1, c] of Object.entries(cells)) if (c.formula) formulas.set(`${s}!${a1}`, c.formula);
  const original = new Map(formulas);
  let calls = 0;
  const engine = new ModelEngine(model);
  const adapter: WorkbookAdapter & { formulas: Map<string, string>; original: Map<string, string>; calls: () => number } = {
    formulas, original, calls: () => calls,
    snapshot: vi.fn(async (keys: string[]): Promise<CellSnapshot[]> => keys.map((key) => ({ key, formula: formulas.get(key)! }))),
    writeAndRecalc: vi.fn(async (updates: { key: string; formula: string }[], read: string[]): Promise<Scalar[]> => {
      calls++;
      for (const u of updates) formulas.set(u.key, u.formula);
      if (failAt && calls === failAt) throw new Error(`write loop exploded at ${calls}`);
      return read.map((k) => engine.getValue(k));
    }),
    restore: vi.fn(async (snap: CellSnapshot[]) => { for (const s of snap) formulas.set(s.key, s.formula as string); }),
  };
  return adapter;
}

describe('mid-run cancellation (AbortSignal)', () => {
  const N = 5000;
  it.each([1, 250, 4999])('fast path cancelled at iteration %i rejects with SimulationCancelledError', async (at) => {
    const ac = new AbortController();
    let last = -1;
    const p = runSimulation(base(), { iterations: N, samplingMethod: 'LHS', seed: 5, yieldEvery: 1, signal: ac.signal, onProgress: (pr) => { last = pr.iteration; if (pr.iteration >= at) ac.abort(); } });
    await expect(p).rejects.toBeInstanceOf(SimulationCancelledError);
    expect(last).toBe(at);
  }, 30000);
  it.each([1, 250, 4999])('Excel fallback cancelled at iteration %i restores every original formula', async (at) => {
    const m = base();
    const ad = fakeAdapter(m);
    const ac = new AbortController();
    const p = runSimulation(m, { iterations: N, samplingMethod: 'LHS', seed: 5, yieldEvery: 1, path: 'excel', adapter: ad, signal: ac.signal, onProgress: (pr) => { if (pr.iteration >= at) ac.abort(); } });
    await expect(p).rejects.toBeInstanceOf(SimulationCancelledError);
    expect(ad.restore).toHaveBeenCalledOnce();
    expect(ad.calls()).toBe(at);
    expect(ad.formulas).toEqual(ad.original);
  }, 30000);
});

describe('forced exception inside the Excel fallback write loop', () => {
  it.each([1, 2, 137])('throw on write #%i → error propagates, formulas restored exactly', async (failAt) => {
    const m = base();
    const ad = fakeAdapter(m, failAt);
    await expect(runSimulation(m, { iterations: 300, samplingMethod: 'LHS', seed: 9, path: 'excel', adapter: ad })).rejects.toThrow(`write loop exploded at ${failAt}`);
    expect(ad.restore).toHaveBeenCalledOnce();
    expect(ad.formulas).toEqual(ad.original);
  });
  it('exception in restore itself still surfaces (no silent swallow)', async () => {
    const m = base();
    const ad = fakeAdapter(m, 3);
    ad.restore = vi.fn(async () => { throw new Error('restore failed'); });
    await expect(runSimulation(m, { iterations: 10, samplingMethod: 'LHS', seed: 9, path: 'excel', adapter: ad })).rejects.toThrow(/restore failed|write loop exploded/);
  });
  it('successful fallback run also restores formulas and matches the fast path draws', async () => {
    const m = base();
    const ad = fakeAdapter(m);
    const r = await runSimulation(m, { iterations: 50, samplingMethod: 'LHS', seed: 12, path: 'excel', adapter: ad });
    const f = await runSimulation(m, { iterations: 50, samplingMethod: 'LHS', seed: 12, path: 'fast' });
    expect(ad.formulas).toEqual(ad.original);
    expect(r.scenarios[0].X).toEqual(f.scenarios[0].X);
  });
});
