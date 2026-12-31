/** Pure builders for exported report tables and chart specifications (shared by Excel export and tests). */
import type { SimulationResults } from '../engine/runner';
import { summaryStats } from '../engine/stats';
import {
  cePlane, ceac, effectivePopulation, evppi, fromScenario, inmb, probabilisticTornado, wtpGrid,
  type DeterministicTornado, type PopulationSpec, type PsaData,
} from '../heor';
import { safeNames } from './csv';

export type ReportKind = 'distributions' | 'tornado' | 'ceplane' | 'ceac' | 'evpi';
export type Cell = number | string;

export interface ChartSpec {
  type: 'line' | 'bar' | 'scatter';
  title: string;
  /** Column index of x values (line/scatter) or category labels (bar). */
  xCol: number;
  yCols: number[];
  xTitle: string;
  yTitle: string;
}

export interface ReportTable {
  title: string;
  headers: string[];
  rows: Cell[][];
  notes?: string[];
  chart?: ChartSpec;
}

export interface ReportContext {
  results: SimulationResults;
  scenario: number; // 0-based
  wtp: number;
  wtpMin: number;
  wtpMax: number;
  wtpSteps: number;
  currency: string;
  population: PopulationSpec;
  comparator?: number;
  intervention?: number;
  /** EVPPI groups as input column indices. */
  evppiGroups?: { name: string; params: number[] }[];
  oneWay?: DeterministicTornado;
}

const pairOf = (ctx: ReportContext, d: PsaData) => ({ a: ctx.comparator ?? 0, b: ctx.intervention ?? Math.min(1, d.strategies.length - 1) });

