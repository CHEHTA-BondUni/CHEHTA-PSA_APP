import { useEffect, useMemo, useState } from 'react';
import { Dropdown, MessageBar, MessageBarBody, Option, Slider, Spinner, Text, makeStyles, tokens } from '@fluentui/react-components';
import { bond } from '../../theme/bondTheme';
import { PENDING_VIEW_KEY } from '../../commands/handlers';
import { evpi, fromScenario, meanInmb, probCostEffective, type PsaData } from '../../heor';
import { onParentStatus, requestPayload, sendToParent, type DashboardPayload } from '../../office/dialogBridge';
import type { ReportKind } from '../../exports/reportTables';
import { buildDemoPayload } from './demoPayload';
import { getCurrentRun } from '../../office/dashboardHost';
import { buildPayload } from '../../taskpane/payload';
import { KpiCard } from './components/KpiCard';
import { NavRail, VIEWS, type ViewId } from './components/NavRail';
import { CEACView, CEPlaneView, DistributionsView, EVPIView, OverviewView, RValidationView, TornadoView, type ViewProps } from './views/Views';

const useStyles = makeStyles({
  root: { display: 'grid', gridTemplateRows: 'auto auto 1fr', minHeight: '100vh' },
  header: {
    background: bond.navy, color: bond.white, display: 'flex', alignItems: 'center', gap: '16px',
    padding: '10px 20px', borderBottom: `4px solid ${bond.gold}`, flexWrap: 'wrap',
  },
  slider: { minWidth: '260px', flex: 1, display: 'flex', alignItems: 'center', gap: '8px' },
  kpis: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: '12px', padding: '12px 20px' },
  main: { display: 'grid', gridTemplateColumns: '210px 1fr', minHeight: 0 },
  work: { padding: '16px 20px', backgroundColor: tokens.colorNeutralBackground2, overflow: 'auto' },
  chip: { background: bond.gold, color: bond.onGold, padding: '2px 8px', borderRadius: '4px', fontWeight: 600 },
});

