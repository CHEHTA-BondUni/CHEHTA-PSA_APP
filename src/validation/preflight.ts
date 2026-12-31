/** Pre-flight model validator: instant scan before a PSA run. */
import { ModelEngine } from '../evaluator/engine';
import type { WorkbookModel } from '../evaluator/model';
import { normalizeRef } from '../evaluator/refs';
import { validateCorrelationMatrix } from '../engine/correlation';
import type { CorrelationSpec } from '../config/psaConfigService';

export type Severity = 'error' | 'warning' | 'info';

export type IssueCode =
  | 'distribution-parameters'
  | 'correlation-matrix'
  | 'correlation-input'
  | 'circular-reference'
  | 'no-outputs'
  | 'unpaired-output'
  | 'duplicate-output'
  | 'no-inputs'
  | 'unsupported-formula'
  | 'volatile-function'
  | 'simtable-mismatch'
  | 'iterations';

export interface PreflightIssue {
  severity: Severity;
  code: IssueCode;
  message: string;
  /** Cell to jump to (`Sheet!A1`). */
  cell?: string;
}

export interface PreflightReport {
  issues: PreflightIssue[];
  errors: number;
  warnings: number;
  /** False when any hard error exists. */
  canRun: boolean;
  /** True when some formulas need native Excel recalculation. */
  requiresFallback: boolean;
  summary: { inputs: number; outputs: number; scenarios: number; formulaCells: number; fallbackCells: number };
}

export interface PreflightOptions {
  iterations?: number;
  correlations?: CorrelationSpec[];
}

export type OutputRole = { role: 'cost' | 'effect'; strategy: string; label: string } | null;

/** Recognise "Cost - Strategy", "QALY: Strategy", "Strategy cost", "Strategy_QALYs". */
export function classifyOutput(name: string): OutputRole {
  const n = name.trim();
  const roleOf = (w: string) => (/^costs?$/i.test(w) ? 'cost' : /^(qalys?|effects?|effectiveness|lys?|dalys?)$/i.test(w) ? 'effect' : null);
  let m = /^([A-Za-z]+)\s*[-:_|/]\s*(.+)$/.exec(n);
  if (m && roleOf(m[1])) return { role: roleOf(m[1])!, strategy: m[2].trim().toLowerCase(), label: m[2].trim() };
  m = /^(.+?)\s*[-:_|/\s]\s*([A-Za-z]+)$/.exec(n);
  if (m && roleOf(m[2])) return { role: roleOf(m[2])!, strategy: m[1].trim().toLowerCase(), label: m[1].trim() };
  return null;
}

/** Resolve a correlation input reference to a univariate PSA site key. */
export function resolveCorrelationInput(engine: ModelEngine, ref: string): string | null {
  const sheets = Object.keys(engine.model.sheets);
  for (const sheet of ref.includes('!') ? [sheets[0]] : sheets) {
    const k = normalizeRef(ref, sheet);
    if (!k) return null;
    const i = k.lastIndexOf('!');
    const actual = engine.compiled.sheetName(k.slice(0, i));
    const key = actual ? `${actual}${k.slice(i)}` : k;
    const site = engine.stochasticSites.find((s) => s.cellKey === key && s.kind === 'univariate');
    if (site) return site.key;
  }
  return null;
}

