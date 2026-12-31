/**
 * Hybrid PSA simulation runner.
 *  - Fast path: all iterations evaluated in memory via the formula DAG (default).
 *  - Fallback path: sampled draws written into the workbook and recalculated by Excel, with a
 *    snapshot/try/finally guarantee that original PSA formulas are always restored.
 */
import { ModelEngine, type PsaSite } from '../evaluator/engine';
import type { WorkbookModel } from '../evaluator/model';
import { printFormula, type Node } from '../evaluator/ast';
import type { Scalar } from '../evaluator/types';
import { splitKey, toA1 } from '../evaluator/refs';
import { applyImanConover } from './correlation';
import { createRng, sampleUniforms, type SamplingMethod } from './rng';
import { summaryStats, type SummaryStats } from './stats';
import { resolveCorrelationInput, runPreflight, type PreflightReport } from '../validation/preflight';
import type { CorrelationSpec } from '../config/psaConfigService';

export class SimulationCancelledError extends Error {
  constructor(message = 'Simulation cancelled.') {
    super(message);
    this.name = 'SimulationCancelledError';
  }
}
export class PreflightBlockedError extends Error {
  constructor(public readonly report: PreflightReport) {
    super(`Pre-flight check found ${report.errors} error(s); fix them before running.`);
    this.name = 'PreflightBlockedError';
  }
}

export type RunPath = 'fast' | 'excel';

export interface SimulationProgress {
  iteration: number;
  iterations: number;
  scenario: number;
  scenarios: number;
  elapsedMs: number;
  etaMs: number;
  path: RunPath;
}

export interface CellSnapshot { key: string; formula: Scalar | string }

/** Minimal workbook surface needed by the fallback path (implemented for Excel in office/excelWorkbook.ts). */
export interface WorkbookAdapter {
  snapshot(keys: string[]): Promise<CellSnapshot[]>;
  /** Write formulas/values, let Excel recalculate, then read the given cells' values. */
  writeAndRecalc(updates: { key: string; formula: string }[], readKeys: string[]): Promise<Scalar[]>;
  restore(snapshot: CellSnapshot[]): Promise<void>;
}

export interface SimulationOptions {
  iterations: number;
  samplingMethod: SamplingMethod;
  seed: number | null;
  correlations?: CorrelationSpec[];
  signal?: AbortSignal;
  onProgress?(p: SimulationProgress): void;
  /** Iterations between progress callbacks / UI yields (default 250). */
  yieldEvery?: number;
  /** Force a path; 'auto' (default) uses fast unless pre-flight requires the fallback. */
  path?: 'auto' | RunPath;
  /** Asked when unsupported formulas require Excel; resolve 'excel' to proceed or 'cancel'. */
  chooseFallback?(report: PreflightReport): Promise<'excel' | 'cancel'>;
  adapter?: WorkbookAdapter;
}

export interface InputDescriptor {
  key: string;
  cell: string;
  fn: string;
  component?: number;
  /** Human label (text cell to the left of the input, else the cell address). */
  label: string;
  /** Deterministic distribution parameters (vector for multivariate). */
  params: number[];
  cov?: number[][];
}
export interface OutputDescriptor { key: string; cell: string; name: string }

export interface ScenarioResult {
  scenario: number;
  label: string;
  /** Input matrix X[i][j]: iteration i, input column j. */
  X: number[][];
  /** Output matrix Y[i][k]: iteration i, output k. */
  Y: number[][];
  summaries: Record<string, SummaryStats>;
  elapsedMs: number;
}

export interface SimulationResults {
  path: RunPath;
  iterations: number;
  samplingMethod: SamplingMethod;
  seed: number;
  inputs: InputDescriptor[];
  outputs: OutputDescriptor[];
  scenarios: ScenarioResult[];
  preflight: PreflightReport;
  timing: { startedAt: string; elapsedMs: number };
  /** Iterations where a model output was non-numeric (e.g. invalid sampled parameters). */
  invalidIterations: number;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new SimulationCancelledError();
};

interface Plan {
  engine: ModelEngine;
  sites: PsaSite[];
  offset: Map<string, number>;
  uniforms: number[][]; // column-major: [dim][iteration]
  inputs: InputDescriptor[];
  outputs: OutputDescriptor[];
  scenarios: number;
  seed: number;
}

