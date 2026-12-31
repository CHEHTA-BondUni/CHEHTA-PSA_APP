/** Small dense linear-algebra helpers for regression (p ≲ 100). */

/** Solve A x = b by Gaussian elimination with partial pivoting (A is copied). */
export function solve(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) throw new Error('Singular system');
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Gram matrix XᵀX and Xᵀy over selected rows. */
export function gram(X: number[][], y: number[], rows?: number[]): { G: number[][]; v: number[] } {
  const p = X[0]?.length ?? 0;
  const G = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const v = new Array<number>(p).fill(0);
  const idx = rows ?? X.map((_, i) => i);
  for (const i of idx) {
    const x = X[i];
    for (let a = 0; a < p; a++) {
      const xa = x[a];
      v[a] += xa * y[i];
      for (let b = a; b < p; b++) G[a][b] += xa * x[b];
    }
  }
  for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) G[a][b] = G[b][a];
  return { G, v };
}

export function ridgeSolve(G: number[][], v: number[], lambda: number): number[] {
  return solve(G.map((r, i) => r.map((x, j) => (i === j ? x + lambda : x))), v);
}

/** Column-standardise a matrix; constant columns are dropped. */
export function standardize(X: number[][]): { Z: number[][]; kept: number[]; mean: number[]; sd: number[] } {
  const n = X.length, p = X[0]?.length ?? 0;
  const mean = new Array<number>(p).fill(0), sd = new Array<number>(p).fill(0);
  for (const r of X) for (let j = 0; j < p; j++) mean[j] += r[j] / n;
  for (const r of X) for (let j = 0; j < p; j++) sd[j] += (r[j] - mean[j]) ** 2;
  for (let j = 0; j < p; j++) sd[j] = Math.sqrt(sd[j] / Math.max(1, n - 1));
  const kept = [...Array(p).keys()].filter((j) => sd[j] > 1e-12 * Math.max(1, Math.abs(mean[j])));
  const Z = X.map((r) => kept.map((j) => (r[j] - mean[j]) / sd[j]));
  return { Z, kept, mean, sd };
}
