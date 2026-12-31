import { useMemo, useState, type ReactNode } from 'react';
import { Button, Checkbox, Dropdown, Input, Option, Spinner, Switch, Text } from '@fluentui/react-components';
import { ArrowDownload20Regular, TableSimple20Regular } from '@fluentui/react-icons';
import {
  Bar, BarChart, CartesianGrid, Customized, ErrorBar, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from 'recharts';
import { primaryButton, ui } from '../../../theme/theme';
import { paletteOf, type PlotOptions } from '../../../theme/plotOptions';
import {
  cePlane, ceac, effectivePopulation, evppi, inmb, probabilisticTornado, wtpGrid, type EvppiResult, type ProbTornadoSort, type PsaData,
} from '../../../heor';
import { summaryStats } from '../../../engine/stats';
import type { DashboardPayload } from '../../../office/dialogBridge';
import type { ReportKind } from '../../../exports/reportTables';
import { rawDataTable } from '../../../exports/reportTables';
import { downloadText, toCsv } from '../../../exports/csv';
import { downloadValidationBundle } from '../../../exports/rValidationExporter';
import { Box, ChartBox, Marker, MeanMarker, axisLabel, axisProps, gridProps, insideLegend, tooltipProps } from '../components/Chart';

export interface ViewProps {
  payload: DashboardPayload;
  data: PsaData;
  scenario: number;
  wtp: number;
  a: number;
  b: number;
  plot: PlotOptions;
  onExport(kind: ReportKind | 'raw'): void;
  setStatus(s: string | null): void;
}

const k = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(+v.toPrecision(3)));
const num = (v: number, d = 3) => (Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: d }) : '—');

const ExportBtn = ({ onClick }: { onClick: () => void }) => (
  <Button size="small" appearance="outline" icon={<TableSimple20Regular />} onClick={onClick}>Export to Sheet</Button>
);

const Table = ({ headers, rows }: { headers: string[]; rows: ReactNode[][] }) => (
  <table className="chehta-table">
    <thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
  </table>
);

/** "Nice" numeric axis that always contains 0 (so the CE-plane origin and quadrants are visible). */
function niceAxis(values: number[]): { domain: [number, number]; ticks: number[] } {
  const v = values.filter(Number.isFinite);
  let lo = Math.min(0, ...v), hi = Math.max(0, ...v);
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / 6, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = a; t <= b + step / 2; t += step) ticks.push(+t.toPrecision(12));
  return { domain: [a, b], ticks };
}

interface AxisScale { scale: (v: number) => number }
/** Quadrant labels drawn inside the plot corners; a label is shown only if its quadrant is on screen. */
function QuadrantLabels(props: { xAxisMap?: Record<string, AxisScale>; yAxisMap?: Record<string, AxisScale>; offset?: { left: number; top: number; width: number; height: number } }) {
  const xa = props.xAxisMap && Object.values(props.xAxisMap)[0];
  const ya = props.yAxisMap && Object.values(props.yAxisMap)[0];
  const o = props.offset;
  if (!xa || !ya || !o) return null;
  const x0 = xa.scale(0), y0 = ya.scale(0);
  const L = o.left, R = o.left + o.width, T = o.top, B = o.top + o.height, p = 8;
  const items = [
    { t: 'NE · more costly, more effective', x: R - p, y: T + 16, anchor: 'end' as const, show: x0 < R && y0 > T },
    { t: 'NW · dominated', x: L + p, y: T + 16, anchor: 'start' as const, show: x0 > L && y0 > T },
    { t: 'SE · dominant', x: R - p, y: B - p, anchor: 'end' as const, show: x0 < R && y0 < B },
    { t: 'SW · cheaper, less effective', x: L + p, y: B - p, anchor: 'start' as const, show: x0 > L && y0 < B },
  ];
  return (
    <g pointerEvents="none">
      {items.filter((i) => i.show).map((i) => (
        <text key={i.t} x={i.x} y={i.y} textAnchor={i.anchor} fontSize={11} fontWeight={600} fill={ui.muted} stroke={ui.bg} strokeWidth={3} paintOrder="stroke">{i.t}</text>
      ))}
    </g>
  );
}

