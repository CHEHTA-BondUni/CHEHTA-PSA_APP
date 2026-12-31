/**
 * Phase 5 · Priority 1 + 4 — Briggs book parity, R cross-validation parity, performance profile
 * and static release checks. Tables are printed to stdout and written to
 * tests/pressure/output/*.md (gitignored scratch) so they can be quoted in the QA report.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSimulation } from '../../src/engine/runner';
import { BRIGGS_EXAMPLES } from '../../src/examples/briggs-2007';
import { deterministicParity } from '../../src/examples/briggs-2007/parity';
import { generateValidationBundle } from '../../src/exports/rValidationExporter';
import { groupsToParams } from '../../src/office/dialogBridge';
import { fromScenario } from '../../src/heor/psaData';
import { evpi, populationEvpi } from '../../src/heor/evpi';
import { thrExample } from '../../src/examples/briggs-2007/thr';
import { voiTreeExample } from '../../src/examples/briggs-2007/voiTree';
import { hivExample } from '../../src/examples/briggs-2007/hiv';

const OUT = join(__dirname, 'output');
mkdirSync(OUT, { recursive: true });
const hasR = (() => { try { execFileSync('Rscript', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(2) : Math.abs(v) < 1e-3 && v !== 0 ? v.toExponential(3) : v.toFixed(6));
const md = (head: string[], rows: (string | number)[][]) =>
  [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map((c) => (typeof c === 'number' ? fmt(c) : c)).join(' | ')} |`)].join('\n');
const report = (file: string, title: string, table: string) => { console.log(`\n## ${title}\n${table}`); writeFileSync(join(OUT, file), `## ${title}\n\n${table}\n`); };

describe('Briggs book parity (deterministic, point estimates)', () => {
  it('THR (Ex 4.8) and HIV (Ex 2.5) reproduce the workbook solutions to ≤ 1e-9 relative', () => {
    const rows = [thrExample(), hivExample()].flatMap(deterministicParity);
    report('book-parity.md', 'Book workbook vs CHEHTA-PSA_APP', md(['Model', 'Metric', 'Book workbook', 'CHEHTA-PSA_APP', 'Diff', 'Rel. diff'], rows.map((r) => [r.model.split(' (')[0], r.metric, r.book, r.app, r.diff, r.relDiff])));
    for (const r of rows) expect(Math.abs(r.relDiff), `${r.model} ${r.metric}`).toBeLessThan(1e-9);
  });

  it('THR probabilistic means agree with the book’s stored 1,000-draw PSA within Monte-Carlo error', async () => {
    const ex = thrExample();
    const res = await runSimulation(ex.model, { iterations: 10000, samplingMethod: 'LHS', seed: 2006 });
    const s = res.scenarios[0].summaries;
    const rows: (string | number)[][] = [];
    for (const [strat, b] of Object.entries(ex.book!.probabilistic!.means)) {
      for (const [metric, book, key, sd] of [['Cost', b.cost, `Cost - ${strat}`, 45], ['QALYs', b.effect, `QALY - ${strat}`, 0.54]] as const) {
        const app = s[key].mean, se = Math.hypot(sd / Math.sqrt(1000), sd / Math.sqrt(10000));
        rows.push([strat, metric, book, app, app - book, (app - book) / se]);
        expect(Math.abs(app - book), `${strat} ${metric}`).toBeLessThan(3.5 * se);
      }
    }
    report('book-psa.md', 'THR probabilistic means: Book (1,000 draws) vs CHEHTA-PSA_APP (10,000 LHS)', md(['Strategy', 'Metric', 'Book', 'App', 'Diff', 'Diff / MC SE'], rows));
  }, 120000);

  it('Population EVPI (Ex 6.6a) — effective population and curve shape match the book', async () => {
    const ex = voiTreeExample();
    const res = await runSimulation(ex.model, { iterations: 10000, samplingMethod: 'LHS', seed: 66 });
    const d = fromScenario(res, 0);
    const rows = ex.book!.popEvpi!.map(({ wtp, value }) => { const app = populationEvpi(evpi(d, wtp), ex.population!); return [wtp, value, app, app - value, (app - value) / value]; });
    report('book-pop-evpi.md', 'Population EVPI: Book (1,000 MC draws) vs CHEHTA-PSA_APP (10,000 LHS)', md(['WTP £/QALY', 'Book', 'App', 'Diff', 'Rel. diff'], rows));
    expect(populationEvpi(1, ex.population!)).toBeCloseTo(312067.690979983, 6);
    const peak = (k: number) => rows.reduce((m, r) => ((r[k] as number) > (m[k] as number) ? r : m))[0];
    expect(Math.abs((peak(2) as number) - (peak(1) as number))).toBeLessThanOrEqual(500); // both peak at ~£2,000–2,500
    // Book: 1,000 MC draws. Above ~£5,000/QALY its EVPI is driven by ~1 draw with ΔQALY < ΔC/λ (P ≈ 0.001 in both the
    // book's stored draws and ours), so only the well-sampled range is asserted; the tail is reported, not tested.
    for (const r of rows) if ((r[0] as number) <= 5000) expect(Math.abs(r[4] as number), `WTP ${r[0]}`).toBeLessThan(0.2);
  }, 120000);
});

describe.skipIf(!hasR)('R cross-validation parity (validate_chehta_psa.R, 5,000 iterations)', () => {
  const all: (string | number)[][] = [];
  it.each(BRIGGS_EXAMPLES.map((f) => [f().id, f] as const))('%s', async (_id, f) => {
    const ex = f();
    const results = await runSimulation(ex.model, { iterations: 5000, samplingMethod: 'LHS', seed: 5000 });
    const b = generateValidationBundle({
      results, scenario: 0, wtp: ex.wtp, wtpMin: 0, wtpMax: ex.wtpMax, wtpSteps: 20, currency: ex.currency,
      population: ex.population ?? { mode: 'constant', value: 1, horizon: 1, discountRate: 0 },
      modelName: ex.title, correlations: ex.correlations, evppiGroups: groupsToParams(results, ex.evppiGroups),
    });
    const dir = mkdtempSync(join(tmpdir(), `chehta-r-${ex.id}-`));
    writeFileSync(join(dir, b.csvName), b.csv);
    writeFileSync(join(dir, b.rName), b.r);
    const out = spawnSync('Rscript', [b.rName], { cwd: dir, encoding: 'utf8', timeout: 600000 });
    expect(out.status, out.stderr.slice(-2000)).toBe(0);
    expect(out.stdout).toContain('ALL CORE CHECKS PASSED');
    expect(out.stdout).toMatch(/EVPPI agreement:\s+OK/);
    const lines = readFileSync(join(dir, 'chehta_validation_parity.csv'), 'utf8').trim().split('\n').slice(1);
    for (const l of lines) {
      const m = /^"(.*)",([^,]+),([^,]+),([^,]+)$/.exec(l)!;
      const [metric, app, r, diff] = [m[1], Number(m[2]), Number(m[3]), Number(m[4])];
      const evppiRow = metric.startsWith('EVPPI');
      // EVPPI: app = ridge-regularised B-spline regression, R = mgcv GAM; agreement judged by the R script (≤ 3 SE or 10% of EVPI).
      all.push([ex.id, metric, app, r, diff, evppiRow ? 'OK (≤3 SE / 10% EVPI)' : diff <= 1e-6 * Math.max(1, Math.abs(app)) ? 'PASS' : 'FAIL']);
    }
    expect(all.filter((r) => r[0] === ex.id && r[5] === 'FAIL')).toEqual([]);
    if (ex.id === BRIGGS_EXAMPLES.map((g) => g().id).at(-1)) report('r-parity.md', 'R cross-validation parity (5,000 LHS iterations)', md(['Model', 'Metric', 'App', 'R', 'Diff', 'Status'], all));
  }, 900000);
});

describe('performance profile (fast path, THR = largest example)', () => {
  it('5,000 and 10,000 LHS iterations; no unbounded heap growth over 5 consecutive runs', async () => {
    const ex = thrExample();
    const rows: (string | number)[][] = [];
    for (const n of [5000, 10000]) {
      const t = performance.now();
      const r = await runSimulation(ex.model, { iterations: n, samplingMethod: 'LHS', seed: n });
      const ms = performance.now() - t;
      rows.push([`THR ${n.toLocaleString('en')} LHS`, ms, (ms / n) * 1000, r.path]);
      expect(r.invalidIterations).toBe(0);
    }
    const hiv = hivExample();
    for (const n of [5000, 10000]) {
      const t = performance.now();
      await runSimulation(hiv.model, { iterations: n, samplingMethod: 'LHS', seed: n });
      const ms = performance.now() - t;
      rows.push([`HIV ${n.toLocaleString('en')} LHS × 2 Simtable`, ms, (ms / n) * 1000, 'fast']);
    }
    const gc = (globalThis as { gc?: () => void }).gc;
    const heap: number[] = [];
    for (let k = 0; k < 5; k++) {
      await runSimulation(ex.model, { iterations: 5000, samplingMethod: 'LHS', seed: 100 + k });
      gc?.();
      heap.push(process.memoryUsage().heapUsed / 2 ** 20);
    }
    const growth = heap[4] - heap[1];
    report('perf.md', 'Performance (fast path, Node ' + process.version + ')', md(['Run', 'Wall-clock ms', 'µs / iteration', 'Path'], rows) +
      `\n\nHeap after each of 5 consecutive 5,000-iteration THR runs (MB): ${heap.map((h) => h.toFixed(1)).join(', ')} — growth run 2→5: ${growth.toFixed(1)} MB${gc ? ' (with explicit GC)' : ' (no --expose-gc; includes uncollected garbage)'}`);
    expect(growth).toBeLessThan(gc ? 20 : 150);
  }, 600000);
});

describe('static release checks', () => {
  const root = join(__dirname, '..', '..');
  it('manifest.xml is well-formed XML with the expected Office add-in root', () => {
    const xml = readFileSync(join(root, 'manifest.xml'), 'utf8');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.documentElement.localName).toBe('OfficeApp');
  });
  it('no @RISK trade-dress strings in src/, manifest.xml or functions.json', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
    walk(join(root, 'src'));
    files.push(join(root, 'manifest.xml'));
    for (const f of [join(root, 'dist', 'functions.json')]) if (existsSync(f)) files.push(f);
    const hits = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l, i) => [f, i + 1, l] as const)).filter(([, , l]) => /@RISK|RiskNormal|RiskOutput|\bRISK[A-Z]\w*\(/.test(l));
    expect(hits.map(([f, i]) => `${f}:${i}`)).toEqual([]);
  });
});
