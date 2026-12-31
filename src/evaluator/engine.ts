/**
 * Model engine: evaluates a compiled workbook in memory and intercepts every PSA_* call.
 * Deterministic mode reproduces Excel (expected values); sample mode substitutes draws from
 * pre-generated uniforms so the whole PSA runs without touching the workbook.
 */
import type { CallNode } from './ast';
import { flat, scalarOf, toMatrix, toNumber } from './coerce';
import { evaluate, type EvalContext } from './evaluator';
import { compileModel, downstream, type CompiledModel } from './graph';
import type { WorkbookModel } from './model';
import { cellKey, compareKeys, splitKey } from './refs';
import { XlError, isError, isMatrix, type Scalar, type Value } from './types';
import { PSA_FUNCTIONS, type PsaFunctionKind } from '../functions/registry';
import type { MultivariateDistribution, UnivariateDistribution } from '../engine/distributions';

export interface PsaSite {
  /** `${cellKey}#${nodeId}` – unique per call site. */
  key: string;
  cellKey: string;
  nodeId: number;
  fn: string;
  kind: PsaFunctionKind;
  /** Number of uniforms consumed per iteration (0 for simtable/output). */
  dimension: number;
  /** Multivariate index argument (1-based) if given. */
  index?: number;
  /** Deterministic parameter values seen during discovery. */
  params: number[];
  error?: string;
  simtableLength?: number;
  outputName?: string;
  /** Deterministic expected value (scalar or vector). */
  expected?: number | number[];
  /** Covariance matrix for PSA_MULTIVARIATENORMAL. */
  cov?: number[][];
}

export type PsaMode =
  | { kind: 'deterministic' }
  | {
      kind: 'sample';
      scenario: number;
      /** Uniform(s) for the site in the current iteration. */
      uniforms(site: PsaSite): number[];
      /** Receives sampled values / outputs for recording. */
      record?(site: PsaSite, value: number[] | number): void;
    }
  | {
      /** One-way sensitivity: fix chosen univariate inputs, others at expected values. */
      kind: 'override';
      scenario: number;
      value(site: PsaSite, dist: UnivariateDistribution): number | undefined;
      record?(site: PsaSite, value: number[] | number): void;
    };

export interface EngineIssue {
  cellKey: string;
  message: string;
}

export class ModelEngine {
  compiled: CompiledModel;
  readonly values = new Map<string, Scalar>();
  readonly sites = new Map<string, PsaSite>();
  readonly unsupportedAtRuntime: EngineIssue[] = [];
  private dirty: string[] = [];
  private mode: PsaMode = { kind: 'deterministic' };

  constructor(readonly model: WorkbookModel) {
    this.compiled = compileModel(model);
    this.loadConstants();
    this.runAll();
    // Second pass: register dynamic-array spills so references to spill children track their anchor.
    const spills = this.detectSpills();
    if (spills.size) {
      this.compiled = compileModel(model, spills);
      this.sites.clear();
      this.unsupportedAtRuntime.length = 0;
      this.loadConstants();
      this.runAll();
    }
    // Univariate calls in branches not taken deterministically still get a uniform column.
    for (const c of this.compiled.cells.values())
      for (const n of c.psaCalls) if (PSA_FUNCTIONS[n.fn].kind === 'univariate') this.site(n, c.key, n.fn);
    const seeds = [...this.compiled.cells.values()].filter((c) => c.psaCalls.length).map((c) => c.key);
    this.dirty = downstream(this.compiled, seeds);
  }

  private spillResults = new Map<string, Value>();

  private loadConstants() {
    this.values.clear();
    for (const [sheet, sc] of Object.entries(this.model.sheets))
      for (const [a1, cell] of Object.entries(sc)) {
        const { row, col } = splitKey(`${sheet}!${a1}`);
        this.values.set(cellKey(sheet, row, col), cell.value);
      }
  }

  private detectSpills(): Map<string, string> {
    const map = new Map<string, string>();
    for (const [anchor, v] of this.spillResults) {
      if (!isMatrix(v)) continue;
      const { sheet, row, col } = splitKey(anchor);
      v.forEach((r, i) => r.forEach((_, j) => {
        if (i === 0 && j === 0) return;
        const k = cellKey(sheet, row + i, col + j);
        if (!this.compiled.cells.has(k)) map.set(k, anchor);
      }));
    }
    return map;
  }

  get stochasticSites(): PsaSite[] {
    return this.sortedSites().filter((s) => s.kind === 'univariate' || s.kind === 'multivariate');
  }
  get outputSites(): PsaSite[] {
    return this.sortedSites().filter((s) => s.kind === 'output');
  }
  get simtableSites(): PsaSite[] {
    return this.sortedSites().filter((s) => s.kind === 'simtable');
  }
  /** Number of scenarios = longest Simtable (1 when none). */
  get scenarioCount(): number {
    return Math.max(1, ...this.simtableSites.map((s) => s.simtableLength ?? 1));
  }
  /** Cells requiring Excel recalculation (unsupported/volatile/parse errors). */
  get fallbackCells(): string[] {
    const set = new Set<string>();
    for (const c of this.compiled.cells.values()) if (c.parseError || c.unsupported.length || c.volatile.length) set.add(c.key);
    for (const u of this.unsupportedAtRuntime) set.add(u.cellKey);
    return [...set].sort(compareKeys);
  }

  private sortedSites(): PsaSite[] {
    return [...this.sites.values()].sort((a, b) => compareKeys(a.cellKey, b.cellKey) || a.nodeId - b.nodeId);
  }

