/** Native Excel report export: formatted tables + editable charts styled in Bond Navy / Gold. */
import { bond, chartPalette } from '../theme/bondTheme';
import { buildReport, rawDataTable, type ChartSpec, type ReportContext, type ReportKind, type ReportTable } from './reportTables';
import { toA1 } from '../evaluator/refs';

export const reportSheetName = (kind: ReportKind) => `_PSA_Report_${kind.toUpperCase()}`.slice(0, 31);

async function recreateSheet(ctx: Excel.RequestContext, name: string): Promise<Excel.Worksheet> {
  const existing = ctx.workbook.worksheets.getItemOrNullObject(name);
  await ctx.sync();
  if (!existing.isNullObject) existing.delete();
  const ws = ctx.workbook.worksheets.add(name);
  await ctx.sync();
  return ws;
}

// String values (not the Excel enum) so this module can load outside Excel (dialog / tests).
const CHART_TYPE: Record<ChartSpec['type'], Excel.ChartType> = {
  line: 'XYScatterLinesNoMarkers' as Excel.ChartType,
  bar: 'BarClustered' as Excel.ChartType,
  scatter: 'XYScatter' as Excel.ChartType,
};

function addChart(ws: Excel.Worksheet, t: ReportTable, top: number, left: number, chartAnchorRow: number, chartAnchorCol: number) {
  const spec = t.chart!;
  const n = t.rows.length;
  const col = (c: number) => ws.getRangeByIndexes(top + 1, left + c, n, 1);
  const chart = ws.charts.add(CHART_TYPE[spec.type], col(spec.yCols[0]), 'Columns' as Excel.ChartSeriesBy);
  chart.title.text = spec.title;
  chart.title.format.font.color = bond.navy;
  chart.legend.visible = spec.yCols.length > 1;
  spec.yCols.forEach((yc, k) => {
    const s = k === 0 ? chart.series.getItemAt(0) : chart.series.add(t.headers[yc]);
    if (k > 0) s.setValues(col(yc));
    s.name = t.headers[yc];
    s.setXAxisValues(col(spec.xCol));
    const color = chartPalette[k % chartPalette.length];
    if (spec.type === 'bar') s.format.fill.setSolidColor(color);
    else if (spec.type === 'line') s.format.line.color = color;
    else { s.markerBackgroundColor = color; s.markerForegroundColor = color; s.markerSize = 3; s.markerStyle = 'Circle' as Excel.ChartMarkerStyle; }
  });
  const ax = chart.axes;
  ax.categoryAxis.title.text = spec.xTitle;
  ax.valueAxis.title.text = spec.yTitle;
  chart.setPosition(`${toA1(chartAnchorRow + 1, chartAnchorCol + 1)}`, `${toA1(chartAnchorRow + 20, chartAnchorCol + 8)}`);
}

/** Write one or more tables (stacked vertically) with charts to the right. */
export async function writeTablesToSheet(sheetName: string, tables: ReportTable[]): Promise<void> {
  await Excel.run(async (ctx) => {
    const ws = await recreateSheet(ctx, sheetName);
    let row = 0;
    let chartRow = 0;
    const maxCols = Math.max(...tables.map((t) => t.headers.length));
    for (const t of tables) {
      ws.getRangeByIndexes(row, 0, 1, 1).values = [[t.title]];
      ws.getRangeByIndexes(row, 0, 1, 1).format.font.set({ bold: true, size: 13, color: bond.navy });
      (t.notes ?? []).forEach((n, i) => { ws.getRangeByIndexes(row + 1 + i, 0, 1, 1).values = [[n]]; });
      const top = row + 1 + (t.notes?.length ?? 0) + 1;
      const head = ws.getRangeByIndexes(top, 0, 1, t.headers.length);
      head.values = [t.headers];
      head.format.fill.color = bond.navy;
      head.format.font.set({ bold: true, color: bond.white });
      if (t.rows.length) {
        const body = ws.getRangeByIndexes(top + 1, 0, t.rows.length, t.headers.length);
        body.values = t.rows;
        t.headers.forEach((_, c) => {
          if (typeof t.rows[0][c] === 'number') ws.getRangeByIndexes(top + 1, c, t.rows.length, 1).numberFormat = [['#,##0.0000']];
        });
      }
      ws.getRangeByIndexes(top, 0, Math.max(1, t.rows.length + 1), t.headers.length).format.autofitColumns();
      if (t.chart && t.rows.length) { addChart(ws, t, top, 0, chartRow, maxCols + 1); chartRow += 22; }
      row = top + t.rows.length + 3;
    }
    ws.activate();
    await ctx.sync();
  });
}

export async function exportReportToSheet(kind: ReportKind, ctx: ReportContext): Promise<string> {
  const name = reportSheetName(kind);
  await writeTablesToSheet(name, buildReport(kind, ctx));
  return name;
}

/** Explicit raw export: all iterations for one scenario (chunked writes). */
export async function exportRawDataToSheet(ctx: ReportContext): Promise<string> {
  const { headers, rows } = rawDataTable(ctx.results, ctx.scenario);
  const name = `_PSA_RawData_Sim${ctx.scenario + 1}`;
  await Excel.run(async (xl) => {
    const ws = await recreateSheet(xl, name);
    const head = ws.getRangeByIndexes(0, 0, 1, headers.length);
    head.values = [headers];
    head.format.fill.color = bond.navy;
    head.format.font.set({ bold: true, color: bond.white });
    const CHUNK = 2000;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const part = rows.slice(i, i + CHUNK).map((r) => r.map((v) => (Number.isFinite(v) ? v : '')));
      ws.getRangeByIndexes(1 + i, 0, part.length, headers.length).values = part;
      await xl.sync();
    }
    ws.freezePanes.freezeRows(1);
    ws.activate();
    await xl.sync();
  });
  return name;
}
