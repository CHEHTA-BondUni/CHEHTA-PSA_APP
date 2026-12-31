/** CEAC and CEAF over a WTP sweep (with per-patient EVPI at each λ). */
import { evpiFromNmb } from './evpi';
import { argmax, colMeans, nmbMatrix, probCostEffective } from './nmb';
import type { PsaData } from './psaData';

export function wtpGrid(min = 0, max = 150000, steps = 60): number[] {
  if (!(max > min) || steps < 1) throw new Error('WTP grid requires max > min and steps ≥ 1.');
  return Array.from({ length: steps + 1 }, (_, k) => min + ((max - min) * k) / steps);
}

export interface CeacPoint {
  wtp: number;
  /** P(cost-effective) per strategy (sums to 1). */
  probs: number[];
  /** Strategy with the highest expected NMB. */
  optimal: number;
  /** CEAF: probability the expected-NMB-optimal strategy is cost-effective. */
  ceaf: number;
  evpi: number;
}

export function ceac(d: PsaData, grid: number[] = wtpGrid()): CeacPoint[] {
  return grid.map((wtp) => {
    const nmb = nmbMatrix(d, wtp);
    const probs = probCostEffective(d, wtp);
    const optimal = argmax(colMeans(nmb));
    return { wtp, probs, optimal, ceaf: probs[optimal], evpi: evpiFromNmb(nmb) };
  });
}
