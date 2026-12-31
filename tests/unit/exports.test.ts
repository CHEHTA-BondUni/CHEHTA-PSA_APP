import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSimulation } from '../../src/engine/runner';
import { voiTreeExample } from '../../src/examples/briggs-2007/voiTree';
import { CSV_FILENAME, R_FILENAME, buildRScript, buildValidationCsv, computeAppValues, generateValidationBundle, type ValidationContext } from '../../src/exports/rValidationExporter';
import { buildReport, rawDataTable, type ReportKind } from '../../src/exports/reportTables';
import { reportSheetName } from '../../src/exports/excelExporter';
import { safeNames, toCsv } from '../../src/exports/csv';
import { groupsToParams } from '../../src/office/dialogBridge';

const hasR = (() => { try { execFileSync('Rscript', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

async function context(iterations = 1500): Promise<ValidationContext> {
  const ex = voiTreeExample();
  const results = await runSimulation(ex.model, { iterations, samplingMethod: 'LHS', seed: 4242 });
  return {
    results, scenario: 0, wtp: 25000, wtpMin: 0, wtpMax: 60000, wtpSteps: 24, currency: '£',
    population: { mode: 'range', stream: [1000, 1200, 1400], discountRate: 0.035 },
    modelName: ex.title, correlations: [], evppiGroups: groupsToParams(results, ex.evppiGroups),
  };
}

/** Balanced (), [], {} outside strings/comments. */
function balanced(src: string): boolean {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  let str: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (str) { if (ch === '\\') i++; else if (ch === str) str = null; continue; }
    if (ch === '"' || ch === "'") { str = ch; continue; }
    if (ch === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if ('([{'.includes(ch)) stack.push(ch);
    else if (pairs[ch]) { if (stack.pop() !== pairs[ch]) return false; }
  }
  return stack.length === 0 && str === null;
}

describe('CSV helpers', () => {
  it('quotes and sanitises', () => {
    expect(toCsv(['a', 'b,c'], [[1, 'x"y'], [NaN, null]])).toBe('a,"b,c"\n1,"x""y"\nNA,NA\n');
    expect(safeNames(['Cost - New', 'Cost - New', '1st'], 'in_')).toEqual(['in_Cost_New', 'in_Cost_New_2', 'in_1st']);
  });
});

describe('validation CSV', () => {
  it('header and row counts match the simulation matrix', async () => {
    const ctx = await context();
    const v = buildValidationCsv(ctx);
    const lines = v.csv.trim().split('\n');
    expect(lines).toHaveLength(ctx.results.iterations + 1);
    expect(v.headers).toHaveLength(1 + ctx.results.inputs.length + 3 * 2);
    expect(lines[0].split(',')).toEqual(v.headers);
    expect(lines.slice(1).every((l) => l.split(',').length === v.headers.length)).toBe(true);
    const first = lines[1].split(',').map(Number);
    const X = ctx.results.scenarios[0].X[0];
    expect(first.slice(1, 1 + X.length)).toEqual(X); // exact round-trip of draws
    const [cA, cB] = [first[1 + X.length], first[2 + X.length]];
    const [qA] = [first[3 + X.length]];
    expect(first[5 + X.length]).toBeCloseTo(qA * 25000 - cA, 9);
    expect(cB).toBeGreaterThan(0);
  });
});

describe('validate_chehta_psa.R generator', () => {
  it('emits clean R containing the exact seed, WTP and CSV filename', async () => {
    const ctx = await context();
    const v = buildValidationCsv(ctx);
    const r = buildRScript(ctx, v, computeAppValues(ctx));
    expect(r).toContain('seed <- 4242');
    expect(r).toContain('set.seed(seed)');
    expect(r).toContain('wtp <- 25000');
    expect(r).toContain(`csv_file <- "${CSV_FILENAME}"`);
    expect(r).toContain('stream = c(1000, 1200, 1400)');
    expect(r).toContain('"rrNP1" = c("in_Weibull_coefficients_5")');
    for (const pkg of ['MASS', 'mgcv', 'dplyr', 'tidyr', 'ggplot2']) expect(r).toContain(`library(${pkg})`);
    expect(r).toContain('#003663');
    expect(r).toContain('#F1B821');
    expect(r).not.toMatch(/undefined|NaN|\[object Object\]/);
    expect(balanced(r)).toBe(true);
  });

  it.skipIf(!hasR)('parses in R', async () => {
    const ctx = await context(200);
    const b = generateValidationBundle(ctx);
    const dir = mkdtempSync(join(tmpdir(), 'chehta-r-'));
    writeFileSync(join(dir, R_FILENAME), b.r);
    const out = spawnSync('Rscript', ['-e', `invisible(parse(file="${join(dir, R_FILENAME)}")); cat("PARSE_OK")`], { encoding: 'utf8' });
    expect(out.stdout).toContain('PARSE_OK');
  }, 60000);

  it.skipIf(!hasR)('runs end-to-end in R and agrees with the app', async () => {
    const ctx = await context(1500);
    const b = generateValidationBundle(ctx);
    const dir = mkdtempSync(join(tmpdir(), 'chehta-r-'));
    writeFileSync(join(dir, b.csvName), b.csv);
    writeFileSync(join(dir, b.rName), b.r);
    const out = spawnSync('Rscript', [b.rName], { cwd: dir, encoding: 'utf8', timeout: 240000 });
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout).toContain('ALL CORE CHECKS PASSED');
    expect(out.stdout).toContain('Distribution parity: OK');
    expect(out.stdout).toMatch(/EVPPI agreement:\s+OK/);
    expect(existsSync(join(dir, 'chehta_validation_ceac.png'))).toBe(true);
  }, 300000);
});

describe('report tables', () => {
  it('builds every report kind with the right chart types', async () => {
    const ctx = await context(800);
    const types: Record<ReportKind, string[]> = { ceac: ['line'], evpi: ['line', 'bar'], ceplane: ['scatter'], tornado: ['bar'], distributions: ['bar'] };
    for (const kind of Object.keys(types) as ReportKind[]) {
      const tables = buildReport(kind, ctx);
      expect(tables.length).toBeGreaterThan(0);
      expect(tables.flatMap((t) => (t.chart ? [t.chart.type] : []))).toEqual(types[kind]);
      for (const t of tables) for (const row of t.rows) expect(row).toHaveLength(t.headers.length);
      expect(reportSheetName(kind).length).toBeLessThanOrEqual(31);
    }
    const ce = buildReport('ceplane', ctx);
    expect(ce[1].rows).toHaveLength(800);
    const ceacT = buildReport('ceac', ctx)[0];
    expect(ceacT.rows).toHaveLength(25);
    for (const r of ceacT.rows) expect((r[1] as number) + (r[2] as number)).toBeCloseTo(1, 12);
    const raw = rawDataTable(ctx.results, 0);
    expect(raw.rows).toHaveLength(800);
    expect(raw.headers).toHaveLength(1 + ctx.results.inputs.length + ctx.results.outputs.length);
  }, 60000);
});