export function runPreflight(input: WorkbookModel | ModelEngine, opts: PreflightOptions = {}): PreflightReport {
  const engine = input instanceof ModelEngine ? input : new ModelEngine(input);
  const issues: PreflightIssue[] = [];
  const cm = engine.compiled;

  if (opts.iterations !== undefined && (!Number.isInteger(opts.iterations) || opts.iterations < 2))
    issues.push({ severity: 'error', code: 'iterations', message: `Iterations must be an integer ≥ 2 (got ${opts.iterations}).` });

  for (const s of engine.sites.values())
    if (s.error) issues.push({ severity: 'error', code: 'distribution-parameters', message: s.error, cell: s.cellKey });

  for (const cycle of cm.cycles)
    issues.push({ severity: 'error', code: 'circular-reference', message: `Circular reference: ${cycle.join(' → ')}`, cell: cycle[0] });

  const outputs = engine.outputSites;
  if (!outputs.length)
    issues.push({ severity: 'error', code: 'no-outputs', message: 'No =CHEHTA.PSA_OUTPUT(...) cells found. Mark at least one model output.' });
  const names = new Map<string, string>();
  for (const o of outputs) {
    const n = (o.outputName ?? o.cellKey).toLowerCase();
    if (names.has(n)) issues.push({ severity: 'warning', code: 'duplicate-output', message: `Duplicate output name “${o.outputName}”.`, cell: o.cellKey });
    names.set(n, o.cellKey);
  }
  const roles = outputs.map((o) => ({ o, r: classifyOutput(o.outputName ?? '') })).filter((x) => x.r);
  for (const { o, r } of roles) {
    const other = r!.role === 'cost' ? 'effect' : 'cost';
    if (!roles.some((x) => x.r!.role === other && x.r!.strategy === r!.strategy))
      issues.push({
        severity: 'warning', code: 'unpaired-output', cell: o.cellKey,
        message: `Output “${o.outputName}” has no matching ${other === 'cost' ? 'Cost' : 'QALY/effect'} output for strategy “${r!.strategy}”.`,
      });
  }

  if (!engine.stochasticSites.length)
    issues.push({ severity: 'warning', code: 'no-inputs', message: 'No PSA_* distribution inputs found; results will be deterministic.' });

  const lens = new Set(engine.simtableSites.map((s) => s.simtableLength));
  if (lens.size > 1)
    for (const s of engine.simtableSites)
      issues.push({ severity: 'warning', code: 'simtable-mismatch', cell: s.cellKey, message: `Simtable lengths differ (${[...lens].join(', ')}); shorter tables return #N/A in later scenarios.` });

  for (const c of cm.cells.values()) {
    if (c.parseError) issues.push({ severity: 'warning', code: 'unsupported-formula', cell: c.key, message: `Formula cannot be evaluated in memory (${c.parseError}); Excel recalculation fallback required.` });
    for (const u of c.unsupported) issues.push({ severity: 'warning', code: 'unsupported-formula', cell: c.key, message: `Unsupported ${u}; Excel recalculation fallback required.` });
    for (const v of c.volatile) issues.push({ severity: 'warning', code: 'volatile-function', cell: c.key, message: `Volatile function ${v}; Excel recalculation fallback required.` });
  }
  for (const u of engine.unsupportedAtRuntime)
    if (!issues.some((i) => i.cell === u.cellKey && i.code === 'unsupported-formula'))
      issues.push({ severity: 'warning', code: 'unsupported-formula', cell: u.cellKey, message: `Unresolved ${u.message}; Excel recalculation fallback required.` });

  for (const spec of opts.correlations ?? []) {
    const v = validateCorrelationMatrix(spec.matrix);
    if (!v.valid) issues.push({ severity: 'error', code: 'correlation-matrix', message: `Correlation “${spec.name}”: ${v.errors.join(' ')}` });
    if (spec.matrix.length !== spec.inputs.length)
      issues.push({ severity: 'error', code: 'correlation-matrix', message: `Correlation “${spec.name}”: matrix size does not match ${spec.inputs.length} inputs.` });
    for (const ref of spec.inputs)
      if (!resolveCorrelationInput(engine, ref))
        issues.push({ severity: 'error', code: 'correlation-input', message: `Correlation “${spec.name}”: input ${ref} is not a univariate PSA_* distribution cell.` });
  }

  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);
  const errors = issues.filter((i) => i.severity === 'error').length;
  const fallbackCells = engine.fallbackCells.length;
  return {
    issues,
    errors,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    canRun: errors === 0,
    requiresFallback: fallbackCells > 0,
    summary: {
      inputs: engine.stochasticSites.length,
      outputs: outputs.length,
      scenarios: engine.scenarioCount,
      formulaCells: cm.cells.size,
      fallbackCells,
    },
  };
}
