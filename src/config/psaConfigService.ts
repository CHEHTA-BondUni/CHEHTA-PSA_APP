import { isInExcel } from '../office/host';

export type SamplingMethod = 'LHS' | 'MC';
export type Currency = 'A$' | '$' | '£' | '€' | (string & {});
export type PopulationMode = 'constant' | 'range';

export interface EVPPIGroup {
  name: string;
  /** Input identifiers (cell addresses or names) in this parameter group. */
  inputs: string[];
}

export interface CorrelationSpec {
  name: string;
  /** Input identifiers (cell addresses or names), one per matrix row/column. */
  inputs: string[];
  /** Target Spearman rank-correlation matrix (inputs.length × inputs.length). */
  matrix: number[][];
}

export interface PSAConfig {
  iterations: number;
  samplingMethod: SamplingMethod;
  seed: number | null;
  currency: Currency;
  wtpThreshold: number;
  wtpMin: number;
  wtpMax: number;
  populationMode: PopulationMode;
  /** Single value when constant; [low, high] when range. */
  populationValue: number | [number, number];
  /** Years of future patients for the constant population mode. */
  populationHorizon: number;
  /** Annual discount rate applied to the population stream. */
  populationDiscount: number;
  /** Year-by-year population (range mode), e.g. read from an Excel range. */
  populationStream: number[];
  /** Optional Excel range the stream was read from (e.g. "Inputs!B20:K20"). */
  populationRangeRef: string;
  /** WTP sweep step count for CEAC/EVPI curves. */
  wtpSteps: number;
  evppiGroups: EVPPIGroup[];
  correlations: CorrelationSpec[];
  schemaVersion: 1;
}

export const DEFAULT_CONFIG: PSAConfig = {
  iterations: 5000,
  samplingMethod: 'LHS',
  seed: null,
  currency: 'A$',
  wtpThreshold: 50000,
  wtpMin: 0,
  wtpMax: 150000,
  populationMode: 'constant',
  populationValue: 10000,
  populationHorizon: 10,
  populationDiscount: 0.035,
  populationStream: [],
  populationRangeRef: '',
  wtpSteps: 60,
  evppiGroups: [],
  correlations: [],
  schemaVersion: 1,
};

export const CONFIG_SHEET = '_PSA_Config';
const CONFIG_CELL = 'A2';
const MOCK_KEY = 'chehta-psa:config';

/** Merge untrusted JSON with defaults and validate types/ranges. */
export function normalizeConfig(raw: unknown): PSAConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<PSAConfig>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const iterations = Math.min(1_000_000, Math.max(1, Math.round(num(r.iterations, DEFAULT_CONFIG.iterations))));
  const pv = r.populationValue;
  return {
    iterations,
    samplingMethod: r.samplingMethod === 'MC' ? 'MC' : 'LHS',
    seed: typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.trunc(r.seed) : null,
    currency: typeof r.currency === 'string' && r.currency ? r.currency : DEFAULT_CONFIG.currency,
    wtpThreshold: Math.max(0, num(r.wtpThreshold, DEFAULT_CONFIG.wtpThreshold)),
    wtpMin: Math.max(0, num(r.wtpMin, DEFAULT_CONFIG.wtpMin)),
    wtpMax: Math.max(1, num(r.wtpMax, DEFAULT_CONFIG.wtpMax)),
    populationMode: r.populationMode === 'range' ? 'range' : 'constant',
    populationValue:
      Array.isArray(pv) && pv.length === 2 && pv.every((x) => typeof x === 'number')
        ? [pv[0], pv[1]]
        : num(pv, DEFAULT_CONFIG.populationValue as number),
    populationHorizon: Math.max(1, Math.round(num(r.populationHorizon, DEFAULT_CONFIG.populationHorizon))),
    populationDiscount: Math.max(0, num(r.populationDiscount, DEFAULT_CONFIG.populationDiscount)),
    populationStream: Array.isArray(r.populationStream) ? r.populationStream.filter((x) => typeof x === 'number' && Number.isFinite(x)) : [],
    populationRangeRef: typeof r.populationRangeRef === 'string' ? r.populationRangeRef : '',
    wtpSteps: Math.min(500, Math.max(2, Math.round(num(r.wtpSteps, DEFAULT_CONFIG.wtpSteps)))),
    evppiGroups: Array.isArray(r.evppiGroups)
      ? r.evppiGroups
          .filter((g) => g && typeof g.name === 'string' && Array.isArray(g.inputs))
          .map((g) => ({ name: g.name, inputs: g.inputs.filter((i) => typeof i === 'string') }))
      : [],
    correlations: Array.isArray(r.correlations)
      ? r.correlations.filter(
          (c) =>
            c && typeof c.name === 'string' && Array.isArray(c.inputs) && Array.isArray(c.matrix) &&
            c.matrix.length === c.inputs.length &&
            c.matrix.every((row) => Array.isArray(row) && row.length === c.inputs.length && row.every((v) => typeof v === 'number' && Number.isFinite(v))),
        ).map((c) => ({ name: c.name, inputs: c.inputs.map(String), matrix: c.matrix.map((row) => [...row]) }))
      : [],
    schemaVersion: 1,
  };
}

function loadMock(): PSAConfig {
  try {
    const s = globalThis.localStorage?.getItem(MOCK_KEY);
    return normalizeConfig(s ? JSON.parse(s) : {});
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/** Read settings from the hidden `_PSA_Config` sheet (JSON in A2). Falls back to defaults/localStorage outside Excel. */
export async function loadConfigFromWorkbook(): Promise<PSAConfig> {
  if (!isInExcel()) return loadMock();
  return Excel.run(async (ctx) => {
    const sheet = ctx.workbook.worksheets.getItemOrNullObject(CONFIG_SHEET);
    await ctx.sync();
    if (sheet.isNullObject) return { ...DEFAULT_CONFIG };
    const cell = sheet.getRange(CONFIG_CELL);
    cell.load('values');
    await ctx.sync();
    const text = String(cell.values?.[0]?.[0] ?? '');
    try {
      return normalizeConfig(text ? JSON.parse(text) : {});
    } catch {
      console.warn('_PSA_Config contains invalid JSON; using defaults.');
      return { ...DEFAULT_CONFIG };
    }
  });
}

/** Write settings JSON to `_PSA_Config!A2`, creating the sheet (hidden) if needed. Iteration matrices are never persisted here. */
export async function saveConfigToWorkbook(config: PSAConfig): Promise<void> {
  const clean = normalizeConfig(config);
  const json = JSON.stringify(clean);
  if (!isInExcel()) {
    globalThis.localStorage?.setItem(MOCK_KEY, json);
    return;
  }
  await Excel.run(async (ctx) => {
    let sheet = ctx.workbook.worksheets.getItemOrNullObject(CONFIG_SHEET);
    await ctx.sync();
    if (sheet.isNullObject) sheet = ctx.workbook.worksheets.add(CONFIG_SHEET);
    sheet.getRange('A1').values = [['CHEHTA-PSA_APP configuration (do not edit manually)']];
    sheet.getRange(CONFIG_CELL).values = [[json]];
    sheet.visibility = Excel.SheetVisibility.hidden;
    await ctx.sync();
  });
}
