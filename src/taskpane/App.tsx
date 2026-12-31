import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Badge, Button, Card, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Dropdown, Field,
  Input, MessageBar, MessageBarBody, Option, Spinner, Switch, Tab, TabList, Text, makeStyles, tokens,
} from '@fluentui/react-components';
import { Play24Filled, CheckmarkCircle24Regular, DataArea24Regular, ArrowDownload20Regular, TableSimple20Regular } from '@fluentui/react-icons';
import { bond } from '../theme/bondTheme';
import { DEFAULT_CONFIG, loadConfigFromWorkbook, saveConfigToWorkbook, type PSAConfig } from '../config/psaConfigService';
import { detectExcelApiLevel, isInExcel } from '../office/host';
import { createExcelAdapter, loadWorkbookModel, readRangeNumbers, selectCell, writeModelToWorkbook } from '../office/excelWorkbook';
import { getCurrentRun, openLatestDashboard, setCurrentRun } from '../office/dashboardHost';
import { ModelEngine } from '../evaluator/engine';
import type { WorkbookModel } from '../evaluator/model';
import { runPreflight, type PreflightReport } from '../validation/preflight';
import { PreflightBlockedError, runSimulation, SimulationCancelledError, type SimulationProgress } from '../engine/runner';
import { setLatestResults } from '../engine/resultsStore';
import { demoModel } from '../examples/demoModel';
import type { ExampleModel } from '../examples/briggs-2007';
import { exportRawDataToSheet } from '../exports/excelExporter';
import { downloadValidationBundle } from '../exports/rValidationExporter';
import { rawDataTable } from '../exports/reportTables';
import { downloadText, toCsv } from '../exports/csv';
import { PreflightPanel } from '../dialogs/validator/PreflightPanel';
import { SettingRow } from './components/SettingRow';
import { LiveProgress } from './components/LiveProgress';
import { InputsGuide } from './components/InputsGuide';
import { ExamplesPanel } from './components/ExamplesPanel';
import { computeOneWay, reportContext, type RunRecord } from './payload';
import { initialView, tabForView, type PaneTab } from './routing';

const useStyles = makeStyles({
  header: { background: bond.navy, color: bond.white, padding: '14px 16px', borderBottom: `4px solid ${bond.gold}` },
  body: { padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '12px' },
  run: { backgroundColor: bond.navy, color: bond.white, height: '44px', fontSize: tokens.fontSizeBase400 },
  secondary: { border: `1px solid ${bond.navy}` },
  goldBadge: { backgroundColor: bond.gold, color: bond.onGold },
});

type Msg = { intent: 'info' | 'warning' | 'error' | 'success'; text: string };

