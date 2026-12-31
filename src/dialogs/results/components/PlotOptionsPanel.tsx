/** Collapsible "Plot Options" panel: overlay toggles, marker shape/size/opacity, palette. */
import { Button, Checkbox, Dropdown, Label, Option, Slider } from '@fluentui/react-components';
import { borderBox, PALETTES, ui, type PaletteId } from '../../../theme/theme';
import { DEFAULT_PLOT_OPTIONS, MARKER_LABELS, type MarkerShape, type PlotOptions } from '../../../theme/plotOptions';

const OVERLAYS: [keyof PlotOptions, string][] = [
  ['wtpLine', 'WTP threshold line'], ['ellipse', '95% confidence ellipse'], ['mean', 'Mean point'],
  ['gridlines', 'Gridlines'], ['quadrants', 'Quadrant labels'],
];

function Swatches({ id }: { id: PaletteId }) {
  return (
    <span aria-hidden style={{ display: 'inline-flex', gap: 2, marginRight: 6, verticalAlign: 'middle' }}>
      {PALETTES[id].series.slice(0, 4).map((c) => <span key={c} style={{ width: 10, height: 10, background: c, border: `1px solid ${ui.border}` }} />)}
    </span>
  );
}

export function PlotOptionsPanel({ value, onChange }: { value: PlotOptions; onChange: (o: PlotOptions) => void }) {
  const set = <K extends keyof PlotOptions>(k: K, v: PlotOptions[K]) => onChange({ ...value, [k]: v });
  const group = { display: 'flex', flexDirection: 'column' as const, gap: 4, minWidth: 180 };
  const title = { fontWeight: 700, fontSize: 12, color: ui.text, textTransform: 'uppercase' as const, letterSpacing: 0.4 };
  return (
    <section id="plot-options" aria-label="Plot options" style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 28px', padding: '10px 20px', background: ui.bg, borderBottom: borderBox }}>
      <div style={group}>
        <span style={title}>CE plane overlays</span>
        {OVERLAYS.map(([k, l]) => (
          <Checkbox key={k} label={l} checked={value[k] as boolean} onChange={(_, d) => set(k, !!d.checked as never)} />
        ))}
      </div>
      <div style={group}>
        <span style={title}>Markers</span>
        <Label htmlFor="po-marker">Shape</Label>
        <Dropdown id="po-marker" value={MARKER_LABELS[value.marker]} selectedOptions={[value.marker]} onOptionSelect={(_, d) => set('marker', d.optionValue as MarkerShape)}>
          {(Object.keys(MARKER_LABELS) as MarkerShape[]).map((m) => <Option key={m} value={m} text={MARKER_LABELS[m]}>{MARKER_LABELS[m]}</Option>)}
        </Dropdown>
        <Label htmlFor="po-size">Size: {value.markerSize}px</Label>
        <Slider id="po-size" min={2} max={14} step={1} value={value.markerSize} onChange={(_, d) => set('markerSize', d.value)} />
        <Label htmlFor="po-opacity">Opacity: {Math.round(value.opacity * 100)}%</Label>
        <Slider id="po-opacity" min={10} max={100} step={5} value={Math.round(value.opacity * 100)} onChange={(_, d) => set('opacity', d.value / 100)} />
      </div>
      <div style={group}>
        <span style={title}>Palette</span>
        <Dropdown aria-label="Palette" value={PALETTES[value.palette].label} selectedOptions={[value.palette]} onOptionSelect={(_, d) => set('palette', d.optionValue as PaletteId)}>
          {(Object.keys(PALETTES) as PaletteId[]).map((p) => <Option key={p} value={p} text={PALETTES[p].label}><Swatches id={p} />{PALETTES[p].label}</Option>)}
        </Dropdown>
        <span style={{ fontSize: 12, color: ui.muted, maxWidth: 220 }}>Applies to every dashboard chart and to charts exported to _PSA_Report_* sheets.</span>
        <Button appearance="outline" size="small" style={{ alignSelf: 'start', marginTop: 4 }} onClick={() => onChange({ ...DEFAULT_PLOT_OPTIONS })}>Reset to defaults</Button>
      </div>
    </section>
  );
}
