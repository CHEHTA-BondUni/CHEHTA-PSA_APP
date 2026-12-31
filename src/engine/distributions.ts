/** Exact univariate and multivariate PSA distributions (inverse-CDF sampling, LHS-compatible). */
import { clampU, invNormalCdf, type Rng } from './rng';
import { betaQuantile, gammaQuantile } from './special';
import { choleskySemiDefinite, isSymmetric } from './correlation';

export class DistributionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DistributionError';
  }
}

export type UOrRng = number | Rng;

export interface UnivariateDistribution {
  readonly kind: string;
  readonly params: Readonly<Record<string, number>>;
  /** Draw via inverse CDF: pass a uniform (e.g. from LHS) or an Rng. */
  sample(u: UOrRng): number;
  quantile(p: number): number;
  /** Deterministic value used during normal Excel recalculation. */
  expectedValue(): number;
  variance(): number;
}

export interface MultivariateDistribution {
  readonly kind: string;
  readonly dimension: number;
  /** Pass `dimension` uniforms (one LHS column each) or an Rng. */
  sample(u: number[] | Rng): number[];
  expectedValue(): number[];
  covariance(): number[][];
}

function check(cond: boolean, msg: string): void {
  if (!cond) throw new DistributionError(msg);
}
function finite(name: string, fn: string, v: number): void {
  check(typeof v === 'number' && Number.isFinite(v), `${fn}: ${name} must be a finite number (got ${v}).`);
}
const toU = (u: UOrRng) => clampU(typeof u === 'number' ? u : u.next());

function univariate(
  kind: string,
  params: Record<string, number>,
  quantile: (p: number) => number,
  mean: number,
  variance: number,
): UnivariateDistribution {
  return {
    kind,
    params: Object.freeze({ ...params }),
    quantile,
    sample: (u) => quantile(toU(u)),
    expectedValue: () => mean,
    variance: () => variance,
  };
}

export function Normal(mean: number, sd: number): UnivariateDistribution {
  finite('mean', 'Normal', mean); finite('sd', 'Normal', sd);
  check(sd >= 0, `Normal: sd must be ≥ 0 (got ${sd}).`);
  return univariate('Normal', { mean, sd }, (p) => (sd === 0 ? mean : mean + sd * invNormalCdf(p)), mean, sd * sd);
}

export function LogNormal(mu: number, sigma: number): UnivariateDistribution {
  finite('mu', 'LogNormal', mu); finite('sigma', 'LogNormal', sigma);
  check(sigma >= 0, `LogNormal: sigma must be ≥ 0 (got ${sigma}).`);
  const s2 = sigma * sigma;
  return univariate(
    'LogNormal', { mu, sigma },
    (p) => Math.exp(sigma === 0 ? mu : mu + sigma * invNormalCdf(p)),
    Math.exp(mu + s2 / 2), (Math.exp(s2) - 1) * Math.exp(2 * mu + s2),
  );
}

/** LogNormal parameterised by arithmetic mean and SE (method of moments). */
export function LogNormalMeanSE(mean: number, se: number): UnivariateDistribution {
  finite('mean', 'LogNormalMeanSE', mean); finite('se', 'LogNormalMeanSE', se);
  check(mean > 0, `LogNormalMeanSE: mean must be > 0 (got ${mean}).`);
  check(se >= 0, `LogNormalMeanSE: se must be ≥ 0 (got ${se}).`);
  const s2 = Math.log(1 + (se * se) / (mean * mean));
  const d = LogNormal(Math.log(mean) - s2 / 2, Math.sqrt(s2));
  return { ...d, kind: 'LogNormalMeanSE', params: Object.freeze({ mean, se, mu: d.params.mu, sigma: d.params.sigma }) };
}

export function Triangular(min: number, mode: number, max: number): UnivariateDistribution {
  for (const [n, v] of [['min', min], ['mode', mode], ['max', max]] as const) finite(n, 'Triangular', v);
  check(min <= mode, `Triangular: min (${min}) must be ≤ mode (${mode}).`);
  check(mode <= max, `Triangular: mode (${mode}) must be ≤ max (${max}).`);
  check(min < max, `Triangular: min (${min}) must be < max (${max}).`);
  const w = max - min, fc = (mode - min) / w;
  return univariate(
    'Triangular', { min, mode, max },
    (p) => (p < fc ? min + Math.sqrt(p * w * (mode - min)) : max - Math.sqrt((1 - p) * w * (max - mode))),
    (min + mode + max) / 3,
    (min * min + mode * mode + max * max - min * mode - min * max - mode * max) / 18,
  );
}

export function Uniform(min: number, max: number): UnivariateDistribution {
  finite('min', 'Uniform', min); finite('max', 'Uniform', max);
  check(min < max, `Uniform: min (${min}) must be < max (${max}).`);
  return univariate('Uniform', { min, max }, (p) => min + p * (max - min), (min + max) / 2, ((max - min) ** 2) / 12);
}

export function Beta(alpha: number, beta: number, min = 0, max = 1): UnivariateDistribution {
  for (const [n, v] of [['alpha', alpha], ['beta', beta], ['min', min], ['max', max]] as const) finite(n, 'Beta', v);
  check(alpha > 0, `Beta: alpha must be > 0 (got ${alpha}).`);
  check(beta > 0, `Beta: beta must be > 0 (got ${beta}).`);
  check(min < max, `Beta: min (${min}) must be < max (${max}).`);
  const w = max - min, s = alpha + beta;
  return univariate(
    'Beta', { alpha, beta, min, max },
    (p) => min + w * betaQuantile(alpha, beta, p),
    min + (w * alpha) / s, (w * w * alpha * beta) / (s * s * (s + 1)),
  );
}

