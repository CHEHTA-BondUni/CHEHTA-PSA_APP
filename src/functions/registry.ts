/**
 * PSA function registry: maps each `PSA_*` worksheet function to its distribution factory.
 * Phase 3's simulation engine uses this to intercept formulas and substitute sampled draws;
 * during normal recalculation the functions return deterministic expected values.
 */
import * as D from '../engine/distributions';
import type { MultivariateDistribution, UnivariateDistribution } from '../engine/distributions';

export type PsaFunctionKind = 'univariate' | 'multivariate' | 'simtable' | 'output';

export interface PsaFunctionMeta {
  id: string; // Excel function id (upper case)
  kind: PsaFunctionKind;
  params: string[];
  build?: (...args: number[]) => UnivariateDistribution;
  buildMulti?: (a: number[], b?: number[][]) => MultivariateDistribution;
}

export const PSA_FUNCTIONS: Record<string, PsaFunctionMeta> = {
  PSA_NORMAL: { id: 'PSA_NORMAL', kind: 'univariate', params: ['mean', 'sd'], build: D.Normal },
  PSA_LOGNORMAL: { id: 'PSA_LOGNORMAL', kind: 'univariate', params: ['mu', 'sigma'], build: D.LogNormal },
  PSA_LOGNORMALMEANSE: { id: 'PSA_LOGNORMALMEANSE', kind: 'univariate', params: ['mean', 'se'], build: D.LogNormalMeanSE },
  PSA_TRIANGULAR: { id: 'PSA_TRIANGULAR', kind: 'univariate', params: ['min', 'mode', 'max'], build: D.Triangular },
  PSA_UNIFORM: { id: 'PSA_UNIFORM', kind: 'univariate', params: ['min', 'max'], build: D.Uniform },
  PSA_BETA: { id: 'PSA_BETA', kind: 'univariate', params: ['alpha', 'beta', 'min', 'max'], build: D.Beta },
  PSA_BETAMEANSE: { id: 'PSA_BETAMEANSE', kind: 'univariate', params: ['mean', 'se', 'min', 'max'], build: D.BetaMeanSE },
  PSA_GAMMA: { id: 'PSA_GAMMA', kind: 'univariate', params: ['shape', 'scale'], build: D.Gamma },
  PSA_GAMMAMEANSE: { id: 'PSA_GAMMAMEANSE', kind: 'univariate', params: ['mean', 'se'], build: D.GammaMeanSE },
  PSA_DIRICHLET: { id: 'PSA_DIRICHLET', kind: 'multivariate', params: ['alphas', 'index'], buildMulti: (a) => D.Dirichlet(a) },
  PSA_MULTIVARIATENORMAL: {
    id: 'PSA_MULTIVARIATENORMAL', kind: 'multivariate', params: ['means', 'covMatrix', 'index'],
    buildMulti: (a, b) => D.MultivariateNormal(a, b ?? []),
  },
  PSA_SIMTABLE: { id: 'PSA_SIMTABLE', kind: 'simtable', params: ['values'] },
  PSA_OUTPUT: { id: 'PSA_OUTPUT', kind: 'output', params: ['value', 'name'] },
};

/** True when a formula string references any PSA_* function (namespace-agnostic). */
export function formulaUsesPsa(formula: string): boolean {
  return /\bPSA_[A-Z]+\s*\(/i.test(formula);
}