export function CEPlaneView({ data, wtp, a, b, onExport, payload, plot }: ViewProps) {
  const ce = useMemo(() => cePlane(data, wtp, a, b), [data, wtp, a, b]);
  const pts = useMemo(() => (ce.points.length > 2000 ? ce.points.filter((_, i) => i % Math.ceil(ce.points.length / 2000) === 0) : ce.points), [ce]);
  const xAx = useMemo(() => niceAxis([...pts.map((p) => p.dQ), ...ce.ellipse.points.map((p) => p.dQ)]), [pts, ce]);
  const yAx = useMemo(() => niceAxis([...pts.map((p) => p.dC), ...ce.ellipse.points.map((p) => p.dC)]), [pts, ce]);
  const pal = paletteOf(plot);
  const cur = payload.settings.currency;
  const margin = { top: 12, right: 20, bottom: 34, left: 26 };
  return (
    <>
      <ChartBox title={`Cost-effectiveness plane: ${data.strategies[b]} vs ${data.strategies[a]} (${pts.length.toLocaleString()} of ${ce.points.length.toLocaleString()} iterations shown)`}
        h={440} actions={<ExportBtn onClick={() => onExport('ceplane')} />}>
        <ResponsiveContainer>
          <ScatterChart margin={margin}>
            {plot.gridlines && <CartesianGrid {...gridProps} />}
            <XAxis type="number" dataKey="dQ" name="ΔQALY" domain={xAx.domain} ticks={xAx.ticks} tickFormatter={(v: number) => String(+v.toPrecision(3))} {...axisProps} label={axisLabel('Incremental QALYs')} allowDataOverflow />
            <YAxis type="number" dataKey="dC" name={`ΔCost (${cur})`} domain={yAx.domain} ticks={yAx.ticks} tickFormatter={k} {...axisProps} label={axisLabel(`Incremental cost (${cur})`, 'insideLeft')} allowDataOverflow />
            <Tooltip {...tooltipProps} cursor={{ stroke: ui.border, strokeDasharray: '3 3' }} formatter={(v: number) => num(v, 4)} />
            <Legend {...insideLegend(margin, plot.quadrants ? 22 : 0)} payload={[
              { value: 'Iterations', type: plot.marker === 'dot' || plot.marker === 'circle' ? 'circle' : 'cross', color: pal.marker, id: 'it' },
              ...(plot.ellipse ? [{ value: '95% confidence ellipse', type: 'plainline' as const, color: ui.text, id: 'el', payload: { strokeDasharray: '0' } }] : []),
              ...(plot.mean ? [{ value: 'Mean', type: 'diamond' as const, color: ui.text, id: 'mn' }] : []),
              ...(plot.wtpLine ? [{ value: `WTP ${cur}${wtp.toLocaleString()}/QALY`, type: 'plainline' as const, color: pal.reference, id: 'wtp', payload: { strokeDasharray: '7 4' } }] : []),
            ]} />
            <ReferenceLine x={0} stroke={ui.border} />
            <ReferenceLine y={0} stroke={ui.border} />
            {plot.wtpLine && (
              <ReferenceLine segment={ce.wtpLine.map((p) => ({ x: p.dQ, y: p.dC }))} stroke={pal.reference} strokeWidth={1.5} strokeDasharray="7 4" ifOverflow="hidden" />
            )}
            <Scatter name="Iterations" data={pts} fill={pal.marker} legendType="none"
              shape={(p: { cx?: number; cy?: number }) => <Marker cx={p.cx} cy={p.cy} shape={plot.marker} size={plot.markerSize} color={pal.marker} opacity={plot.opacity} />} isAnimationActive={false} />
            {plot.ellipse && (
              <Scatter name="95% confidence ellipse" data={ce.ellipse.points} fill="none" legendType="none" line={{ stroke: ui.text, strokeWidth: 1.25 }} shape={() => <g />} isAnimationActive={false} />
            )}
            {plot.mean && (
              <Scatter name="Mean" data={[{ dQ: ce.meanDq, dC: ce.meanDc }]} fill={ui.text} legendType="none" shape={(p: { cx?: number; cy?: number }) => <MeanMarker cx={p.cx} cy={p.cy} />} isAnimationActive={false} />
            )}
            {plot.quadrants && <Customized component={QuadrantLabels} />}
          </ScatterChart>
        </ResponsiveContainer>
      </ChartBox>
      <Box title="Quadrant summary">
        <Table headers={['Quadrant', 'Iterations', '%']} rows={(['NE', 'SE', 'NW', 'SW'] as const).map((q) => [
          { NE: 'NE: more costly, more effective', SE: 'SE: dominant', NW: 'NW: dominated', SW: 'SW: cheaper, less effective' }[q],
          ce.quadrants[q].toLocaleString(), `${(ce.quadrantPct[q] * 100).toFixed(1)}%`,
        ])} />
        <Text size={200}>Mean ΔQ {num(ce.meanDq, 4)} · Mean ΔC {cur}{num(ce.meanDc, 0)} · ICER {ce.icer === null ? 'n/a' : `${cur}${num(ce.icer, 0)}/QALY`}</Text>
      </Box>
    </>
  );
}

