/** Demo payload used when the dashboard opens without a live simulation. */
import { demoModel } from '../../examples/demoModel';
import { ModelEngine } from '../../evaluator/engine';
import { runSimulation } from '../../engine/runner';
import { engineOneWay } from '../../heor/oneWay';
import { DEFAULT_CONFIG } from '../../config/psaConfigService';
import type { DashboardPayload } from '../../office/dialogBridge';

export async function buildDemoPayload(iterations = 2000): Promise<DashboardPayload> {
  const engine = new ModelEngine(demoModel());
  const results = await runSimulation(engine, { iterations, samplingMethod: 'LHS', seed: 2026 });
  const wtp = DEFAULT_CONFIG.wtpThreshold;
  const oneWay = engineOneWay(engine, (o) => (o['QALY - New'] - o['QALY - Usual care']) * wtp - (o['Cost - New'] - o['Cost - Usual care']));
  return {
    results,
    oneWay,
    modelName: 'Demo model (2-strategy, 3-year)',
    settings: {
      wtp, wtpMin: DEFAULT_CONFIG.wtpMin, wtpMax: DEFAULT_CONFIG.wtpMax, wtpSteps: DEFAULT_CONFIG.wtpSteps, currency: DEFAULT_CONFIG.currency,
      population: { mode: 'constant', value: DEFAULT_CONFIG.populationValue as number, horizon: DEFAULT_CONFIG.populationHorizon, discountRate: DEFAULT_CONFIG.populationDiscount },
      evppiGroups: [
        { name: 'Costs', params: [0, 1] },
        { name: 'Effects & utilities', params: [2, 3, 4, 6] },
      ],
      correlations: [],
    },
  };
}