export function App() {
  const s = useStyles();
  const inExcel = isInExcel();
  const [cfg, setCfg] = useState<PSAConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [view, setView] = useState(initialView());
  const [tab, setTab] = useState<PaneTab>(tabForView(initialView()));
  const [report, setReport] = useState<PreflightReport | null>(null);
  const [progress, setProgress] = useState<SimulationProgress | null>(null);
  const [run, setRun] = useState<RunRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [fallbackAsk, setFallbackAsk] = useState<PreflightReport | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef<RunRecord | null>(null);
  const fallbackResolve = useRef<((c: 'excel' | 'cancel') => void) | null>(null);

  useEffect(() => {
    getCurrentRun().then((rec) => { if (rec && !runRef.current) { runRef.current = rec; setRun(rec); } }).catch(() => undefined);
    loadConfigFromWorkbook().then(setCfg).catch((e) => setMsg({ intent: 'error', text: String(e) })).finally(() => setLoading(false));
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'chehta-psa:pendingView' && e.newValue) { setView(e.newValue); setTab(tabForView(e.newValue)); }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = (patch: Partial<PSAConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    saveConfigToWorkbook(next).catch((e) => setMsg({ intent: 'error', text: `Save failed: ${e}` }));
    return next;
  };

  const jump = useCallback((cell: string) => {
    if (isInExcel()) selectCell(cell).catch((e) => setMsg({ intent: 'error', text: String(e) }));
    else setMsg({ intent: 'info', text: `Preview: would select ${cell}` });
  }, []);

  const loadModel = (): Promise<WorkbookModel> => (inExcel ? loadWorkbookModel() : Promise.resolve(demoModel()));

  const preflight = async (model?: WorkbookModel, runCfg: PSAConfig = cfg) => {
    setMsg(null);
    const m = model ?? (await loadModel());
    const r = runPreflight(new ModelEngine(m), { iterations: runCfg.iterations, correlations: runCfg.correlations });
    setReport(r);
    setTab('preflight');
    return { model: m, r };
  };

  const simulate = async (example?: ExampleModel) => {
    try {
      let runCfg: PSAConfig = example
        ? { ...cfg, correlations: example.correlations, evppiGroups: example.evppiGroups, wtpThreshold: example.wtp, wtpMax: example.wtpMax, currency: example.currency, ...(example.population?.mode === 'constant' ? { populationMode: 'constant' as const, populationValue: example.population.value, populationHorizon: example.population.horizon, populationDiscount: example.population.discountRate } : {}) }
        : cfg;
      if (inExcel && runCfg.populationMode === 'range' && runCfg.populationRangeRef) {
        runCfg = { ...runCfg, populationStream: await readRangeNumbers(runCfg.populationRangeRef) };
      }
      const { model, r } = await preflight(example?.model, runCfg);
      if (!r.canRun) { setMsg({ intent: 'error', text: 'Run blocked: fix the pre-flight errors first.' }); return; }
      setTab('run');
      setCancelling(false);
      const ac = new AbortController();
      abortRef.current = ac;
      setProgress({ iteration: 0, iterations: runCfg.iterations, scenario: 1, scenarios: r.summary.scenarios, elapsedMs: 0, etaMs: NaN, path: 'fast' });
      const engine = new ModelEngine(model);
      const results = await runSimulation(engine, {
        iterations: runCfg.iterations, samplingMethod: runCfg.samplingMethod, seed: runCfg.seed, correlations: runCfg.correlations,
        signal: ac.signal, onProgress: setProgress,
        adapter: inExcel && !example ? createExcelAdapter() : undefined,
        chooseFallback: (rep) => new Promise((resolve) => { fallbackResolve.current = resolve; setFallbackAsk(rep); }),
      });
      const rec: RunRecord = { results, oneWay: computeOneWay(engine, results, runCfg.wtpThreshold), modelName: example?.title ?? (inExcel ? 'Active workbook' : 'Demo model'), config: runCfg };
      runRef.current = rec;
      setRun(rec);
      void setCurrentRun(rec);
      setLatestResults(results);
      setMsg({ intent: 'success', text: `Completed ${results.iterations.toLocaleString()} iterations × ${results.scenarios.length} scenario(s) in ${(results.timing.elapsedMs / 1000).toFixed(1)}s (seed ${results.seed}).` });
    } catch (e) {
      if (e instanceof SimulationCancelledError) setMsg({ intent: 'warning', text: `${e.message} Original cell formulas are unchanged.` });
      else if (e instanceof PreflightBlockedError) { setReport(e.report); setTab('preflight'); }
      else setMsg({ intent: 'error', text: (e as Error).message });
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const openResults = () => openLatestDashboard();

  const loadExample = async (e: ExampleModel) => {
    try {
      const sheets = await writeModelToWorkbook(e.model);
      update({ correlations: e.correlations, evppiGroups: e.evppiGroups, wtpThreshold: e.wtp, wtpMax: e.wtpMax, currency: e.currency, ...(e.population?.mode === 'constant' ? { populationMode: 'constant' as const, populationValue: e.population.value, populationHorizon: e.population.horizon, populationDiscount: e.population.discountRate } : {}) });
      setMsg({ intent: 'success', text: `Loaded ${e.title} into sheets ${sheets.join(', ')}. Run Simulation to analyse it.` });
    } catch (err) { setMsg({ intent: 'error', text: String(err) }); }
  };

  const validationCtx = (rec: RunRecord) => ({ ...reportContext(rec, { scenario: 0, wtp: rec.config.wtpThreshold }), modelName: rec.modelName, correlations: rec.config.correlations });

  const answerFallback = (c: 'excel' | 'cancel') => {
    fallbackResolve.current?.(c);
    fallbackResolve.current = null;
    setFallbackAsk(null);
  };

  const api = detectExcelApiLevel();
  const running = progress !== null;
  const results = run?.results;

  return (
    <div>
      <div className={s.header}>
        <Text weight="semibold" size={500}>CHEHTA-PSA_APP</Text>
        <div><Text size={200}>Probabilistic sensitivity &amp; value of information</Text></div>
      </div>
      <TabList selectedValue={tab} onTabSelect={(_, d) => setTab(d.value as PaneTab)} size="small" style={{ padding: '0 8px' }}>
        <Tab value="settings">Settings</Tab>
        <Tab value="inputs">Inputs</Tab>
        <Tab value="preflight">Pre-Flight</Tab>
        <Tab value="run">Run</Tab>
        <Tab value="learn">Learn</Tab>
      </TabList>
      <div className={s.body}>
        {!inExcel && <MessageBar intent="info"><MessageBarBody>Browser preview using a demo model; settings stored locally.</MessageBarBody></MessageBar>}
        {msg && <MessageBar intent={msg.intent}><MessageBarBody>{msg.text}</MessageBarBody></MessageBar>}

        {tab === 'settings' && (loading ? <Spinner label="Loading _PSA_Config…" /> : (
          <>
            <Card>
              <Text weight="semibold">Model settings</Text>
              <Field label="Iterations">
                <Input type="number" value={String(cfg.iterations)} min={2} onChange={(_, d) => update({ iterations: Math.max(2, Math.round(Number(d.value) || 2)) })} />
              </Field>
              <Field label="Sampling">
                <Dropdown value={cfg.samplingMethod === 'LHS' ? 'Latin hypercube' : 'Monte Carlo'} selectedOptions={[cfg.samplingMethod]}
                  onOptionSelect={(_, d) => update({ samplingMethod: d.optionValue === 'MC' ? 'MC' : 'LHS' })}>
                  <Option value="LHS">Latin hypercube</Option>
                  <Option value="MC">Monte Carlo</Option>
                </Dropdown>
              </Field>
              <Switch label={cfg.seed === null ? 'Seed: random each run' : 'Seed locked'} checked={cfg.seed !== null}
                onChange={(_, d) => update({ seed: d.checked ? (results?.seed ?? 12345) : null })} />
              {cfg.seed !== null && <Field label="Seed"><Input type="number" value={String(cfg.seed)} onChange={(_, d) => update({ seed: Math.trunc(Number(d.value) || 0) })} /></Field>}
            </Card>
            <Card>
              <Text weight="semibold">Decision settings</Text>
              <Field label={`WTP threshold (${cfg.currency} per QALY)`}>
                <Input type="number" value={String(cfg.wtpThreshold)} min={0} onChange={(_, d) => update({ wtpThreshold: Math.max(0, Number(d.value) || 0) })} />
              </Field>
              <Field label={`WTP sweep maximum (${cfg.currency})`}>
                <Input type="number" value={String(cfg.wtpMax)} min={1} onChange={(_, d) => update({ wtpMax: Math.max(1, Number(d.value) || 1) })} />
              </Field>
              <Field label="Currency"><Input value={cfg.currency} onChange={(_, d) => update({ currency: d.value || 'A$' })} /></Field>
            </Card>
            <Card>
              <Text weight="semibold">Population (for population EVPI)</Text>
              <Dropdown value={cfg.populationMode === 'range' ? 'Year-by-year range' : 'Constant per year'} selectedOptions={[cfg.populationMode]}
                onOptionSelect={(_, d) => update({ populationMode: d.optionValue === 'range' ? 'range' : 'constant' })}>
                <Option value="constant">Constant per year</Option>
                <Option value="range">Year-by-year range</Option>
              </Dropdown>
              {cfg.populationMode === 'constant' ? (
                <>
                  <Field label="Patients per year"><Input type="number" value={String(Array.isArray(cfg.populationValue) ? cfg.populationValue[0] : cfg.populationValue)} onChange={(_, d) => update({ populationValue: Math.max(0, Number(d.value) || 0) })} /></Field>
                  <Field label="Horizon (years)"><Input type="number" value={String(cfg.populationHorizon)} onChange={(_, d) => update({ populationHorizon: Math.max(1, Math.round(Number(d.value) || 1)) })} /></Field>
                </>
              ) : (
                <Field label="Excel range with yearly patients (e.g. Inputs!B20:K20)" hint={cfg.populationStream.length ? `Last read: ${cfg.populationStream.length} years` : undefined}>
                  <Input value={cfg.populationRangeRef} onChange={(_, d) => update({ populationRangeRef: d.value })} />
                </Field>
              )}
              <Field label="Population discount rate"><Input type="number" value={String(cfg.populationDiscount)} onChange={(_, d) => update({ populationDiscount: Math.max(0, Number(d.value) || 0) })} /></Field>
            </Card>
          </>
        ))}

        {tab === 'inputs' && <InputsGuide view={view} />}

        {tab === 'preflight' && (report ? <PreflightPanel report={report} onSelectCell={jump} /> : <Text>Run a Pre-Flight Check to scan the model.</Text>)}

        {tab === 'run' && (
          <>
            <SettingRow label="Iterations" value={cfg.iterations.toLocaleString()} />
            <SettingRow label="Sampling" value={cfg.samplingMethod === 'LHS' ? 'Latin hypercube' : 'Monte Carlo'} />
            <SettingRow label="Seed" value={cfg.seed === null ? 'random' : String(cfg.seed)} />
            {progress && <LiveProgress p={progress} cancelling={cancelling} onCancel={() => { setCancelling(true); abortRef.current?.abort(); }} />}
            {run && results && (
              <Card>
                <Text weight="semibold">{run.modelName} ({results.path === 'fast' ? 'in-memory' : 'via Excel'})</Text>
                {results.scenarios.map((sc) => (
                  <div key={sc.scenario}>
                    <Text size={200} weight="semibold">{sc.label}</Text>
                    {Object.entries(sc.summaries).map(([name, st]) => (
                      <SettingRow key={name} label={name}
                        value={`${st.mean.toLocaleString(undefined, { maximumFractionDigits: 3 })} (${st.percentiles['p2.5'].toLocaleString(undefined, { maximumFractionDigits: 3 })}–${st.percentiles['p97.5'].toLocaleString(undefined, { maximumFractionDigits: 3 })})`} />
                    ))}
                  </div>
                ))}
                {results.invalidIterations > 0 && <Badge className={s.goldBadge}>{results.invalidIterations} invalid iterations</Badge>}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button size="small" icon={<ArrowDownload20Regular />} onClick={() => { try { downloadValidationBundle(validationCtx(run)); } catch (e) { setMsg({ intent: 'error', text: String(e) }); } }}>R validation bundle</Button>
                  <Button size="small" icon={<ArrowDownload20Regular />} onClick={() => { const t = rawDataTable(results, 0); downloadText('chehta_psa_raw_Sim1.csv', toCsv(t.headers, t.rows), 'text/csv'); }}>Raw CSV</Button>
                  <Button size="small" icon={<TableSimple20Regular />} disabled={!inExcel}
                    onClick={() => exportRawDataToSheet(reportContext(run, { scenario: 0, wtp: run.config.wtpThreshold })).then((n) => setMsg({ intent: 'success', text: `Raw data exported to ${n}.` })).catch((e) => setMsg({ intent: 'error', text: String(e) }))}>
                    Export Raw Sim Data to Sheet
                  </Button>
                </div>
              </Card>
            )}
          </>
        )}

        {tab === 'learn' && (view === 'about' ? (
          <Card>
            <Text weight="semibold">About CHEHTA-PSA_APP</Text>
            <Text size={200}>Open-source probabilistic sensitivity analysis and value of information for Excel. Version 0.1.0.</Text>
          </Card>
        ) : <ExamplesPanel inExcel={inExcel} busy={running} onRun={(e) => void simulate(e)} onLoad={(e) => void loadExample(e)} />)}

        <Button appearance="primary" className={s.run} icon={<Play24Filled />} disabled={running} onClick={() => void simulate()}>Run Simulation</Button>
        <Button className={s.secondary} icon={<CheckmarkCircle24Regular />} disabled={running} onClick={() => void preflight().catch((e) => setMsg({ intent: 'error', text: String(e) }))}>Pre-Flight Check</Button>
        <Button className={s.secondary} icon={<DataArea24Regular />} onClick={openResults}>Open Results Dashboard</Button>
        <div><Badge className={s.goldBadge} appearance="filled">{api ? `ExcelApi 1.${api}` : 'Preview mode'}</Badge></div>
      </div>

      <Dialog open={fallbackAsk !== null} modalType="alert">
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Excel recalculation needed</DialogTitle>
            <DialogContent>
              {fallbackAsk?.summary.fallbackCells} formula cell(s) use functions the in-memory engine cannot evaluate. Running via Excel writes each
              iteration into the PSA input cells and recalculates; original formulas are restored afterwards, even on cancel or error.
            </DialogContent>
            <DialogActions>
              <Button onClick={() => answerFallback('cancel')}>Cancel</Button>
              <Button appearance="primary" style={{ backgroundColor: bond.navy }} disabled={!inExcel} onClick={() => answerFallback('excel')}>Run via Excel (Slower)</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