export function buildReport(kind: ReportKind, ctx: ReportContext): ReportTable[] {
  const d = fromScenario(ctx.results, ctx.scenario);
  const label = ctx.results.scenarios[ctx.scenario].label;
  const meta = `${label} · ${ctx.results.iterations.toLocaleString()} iterations · ${ctx.results.samplingMethod} · seed ${ctx.results.seed}`;
  const { a, b } = pairOf(ctx, d);
  const cur = ctx.currency;
  switch (kind) {
    case 'ceac': {
      const pts = ceac(d, wtpGrid(ctx.wtpMin, ctx.wtpMax, ctx.wtpSteps));
      const headers = [`WTP (${cur}/QALY)`, ...d.strategies.map((s) => `P(CE) ${s}`), 'CEAF', 'Optimal strategy'];
      return [{
        title: 'Cost-effectiveness acceptability curve and frontier', notes: [meta], headers,
        rows: pts.map((p) => [p.wtp, ...p.probs, p.ceaf, d.strategies[p.optimal]]),
        chart: { type: 'line', title: 'CEAC / CEAF', xCol: 0, yCols: [...d.strategies.map((_, k) => k + 1), d.strategies.length + 1], xTitle: `WTP (${cur}/QALY)`, yTitle: 'Probability cost-effective' },
      }];
    }
    case 'evpi': {
      const pop = effectivePopulation(ctx.population);
      const pts = ceac(d, wtpGrid(ctx.wtpMin, ctx.wtpMax, ctx.wtpSteps));
      const tables: ReportTable[] = [{
        title: 'Expected value of perfect information', notes: [meta, `Effective (discounted) population: ${pop.toFixed(1)}`],
        headers: [`WTP (${cur}/QALY)`, `Per-patient EVPI (${cur})`, `Population EVPI (${cur})`],
        rows: pts.map((p) => [p.wtp, p.evpi, p.evpi * pop]),
        chart: { type: 'line', title: 'EVPI', xCol: 0, yCols: [1], xTitle: `WTP (${cur}/QALY)`, yTitle: `Per-patient EVPI (${cur})` },
      }];
      if (ctx.evppiGroups?.length) {
        const rows = ctx.evppiGroups.map((g) => {
          const r = evppi(d, ctx.wtp, g.params, { seed: ctx.results.seed });
          return [g.name, r.evppi, r.se, r.evppi * pop, r.basisSize];
        });
        tables.push({
          title: `EVPPI at ${cur}${ctx.wtp.toLocaleString()}/QALY`, notes: [meta, 'Regression (penalised cubic B-spline / ridge, CV penalty); bootstrap SE.'],
          headers: ['Parameter group', `Per-patient EVPPI (${cur})`, 'Bootstrap SE', `Population EVPPI (${cur})`, 'Basis size'],
          rows,
          chart: { type: 'bar', title: 'EVPPI by parameter group', xCol: 0, yCols: [1], xTitle: 'Parameter group', yTitle: `EVPPI (${cur})` },
        });
      }
      return tables;
    }
    case 'ceplane': {
      const ce = cePlane(d, ctx.wtp, a, b);
      const n = ce.points.length;
      return [
        {
          title: `CE plane: ${d.strategies[b]} vs ${d.strategies[a]}`, notes: [meta],
          headers: ['Statistic', 'Value'],
          rows: [
            ['Mean ΔQALY', ce.meanDq], [`Mean ΔCost (${cur})`, ce.meanDc], [`ICER (${cur}/QALY)`, ce.icer ?? 'n/a (no QALY difference)'],
            ['NE (more costly, more effective) %', ce.quadrantPct.NE], ['SE (dominant) %', ce.quadrantPct.SE],
            ['NW (dominated) %', ce.quadrantPct.NW], ['SW (cheaper, less effective) %', ce.quadrantPct.SW],
            ['Iterations', n], ['95% ellipse semi-axis a', ce.ellipse.a], ['95% ellipse semi-axis b', ce.ellipse.b], ['Ellipse angle (rad)', ce.ellipse.angle],
          ],
        },
        {
          title: 'Incremental scatter', headers: ['ΔQALY', `ΔCost (${cur})`],
          rows: ce.points.map((p) => [p.dQ, p.dC]),
          chart: { type: 'scatter', title: `CE plane (${d.strategies[b]} vs ${d.strategies[a]})`, xCol: 0, yCols: [1], xTitle: 'Incremental QALYs', yTitle: `Incremental cost (${cur})` },
        },
      ];
    }
    case 'tornado': {
      const y = inmb(d, ctx.wtp, a, b);
      const pt = probabilisticTornado(d.inputs, d.inputNames, y);
      const tables: ReportTable[] = [{
        title: `Probabilistic tornado: INMB at ${cur}${ctx.wtp.toLocaleString()} (${d.strategies[b]} vs ${d.strategies[a]})`, notes: [meta],
        headers: ['Input', 'Spearman ρ', 'Standardised β', `Mean INMB, low decile (${cur})`, `Mean INMB, high decile (${cur})`, `Swing (${cur})`],
        rows: pt.map((r) => [r.name, r.spearman, r.beta, r.low, r.high, r.swing]),
        chart: { type: 'bar', title: 'Spearman rank correlation with INMB', xCol: 0, yCols: [1], xTitle: 'Input', yTitle: 'Spearman ρ' },
      }];
      if (ctx.oneWay) tables.push({
        title: 'Deterministic one-way tornado (95% interval)', notes: [`Base value: ${ctx.oneWay.baseValue}`],
        headers: ['Input', 'Base', 'Low', 'High', `Output at low (${cur})`, `Output at high (${cur})`, `Swing (${cur})`],
        rows: ctx.oneWay.rows.map((r) => [r.name, r.base, r.low, r.high, r.outLow, r.outHigh, r.swing]),
        chart: { type: 'bar', title: 'One-way sensitivity', xCol: 0, yCols: [4, 5], xTitle: 'Input', yTitle: `INMB (${cur})` },
      });
      return tables;
    }
    case 'distributions': {
      const sc = ctx.results.scenarios[ctx.scenario];
      const stats = (name: string, xs: number[]) => {
        const s = summaryStats(xs);
        return [name, s.mean, s.sd, s.min, s.percentiles['p2.5'], s.median, s.percentiles['p97.5'], s.max, s.skewness, s.kurtosis];
      };
      const headers = ['Variable', 'Mean', 'SD', 'Min', 'P2.5', 'Median', 'P97.5', 'Max', 'Skewness', 'Excess kurtosis'];
      return [
        {
          title: 'Output distributions', notes: [meta], headers,
          rows: ctx.results.outputs.map((o, k) => stats(o.name, sc.Y.map((r) => r[k]).filter(Number.isFinite))),
          chart: { type: 'bar', title: 'Output means', xCol: 0, yCols: [1], xTitle: 'Output', yTitle: 'Mean' },
        },
        { title: 'Input distributions', headers, rows: ctx.results.inputs.map((x, j) => stats(x.label, sc.X.map((r) => r[j]))) },
      ];
    }
  }
}

/** Raw iteration matrix (inputs, outputs) for one scenario. */
export function rawDataTable(results: SimulationResults, scenario = 0): { headers: string[]; rows: number[][] } {
  const sc = results.scenarios[scenario];
  const headers = ['iteration', ...safeNames(results.inputs.map((i) => i.label), 'in_'), ...safeNames(results.outputs.map((o) => o.name), 'out_')];
  return { headers, rows: sc.X.map((x, i) => [i + 1, ...x, ...sc.Y[i]]) };
}
