import { useMemo, useState, type ReactNode } from 'react';
import { Button, Card, Checkbox, Dropdown, Input, Option, Spinner, Switch, Text, tokens } from '@fluentui/react-components';
import { ArrowDownload20Regular, TableSimple20Regular } from '@fluentui/react-icons';
import {
  Bar, BarChart, CartesianGrid, ErrorBar, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from 'recharts';
import { bond, chartPalette } from '../../../theme/bondTheme';
import {
  cePlane, ceac, effectivePopulation, evppi, inmb, probabilisticTornado, wtpGrid, type EvppiResult, type ProbTornadoSort, type PsaData,
} from '../../../heor';
import { summaryStats } from '../../../engine/stats';
import type { DashboardPayload } from '../../../office/dialogBridge';
import type { ReportKind } from '../../../exports/reportTables';
import { rawDataTable } from '../../../exports/reportTables';
import { downloadText, toCsv } from '../../../exports/csv';
import { downloadValidationBundle } from '../../../exports/rValidationExporter';

export interface ViewProps {
  payload: DashboardPayload;
  data: PsaData;
  scenario: number;
  wtp: number;
  a: number;
  b: number;
  onExport(kind: ReportKind | 'raw'): void;
  setStatus(s: string | null): void;
}

const k = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(+v.toPrecision(3)));
const num = (v: number, d = 3) => (Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: d }) : '—');

function Panel({ title, children, h = 340, onExport }: { title: string; children: ReactNode; h?: number; onExport?: () => void }) {
  return (
    <Card style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <Text weight="semibold">{title}</Text>
        {onExport && <Button size="small" icon={<TableSimple20Regular />} onClick={onExport}>Export to Sheet</Button>}
      </div>
      <div style={{ width: '100%', height: h }}>{children}</div>
    </Card>
  );
}