function buildPlan(engine: ModelEngine, opts: SimulationOptions): Plan {
  const rng = createRng(opts.seed);
  const sites = engine.stochasticSites;
  const offset = new Map<string, number>();
  const inputs: InputDescriptor[] = [];
  let total = 0;
  const labelOf = (cell: string) => {
    const { sheet, row, col } = splitKey(cell);
    const left = col > 1 ? engine.model.sheets[sheet]?.[toA1(row, col - 1)]?.value : null;
    return typeof left === 'string' && left.trim() ? left.trim() : cell;
  };
  const multiCount = new Map<string, number>();
  for (const s of sites) {
    offset.set(s.key, total);
    const base = labelOf(s.cellKey);
    if (s.dimension === 1) inputs.push({ key: s.key, cell: s.cellKey, fn: s.fn, label: base, params: [...s.params] });
    else {
      const k = (multiCount.get(s.cellKey) ?? 0) + 1;
      multiCount.set(s.cellKey, k);
      for (let d = 0; d < s.dimension; d++)
        inputs.push({ key: `${s.key}[${d + 1}]`, cell: s.cellKey, fn: s.fn, component: d + 1, label: `${base}[${d + 1}]`, params: [...s.params], cov: s.cov });
    }
    total += s.dimension;
  }
  const uniforms = sampleUniforms(opts.iterations, total, opts.samplingMethod, rng);
  // Iman–Conover on the uniforms: rank-preserving inverse CDFs carry the rank correlation to the draws.
  for (const spec of opts.correlations ?? []) {
    const cols = spec.inputs.map((ref) => {
      const key = resolveCorrelationInput(engine, ref);
      if (!key) throw new Error(`Correlation “${spec.name}”: input ${ref} is not a univariate PSA_* cell.`);
      return offset.get(key)!;
    });
    const out = applyImanConover(cols.map((c) => uniforms[c]), spec.matrix, rng);
    cols.forEach((c, i) => (uniforms[c] = out[i]));
  }
  const outputs = engine.outputSites.map((o) => ({ key: o.key, cell: o.cellKey, name: o.outputName ?? o.cellKey }));
  return { engine, sites, offset, uniforms, inputs, outputs, scenarios: engine.scenarioCount, seed: rng.seed };
}

function summarise(Y: number[][], outputs: OutputDescriptor[]): Record<string, SummaryStats> {
  const out: Record<string, SummaryStats> = {};
  outputs.forEach((o, k) => {
    const col = Y.map((r) => r[k]).filter(Number.isFinite);
    if (col.length) out[o.name] = summaryStats(col);
  });
  return out;
}

/** Run a PSA. Throws SimulationCancelledError on abort/decline and PreflightBlockedError on hard errors. */
export async function runSimulation(model: WorkbookModel | ModelEngine, opts: SimulationOptions): Promise<SimulationResults> {
  const t0 = now();
  const startedAt = new Date().toISOString();
  const engine = model instanceof ModelEngine ? model : new ModelEngine(model);
  const preflight = runPreflight(engine, { iterations: opts.iterations, correlations: opts.correlations });
  if (!preflight.canRun) throw new PreflightBlockedError(preflight);
  checkAbort(opts.signal);

  let path: RunPath = opts.path === 'excel' ? 'excel' : 'fast';
  if ((opts.path ?? 'auto') === 'auto' && preflight.requiresFallback) {
    const choice = opts.chooseFallback ? await opts.chooseFallback(preflight) : 'cancel';
    if (choice !== 'excel') throw new SimulationCancelledError('Excel fallback declined.');
    path = 'excel';
  }
  if (path === 'excel' && !opts.adapter) throw new Error('Excel fallback requires a workbook adapter.');

  const plan = buildPlan(engine, opts);
  const res = path === 'fast' ? await runFast(plan, opts, t0) : await runExcelFallback(plan, opts, t0, opts.adapter!);
  engine.runAll(); // leave engine in deterministic state
  return {
    path,
    iterations: opts.iterations,
    samplingMethod: opts.samplingMethod,
    seed: plan.seed,
    inputs: plan.inputs,
    outputs: plan.outputs,
    scenarios: res.scenarios,
    preflight,
    timing: { startedAt, elapsedMs: now() - t0 },
    invalidIterations: res.invalid,
  };
}

function progress(opts: SimulationOptions, plan: Plan, s: number, i: number, t0: number, path: RunPath) {
  if (!opts.onProgress) return;
  const total = plan.scenarios * opts.iterations;
  const done = (s - 1) * opts.iterations + i;
  const elapsed = now() - t0;
  opts.onProgress({ iteration: i, iterations: opts.iterations, scenario: s, scenarios: plan.scenarios, elapsedMs: elapsed, etaMs: done ? (elapsed / done) * (total - done) : NaN, path });
}

