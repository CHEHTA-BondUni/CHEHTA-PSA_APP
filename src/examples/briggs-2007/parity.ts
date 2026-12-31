/** Book-parity helpers: deterministic point-estimate runs and side-by-side comparison rows. */
import { ModelEngine } from '../../evaluator/engine';
import { classifyOutput } from '../../validation/preflight';
import type { ExampleModel } from './types';

export interface ParityRow { model: string; metric: string; book: number; app: number; diff: number; relDiff: number }

/** Deterministic run with the book's point estimates (expected values; LogNormal cells at the median). */
export function deterministicResults(ex: ExampleModel, scenario = 1): Record<string, { cost: number; effect: number }> {
  const engine = new ModelEngine(ex.model);
  const fb = engine.fallbackCells;
  if (fb.length) throw new Error(`${ex.id}: ${fb.length} cell(s) need Excel recalculation (e.g. ${fb[0]}); in-memory parity is not valid.`);
  const median = new Set((ex.pointEstimateMedianCells ?? []).map((c) => c.toLowerCase()));
  const out: Record<string, number> = {};
  engine.runAll({
    kind: 'override', scenario,
    value: (site, dist) => (median.has(site.cellKey.toLowerCase()) ? dist.quantile(0.5) : undefined),
    record: (site, v) => { if (site.kind === 'output') out[site.outputName ?? site.cellKey] = v as number; },
  });
  const res: Record<string, { cost: number; effect: number }> = {};
  for (const [name, v] of Object.entries(out)) {
    const r = classifyOutput(name);
    if (!r) continue;
    const e = (res[r.label] ??= { cost: NaN, effect: NaN });
    if (r.role === 'cost') e.cost = v; else if (Number.isNaN(e.effect)) e.effect = v;
  }
  return res;
}

export function deterministicParity(ex: ExampleModel): ParityRow[] {
  if (!ex.book) return [];
  const app = deterministicResults(ex);
  const rows: ParityRow[] = [];
  const add = (metric: string, book: number, a: number) => rows.push({ model: ex.title, metric, book, app: a, diff: a - book, relDiff: (a - book) / Math.abs(book) });
  const names = Object.keys(ex.book.deterministic);
  for (const s of names) {
    add(`Cost ${s}`, ex.book.deterministic[s].cost, app[s].cost);
    add(`${ex.book.effectLabel} ${s}`, ex.book.deterministic[s].effect, app[s].effect);
  }
  const [a, b] = names;
  add('ICER', ex.book.icer, (app[b].cost - app[a].cost) / (app[b].effect - app[a].effect));
  return rows;
}
