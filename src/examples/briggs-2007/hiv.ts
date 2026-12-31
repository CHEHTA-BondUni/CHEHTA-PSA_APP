/**
 * HIV/AIDS combination therapy Markov model (AZT monotherapy vs AZT+3TC) — exact replica of the
 * LSHTM companion workbooks Exercise 2.5 (deterministic) and Exercise 4.7 (probabilistic) for
 * Briggs, Claxton & Sculpher (2006), after Chancellor et al. (1997).
 *
 * Four states A, B, C (AIDS), D (death); 20 annual cycles; cohort starts in A. Combination therapy
 * (relative risk on all transitions out of A, B, C; 3TC cost) applies in years 1–2 only.
 * Costs = state costs (direct medical + community care) + drug costs, discounted 6% from year 1;
 * life years undiscounted. PSA: Dirichlet transitions from A and B (patient counts), Beta for C→D,
 * Gamma state costs with SE = mean (shape 1), LogNormal RR with ln-scale mean ln(0.509) and
 * SE = (ln 0.71 − ln 0.365)/(2·1.96). Sim 1 = book (6%); Sim 2 adds a 3.5% cost-discount scenario.
 */
import { buildModel } from '../../evaluator/model';
import { BRIGGS_CITATION, rows, type ExampleModel } from './types';

const I = (c: string) => `HIV_Inputs!$${c.replace(/(\d+)$/, '$$$1')}`;
const CYCLES = 20;

function trace(combo: boolean, label: string) {
  const last = 7 + CYCLES;
  const [tpAB, tpAC, tpAD] = ['C5', 'D5', 'E5'].map(I);
  const [tpBC, tpBD] = ['C6', 'D6'].map(I);
  const tpCD = I('B7');
  const rr = (r: number) => (combo ? `*IF(A${r}<=2,${I('B18')},1)` : '');
  const lam = (r: number) => (combo ? `+IF(A${r}<=2,${I('B17')},0)` : '');
  return {
    A6: 'Year', B6: 'A', C6: 'B', D6: 'C', E6: 'D', F6: 'Check', G6: 'LYs (no disc)', H6: 'LYs (disc)', I6: 'Costs (no disc)', J6: 'Costs (disc)',
    A7: 0, B7: 1, C7: 0, D7: 0, E7: 0,
    ...rows(8, last, (r) => ({
      [`A${r}`]: `=A${r - 1}+1`,
      [`B${r}`]: `=B${r - 1}*(1-(${tpAB}+${tpAC}+${tpAD})${rr(r)})`,
      [`C${r}`]: `=B${r - 1}*${tpAB}${rr(r)}+C${r - 1}*(1-(${tpBC}+${tpBD})${rr(r)})`,
      [`D${r}`]: `=B${r - 1}*${tpAC}${rr(r)}+C${r - 1}*${tpBC}${rr(r)}+D${r - 1}*(1-${tpCD}${rr(r)})`,
      [`E${r}`]: `=B${r - 1}*${tpAD}${rr(r)}+C${r - 1}*${tpBD}${rr(r)}+D${r - 1}*${tpCD}${rr(r)}+E${r - 1}`,
      [`F${r}`]: `=SUM(B${r}:E${r})`,
      [`G${r}`]: `=SUM(B${r}:D${r})`,
      [`H${r}`]: `=G${r}/(1+${I('B21')})^A${r}`,
      [`I${r}`]: `=B${r}*(${I('B10')}+${I('B13')}+${I('B16')}${lam(r)})+C${r}*(${I('B11')}+${I('B14')}+${I('B16')}${lam(r)})+D${r}*(${I('B12')}+${I('B15')}+${I('B16')}${lam(r)})`,
      [`J${r}`]: `=I${r}/(1+${I('B20')})^A${r}`,
    })),
    L1: 'Outputs',
    L2: `=CHEHTA.PSA_OUTPUT(SUM(J8:J${last}), "Cost - ${label}")`,
    L3: `=CHEHTA.PSA_OUTPUT(SUM(H8:H${last}), "LY - ${label}")`,
  };
}

export const HIV_TRANSLATION_NOTES = [
  'Workbook defined names (tpA2B, dmca, cAZT, RR, cDR, …) are replaced by absolute references to HIV_Inputs.',
  'The probabilistic switch IF($C$3=1, probabilistic, deterministic) is not needed: =CHEHTA.PSA_* returns the expected value outside simulation.',
  'GAMMAINV(RAND(),…)/BETAINV(RAND(),…)/EXP(NORMINV(RAND(),…)) and the normalised-Gamma Dirichlet construction are replaced by =CHEHTA.PSA_GAMMAMEANSE / PSA_BETA / PSA_LOGNORMAL / PSA_DIRICHLET with identical parameters.',
  'Lamivudine cost uses £2,086.50 (Exercise 2.5); the Exercise 4.7 workbook uses £2,085.50445.',
];