  getValue(key: string): Scalar {
    return this.values.get(key) ?? null;
  }

  /** Evaluate every formula cell in topological order. */
  runAll(mode: PsaMode = { kind: 'deterministic' }) {
    this.mode = mode;
    for (const k of this.compiled.order) this.evalCell(k);
  }

  /** Re-evaluate only cells downstream of PSA calls (fast per-iteration path). */
  runDirty(mode: PsaMode) {
    this.mode = mode;
    for (const k of this.dirty) this.evalCell(k);
  }

  private evalCell(key: string) {
    const c = this.compiled.cells.get(key)!;
    if (!c.ast) return; // parse error: keep Excel's cached value
    const ctx: EvalContext = {
      sheet: c.sheet,
      cellKey: key,
      getCell: (s, r, col) => {
        const name = this.compiled.sheetName(s);
        return name ? this.values.get(cellKey(name, r, col)) ?? null : new XlError('#REF!');
      },
      psa: (fn, args, node) => this.handlePsa(fn, args, node, key),
      onUnsupported: (what) => {
        if (!this.unsupportedAtRuntime.some((u) => u.cellKey === key && u.message === what))
          this.unsupportedAtRuntime.push({ cellKey: key, message: what });
      },
    };
    const v = evaluate(c.ast, ctx);
    if (isMatrix(v) && (v.length > 1 || (v[0]?.length ?? 0) > 1)) {
      this.spillResults.set(key, v);
      v.forEach((r, i) => r.forEach((x, j) => this.values.set(cellKey(c.sheet, c.row + i, c.col + j), x)));
    } else {
      this.values.set(key, scalarOf(v));
    }
  }

  private site(node: CallNode, cell: string, fn: string): PsaSite {
    const key = `${cell}#${node.id}`;
    let s = this.sites.get(key);
    if (!s) {
      const meta = PSA_FUNCTIONS[fn];
      s = { key, cellKey: cell, nodeId: node.id, fn, kind: meta.kind, dimension: meta.kind === 'univariate' ? 1 : 0, params: [] };
      this.sites.set(key, s);
    }
    return s;
  }

  private handlePsa(fn: string, args: Value[], node: CallNode, cell: string): Value {
    const meta = PSA_FUNCTIONS[fn];
    const site = this.site(node, cell, fn);
    const mode = this.mode;
    try {
      for (const a of args) for (const x of flat(a)) if (isError(x)) return x;
      switch (meta.kind) {
        case 'univariate': {
          const nums = args.map((a) => {
            if (a === null) return undefined;
            const n = toNumber(a);
            if (isError(n)) throw new Error(`${fn}: arguments must be numeric.`);
            return n;
          });
          const dist: UnivariateDistribution = (meta.build as (...a: (number | undefined)[]) => UnivariateDistribution)(...nums);
          if (mode.kind === 'deterministic') {
            site.params = nums.filter((n): n is number => n !== undefined);
            site.expected = dist.expectedValue();
            site.error = undefined;
            return site.expected;
          }
          const x = mode.kind === 'override' ? mode.value(site, dist) ?? dist.expectedValue() : dist.sample(mode.uniforms(site)[0]);
          mode.record?.(site, x);
          return x;
        }
        case 'multivariate': {
          const hasIndex = fn === 'PSA_DIRICHLET' ? args.length >= 2 : args.length >= 3;
          const idxArg = hasIndex ? args[args.length - 1] : null;
          const vec = flat(args[0]).filter((x) => x !== null && x !== '').map((x) => toNumber(x)) as number[];
          const cov = fn === 'PSA_MULTIVARIATENORMAL' ? toMatrix(args[1]).map((r) => r.map((x) => toNumber(x) as number)) : undefined;
          const dist: MultivariateDistribution = meta.buildMulti!(vec, cov);
          let index: number | undefined;
          if (idxArg !== null && idxArg !== undefined) {
            const i = toNumber(idxArg);
            if (isError(i) || !Number.isInteger(i) || i < 1 || i > dist.dimension) throw new Error(`${fn}: index must be 1–${dist.dimension}.`);
            index = i;
          }
          let values: number[];
          if (mode.kind === 'deterministic') {
            site.dimension = dist.dimension;
            site.index = index;
            site.params = vec;
            site.cov = cov;
            values = dist.expectedValue();
            site.expected = values;
            site.error = undefined;
          } else {
            values = mode.kind === 'override' ? dist.expectedValue() : dist.sample(mode.uniforms(site));
            mode.record?.(site, values);
          }
          return index ? values[index - 1] : [values];
        }
        case 'simtable': {
          const vals = flat(args[0]).filter((x) => x !== null && x !== '');
          if (!vals.length) throw new Error('PSA_SIMTABLE: values must not be empty.');
          const scenario = mode.kind === 'deterministic' ? 1 : mode.scenario;
          if (mode.kind === 'deterministic') { site.simtableLength = vals.length; site.error = undefined; }
          return scenario <= vals.length ? vals[scenario - 1] : new XlError('#N/A', `Simtable has only ${vals.length} scenarios`);
        }
        case 'output': {
          const v = scalarOf(args[0] ?? null);
          if (mode.kind === 'deterministic') {
            const name = args[1];
            site.outputName = typeof name === 'string' && name.trim() ? name.trim() : cell;
            site.error = undefined;
          } else if (typeof v === 'number') mode.record?.(site, v);
          else mode.record?.(site, NaN);
          return v;
        }
      }
    } catch (e) {
      site.error = (e as Error).message;
      return new XlError('#VALUE!', site.error);
    }
  }
}
