/**
 * Value of information — LSHTM companion workbooks Exercises 6.6a (EVPI / population EVPI) and
 * 6.6b (partial EVPI) for Briggs, Claxton & Sculpher (2006), Chapter 6–7.
 *
 * In the published exercises the VOI analysis is run on the THR Markov model (Exercise 4.8), not on
 * a separate decision tree, so this example reuses that exact model with the book's VOI settings:
 * 40,000 patients per year for 10 years discounted at 6% (effective population 312,067.69), a WTP
 * sweep of £0–£20,000, and the six partial-EVPI parameter groups of Exercise 6.6b's macros
 * (survival parameters, rrNP1, utilities, operative mortality, revision cost, re-revision risk).
 * The book computes partial EVPI by nested Monte Carlo (VBA); CHEHTA-PSA_APP uses regression EVPPI.
 */
import { BRIGGS_CITATION, type ExampleModel } from './types';
import { thrExample } from './thr';

/** Population EVPI by ceiling ratio stored in Exercise 6.6a (Simulation!AP6:AQ39, 1,000 draws). */
export const BOOK_POP_EVPI: { wtp: number; value: number }[] = [
  [0, 113376.48], [500, 407052.80], [1000, 1184807.50], [1500, 2738458.40], [2000, 5412769.03], [2500, 6538191.49],
  [3000, 4570969.62], [3500, 3205228.03], [4000, 2329413.94], [5000, 1369399.08], [7000, 637038.05], [10000, 287753.79],
  [15000, 197977.74], [20000, 180208.96],
].map(([wtp, value]) => ({ wtp, value }));

export function voiTreeExample(): ExampleModel {
  const thr = thrExample();
  return {
    ...thr,
    id: 'briggs-voi',
    title: 'Value of Information on THR (Exercises 6.6a / 6.6b)',
    citation: `${BRIGGS_CITATION} Exercises 6.6a and 6.6b (LSHTM companion workbooks).`,
    description: 'EVPI, population EVPI (40,000/yr × 10 yrs, 6% discount) and partial EVPI for the six parameter groups used in the book, on the Exercise 4.8 THR model.',
    wtp: 2500, wtpMax: 20000,
    population: { mode: 'constant', value: 40000, horizon: 10, discountRate: 0.06 },
    book: { ...thr.book!, source: `${thr.book!.source}; population EVPI from Exercise 6.6a`, popEvpi: BOOK_POP_EVPI },
  };
}
