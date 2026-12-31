/** Excel bindings: load the workbook into a WorkbookModel, fallback adapter, and cell navigation. */
import type { CellModel, WorkbookModel } from '../evaluator/model';
import { splitKey, toA1 } from '../evaluator/refs';
import { errorFromString, type Scalar } from '../evaluator/types';
import type { CellSnapshot, WorkbookAdapter } from '../engine/runner';
import { CONFIG_SHEET } from '../config/psaConfigService';

function toScalar(v: unknown): Scalar {
  if (v === '' || v === undefined || v === null) return null;
  if (typeof v === 'string') return errorFromString(v) ?? v;
  if (typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
}

/** Read formulas and values of every visible worksheet's used range (skips `_PSA_Config`). */
export async function loadWorkbookModel(): Promise<WorkbookModel> {
  return Excel.run(async (ctx) => {
    const sheets = ctx.workbook.worksheets;
    sheets.load('items/name');
    await ctx.sync();
    const used = sheets.items
      .filter((s) => s.name !== CONFIG_SHEET)
      .map((s) => ({ name: s.name, range: s.getUsedRangeOrNullObject(false) }));
    used.forEach((u) => u.range.load(['formulas', 'values', 'rowIndex', 'columnIndex']));
    await ctx.sync();
    const model: WorkbookModel = { sheets: {} };
    for (const { name, range } of used) {
      const cells: Record<string, CellModel> = {};
      model.sheets[name] = cells;
      if (range.isNullObject) continue;
      range.formulas.forEach((row, i) => row.forEach((f, j) => {
        const value = toScalar(range.values[i][j]);
        const formula = typeof f === 'string' && f.startsWith('=') ? f : undefined;
        if (formula === undefined && value === null) return;
        cells[toA1(range.rowIndex + i + 1, range.columnIndex + j + 1)] = formula ? { formula, value } : { value };
      }));
    }
    return model;
  });
}

const rangeOf = (ctx: Excel.RequestContext, key: string) => {
  const { sheet, a1 } = splitKey(key);
  return ctx.workbook.worksheets.getItem(sheet).getRange(a1);
};

/** Fallback adapter backed by the live workbook. */
export function createExcelAdapter(): WorkbookAdapter {
  return {
    async snapshot(keys) {
      return Excel.run(async (ctx) => {
        const ranges = keys.map((k) => { const r = rangeOf(ctx, k); r.load('formulas'); return r; });
        await ctx.sync();
        return keys.map((key, i) => ({ key, formula: ranges[i].formulas[0][0] as Scalar }));
      });
    },
    async writeAndRecalc(updates, readKeys) {
      return Excel.run(async (ctx) => {
        for (const u of updates) rangeOf(ctx, u.key).formulas = [[u.formula]];
        const app = ctx.workbook.application;
        app.load('calculationMode');
        await ctx.sync();
        if (app.calculationMode !== Excel.CalculationMode.automatic) app.calculate(Excel.CalculationType.recalculate);
        const reads = readKeys.map((k) => { const r = rangeOf(ctx, k); r.load('values'); return r; });
        await ctx.sync();
        return reads.map((r) => toScalar(r.values[0][0]));
      });
    },
    async restore(snapshot: CellSnapshot[]) {
      await Excel.run(async (ctx) => {
        for (const s of snapshot) rangeOf(ctx, s.key).formulas = [[s.formula as string]];
        await ctx.sync();
      });
    },
  };
}

/** Activate the sheet and select the cell (used by Pre-Flight links). */
export async function selectCell(key: string): Promise<void> {
  await Excel.run(async (ctx) => {
    const { sheet, a1 } = splitKey(key);
    const ws = ctx.workbook.worksheets.getItem(sheet);
    ws.activate();
    ws.getRange(a1).select();
    await ctx.sync();
  });
}

/** Write a WorkbookModel (e.g. a Briggs example) into the workbook, replacing same-named sheets. */
export async function writeModelToWorkbook(model: WorkbookModel): Promise<string[]> {
  return Excel.run(async (ctx) => {
    const names = Object.keys(model.sheets);
    for (const name of names) {
      const ws = ctx.workbook.worksheets.getItemOrNullObject(name);
      await ctx.sync();
      if (!ws.isNullObject) ws.delete();
    }
    await ctx.sync();
    // Create all sheets first so cross-sheet formulas resolve.
    const sheets = names.map((n) => ctx.workbook.worksheets.add(n));
    await ctx.sync();
    names.forEach((name, i) => {
      for (const [a1, cell] of Object.entries(model.sheets[name])) {
        const r = sheets[i].getRange(a1);
        r.formulas = [[cell.formula ?? (cell.value === null || cell.value instanceof Object ? '' : (cell.value as string | number | boolean))]];
      }
      sheets[i].getRange('A:A').format.autofitColumns();
    });
    sheets[0].activate();
    await ctx.sync();
    return names;
  });
}

/** Read numeric values from an A1 range reference such as "Inputs!B20:K20". */
export async function readRangeNumbers(ref: string): Promise<number[]> {
  return Excel.run(async (ctx) => {
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref.trim());
    const range = m ? ctx.workbook.worksheets.getItem((m[1] ?? m[2]).replace(/''/g, "'")).getRange(m[3]) : ctx.workbook.worksheets.getActiveWorksheet().getRange(ref);
    range.load('values');
    await ctx.sync();
    return range.values.flat().filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  });
}
