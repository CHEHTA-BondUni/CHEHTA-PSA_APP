/** Special functions: log-gamma, regularized incomplete gamma/beta and their safeguarded inverses. */
const EPS = 1e-15;
const FPMIN = 1e-300;
const MAX_IT = 500;

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = LANCZOS[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function gammaSeries(a: number, x: number): number {
  let ap = a, sum = 1 / a, del = sum;
  for (let n = 0; n < MAX_IT; n++) {
    ap += 1; del *= x / ap; sum += del;
    if (Math.abs(del) < Math.abs(sum) * EPS) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
}

function gammaCF(a: number, x: number): number {
  let b = x + 1 - a, c = 1 / FPMIN, d = 1 / b, h = d;
  for (let i = 1; i < MAX_IT; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}

/** Regularized lower incomplete gamma P(a, x). */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  return x < a + 1 ? gammaSeries(a, x) : 1 - gammaCF(a, x);
}
/** Regularized upper incomplete gamma Q(a, x). */
export function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  return x < a + 1 ? 1 - gammaSeries(a, x) : gammaCF(a, x);
}

function betaCF(a: number, b: number, x: number): number {
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_IT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b). */
export function betaI(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betaCF(a, b, x)) / a : 1 - (bt * betaCF(b, a, 1 - x)) / b;
}

/** Safeguarded Newton/bisection root-finder for cdf(x) = p on [lo, hi]. */
function invert(cdf: (x: number) => number, pdf: (x: number) => number, p: number, lo: number, hi: number, x0: number): number {
  let x = x0 > lo && x0 < hi ? x0 : (lo + hi) / 2;
  for (let i = 0; i < 400; i++) {
    const f = cdf(x) - p;
    if (f === 0) return x;
    if (f < 0) lo = x; else hi = x;
    const d = pdf(x);
    let nx = d > 0 && Number.isFinite(d) ? x - f / d : NaN;
    if (!(nx > lo && nx < hi)) nx = 0.5 * (lo + hi);
    if (Math.abs(nx - x) <= 1e-15 * Math.max(Math.abs(x), 1e-300)) return nx;
    x = nx;
  }
  return x;
}

/** Quantile of Gamma(shape, 1). */
export function gammaQuantile(shape: number, p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return Infinity;
  let hi = Math.max(1, 2 * shape);
  while (gammaP(shape, hi) < p) hi *= 2;
  const lg = lgamma(shape);
  const pdf = (x: number) => Math.exp((shape - 1) * Math.log(x) - x - lg);
  const x0 = shape < 1 ? Math.pow(p * Math.exp(lgamma(shape + 1)), 1 / shape) : shape;
  return invert((x) => gammaP(shape, x), pdf, p, 0, hi, Math.min(x0, hi / 2));
}

/** Quantile of Beta(a, b) on [0, 1]. */
export function betaQuantile(a: number, b: number, p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const lb = lgamma(a) + lgamma(b) - lgamma(a + b);
  const pdf = (x: number) => Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - lb);
  return invert((x) => betaI(a, b, x), pdf, p, 0, 1, a / (a + b));
}

/** Standard normal CDF (accurate in both tails). */
export function normalCdf(x: number): number {
  const q = 0.5 * gammaQ(0.5, (x * x) / 2);
  return x < 0 ? q : 1 - q;
}