function rowRecorder(plan: Plan, i: number, scenario: number) {
  const x = new Array<number>(plan.inputs.length).fill(NaN);
  const y = new Array<number>(plan.outputs.length).fill(NaN);
  const inputCol = new Map<string, number>();
  let c = 0;
  for (const s of plan.sites) { inputCol.set(s.key, c); c += s.dimension; }
  const outCol = new Map(plan.outputs.map((o, k) => [o.key, k]));
  const sampled = new Map<string, number | number[]>();
  return {
    x, y, sampled,
    mode: {
      kind: 'sample' as const,
      scenario,
      uniforms: (site: PsaSite) => {
        const off = plan.offset.get(site.key);
        if (off === undefined) throw new Error(`PSA input at ${site.cellKey} was not discovered before the run.`);
        return Array.from({ length: site.dimension }, (_, d) => plan.uniforms[off + d][i]);
      },
      record: (site: PsaSite, v: number | number[]) => {
        if (site.kind === 'output') { const k = outCol.get(site.key); if (k !== undefined) y[k] = v as number; return; }
        sampled.set(site.key, v);
        const col = inputCol.get(site.key);
        if (col === undefined) return;
        if (Array.isArray(v)) v.forEach((vv, d) => (x[col + d] = vv)); else x[col] = v;
      },
    },
  };
}

async function runFast(plan: Plan, opts: SimulationOptions, t0: number) {
  const every = Math.max(1, opts.yieldEvery ?? 250);
  const scenarios: ScenarioResult[] = [];
  let invalid = 0;
  for (let s = 1; s <= plan.scenarios; s++) {
    const ts = now();
    const X: number[][] = [], Y: number[][] = [];
    for (let i = 0; i < opts.iterations; i++) {
      if (i % every === 0) {
        progress(opts, plan, s, i, t0, 'fast');
        await tick();
        checkAbort(opts.signal);
      }
      const rec = rowRecorder(plan, i, s);
      plan.engine.runDirty(rec.mode);
      if (rec.y.some((v) => !Number.isFinite(v))) invalid++;
      X.push(rec.x);
      Y.push(rec.y);
    }
    progress(opts, plan, s, opts.iterations, t0, 'fast');
    scenarios.push({ scenario: s, label: `Sim ${s}`, X, Y, summaries: summarise(Y, plan.outputs), elapsedMs: now() - ts });
  }
  return { scenarios, invalid };
}

/** Replace PSA call nodes in a cell's formula with sampled literals. */
function formulaWithDraws(ast: Node, cell: string, plan: Plan, sampled: Map<string, number | number[]>, scenario: number): string {
  return '=' + printFormula(ast, (n) => {
    if (n.type !== 'call' || !n.fn.startsWith('PSA_')) return undefined;
    const site = plan.engine.sites.get(`${cell}#${n.id}`);
    if (!site || site.kind === 'output') return undefined;
    if (site.kind === 'simtable') {
      const arg = n.args[0];
      if (!arg) return undefined;
      return `INDEX(${printFormula(arg)},${scenario})`;
    }
    const v = sampled.get(site.key);
    if (v === undefined) return undefined;
    if (Array.isArray(v)) return site.index ? String(v[site.index - 1]) : `{${v.join(',')}}`;
    return String(v);
  });
}

export async function runExcelFallback(plan: Plan, opts: SimulationOptions, t0: number, adapter: WorkbookAdapter) {
  const cm = plan.engine.compiled;
  const psaCells = [...new Set([...plan.sites, ...plan.engine.simtableSites].map((s) => s.cellKey))];
  const outputCells = plan.outputs.map((o) => o.cell);
  const snapshot = await adapter.snapshot(psaCells); // taken BEFORE iteration 1 is written
  const scenarios: ScenarioResult[] = [];
  let invalid = 0;
  try {
    for (let s = 1; s <= plan.scenarios; s++) {
      const ts = now();
      const X: number[][] = [], Y: number[][] = [];
      for (let i = 0; i < opts.iterations; i++) {
        // Report first, then honour a cancel raised from the progress callback before writing anything.
        if (i % Math.max(1, opts.yieldEvery ?? 25) === 0) progress(opts, plan, s, i, t0, 'excel');
        checkAbort(opts.signal);
        const rec = rowRecorder(plan, i, s);
        plan.engine.runDirty(rec.mode); // samples draws (parameters from in-memory/cached values)
        const updates = psaCells.map((key) => ({ key, formula: formulaWithDraws(cm.cells.get(key)!.ast!, key, plan, rec.sampled, s) }));
        const vals = await adapter.writeAndRecalc(updates, outputCells);
        const y = vals.map((v) => (typeof v === 'number' ? v : NaN));
        if (y.some((v) => !Number.isFinite(v))) invalid++;
        X.push(rec.x);
        Y.push(y);
      }
      progress(opts, plan, s, opts.iterations, t0, 'excel');
      scenarios.push({ scenario: s, label: `Sim ${s}`, X, Y, summaries: summarise(Y, plan.outputs), elapsedMs: now() - ts });
    }
  } finally {
    await restoreOriginalFormulas(adapter, snapshot);
  }
  return { scenarios, invalid };
}

/** Restore every snapshotted PSA cell; always invoked from the fallback's finally block. */
export async function restoreOriginalFormulas(adapter: WorkbookAdapter, snapshot: CellSnapshot[]): Promise<void> {
  await adapter.restore(snapshot);
}
