/** In-memory store for the latest run (raw matrices stay in memory only). */
import type { SimulationResults } from './runner';

let latest: SimulationResults | null = null;
const listeners = new Set<(r: SimulationResults | null) => void>();

export const getLatestResults = () => latest;
export function setLatestResults(r: SimulationResults | null) {
  latest = r;
  listeners.forEach((l) => l(r));
  // Summaries only (no iteration matrices) for the results dialog preview.
  try {
    globalThis.localStorage?.setItem('chehta-psa:lastSummary', JSON.stringify(r && {
      iterations: r.iterations, seed: r.seed, path: r.path, samplingMethod: r.samplingMethod,
      scenarios: r.scenarios.map((s) => ({ label: s.label, summaries: s.summaries })),
    }));
  } catch { /* storage unavailable */ }
}
export function subscribeResults(fn: (r: SimulationResults | null) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