export function hivExample(): ExampleModel {
  return {
    id: 'briggs-hiv',
    title: 'HIV/AIDS: AZT vs AZT+3TC (4-state Markov, Exercises 2.5 / 4.7)',
    citation: `${BRIGGS_CITATION} Exercises 2.5 and 4.7 (LSHTM companion workbooks), after Chancellor et al. PharmacoEconomics 1997;12(1):54–66, doi:10.2165/00019053-199712010-00006.`,
    description: 'Dirichlet transitions from patient counts, Beta C→D, Gamma state costs (SE = mean), LogNormal relative risk applied in years 1–2, 20 annual cycles. Sim 1 reproduces the book (6% cost discount); Sim 2 uses 3.5%.',
    wtp: 20000, wtpMax: 50000, currency: '£',
    correlations: [],
    demoCorrelations: [
      { name: 'Illustrative: direct medical costs (not in the book)', inputs: ['HIV_Inputs!B10', 'HIV_Inputs!B11', 'HIV_Inputs!B12'], matrix: [[1, 0.5, 0.4], [0.5, 1, 0.5], [0.4, 0.5, 1]] },
    ],
    evppiGroups: [
      { name: 'Transition probabilities', inputs: ['HIV_Inputs!B5', 'HIV_Inputs!B6', 'HIV_Inputs!B7'] },
      { name: 'Relative risk', inputs: ['HIV_Inputs!B18'] },
      { name: 'State costs', inputs: ['HIV_Inputs!B10', 'HIV_Inputs!B11', 'HIV_Inputs!B12', 'HIV_Inputs!B13', 'HIV_Inputs!B14', 'HIV_Inputs!B15'] },
    ],
    pointEstimateMedianCells: ['HIV_Inputs!B18'],
    book: {
      source: 'Exercise 2.5 Solutions (Analysis sheet, deterministic)',
      deterministic: { AZT: { cost: 44663.45356369667, effect: 7.991206645840884 }, 'AZT+3TC': { cost: 50601.65133120372, effect: 8.937388891643472 } },
      icer: 6275.955603531795,
      effectLabel: 'LYs',
    },
    translationNotes: HIV_TRANSLATION_NOTES,
    model: buildModel({
      HIV_Inputs: {
        A1: 'Counts from A (A,B,C,D)', B1: 1251, C1: 350, D1: 116, E1: 17,
        A2: 'Counts from B (B,C,D)', B2: 731, C2: 512, D2: 15,
        A3: 'Counts from C (C→D, C→C)', B3: 437, C3: 1312,
        A5: 'Transitions from A', B5: '=CHEHTA.PSA_DIRICHLET(B1:E1)',
        A6: 'Transitions from B', B6: '=CHEHTA.PSA_DIRICHLET(B2:D2)',
        A7: 'Transition C→D', B7: '=CHEHTA.PSA_BETA(B3, C3)',
        A10: 'Direct medical cost A', B10: '=CHEHTA.PSA_GAMMAMEANSE(1701, 1701)',
        A11: 'Direct medical cost B', B11: '=CHEHTA.PSA_GAMMAMEANSE(1774, 1774)',
        A12: 'Direct medical cost C', B12: '=CHEHTA.PSA_GAMMAMEANSE(6948, 6948)',
        A13: 'Community care cost A', B13: '=CHEHTA.PSA_GAMMAMEANSE(1055, 1055)',
        A14: 'Community care cost B', B14: '=CHEHTA.PSA_GAMMAMEANSE(1278, 1278)',
        A15: 'Community care cost C', B15: '=CHEHTA.PSA_GAMMAMEANSE(2059, 2059)',
        A16: 'AZT annual cost', B16: 2278,
        A17: '3TC annual cost', B17: 2086.5,
        A18: 'Relative risk (combination)', B18: '=CHEHTA.PSA_LOGNORMAL(LN(0.509), (LN(0.71)-LN(0.365))/(1.96*2))',
        A20: 'Discount rate (costs)', B20: '=CHEHTA.PSA_SIMTABLE({0.06,0.035})',
        A21: 'Discount rate (outcomes)', B21: 0,
      },
      HIV_1_AZT: trace(false, 'AZT'),
      HIV_2_Combo: trace(true, 'AZT+3TC'),
    }),
  };
}
