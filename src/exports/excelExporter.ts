/**
 * Native Excel report export: formatted tables + editable charts on `_PSA_Report_*` sheets.
 * Charts mirror the Results Dashboard look: white chart and plot area, dark-grey outer border,
 * black sans-serif text, light-grey gridlines, legend inside the plot, and the user's Plot Options
 * palette / marker shape / marker size (marker opacity is not exposed by the Excel JS API).
 * All formatting calls used here are available from ExcelApi 1.8, below the 1.14 baseline.
 */
import { ui } from '../theme/theme';
import { loadPlotOptions, paletteOf, type MarkerShape, type PlotOptions } from '../theme/plotOptions';
import { buildReport, rawDataTable, type ChartSpec, type ReportContext, type ReportKind, type ReportTable } from './reportTables';
import { toA1 } from '../evaluator/refs';

export const reportSheetName = (kind: ReportKind) => `_PSA_Report_${kind.toUpperCase()}`.slice(0, 31);

const FONT = 'Segoe UI';

async function recreateSheet(ctx: Excel.RequestContext, name: string): Promise<Excel.Worksheet> {
  const existing = ctx.workbook.worksheets.getItemOrNullObject(name);
  await ctx.sync();
  if (!existing.isNullObject) existing.delete();
  const ws = ctx.workbook.worksheets.add(name);
  await ctx.sync();
  return ws;
}

// String values (not the Excel enums) so this module can load outside Excel (dialog / tests).
const CHART_TYPE: Record<ChartSpec['type'], Excel.ChartType> = {
  line: 'XYScatterLinesNoMarkers' as Excel.ChartType,
  bar: 'BarClustered' as Excel.ChartType,
  scatter: 'XYScatter' as Excel.ChartType,
};

/** Plot Options marker → Excel marker style. "○" is a circle with a white fill. */
export const EXCEL_MARKER: Record<MarkerShape, string> = { plus: 'Plus', cross: 'X', dot: 'Circle', circle: 'Circle' };

/** Monochrome dash patterns → Excel line styles (series index order). */
const EXCEL_DASH = ['Continuous', 'Dash', 'RoundDot', 'DashDot', 'LongDash', 'RoundDot', 'DashDotDot'];

/** Pure description of how each series should be formatted (unit-testable without Excel). */
export function seriesStyle(spec: ChartSpec, k: number, plot: PlotOptions) {
  const pal = paletteOf(plot);
  const color = spec.type === 'scatter' ? pal.marker : spec.type === 'bar' ? (k === 0 ? pal.bar : pal.bar2) : pal.series[k % pal.series.length];
  return {
    color,
    lineStyle: pal.dashes[k % pal.dashes.length] ? EXCEL_DASH[k % EXCEL_DASH.length] : 'Continuous',
    markerStyle: EXCEL_MARKER[plot.marker],
    markerFill: plot.marker === 'circle' ? ui.bg : color,
    markerSize: Math.max(2, Math.min(72, Math.round(plot.markerSize))),
  };
}

function styleAxis(axis: Excel.ChartAxis, title: string, gridlines: boolean) {
  axis.title.text = title;
  axis.title.format.font.set({ color: ui.text, name: FONT, size: 10, bold: true });
  axis.format.font.set({ color: ui.text, name: FONT, size: 9 });
  axis.format.line.color = ui.border;
  axis.majorGridlines.visible = gridlines;
  if (gridlines) axis.majorGridlines.format.line.color = ui.grid;
}

