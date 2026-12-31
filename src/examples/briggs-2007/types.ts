import type { WorkbookModel } from '../../evaluator/model';
import type { CorrelationSpec, EVPPIGroup } from '../../config/psaConfigService';
import type { PopulationSpec } from '../../heor/evpi';

export interface BookReference {
  /** Exercise workbook the numbers come from. */
  source: string;
  /** Deterministic (point-estimate) results per strategy. */
  deterministic: Record<string, { cost: number; effect: number }>;
  icer: number;
  /** Probabilistic means from the book's stored simulation, when available. */
  probabilistic?: { draws: number; means: Record<string, { cost: number; effect: number }> };
  /** Population EVPI by WTP from the book's stored simulation (Exercise 6.6a), when available. */
  popEvpi?: { wtp: number; value: number }[];
  effectLabel: 'QALYs' | 'LYs';
}

export interface ExampleModel {
  id: string;
  title: string;
  citation: string;
  description: string;
  model: WorkbookModel;
  /** Correlations that are part of the published model (empty when the book samples independently). */
  correlations: CorrelationSpec[];
  /** Optional illustrative correlations (not in the book) to demonstrate Iman–Conover. */
  demoCorrelations?: CorrelationSpec[];
  evppiGroups: EVPPIGroup[];
  wtp: number;
  currency: string;
  /** Suggested WTP sweep maximum. */
  wtpMax: number;
  population?: PopulationSpec;
  /**
   * Book deterministic analyses use point estimates; for LogNormal inputs this is exp(μ) (the median),
   * not the mean that =CHEHTA.PSA_LOGNORMAL returns. Cells listed here use the median in parity runs.
   */
  pointEstimateMedianCells?: string[];
  book?: BookReference;
  /** Legacy workbook constructs replaced by evaluator-supported equivalents. */
  translationNotes?: string[];
}

export const BRIGGS_CITATION =
  'Briggs A, Claxton K, Sculpher M. Decision Modelling for Health Economic Evaluation. Oxford University Press; 2006. ISBN 978-0-19-852662-9.';

type Cells = Record<string, number | string | boolean | null>;
/** Build rows of a Markov trace sheet from a per-row generator. */
export function rows(first: number, last: number, gen: (r: number, t: number) => Cells): Cells {
  const out: Cells = {};
  for (let r = first; r <= last; r++) Object.assign(out, gen(r, r - first + 1));
  return out;
}
