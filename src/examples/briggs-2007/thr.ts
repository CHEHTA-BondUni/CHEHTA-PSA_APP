/**
 * Total hip replacement (THR) Markov model — exact replica of the LSHTM companion workbook
 * Exercise 4.8 (solutions) for Briggs, Claxton & Sculpher (2006), Chapters 3–4.
 *
 * Five states (Primary THR, Successful primary, Revision THR, Successful revision, Death), cohort of
 * 1,000, 60 annual cycles, female aged 60. Costs discounted 6%, outcomes 1.5%. Prosthesis cost at
 * cycle 0 (undiscounted). Revision risk from a Weibull survival model whose coefficients
 * (ln γ, constant, age, male, ln RR NP1) are drawn jointly from a multivariate normal with the
 * published covariance matrix (the workbook's Cholesky step). Background mortality from the
 * workbook's life table (approximate-match lookup on age + cycle).
 */
import { buildModel } from '../../evaluator/model';
import { BRIGGS_CITATION, rows, type ExampleModel } from './types';

const I = (c: string) => `THR_Inputs!$${c.replace(/(\d+)$/, '$$$1')}`;
export const THR_CYCLES = 60;
const COHORT = 1000;

/** Published Weibull regression (Hazard function sheet): coefficient means and covariance. */
export const THR_WEIBULL = {
  names: ['lngamma', 'cons', 'age', 'male', 'NP1'],
  mean: [0.3740968, -5.490935, -0.0367022, 0.768536, -1.344474],
  cov: [
    [0.0474501 ** 2, -0.005691, 2.8e-8, 5.1e-6, 0.000259],
    [-0.005691, 0.207892 ** 2, -0.000783, -0.007247, -0.000642],
    [2.8e-8, -0.000783, 0.0052112 ** 2, 3.3e-5, -0.000111],
    [5.1e-6, -0.007247, 3.3e-5, 0.109066 ** 2, 0.000184],
    [0.000259, -0.000642, -0.000111, 0.000184, 0.3825815 ** 2],
  ],
};

/** Life table: yearly death probabilities by age band (per 1,000 ÷ 1,000). */
const LIFE = [
  [35, 0.00151, 0.00099], [45, 0.00393, 0.0026], [55, 0.0109, 0.0067],
  [65, 0.0316, 0.0193], [75, 0.0801, 0.0535], [85, 0.1879, 0.1548],
];

function inputsSheet() {
  const cells: Record<string, number | string> = {
    A1: 'Age at primary THR', B1: 60,
    A2: 'Male (1) / female (0)', B2: 0,
    A3: 'Discount rate costs', B3: 0.06,
    A4: 'Discount rate outcomes', B4: 0.015,
    A6: 'Operative mortality (primary)', B6: '=CHEHTA.PSA_BETA(2, 98)',
    A7: 'Operative mortality (revision)', B7: '=CHEHTA.PSA_BETA(2, 98)',
    A8: 'Re-revision risk', B8: '=CHEHTA.PSA_BETA(4, 96)',
    A10: 'Weibull coefficients', B10: '=CHEHTA.PSA_MULTIVARIATENORMAL(H2:L2, H4:L8)',
    A11: 'Weibull λ', B11: '=EXP(C10+D10*B1+E10*B2)',
    A12: 'Weibull γ', B12: '=EXP(B10)',
    A13: 'RR revision NP1 vs standard', B13: '=EXP(F10)',
    A15: 'Cost of revision', B15: '=CHEHTA.PSA_GAMMAMEANSE(5294, 1487)',
    A16: 'Cost of primary THR', B16: 0,
    A17: 'Cost per cycle in success state', B17: 0,
    A18: 'Cost standard prosthesis', B18: 394,
    A19: 'Cost NP1 prosthesis', B19: 579,
    A21: 'Utility successful primary', B21: '=CHEHTA.PSA_BETAMEANSE(0.85, 0.03)',
    A22: 'Utility successful revision', B22: '=CHEHTA.PSA_BETAMEANSE(0.75, 0.04)',
    A23: 'Utility revision THR', B23: '=CHEHTA.PSA_BETAMEANSE(0.30, 0.03)',
    G1: 'Coefficient', G2: 'Mean', G3: 'Covariance',
    N1: 'Age band', O1: 'Males', P1: 'Females',
  };
  'HIJKL'.split('').forEach((col, j) => {
    cells[`${col}1`] = THR_WEIBULL.names[j];
    cells[`${col}2`] = THR_WEIBULL.mean[j];
    THR_WEIBULL.cov.forEach((row, i) => (cells[`${col}${4 + i}`] = row[j]));
  });
  LIFE.forEach(([age, m, f], i) => { cells[`N${2 + i}`] = age; cells[`O${2 + i}`] = m; cells[`P${2 + i}`] = f; });
  return cells;
}

