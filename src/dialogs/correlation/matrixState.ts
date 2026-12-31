/** Pure state helpers for the correlation editor (kept UI-free for testing). */
export function identity(n: number): number[][] {
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
}

/** Set a symmetric off-diagonal entry, clamped to [−1, 1]; diagonal stays 1. */
export function setSymmetric(m: number[][], i: number, j: number, v: number): number[][] {
  if (i === j) return m;
  const x = Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
  const out = m.map((r) => [...r]);
  out[i][j] = x;
  out[j][i] = x;
  return out;
}

export function addInput(m: number[][]): number[][] {
  const n = m.length + 1;
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : i < n - 1 && j < n - 1 ? m[i][j] : 0)));
}

export function removeInput(m: number[][], k: number): number[][] {
  return m.filter((_, i) => i !== k).map((r) => r.filter((_, j) => j !== k));
}