const Table = ({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) => (
  <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
    <thead><tr>{headers.map((h) => <th key={h} style={{ background: bond.navy, color: bond.white, textAlign: 'left', padding: '4px 8px' }}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={{ padding: '3px 8px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>{c}</td>)}</tr>)}</tbody>
  </table>
);

export function CEPlaneView({ data, wtp, a, b, onExport, payload }: ViewProps) {
  const ce = useMemo(() => cePlane(data, wtp, a, b), [data, wtp, a, b]);
  const pts = useMemo(() => (ce.points.length > 2000 ? ce.points.filter((_, i) => i % Math.ceil(ce.points.length / 2000) === 0) : ce.points), [ce]);
  const cur = payload.settings.currency;
  return (
    <>
      <Panel title={`CE plane: ${data.strategies[b]} vs ${data.strategies[a]} (${pts.length.toLocaleString()} of ${ce.points.length.toLocaleString()} shown)`} h={420} onExport={() => onExport('ceplane')}>
        <ResponsiveContainer>
          <ScatterChart margin={{ top: 10, right: 20, bottom: 30, left: 20 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis type="number" dataKey="dQ" name="ΔQALY" label={{ value: 'Incremental QALYs', position: 'bottom' }} />
            <YAxis type="number" dataKey="dC" name="ΔCost" tickFormatter={k} />
            <Tooltip />
            <ReferenceLine x={0} stroke="#888" />
            <ReferenceLine y={0} stroke="#888" />
            <ReferenceLine segment={ce.wtpLine.map((p) => ({ x: p.dQ, y: p.dC }))} stroke={bond.gold} strokeWidth={2} strokeDasharray="6 4" ifOverflow="hidden" />
            <Scatter name="Iterations" data={pts} fill={bond.navy} fillOpacity={0.3} isAnimationActive={false} />
            <Scatter name="95% ellipse" data={ce.ellipse.points} line={{ stroke: bond.gold, strokeWidth: 2 }} shape={() => <g />} isAnimationActive={false} />
            <Scatter name="Mean" data={[{ dQ: ce.meanDq, dC: ce.meanDc }]} fill={bond.gold} isAnimationActive={false} />
          </ScatterChart>
        </ResponsiveContainer>
      </Panel>
      <Card>
        <Table headers={['Quadrant', 'Iterations', '%']} rows={(['NE', 'SE', 'NW', 'SW'] as const).map((q) => [
          { NE: 'NE: more costly, more effective', SE: 'SE: dominant', NW: 'NW: dominated', SW: 'SW: cheaper, less effective' }[q],
          ce.quadrants[q].toLocaleString(), `${(ce.quadrantPct[q] * 100).toFixed(1)}%`,
        ])} />
        <Text size={200}>Mean ΔQ {num(ce.meanDq, 4)} · Mean ΔC {cur}{num(ce.meanDc, 0)} · ICER {ce.icer === null ? 'n/a' : `${cur}${num(ce.icer, 0)}/QALY`}</Text>
      </Card>
    </>
  );
}

export function CEACView({ data, wtp, payload, onExport }: ViewProps) {
  const st = payload.settings;
  const pts = useMemo(() => ceac(data, wtpGrid(st.wtpMin, st.wtpMax, st.wtpSteps)), [data, st]);
  const rows = pts.map((p) => ({ wtp: p.wtp, ceaf: p.ceaf, ...Object.fromEntries(p.probs.map((v, i) => [`s${i}`, v])) }));
  return (
    <Panel title="Cost-effectiveness acceptability curve (CEAC) and frontier (CEAF)" onExport={() => onExport('ceac')}>
      <ResponsiveContainer>
        <LineChart data={rows} margin={{ top: 10, right: 20, bottom: 20, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="wtp" type="number" tickFormatter={k} domain={[st.wtpMin, st.wtpMax]} />
          <YAxis domain={[0, 1]} />
          <Tooltip formatter={(v: number) => v.toFixed(3)} />
          <Legend />
          <ReferenceLine x={wtp} stroke={bond.gold} strokeWidth={2} />
          {data.strategies.map((s, i) => (
            <Line key={s} dataKey={`s${i}`} name={s} stroke={chartPalette[i === 1 ? 0 : i === 0 ? 2 : i + 1]} dot={false} strokeWidth={2} isAnimationActive={false} />
          ))}
          <Line dataKey="ceaf" name="CEAF" stroke={bond.gold} dot={false} strokeWidth={3} strokeDasharray="6 3" isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </Panel>
  );
}

export function EVPIView({ data, wtp, payload, onExport, setStatus }: ViewProps) {
  const st = payload.settings;
  const pop = useMemo(() => effectivePopulation(st.population), [st]);
  const [population, setPopulation] = useState(false);
  const curve = useMemo(() => ceac(data, wtpGrid(st.wtpMin, st.wtpMax, st.wtpSteps)).map((p) => ({ wtp: p.wtp, evpi: population ? p.evpi * pop : p.evpi })), [data, st, population, pop]);
  const [groups, setGroups] = useState(st.evppiGroups);
  const [selected, setSelected] = useState<number[]>([]);
  const [name, setName] = useState('');
  const [includeSingles, setIncludeSingles] = useState(true);
  const [res, setRes] = useState<{ wtp: number; rows: (EvppiResult & { name: string })[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const cur = st.currency;

  const compute = () => {
    setBusy(true);
    setTimeout(() => {
      try {
        const opts = { seed: payload.results.seed, bootstrap: 100 };
        const singles = includeSingles ? data.inputNames.map((n, j) => ({ ...evppi(data, wtp, [j], opts), name: n })) : [];
        const grouped = groups.map((g) => ({ ...evppi(data, wtp, g.params, opts), name: `[${g.name}]` }));
        setRes({ wtp, rows: [...grouped, ...singles].sort((x, y) => y.evppi - x.evppi) });
      } catch (e) { setStatus(String(e)); }
      setBusy(false);
    }, 20);
  };
  const scale = population ? pop : 1;

  return (
    <>
      <Panel title={`${population ? 'Population' : 'Per-patient'} EVPI across WTP`} onExport={() => onExport('evpi')}>
        <ResponsiveContainer>
          <LineChart data={curve}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="wtp" type="number" tickFormatter={k} />
            <YAxis tickFormatter={k} /><Tooltip formatter={(v: number) => `${cur}${num(v, 2)}`} /><ReferenceLine x={wtp} stroke={bond.gold} strokeWidth={2} />
            <Line dataKey="evpi" name="EVPI" stroke={bond.navy} dot={false} strokeWidth={2} isAnimationActive={false} /></LineChart>
        </ResponsiveContainer>
      </Panel>
      <Card style={{ marginBottom: 16 }}>
        <Switch label={`Show population EVPI (effective population ${num(pop, 0)}, ${st.population.mode === 'range' ? 'year-by-year stream' : `${st.population.horizon ?? 1} yrs constant`}, disc. ${((st.population.discountRate ?? 0) * 100).toFixed(1)}%)`}
          checked={population} onChange={(_, d) => setPopulation(d.checked)} />
        <Text weight="semibold">EVPPI parameter grouping</Text>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', maxHeight: 140, overflow: 'auto' }}>
          {data.inputNames.map((n, j) => (
            <Checkbox key={j} label={n} checked={selected.includes(j)} onChange={(_, d) => setSelected((s) => (d.checked ? [...s, j] : s.filter((x) => x !== j)))} />
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input placeholder="Group name" value={name} onChange={(_, d) => setName(d.value)} />
          <Button disabled={!selected.length} onClick={() => { setGroups((g) => [...g, { name: name || `Group ${g.length + 1}`, params: [...selected].sort((x, y) => x - y) }]); setSelected([]); setName(''); }}>Add group</Button>
          <Checkbox label="Include single parameters" checked={includeSingles} onChange={(_, d) => setIncludeSingles(!!d.checked)} />
          <Button appearance="primary" style={{ backgroundColor: bond.navy }} onClick={compute} disabled={busy}>{busy ? <Spinner size="tiny" /> : `Compute EVPPI at ${cur}${wtp.toLocaleString()}`}</Button>
        </div>
        {groups.length > 0 && (
          <Text size={200}>Groups: {groups.map((g, i) => (
            <span key={i} style={{ marginRight: 8 }}>
              <b>{g.name}</b> ({g.params.map((p) => data.inputNames[p]).join(', ')}) <Button size="small" appearance="subtle" onClick={() => setGroups((x) => x.filter((_, k2) => k2 !== i))}>×</Button>
            </span>
          ))}</Text>
        )}
      </Card>
      {res && (
        <Panel title={`EVPPI at ${cur}${res.wtp.toLocaleString()}/QALY (${population ? 'population' : 'per patient'}; bars ± 1.96 bootstrap SE)`} h={Math.max(220, 28 * res.rows.length + 60)} onExport={() => onExport('evpi')}>
          <ResponsiveContainer>
            <BarChart data={res.rows.map((r) => ({ name: r.name, value: r.evppi * scale, err: 1.96 * r.se * scale }))} layout="vertical" margin={{ left: 40, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" /><XAxis type="number" tickFormatter={k} /><YAxis type="category" dataKey="name" width={200} />
              <Tooltip formatter={(v: number) => `${cur}${num(v, 2)}`} />
              <Bar dataKey="value" name="EVPPI" fill={bond.gold} isAnimationActive={false}><ErrorBar dataKey="err" width={4} stroke={bond.navy} direction="x" /></Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      )}
    </>
  );
}

export function TornadoView({ data, wtp, a, b, payload, onExport }: ViewProps) {
  const [sortBy, setSortBy] = useState<ProbTornadoSort>('spearman');
  const rows = useMemo(() => probabilisticTornado(data.inputs, data.inputNames, inmb(data, wtp, a, b), sortBy).slice(0, 15), [data, wtp, a, b, sortBy]);
  const ow = payload.oneWay;
  const cur = payload.settings.currency;
  const metric = (r: (typeof rows)[number]) => (sortBy === 'spearman' ? r.spearman : sortBy === 'beta' ? r.beta : r.swing);
  return (
    <>
      <Card style={{ marginBottom: 8 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Text>Probabilistic measure:</Text>
          <Dropdown value={{ spearman: 'Spearman rank correlation', beta: 'Standardised regression β', swing: 'Mapped value swing (decile means)' }[sortBy]} selectedOptions={[sortBy]}
            onOptionSelect={(_, d) => setSortBy(d.optionValue as ProbTornadoSort)}>
            <Option value="spearman">Spearman rank correlation</Option>
            <Option value="beta">Standardised regression β</Option>
            <Option value="swing">Mapped value swing (decile means)</Option>
          </Dropdown>
        </div>
      </Card>
      <Panel title={`Probabilistic tornado: INMB at ${cur}${wtp.toLocaleString()} (${data.strategies[b]} vs ${data.strategies[a]})`} h={Math.max(240, 26 * rows.length + 60)} onExport={() => onExport('tornado')}>
        <ResponsiveContainer>
          <BarChart data={rows.map((r) => ({ name: r.name, v: metric(r) }))} layout="vertical" margin={{ left: 60, right: 20 }}>
            <CartesianGrid strokeDasharray="3 3" /><XAxis type="number" tickFormatter={sortBy === 'swing' ? k : undefined} />
            <YAxis type="category" dataKey="name" width={190} /><Tooltip formatter={(v: number) => num(v, 3)} /><ReferenceLine x={0} stroke="#888" />
            <Bar dataKey="v" name={sortBy} fill={bond.navy} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </Panel>
      {ow ? (
        <Panel title={`Deterministic one-way tornado (95% interval; base INMB ${cur}${num(ow.baseValue, 0)})`} h={Math.max(240, 26 * Math.min(15, ow.rows.length) + 60)} onExport={() => onExport('tornado')}>
          <ResponsiveContainer>
            <BarChart data={ow.rows.slice(0, 15).map((r) => ({ name: r.name, low: r.outLow - ow.baseValue, high: r.outHigh - ow.baseValue }))} layout="vertical" stackOffset="sign" margin={{ left: 60, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" /><XAxis type="number" tickFormatter={k} /><YAxis type="category" dataKey="name" width={190} />
              <Tooltip formatter={(v: number) => `${cur}${num(v, 0)}`} /><Legend /><ReferenceLine x={0} stroke="#888" />
              <Bar dataKey="low" name="Input at P2.5" fill={bond.navy} stackId="t" isAnimationActive={false} />
              <Bar dataKey="high" name="Input at P97.5" fill={bond.gold} stackId="t" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
      ) : <Text size={200}>Deterministic one-way tornado is computed in the task pane after each run.</Text>}
    </>
  );
}

function histogram(values: number[], bins = 30) {
  const v = values.filter(Number.isFinite);
  const min = Math.min(...v), max = Math.max(...v);
  const w = (max - min) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const x of v) counts[Math.min(bins - 1, Math.floor((x - min) / w))]++;
  return counts.map((c, i) => ({ x: min + (i + 0.5) * w, count: c }));
}

export function DistributionsView({ data, wtp, a, b, payload, scenario, onExport }: ViewProps) {
  const sc = payload.results.scenarios[scenario];
  const vars = useMemo(() => [
    { name: `INMB @ WTP (${data.strategies[b]} vs ${data.strategies[a]})`, values: inmb(data, wtp, a, b) },
    ...payload.results.outputs.map((o, j) => ({ name: o.name, values: sc.Y.map((r) => r[j]) })),
    ...payload.results.inputs.map((x, j) => ({ name: x.label, values: sc.X.map((r) => r[j]) })),
  ], [data, wtp, a, b, payload, sc]);
  const [sel, setSel] = useState(0);
  const v = vars[Math.min(sel, vars.length - 1)];
  const stats = useMemo(() => summaryStats(v.values.filter(Number.isFinite)), [v]);
  return (
    <>
      <Card style={{ marginBottom: 8 }}>
        <Dropdown value={v.name} selectedOptions={[String(sel)]} onOptionSelect={(_, d) => setSel(Number(d.optionValue))} aria-label="Variable">
          {vars.map((x, i) => <Option key={i} value={String(i)}>{x.name}</Option>)}
        </Dropdown>
      </Card>
      <Panel title={`Distribution: ${v.name}`} onExport={() => onExport('distributions')}>
        <ResponsiveContainer>
          <BarChart data={histogram(v.values)}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="x" tickFormatter={k} />
            <YAxis /><Tooltip labelFormatter={(x: number) => num(x)} /><ReferenceLine x={stats.mean} stroke={bond.gold} strokeWidth={2} />
            <Bar dataKey="count" fill={bond.navy} isAnimationActive={false} /></BarChart>
        </ResponsiveContainer>
      </Panel>
      <Card>
        <Table headers={['Mean', 'SD', 'P2.5', 'Median', 'P97.5', 'Min', 'Max', 'Skew', 'Ex. kurtosis']}
          rows={[[stats.mean, stats.sd, stats.percentiles['p2.5'], stats.median, stats.percentiles['p97.5'], stats.min, stats.max, stats.skewness, stats.kurtosis].map((x) => num(x, 4))]} />
      </Card>
    </>
  );
}

export function OverviewView(p: ViewProps) {
  return (<><CEPlaneView {...p} /><CEACView {...p} /></>);
}

export function RValidationView({ payload, scenario, wtp, a, b, onExport, setStatus }: ViewProps) {
  const st = payload.settings;
  const ctx = {
    results: payload.results, scenario, wtp, wtpMin: st.wtpMin, wtpMax: st.wtpMax, wtpSteps: st.wtpSteps, currency: st.currency,
    population: st.population, comparator: a, intervention: b, modelName: payload.modelName, correlations: st.correlations, evppiGroups: st.evppiGroups,
  };
  return (
    <>
      <Card style={{ marginBottom: 16 }}>
        <Text weight="semibold">R Validation Bundle</Text>
        <Text size={200}>
          Downloads <code>chehta_psa_validation_data.csv</code> (exact in-memory inputs, costs, QALYs and NMB at {st.currency}{wtp.toLocaleString()}) and
          <code> validate_chehta_psa.R</code> (seed {payload.results.seed}, distribution specs, WTP sweep, population, EVPPI groups). Run with <code>Rscript validate_chehta_psa.R</code>.
        </Text>
        <Button appearance="primary" icon={<ArrowDownload20Regular />} style={{ backgroundColor: bond.navy, alignSelf: 'start' }}
          onClick={() => { try { downloadValidationBundle(ctx); setStatus('R validation bundle downloaded (2 files).'); } catch (e) { setStatus(String(e)); } }}>
          Download R validation bundle
        </Button>
      </Card>
      <Card>
        <Text weight="semibold">Export raw simulation data</Text>
        <Text size={200}>Raw draws ({payload.results.iterations.toLocaleString()} iterations × {payload.results.inputs.length + payload.results.outputs.length} columns) stay in memory until you export them.</Text>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<TableSimple20Regular />} onClick={() => onExport('raw')}>Export Raw Sim Data to Sheet</Button>
          <Button icon={<ArrowDownload20Regular />} onClick={() => {
            const t = rawDataTable(payload.results, scenario);
            downloadText(`chehta_psa_raw_${payload.results.scenarios[scenario].label.replace(/\s+/g, '')}.csv`, toCsv(t.headers, t.rows), 'text/csv');
          }}>Download raw CSV</Button>
          {(['distributions', 'tornado', 'ceplane', 'ceac', 'evpi'] as ReportKind[]).map((kind) => (
            <Button key={kind} size="small" appearance="subtle" onClick={() => onExport(kind)}>Export {kind} report</Button>
          ))}
        </div>
      </Card>
    </>
  );
}
