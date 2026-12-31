/** Convert simulation results into strategy-aligned PSA matrices (costs, effects, inputs). */
import type { SimulationResults } from '../engine/runner';
import { classifyOutput } from '../validation/preflight';

export interface PsaData {
  strategies: string[];
  /** costs[i][d], effects[i][d] for iteration i, strategy d. */
  costs: number[][];
  effects: number[][];
  /** inputs[i][j] (same rows as costs). */
  inputs: number[][];
  inputNames: string[];
  n: number;
}

export class PsaDataError extends Error {}

/** Pair "Cost - X" with "QALY/LY - X" outputs; drops iterations with non-finite values. */
export function fromScenario(results: SimulationResults, scenarioIndex = 0): PsaData {
  const sc = results.scenarios[scenarioIndex];
  if (!sc) throw new PsaDataError(`Scenario ${scenarioIndex + 1} not found.`);
  const strat = new Map<string, { label: string; cost?: number; effect?: number }>();
  results.outputs.forEach((o, k) => {
    const r = classifyOutput(o.name);
    if (!r) return;
    const e = strat.get(r.strategy) ?? { label: r.label };
    if (r.role === 'cost') e.cost ??= k; else e.effect ??= k;
    strat.set(r.strategy, e);
  });
  const pairs = [...strat.values()].filter((s) => s.cost !== undefined && s.effect !== undefined);
  if (!pairs.length) throw new PsaDataError('No paired Cost / QALY outputs found (name them “Cost - Strategy” and “QALY - Strategy”).');
  const costs: number[][] = [], effects: number[][] = [], inputs: number[][] = [];
  sc.Y.forEach((row, i) => {
    const c = pairs.map((p) => row[p.cost!]), e = pairs.map((p) => row[p.effect!]);
    if (![...c, ...e].every(Number.isFinite)) return;
    costs.push(c); effects.push(e); inputs.push(sc.X[i]);
  });
  return { strategies: pairs.map((p) => p.label), costs, effects, inputs, inputNames: results.inputs.map((x) => x.label), n: costs.length };
}

/** Build PsaData directly from arrays (tests, examples). */
export function psaData(strategies: string[], costs: number[][], effects: number[][], inputs: number[][] = [], inputNames: string[] = []): PsaData {
  return { strategies, costs, effects, inputs, inputNames, n: costs.length };
}