function trace(rrCell: string | null, prosthesisCell: string, label: string) {
  const first = 7, last = 6 + THR_CYCLES;
  const rr = rrCell ? `*${rrCell}` : '';
  return {
    A4: 'Cycle', C4: 'Revision risk', E4: 'Death risk', G4: 'PrimaryTHR', H4: 'SuccessP', I4: 'RevisionTHR', J4: 'SuccessR', K4: 'Death',
    L4: 'Check', M4: 'Cost', N4: 'Life-years', O4: 'QALYs',
    A6: 0, G6: COHORT, L6: '=SUM(G6:K6)', M6: `=(${prosthesisCell}+${I('B16')})*G6`,
    ...rows(first, last, (r) => ({
      [`A${r}`]: `=A${r - 1}+1`,
      [`C${r}`]: `=1-EXP(${I('B11')}${rr}*(A${r - 1}^${I('B12')}-A${r}^${I('B12')}))`,
      [`E${r}`]: `=IF(${I('B2')}=0,INDEX(${I('P2')}:$P$7,MATCH(A${r}+${I('B1')},${I('N2')}:$N$7,1)),INDEX(${I('O2')}:$O$7,MATCH(A${r}+${I('B1')},${I('N2')}:$N$7,1)))`,
      [`H${r}`]: `=G${r - 1}*(1-${I('B6')})+H${r - 1}*(1-C${r}-E${r})`,
      [`I${r}`]: `=H${r - 1}*C${r}+J${r - 1}*${I('B8')}`,
      [`J${r}`]: `=I${r - 1}*(1-E${r}-${I('B7')})+J${r - 1}*(1-E${r}-${I('B8')})`,
      [`K${r}`]: `=H${r - 1}*E${r}+(I${r - 1}+J${r - 1})*E${r}+G${r - 1}*${I('B6')}+I${r - 1}*${I('B7')}+K${r - 1}`,
      [`L${r}`]: `=SUM(G${r}:K${r})`,
      [`M${r}`]: `=(${I('B16')}*G${r}+${I('B17')}*H${r}+${I('B15')}*I${r}+${I('B17')}*J${r})/(1+${I('B3')})^A${r}`,
      [`N${r}`]: `=J${r}+I${r}+H${r}`,
      [`O${r}`]: `=(${I('B21')}*H${r}+${I('B23')}*I${r}+${I('B22')}*J${r})/(1+${I('B4')})^A${r}`,
    })),
    Q1: 'Outputs (per patient)',
    Q2: `=CHEHTA.PSA_OUTPUT(SUM(M6:M${last})/${COHORT}, "Cost - ${label}")`,
    Q3: `=CHEHTA.PSA_OUTPUT(SUM(O6:O${last})/${COHORT}, "QALY - ${label}")`,
    Q4: `=CHEHTA.PSA_OUTPUT(SUM(N6:N${last})/${COHORT}, "Life-years [${label}]")`,
  };
}

export const THR_TRANSLATION_NOTES = [
  'Workbook defined names (omrPTHR, lambda, cRevision, …) are replaced by absolute references to THR_Inputs.',
  'Life-table VLOOKUP(cycle+age, lifetable, 3, TRUE) is replaced by the equivalent INDEX/MATCH(…, 1) approximate match.',
  'Implicit intersection of the named ranges standardRR / mr / cycle is replaced by same-row references.',
  'The Hazard-function sheet’s manual Cholesky step (NORMINV(RAND()) × T) is replaced by =CHEHTA.PSA_MULTIVARIATENORMAL with the published covariance matrix.',
  'Excel RAND()/BETAINV/GAMMAINV/NORMINV sampling formulas are replaced by =CHEHTA.PSA_* distributions with identical parameterisations.',
];

export function thrExample(): ExampleModel {
  return {
    id: 'briggs-thr',
    title: 'Total Hip Replacement (5-state Markov, Exercise 4.8)',
    citation: `${BRIGGS_CITATION} Exercises 3.5 and 4.8 (LSHTM companion workbooks).`,
    description: 'Standard vs NP1 prosthesis, female aged 60, 60 annual cycles. Beta operative mortality and re-revision risks, multivariate-normal Weibull revision hazard (with NP1 relative risk), Gamma revision cost, Beta utilities, life-table mortality.',
    wtp: 20000, wtpMax: 50000, currency: '£',
    correlations: [],
    evppiGroups: [
      { name: 'Survival (Weibull) parameters', inputs: ['THR_Inputs!B10[1]', 'THR_Inputs!B10[2]', 'THR_Inputs!B10[3]', 'THR_Inputs!B10[4]'] },
      { name: 'rrNP1', inputs: ['THR_Inputs!B10[5]'] },
      { name: 'Utilities', inputs: ['THR_Inputs!B21', 'THR_Inputs!B22', 'THR_Inputs!B23'] },
      { name: 'Operative mortality', inputs: ['THR_Inputs!B6', 'THR_Inputs!B7'] },
      { name: 'Revision cost', inputs: ['THR_Inputs!B15'] },
      { name: 'Re-revision risk', inputs: ['THR_Inputs!B8'] },
    ],
    population: { mode: 'constant', value: 40000, horizon: 10, discountRate: 0.06 },
    book: {
      source: 'Exercise 4.8 Solutions (Analysis sheet); probabilistic means from Exercise 6.6a Simulation sheet (1,000 draws)',
      deterministic: { Standard: { cost: 512.434658343643, effect: 14.65318961482532 }, NP1: { cost: 610.3118177575827, effect: 14.697709857306155 } },
      icer: 2198.486664938448,
      probabilistic: { draws: 1000, means: { Standard: { cost: 514.4840709680788, effect: 14.648219588074364 }, NP1: { cost: 613.9535068872963, effect: 14.69153026726271 } } },
      effectLabel: 'QALYs',
    },
    translationNotes: THR_TRANSLATION_NOTES,
    model: buildModel({
      THR_Inputs: inputsSheet(),
      THR_1_Standard: trace(null, I('B18'), 'Standard'),
      THR_2_NP1: trace(I('B13'), I('B19'), 'NP1'),
    }),
  };
}
