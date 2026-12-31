/**
 * Excel custom functions (namespace CHEHTA). During ordinary recalculation each PSA_* function
 * returns its deterministic expected value; Phase 3 substitutes sampled draws via the registry.
 */
import * as D from '../engine/distributions';
import { simtableValue } from '../engine/stats';

type Cell = number | string | boolean | null | undefined;
type Grid = Cell[][];

const opt = (v: Cell, d: number): number => (v === null || v === undefined || v === '' ? d : Number(v));

/** Flatten an Excel range/array to numbers, skipping blanks. */
export function flatten(g: Grid | Cell): number[] {
  const cells = Array.isArray(g) ? g.flat() : [g];
  const out: number[] = [];
  for (const c of cells) {
    if (c === null || c === undefined || c === '') continue;
    const n = Number(c);
    if (!Number.isFinite(n)) throw new Error(`Non-numeric value in range: ${String(c)}`);
    out.push(n);
  }
  return out;
}

function toMatrix(g: Grid): number[][] {
  return g.map((r) => r.map((c) => Number(c)));
}

function pick(values: number[], index: Cell): number[][] {
  if (index === null || index === undefined || index === '') return [values];
  const i = Number(index);
  if (!Number.isInteger(i) || i < 1 || i > values.length) throw new Error(`index must be 1–${values.length} (got ${index}).`);
  return [[values[i - 1]]];
}

export const PSA_NORMAL = (mean: number, sd: number) => D.Normal(mean, sd).expectedValue();
export const PSA_LOGNORMAL = (mu: number, sigma: number) => D.LogNormal(mu, sigma).expectedValue();
export const PSA_LOGNORMALMEANSE = (mean: number, se: number) => D.LogNormalMeanSE(mean, se).expectedValue();
export const PSA_TRIANGULAR = (min: number, mode: number, max: number) => D.Triangular(min, mode, max).expectedValue();
export const PSA_UNIFORM = (min: number, max: number) => D.Uniform(min, max).expectedValue();
export const PSA_BETA = (a: number, b: number, min?: Cell, max?: Cell) => D.Beta(a, b, opt(min, 0), opt(max, 1)).expectedValue();
export const PSA_BETAMEANSE = (mean: number, se: number, min?: Cell, max?: Cell) =>
  D.BetaMeanSE(mean, se, opt(min, 0), opt(max, 1)).expectedValue();
export const PSA_GAMMA = (shape: number, scale: number) => D.Gamma(shape, scale).expectedValue();
export const PSA_GAMMAMEANSE = (mean: number, se: number) => D.GammaMeanSE(mean, se).expectedValue();
export const PSA_DIRICHLET = (alphas: Grid, index?: Cell) => pick(D.Dirichlet(flatten(alphas)).expectedValue(), index);
export const PSA_MULTIVARIATENORMAL = (means: Grid, cov: Grid, index?: Cell) =>
  pick(D.MultivariateNormal(flatten(means), toMatrix(cov)).expectedValue(), index);
/** Returns scenario 1 during normal recalculation; the engine sets the active scenario. */
export const PSA_SIMTABLE = (values: Grid) => simtableValue(flatten(values), 1);
/** Marks a model output; passes the value through unchanged. */
export const PSA_OUTPUT = (value: number, _name?: Cell) => {
  void _name;
  return value;
};

const ALL: Record<string, (...args: never[]) => unknown> = {
  PSA_NORMAL, PSA_LOGNORMAL, PSA_LOGNORMALMEANSE, PSA_TRIANGULAR, PSA_UNIFORM, PSA_BETA, PSA_BETAMEANSE,
  PSA_GAMMA, PSA_GAMMAMEANSE, PSA_DIRICHLET, PSA_MULTIVARIATENORMAL, PSA_SIMTABLE, PSA_OUTPUT,
};

/** Wrap so validation errors surface as #VALUE! with a readable message. */
function wrap(fn: (...args: never[]) => unknown) {
  return (...args: never[]) => {
    try {
      return fn(...args);
    } catch (e) {
      const CF = (globalThis as unknown as { CustomFunctions?: { Error: new (c: string, m: string) => Error; ErrorCode: { invalidValue: string } } }).CustomFunctions;
      if (CF) throw new CF.Error(CF.ErrorCode.invalidValue, (e as Error).message);
      throw e;
    }
  };
}

const cf = (globalThis as unknown as { CustomFunctions?: { associate: (id: string, f: unknown) => void } }).CustomFunctions;
if (cf) for (const [id, fn] of Object.entries(ALL)) cf.associate(id, wrap(fn));

export const FUNCTION_IDS = Object.keys(ALL);
