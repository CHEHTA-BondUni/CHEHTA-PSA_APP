/** Assemble dashboard payloads and report contexts from the latest run + config. */
import type { PSAConfig } from '../config/psaConfigService';
import type { SimulationResults } from '../engine/runner';
import type { ModelEngine } from '../evaluator/engine';
import { engineOneWay } from '../heor/oneWay';
import type { DeterministicTornado, PopulationSpec } from '../heor';
import { classifyOutput } from '../validation/preflight';
import { groupsToParams, type DashboardPayload } from '../office/dialogBridge';
import type { ReportContext } from '../exports/reportTables';

export interface RunRecord {
  results: SimulationResults;
  oneWay?: DeterministicTornado;
  modelName: string;
  /** Config used for the run (correlations / groups may come from an example). */
  config: PSAConfig;
}

export function populationOf(cfg: PSAConfig): PopulationSpec {
  return cfg.populationMode === 'range'
    ? { mode: 'range', stream: cfg.populationStream, discountRate: cfg.populationDiscount }
    : { mode: 'constant', value: Array.isArray(cfg.populationValue) ? cfg.populationValue[0] : cfg.populationValue, horizon: cfg.populationHorizon, discountRate: cfg.populationDiscount };
}

/** INMB of the 2nd vs 1st paired strategy from named outputs (for one-way tornado). */
export function inmbMetric(outputNames: string[], wtp: number): ((o: Record<string, number>) => number) | null {
  const strat = new Map<string, { cost?: string; effect?: string }>();
  for (const n of outputNames) {
    const r = classifyOutput(n);
    if (!r) continue;
    const e = strat.get(r.strategy) ?? {};
    if (r.role === 'cost') e.cost ??= n; else e.effect ??= n;
    strat.set(r.strategy, e);
  }
  const pairs = [...strat.values()].filter((p) => p.cost && p.effect);
  if (pairs.length < 2) return null;
  const [a, b] = pairs;
  return (o) => (o[b.effect!] - o[a.effect!]) * wtp - (o[b.cost!] - o[a.cost!]);
}

export function computeOneWay(engine: ModelEngine, results: SimulationResults, wtp: number): DeterministicTornado | undefined {
  const metric = inmbMetric(results.outputs.map((o) => o.name), wtp);
  if (!metric) return undefined;
  try { return engineOneWay(engine, metric); } catch { return undefined; }
}

export function buildPayload(run: RunRecord): DashboardPayload {
  const c = run.config;
  return {
    results: run.results,
    oneWay: run.oneWay,
    modelName: run.modelName,
    settings: {
      wtp: c.wtpThreshold, wtpMin: c.wtpMin, wtpMax: c.wtpMax, wtpSteps: c.wtpSteps, currency: c.currency,
      population: populationOf(c),
      evppiGroups: groupsToParams(run.results, c.evppiGroups),
      correlations: c.correlations,
    },
  };
}

export function reportContext(run: RunRecord, req: { scenario: number; wtp: number; comparator?: number; intervention?: number; evppiGroups?: { name: string; params: number[] }[] }): ReportContext {
  const c = run.config;
  return {
    results: run.results, scenario: req.scenario, wtp: req.wtp, wtpMin: c.wtpMin, wtpMax: c.wtpMax, wtpSteps: c.wtpSteps,
    currency: c.currency, population: populationOf(c), comparator: req.comparator, intervention: req.intervention,
    evppiGroups: req.evppiGroups ?? groupsToParams(run.results, c.evppiGroups), oneWay: run.oneWay,
  };
}