function addChart(ws: Excel.Worksheet, t: ReportTable, top: number, left: number, chartAnchorRow: number, chartAnchorCol: number, plot: PlotOptions) {
  const spec = t.chart!;
  const n = t.rows.length;
  const col = (c: number) => ws.getRangeByIndexes(top + 1, left + c, n, 1);
  const chart = ws.charts.add(CHART_TYPE[spec.type], col(spec.yCols[0]), 'Columns' as Excel.ChartSeriesBy);

  // Canvas: white chart + plot area, dark-grey outer border, black sans-serif text.
  chart.format.fill.setSolidColor(ui.bg);
  chart.format.border.color = ui.border;
  chart.format.border.lineStyle = 'Continuous' as Excel.ChartLineStyle;
  chart.format.border.weight = 1;
  chart.format.font.set({ color: ui.text, name: FONT });
  chart.plotArea.format.fill.setSolidColor(ui.bg);
  chart.title.text = spec.title;
  chart.title.format.font.set({ color: ui.text, name: FONT, size: 12, bold: true });

  // Legend inside the plot area (top-right corner, white box with thin dark-grey border).
  chart.legend.visible = spec.yCols.length > 1;
  if (spec.yCols.length > 1) {
    chart.legend.position = 'Corner' as Excel.ChartLegendPosition;
    chart.legend.overlay = true;
    chart.legend.format.fill.setSolidColor(ui.bg);
    chart.legend.format.border.color = ui.border;
    chart.legend.format.font.set({ color: ui.text, name: FONT, size: 9 });
  }

  spec.yCols.forEach((yc, k) => {
    const s = k === 0 ? chart.series.getItemAt(0) : chart.series.add(t.headers[yc]);
    if (k > 0) s.setValues(col(yc));
    s.name = t.headers[yc];
    s.setXAxisValues(col(spec.xCol));
    const st = seriesStyle(spec, k, plot);
    if (spec.type === 'bar') {
      s.format.fill.setSolidColor(st.color);
      s.format.line.color = ui.border;
    } else if (spec.type === 'line') {
      s.format.line.color = st.color;
      s.format.line.weight = 2;
      s.format.line.lineStyle = st.lineStyle as Excel.ChartLineStyle;
    } else {
      s.markerStyle = st.markerStyle as Excel.ChartMarkerStyle;
      s.markerForegroundColor = st.color;
      s.markerBackgroundColor = st.markerFill;
      s.markerSize = st.markerSize;
    }
  });
  styleAxis(chart.axes.categoryAxis, spec.xTitle, plot.gridlines && spec.type !== 'bar');
  styleAxis(chart.axes.valueAxis, spec.yTitle, plot.gridlines);
  chart.setPosition(`${toA1(chartAnchorRow + 1, chartAnchorCol + 1)}`, `${toA1(chartAnchorRow + 20, chartAnchorCol + 8)}`);
}

/** Shaded header row: #F3F4F6 fill, bold black text, dark-grey bottom border. */
function styleHeader(head: Excel.Range) {
  head.format.fill.color = ui.header;
  head.format.font.set({ bold: true, color: ui.text, name: FONT });
  const b = head.format.borders.getItem('EdgeBottom' as Excel.BorderIndex);
  b.style = 'Continuous' as Excel.BorderLineStyle;
  b.color = ui.border;
}

/** Write one or more tables (stacked vertically) with charts to the right. */
export async function writeTablesToSheet(sheetName: string, tables: ReportTable[], plot: PlotOptions = loadPlotOptions()): Promise<void> {
  await Excel.run(async (ctx) => {
    const ws = await recreateSheet(ctx, sheetName);
    let row = 0;
    let chartRow = 0;
    const maxCols = Math.max(...tables.map((t) => t.headers.length));
    for (const t of tables) {
      ws.getRangeByIndexes(row, 0, 1, 1).values = [[t.title]];
      ws.getRangeByIndexes(row, 0, 1, 1).format.font.set({ bold: true, size: 13, color: ui.text, name: FONT });
      (t.notes ?? []).forEach((n, i) => { ws.getRangeByIndexes(row + 1 + i, 0, 1, 1).values = [[n]]; });
      const top = row + 1 + (t.notes?.length ?? 0) + 1;
      const head = ws.getRangeByIndexes(top, 0, 1, t.headers.length);
      head.values = [t.headers];
      styleHeader(head);
      if (t.rows.length) {
        const body = ws.getRangeByIndexes(top + 1, 0, t.rows.length, t.headers.length);
        body.values = t.rows;
        body.format.font.color = ui.text;
        t.headers.forEach((_, c) => {
          if (typeof t.rows[0][c] === 'number') ws.getRangeByIndexes(top + 1, c, t.rows.length, 1).numberFormat = [['#,##0.0000']];
        });
      }
      ws.getRangeByIndexes(top, 0, Math.max(1, t.rows.length + 1), t.headers.length).format.autofitColumns();
      if (t.chart && t.rows.length) { addChart(ws, t, top, 0, chartRow, maxCols + 1, plot); chartRow += 22; }
      row = top + t.rows.length + 3;
    }
    ws.activate();
    await ctx.sync();
  });
}

export async function exportReportToSheet(kind: ReportKind, ctx: ReportContext, plot?: PlotOptions): Promise<string> {
  const name = reportSheetName(kind);
  await writeTablesToSheet(name, buildReport(kind, ctx), plot ?? loadPlotOptions());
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
    styleHeader(head);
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