/** Beta from mean and SE on [min, max] (method of moments). */
export function BetaMeanSE(mean: number, se: number, min = 0, max = 1): UnivariateDistribution {
  for (const [n, v] of [['mean', mean], ['se', se], ['min', min], ['max', max]] as const) finite(n, 'BetaMeanSE', v);
  check(min < max, `BetaMeanSE: min (${min}) must be < max (${max}).`);
  check(mean > min && mean < max, `BetaMeanSE: mean (${mean}) must lie strictly within (${min}, ${max}).`);
  check(se > 0, `BetaMeanSE: se must be > 0 (got ${se}).`);
  const w = max - min, m = (mean - min) / w, s = se / w;
  check(s * s < m * (1 - m), `BetaMeanSE: se (${se}) is too large for mean ${mean}; requires se² < (mean−min)(max−mean).`);
  const k = (m * (1 - m)) / (s * s) - 1;
  const d = Beta(m * k, (1 - m) * k, min, max);
  return { ...d, kind: 'BetaMeanSE', params: Object.freeze({ mean, se, min, max, alpha: m * k, beta: (1 - m) * k }) };
}

export function Gamma(shape: number, scale: number): UnivariateDistribution {
  finite('shape', 'Gamma', shape); finite('scale', 'Gamma', scale);
  check(shape > 0, `Gamma: shape must be > 0 (got ${shape}).`);
  check(scale > 0, `Gamma: scale must be > 0 (got ${scale}).`);
  return univariate('Gamma', { shape, scale }, (p) => scale * gammaQuantile(shape, p), shape * scale, shape * scale * scale);
}

/** Gamma from mean and SE (method of moments): shape = mean²/se², scale = se²/mean. */
export function GammaMeanSE(mean: number, se: number): UnivariateDistribution {
  finite('mean', 'GammaMeanSE', mean); finite('se', 'GammaMeanSE', se);
  check(mean > 0, `GammaMeanSE: mean must be > 0 (got ${mean}).`);
  check(se > 0, `GammaMeanSE: se must be > 0 (got ${se}).`);
  const shape = (mean * mean) / (se * se), scale = (se * se) / mean;
  const d = Gamma(shape, scale);
  return { ...d, kind: 'GammaMeanSE', params: Object.freeze({ mean, se, shape, scale }) };
}

const toUs = (u: number[] | Rng, k: number, fn: string): number[] => {
  if (Array.isArray(u)) {
    check(u.length === k, `${fn}: expected ${k} uniforms (got ${u.length}).`);
    return u.map(clampU);
  }
  return Array.from({ length: k }, () => clampU(u.next()));
};

/** Dirichlet(α): independent Gamma(αᵢ, 1) draws normalised by their sum. */
export function Dirichlet(alphas: number[]): MultivariateDistribution {
  check(Array.isArray(alphas) && alphas.length >= 2, `Dirichlet: need at least 2 alphas (got ${alphas?.length ?? 0}).`);
  alphas.forEach((a, i) => {
    finite(`alpha[${i + 1}]`, 'Dirichlet', a);
    check(a > 0, `Dirichlet: alpha[${i + 1}] must be > 0 (got ${a}).`);
  });
  const k = alphas.length, a0 = alphas.reduce((s, a) => s + a, 0);
  return {
    kind: 'Dirichlet',
    dimension: k,
    sample(u) {
      const g = toUs(u, k, 'Dirichlet').map((ui, i) => gammaQuantile(alphas[i], ui));
      const s = g.reduce((t, x) => t + x, 0);
      return g.map((x) => x / s);
    },
    expectedValue: () => alphas.map((a) => a / a0),
    covariance: () =>
      alphas.map((ai, i) =>
        alphas.map((aj, j) => (i === j ? (ai * (a0 - ai)) : -ai * aj) / (a0 * a0 * (a0 + 1))),
      ),
  };
}

/** Multivariate normal via Cholesky factor L of the covariance matrix: x = μ + L z. */
export function MultivariateNormal(means: number[], cov: number[][]): MultivariateDistribution {
  const k = means?.length ?? 0;
  check(k >= 1, 'MultivariateNormal: means must be non-empty.');
  means.forEach((m, i) => finite(`means[${i + 1}]`, 'MultivariateNormal', m));
  check(Array.isArray(cov) && cov.length === k && cov.every((r) => Array.isArray(r) && r.length === k),
    `MultivariateNormal: covariance must be ${k}×${k} to match means.`);
  cov.forEach((r, i) => r.forEach((v, j) => finite(`cov[${i + 1},${j + 1}]`, 'MultivariateNormal', v)));
  check(isSymmetric(cov), 'MultivariateNormal: covariance matrix must be symmetric.');
  let L: number[][];
  try {
    L = choleskySemiDefinite(cov);
  } catch (e) {
    throw new DistributionError(`MultivariateNormal: ${(e as Error).message}`);
  }
  return {
    kind: 'MultivariateNormal',
    dimension: k,
    sample(u) {
      const z = toUs(u, k, 'MultivariateNormal').map(invNormalCdf);
      return means.map((m, i) => {
        let s = m;
        for (let j = 0; j <= i; j++) s += L[i][j] * z[j];
        return s;
      });
    },
    expectedValue: () => [...means],
    covariance: () => cov.map((r) => [...r]),
  };
}
