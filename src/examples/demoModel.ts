/**
 * Small 2-strategy cost/QALY demo used for browser preview and tests (not a Briggs template).
 * Usual care vs New treatment over 3 annual cycles, with a Simtable on the discount rate.
 */
import { buildModel, type WorkbookModel } from '../evaluator/model';

export function demoModel(): WorkbookModel {
  return buildModel({
    Inputs: {
      A1: 'Drug cost (new)', B1: '=CHEHTA.PSA_GAMMAMEANSE(6000, 900)',
      A2: 'Hospital cost / yr', B2: '=CHEHTA.PSA_GAMMAMEANSE(2500, 400)',
      A3: 'Utility (well)', B3: '=CHEHTA.PSA_BETAMEANSE(0.80, 0.04)',
      A4: 'Relative risk of hospitalisation', B4: '=CHEHTA.PSA_LOGNORMALMEANSE(0.70, 0.08)',
      A5: 'Baseline P(hospital)', B5: '=CHEHTA.PSA_BETA(30, 70)',
      A6: 'Discount rate', B6: '=CHEHTA.PSA_SIMTABLE(D6:E6)', D6: 0.05, E6: 0.035,
      A7: 'Disutility (hospital)', B7: '=CHEHTA.PSA_TRIANGULAR(0.05, 0.1, 0.2)',
    },
    Model: {
      A1: 'Year', B1: 1, C1: 2, D1: 3,
      A2: 'Discount factor', B2: '=1/(1+Inputs!$B$6)^B1', C2: '=1/(1+Inputs!$B$6)^C1', D2: '=1/(1+Inputs!$B$6)^D1',
      A4: 'Usual care cost', B4: '=Inputs!B2*Inputs!B5',
      A5: 'New cost', B5: '=Inputs!B1+Inputs!B2*Inputs!B5*Inputs!B4',
      A6: 'Usual care QALY', B6: '=Inputs!B3-Inputs!B5*Inputs!B7',
      A7: 'New QALY', B7: '=Inputs!B3-Inputs!B5*Inputs!B4*Inputs!B7',
      A9: 'Cost - Usual care', B9: '=CHEHTA.PSA_OUTPUT(SUMPRODUCT(B2:D2, B4*{1,1,1}), "Cost - Usual care")',
      A10: 'QALY - Usual care', B10: '=CHEHTA.PSA_OUTPUT(SUMPRODUCT(B2:D2, B6*{1,1,1}), "QALY - Usual care")',
      A11: 'Cost - New', B11: '=CHEHTA.PSA_OUTPUT(B5*B2+(B5-Inputs!B1)*(C2+D2), "Cost - New")',
      A12: 'QALY - New', B12: '=CHEHTA.PSA_OUTPUT(SUMPRODUCT(B2:D2, B7*{1,1,1}), "QALY - New")',
    },
  });
}