export function CEACView({ data, wtp, payload, onExport, plot }: ViewProps) {
  const st = payload.settings;
  const pal = paletteOf(plot);
  const pts = useMemo(() => ceac(data, wtpGrid(st.wtpMin, st.wtpMax, st.wtpSteps)), [data, st]);
  const rows = pts.map((p) => ({ wtp: p.wtp, ceaf: p.ceaf, ...Object.fromEntries(p.probs.map((v, i) => [`s${i}`, v])) }));
  const margin = { top: 12, right: 20, bottom: 34, left: 20 };
  return (
    <ChartBox title="Cost-effectiveness acceptability curve (CEAC) and frontier (CEAF)" actions={<ExportBtn onClick={() => onExport('ceac')} />}>
      <ResponsiveContainer>
        <LineChart data={rows} margin={margin}>
          {plot.gridlines && <CartesianGrid {...gridProps} />}
          <XAxis dataKey="wtp" type="number" tickFormatter={k} domain={[st.wtpMin, st.wtpMax]} {...axisProps} label={axisLabel(`WTP (${st.currency}/QALY)`)} />
          <YAxis domain={[0, 1]} {...axisProps} label={axisLabel('Probability cost-effective', 'insideLeft')} />
          <Tooltip {...tooltipProps} formatter={(v: number) => v.toFixed(3)} />
          <Legend {...insideLegend(margin)} />
          {plot.wtpLine && <ReferenceLine x={wtp} stroke={pal.reference} strokeWidth={1.5} strokeDasharray="7 4" />}
          {data.strategies.map((s, i) => (
            <Line key={s} dataKey={`s${i}`} name={s} stroke={pal.series[i % pal.series.length]} strokeDasharray={pal.dashes[i % pal.dashes.length] || undefined} dot={false} strokeWidth={2} isAnimationActive={false} />
          ))}
          <Line dataKey="ceaf" name="CEAF (frontier)" stroke={pal.highlight} dot={false} strokeWidth={3.5} strokeOpacity={0.35} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </ChartBox>
  );
}

