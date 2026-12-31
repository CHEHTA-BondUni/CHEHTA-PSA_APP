import type { Scalar } from './types';

/** One workbook cell as loaded from Excel (formula text in English, or a constant value). */
export interface CellModel {
  formula?: string;
  value: Scalar;
}

/** Sheet name → A1 address (no $) → cell. Empty cells are omitted. */
export interface WorkbookModel {
  sheets: Record<string, Record<string, CellModel>>;
}

/** Convenience builder for tests/examples: `{ Model: { A1: 5, B1: '=A1*2' } }`. */
export function buildModel(sheets: Record<string, Record<string, number | string | boolean | null>>): WorkbookModel {
  const out: WorkbookModel = { sheets: {} };
  for (const [name, cells] of Object.entries(sheets)) {
    out.sheets[name] = {};
    for (const [a1, v] of Object.entries(cells)) {
      out.sheets[name][a1.toUpperCase()] = typeof v === 'string' && v.startsWith('=') ? { formula: v, value: null } : { value: v };
    }
  }
  return out;
}
