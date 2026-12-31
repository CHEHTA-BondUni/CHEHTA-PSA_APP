/** Deterministic one-way tornado driven by the in-memory model engine (95% interval of each input). */
import type { ModelEngine } from '../evaluator/engine';
import { splitKey, toA1 } from '../evaluator/refs';
import { deterministicTornado, type DeterministicTornado } from './tornado';

/**
 * Vary each univariate PSA input between its 2.5th and 97.5th percentiles (others at expected values)
 * and evaluate `metric` over the named outputs (e.g. INMB at λ).
 */
export function engineOneWay(engine: ModelEngine, metric: (outputs: Record<string, number>) => number, scenario = 1, interval: [number, number] = [0.025, 0.975]): DeterministicTornado {
  const sites = engine.stochasticSites.filter((s) => s.kind === 'univariate' && !s.error);
  const labelOf = (cell: string) => {
    const { sheet, row, col } = splitKey(cell);
    const v = col > 1 ? engine.model.sheets[sheet]?.[toA1(row, col - 1)]?.value : null;
    return typeof v === 'string' && v.trim() ? v.trim() : cell;
  };
  // Discover quantiles by a first override pass.
  const q = new Map<string, { base: number; low: number; high: number }>();
  engine.runAll({ kind: 'override', scenario, value: (site, dist) => {
    if (!q.has(site.key)) q.set(site.key, { base: dist.expectedValue(), low: dist.quantile(interval[0]), high: dist.quantile(interval[1]) });
    return undefined;
  } });
  const params = sites.filter((s) => q.has(s.key)).map((s) => ({ name: labelOf(s.cellKey), ...q.get(s.key)!, key: s.key }));
  const evaluate = (values: number[]) => {
    const byKey = new Map(params.map((p, j) => [p.key, values[j]]));
    const out: Record<string, number> = {};
    engine.runAll({
      kind: 'override', scenario,
      value: (site) => byKey.get(site.key),
      record: (site, v) => { if (site.kind === 'output') out[site.outputName ?? site.cellKey] = v as number; },
    });
    return metric(out);
  };
  const res = deterministicTornado(params.map(({ name, base, low, high }) => ({ name, base, low, high })), evaluate);
  engine.runAll();
  return res;
}