export function EVPIView({ data, wtp, payload, onExport, setStatus, plot }: ViewProps) {
  const st = payload.settings;
  const pal = paletteOf(plot);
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
  const margin = { top: 12, right: 20, bottom: 34, left: 26 };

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
      <ChartBox title={`${population ? 'Population' : 'Per-patient'} EVPI across WTP`} actions={<ExportBtn onClick={() => onExport('evpi')} />}>
        <ResponsiveContainer>
          <LineChart data={curve} margin={margin}>
            {plot.gridlines && <CartesianGrid {...gridProps} />}
            <XAxis dataKey="wtp" type="number" tickFormatter={k} {...axisProps} label={axisLabel(`WTP (${cur}/QALY)`)} />
            <YAxis tickFormatter={k} {...axisProps} label={axisLabel(`EVPI (${cur})`, 'insideLeft')} />
            <Tooltip {...tooltipProps} formatter={(v: number) => `${cur}${num(v, 2)}`} />
            <Legend {...insideLegend(margin)} />
            {plot.wtpLine && <ReferenceLine x={wtp} stroke={pal.reference} strokeWidth={1.5} strokeDasharray="7 4" />}
            <Line dataKey="evpi" name={population ? 'Population EVPI' : 'Per-patient EVPI'} stroke={pal.series[0]} dot={false} strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </ChartBox>
      <Box title="EVPPI parameter grouping">
        <Switch label={`Show population EVPI (effective population ${num(pop, 0)}, ${st.population.mode === 'range' ? 'year-by-year stream' : `${st.population.horizon ?? 1} yrs constant`}, disc. ${((st.population.discountRate ?? 0) * 100).toFixed(1)}%)`}
          checked={population} onChange={(_, d) => setPopulation(d.checked)} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', maxHeight: 140, overflow: 'auto' }}>
          {data.inputNames.map((n, j) => (
            <Checkbox key={j} label={n} checked={selected.includes(j)} onChange={(_, d) => setSelected((s) => (d.checked ? [...s, j] : s.filter((x) => x !== j)))} />
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input placeholder="Group name" value={name} onChange={(_, d) => setName(d.value)} />
          <Button appearance="outline" disabled={!selected.length} onClick={() => { setGroups((g) => [...g, { name: name || `Group ${g.length + 1}`, params: [...selected].sort((x, y) => x - y) }]); setSelected([]); setName(''); }}>Add group</Button>
          <Checkbox label="Include single parameters" checked={includeSingles} onChange={(_, d) => setIncludeSingles(!!d.checked)} />
          <Button appearance="primary" style={primaryButton} onClick={compute} disabled={busy}>{busy ? <Spinner size="tiny" /> : `Compute EVPPI at ${cur}${wtp.toLocaleString()}`}</Button>
        </div>
        {groups.length > 0 && (
          <Text size={200}>Groups: {groups.map((g, i) => (
            <span key={i} style={{ marginRight: 8 }}>
              <b>{g.name}</b> ({g.params.map((p) => data.inputNames[p]).join(', ')}) <Button size="small" appearance="subtle" aria-label={`Remove ${g.name}`} onClick={() => setGroups((x) => x.filter((_, k2) => k2 !== i))}>×</Button>
            </span>
          ))}</Text>
        )}
      </Box>
      {res && (
        <ChartBox title={`EVPPI at ${cur}${res.wtp.toLocaleString()}/QALY (${population ? 'population' : 'per patient'}; bars ± 1.96 bootstrap SE)`} h={Math.max(220, 28 * res.rows.length + 70)} actions={<ExportBtn onClick={() => onExport('evpi')} />}>
          <ResponsiveContainer>
            <BarChart data={res.rows.map((r) => ({ name: r.name, value: r.evppi * scale, err: 1.96 * r.se * scale }))} layout="vertical" margin={{ top: 8, left: 40, right: 24, bottom: 8 }}>
              {plot.gridlines && <CartesianGrid {...gridProps} horizontal={false} />}
              <XAxis type="number" tickFormatter={k} {...axisProps} />
              <YAxis type="category" dataKey="name" width={200} {...axisProps} />
              <Tooltip {...tooltipProps} formatter={(v: number) => `${cur}${num(v, 2)}`} />
              <Bar dataKey="value" name="EVPPI" fill={pal.bar} stroke={ui.border} strokeWidth={0.5} isAnimationActive={false}><ErrorBar dataKey="err" width={4} stroke={ui.text} direction="x" /></Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
      )}
    </>
  );
}

export function TornadoView({ data, wtp, a, b, payload, onExport, plot }: ViewProps) {
  const [sortBy, setSortBy] = useState<ProbTornadoSort>('spearman');
  const pal = paletteOf(plot);
  const rows = useMemo(() => probabilisticTornado(data.inputs, data.inputNames, inmb(data, wtp, a, b), sortBy).slice(0, 15), [data, wtp, a, b, sortBy]);
  const ow = payload.oneWay;
  const cur = payload.settings.currency;
  const metric = (r: (typeof rows)[number]) => (sortBy === 'spearman' ? r.spearman : sortBy === 'beta' ? r.beta : r.swing);
  const margin = { top: 12, left: 60, right: 24, bottom: 8 };
  return (
    <>
      <Box>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Text weight="semibold">Probabilistic measure:</Text>
          <Dropdown value={{ spearman: 'Spearman rank correlation', beta: 'Standardised regression β', swing: 'Mapped value swing (decile means)' }[sortBy]} selectedOptions={[sortBy]}
            onOptionSelect={(_, d) => setSortBy(d.optionValue as ProbTornadoSort)}>
            <Option value="spearman">Spearman rank correlation</Option>
            <Option value="beta">Standardised regression β</Option>
            <Option value="swing">Mapped value swing (decile means)</Option>
          </Dropdown>
        </div>
      </Box>
      <ChartBox title={`Probabilistic tornado: INMB at ${cur}${wtp.toLocaleString()} (${data.strategies[b]} vs ${data.strategies[a]})`} h={Math.max(240, 26 * rows.length + 60)} actions={<ExportBtn onClick={() => onExport('tornado')} />}>
        <ResponsiveContainer>
          <BarChart data={rows.map((r) => ({ name: r.name, v: metric(r) }))} layout="vertical" margin={margin}>
            {plot.gridlines && <CartesianGrid {...gridProps} horizontal={false} />}
            <XAxis type="number" tickFormatter={sortBy === 'swing' ? k : undefined} {...axisProps} />
            <YAxis type="category" dataKey="name" width={190} {...axisProps} />
            <Tooltip {...tooltipProps} formatter={(v: number) => num(v, 3)} />
            <ReferenceLine x={0} stroke={ui.text} />
            <Bar dataKey="v" name={sortBy} fill={pal.bar} stroke={ui.border} strokeWidth={0.5} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </ChartBox>
      {ow ? (
        <ChartBox title={`Deterministic one-way tornado (95% interval; base INMB ${cur}${num(ow.baseValue, 0)})`} h={Math.max(240, 26 * Math.min(15, ow.rows.length) + 60)} actions={<ExportBtn onClick={() => onExport('tornado')} />}>
          <ResponsiveContainer>
            <BarChart data={ow.rows.slice(0, 15).map((r) => ({ name: r.name, low: r.outLow - ow.baseValue, high: r.outHigh - ow.baseValue }))} layout="vertical" stackOffset="sign" margin={margin}>
              {plot.gridlines && <CartesianGrid {...gridProps} horizontal={false} />}
              <XAxis type="number" tickFormatter={k} {...axisProps} />
              <YAxis type="category" dataKey="name" width={190} {...axisProps} />
              <Tooltip {...tooltipProps} formatter={(v: number) => `${cur}${num(v, 0)}`} />
              <Legend {...insideLegend(margin)} />
              <ReferenceLine x={0} stroke={ui.text} />
              <Bar dataKey="low" name="Input at P2.5" fill={pal.bar} stroke={ui.border} strokeWidth={0.5} stackId="t" isAnimationActive={false} />
              <Bar dataKey="high" name="Input at P97.5" fill={pal.bar2} stroke={ui.border} strokeWidth={0.5} stackId="t" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </ChartBox>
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

export function DistributionsView({ data, wtp, a, b, payload, scenario, onExport, plot }: ViewProps) {
  const pal = paletteOf(plot);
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
      <Box>
        <Dropdown value={v.name} selectedOptions={[String(sel)]} onOptionSelect={(_, d) => setSel(Number(d.optionValue))} aria-label="Variable">
          {vars.map((x, i) => <Option key={i} value={String(i)}>{x.name}</Option>)}
        </Dropdown>
      </Box>
      <ChartBox title={`Distribution: ${v.name}`} actions={<ExportBtn onClick={() => onExport('distributions')} />}>
        <ResponsiveContainer>
          <BarChart data={histogram(v.values)} margin={{ top: 12, right: 20, bottom: 8, left: 8 }} barCategoryGap={1}>
            {plot.gridlines && <CartesianGrid {...gridProps} vertical={false} />}
            <XAxis dataKey="x" tickFormatter={k} {...axisProps} />
            <YAxis {...axisProps} />
            <Tooltip {...tooltipProps} labelFormatter={(x: number) => num(x)} />
            <ReferenceLine x={stats.mean} stroke={pal.reference} strokeWidth={1.5} strokeDasharray="7 4" label={{ value: 'Mean', position: 'top', fill: ui.text, fontSize: 11 }} />
            <Bar dataKey="count" name="Iterations" fill={pal.bar} stroke={ui.border} strokeWidth={0.5} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </ChartBox>
      <Box title="Summary statistics">
        <Table headers={['Mean', 'SD', 'P2.5', 'Median', 'P97.5', 'Min', 'Max', 'Skew', 'Ex. kurtosis']}
          rows={[[stats.mean, stats.sd, stats.percentiles['p2.5'], stats.median, stats.percentiles['p97.5'], stats.min, stats.max, stats.skewness, stats.kurtosis].map((x) => num(x, 4))]} />
      </Box>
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
      <Box title="R Validation Bundle">
        <Text size={200}>
          Downloads <code>chehta_psa_validation_data.csv</code> (exact in-memory inputs, costs, QALYs and NMB at {st.currency}{wtp.toLocaleString()}) and
          <code> validate_chehta_psa.R</code> (seed {payload.results.seed}, distribution specs, WTP sweep, population, EVPPI groups). Run with <code>Rscript validate_chehta_psa.R</code>.
        </Text>
        <Button appearance="primary" icon={<ArrowDownload20Regular />} style={{ ...primaryButton, alignSelf: 'start' }}
          onClick={() => { try { downloadValidationBundle(ctx); setStatus('R validation bundle downloaded (2 files).'); } catch (e) { setStatus(String(e)); } }}>
          Download R validation bundle
        </Button>
      </Box>
      <Box title="Export raw simulation data">
        <Text size={200}>Raw draws ({payload.results.iterations.toLocaleString()} iterations × {payload.results.inputs.length + payload.results.outputs.length} columns) stay in memory until you export them.</Text>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button appearance="outline" icon={<TableSimple20Regular />} onClick={() => onExport('raw')}>Export Raw Sim Data to Sheet</Button>
          <Button appearance="outline" icon={<ArrowDownload20Regular />} onClick={() => {
            const t = rawDataTable(payload.results, scenario);
            downloadText(`chehta_psa_raw_${payload.results.scenarios[scenario].label.replace(/\s+/g, '')}.csv`, toCsv(t.headers, t.rows), 'text/csv');
          }}>Download raw CSV</Button>
          {(['distributions', 'tornado', 'ceplane', 'ceac', 'evpi'] as ReportKind[]).map((kind) => (
            <Button key={kind} size="small" appearance="subtle" onClick={() => onExport(kind)}>Export {kind} report</Button>
          ))}
        </div>
      </Box>
    </>
  );
}