export function ResultsDashboard() {
  const s = useStyles();
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [source, setSource] = useState<'loading' | 'live' | 'demo'>('loading');
  const [scenario, setScenario] = useState(0);
  const [wtp, setWtp] = useState(50000);
  const [pair, setPair] = useState<[number, number]>([0, 1]);
  const [status, setStatus] = useState<string | null>(null);
  const initial = (globalThis.localStorage?.getItem(PENDING_VIEW_KEY) as ViewId) ?? 'overview';
  const [view, setView] = useState<ViewId>(VIEWS.some((v) => v.id === initial) ? initial : initial === 'export' ? 'rvalidation' : 'overview');

  useEffect(() => {
    onParentStatus(setStatus);
    requestPayload().then(async (p) => {
      const cached = p ? null : await getCurrentRun();
      const live = p ?? (cached ? buildPayload(cached) : null);
      const final = live ?? (await buildDemoPayload());
      setPayload(final);
      setWtp(final.settings.wtp);
      setSource(live ? 'live' : 'demo');
    });
  }, []);

  const data: PsaData | null = useMemo(() => {
    if (!payload) return null;
    try { return fromScenario(payload.results, scenario); } catch { return null; }
  }, [payload, scenario]);

  if (!payload) return <Spinner style={{ marginTop: 80 }} label="Loading simulation results…" />;
  const st = payload.settings;
  const cur = st.currency;
  const fmt = (v: number) => (Number.isFinite(v) ? `${cur}${Math.round(v).toLocaleString()}` : '—');
  const [a, b] = data && data.strategies.length > 1 ? [Math.min(pair[0], data.strategies.length - 1), Math.min(pair[1], data.strategies.length - 1)] : [0, 0];
  const k = data && data.strategies.length > 1 ? { inmb: meanInmb(data, wtp, a, b), p: probCostEffective(data, wtp)[b], evpi: evpi(data, wtp) } : null;

  const onExport = (kind: ReportKind | 'raw') => {
    const ok = kind === 'raw'
      ? sendToParent({ type: 'exportRaw', scenario })
      : sendToParent({ type: 'export', kind, scenario, wtp, comparator: a, intervention: b, evppiGroups: st.evppiGroups });
    setStatus(ok ? 'Export requested… the report sheet will appear in your workbook.' : 'Export to Sheet needs Excel: open the dashboard from the CHEHTA-PSA_APP task pane.');
  };
  const props: ViewProps | null = data ? { payload, data, scenario, wtp, a, b, onExport, setStatus } : null;

  return (
    <div className={s.root}>
      <header className={s.header}>
        <Text weight="bold" size={500}>CHEHTA-PSA_APP</Text>
        <Dropdown value={payload.results.scenarios[scenario]?.label} selectedOptions={[String(scenario)]}
          onOptionSelect={(_, d) => setScenario(Number(d.optionValue ?? 0))} aria-label="Active scenario" style={{ minWidth: 100 }}>
          {payload.results.scenarios.map((sc, i) => <Option key={i} value={String(i)}>{sc.label}</Option>)}
        </Dropdown>
        {data && data.strategies.length > 2 && (
          <>
            <Dropdown value={data.strategies[b]} selectedOptions={[String(b)]} aria-label="Intervention" onOptionSelect={(_, d) => setPair([a, Number(d.optionValue)])}>
              {data.strategies.map((x, i) => <Option key={i} value={String(i)}>{x}</Option>)}
            </Dropdown>
            <Text>vs</Text>
            <Dropdown value={data.strategies[a]} selectedOptions={[String(a)]} aria-label="Comparator" onOptionSelect={(_, d) => setPair([Number(d.optionValue), b])}>
              {data.strategies.map((x, i) => <Option key={i} value={String(i)}>{x}</Option>)}
            </Dropdown>
          </>
        )}
        <div className={s.slider}>
          <Text>WTP</Text>
          <Slider min={st.wtpMin} max={st.wtpMax} step={Math.max(1, Math.round((st.wtpMax - st.wtpMin) / 300))} value={wtp}
            onChange={(_, d) => setWtp(d.value)} aria-label="Willingness-to-pay threshold" style={{ flex: 1 }} />
          <Text className={s.chip}>{fmt(wtp)}/QALY</Text>
        </div>
      </header>
      <section className={s.kpis}>
        <KpiCard label={data && data.strategies.length > 1 ? `Mean INMB (${data.strategies[b]} vs ${data.strategies[a]})` : 'Mean INMB'} value={k ? fmt(k.inmb) : '—'} />
        <KpiCard label="Prob. cost-effective @ WTP" value={k ? `${(k.p * 100).toFixed(1)}%` : '—'} accent />
        <KpiCard label="Per-patient EVPI" value={k ? fmt(k.evpi) : '—'} />
        <KpiCard label="Iterations / Seed" value={`${payload.results.iterations.toLocaleString()} / ${payload.results.seed}`} />
      </section>
      <div className={s.main}>
        <NavRail active={view} onSelect={setView} />
        <main className={s.work}>
          {source === 'demo' && (
            <MessageBar intent="info" style={{ marginBottom: 12 }}>
              <MessageBarBody>No simulation received; showing the built-in demo model ({payload.results.iterations.toLocaleString()} LHS iterations). Run a simulation from the task pane to see your model.</MessageBarBody>
            </MessageBar>
          )}
          {status && <MessageBar intent="info" style={{ marginBottom: 12 }}><MessageBarBody>{status}</MessageBarBody></MessageBar>}
          {!props ? (
            <MessageBar intent="warning"><MessageBarBody>Results need paired outputs named “Cost - Strategy” and “QALY - Strategy”.</MessageBarBody></MessageBar>
          ) : {
            overview: <OverviewView {...props} />, ceplane: <CEPlaneView {...props} />, ceac: <CEACView {...props} />,
            evpi: <EVPIView {...props} />, tornado: <TornadoView {...props} />, distributions: <DistributionsView {...props} />,
            rvalidation: <RValidationView {...props} />, export: <RValidationView {...props} />,
          }[view]}
        </main>
      </div>
    </div>
  );
}
