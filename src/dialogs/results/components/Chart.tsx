/** Shared dashboard chart chrome: boxed white canvas, shaded header bar, inside legend, axis styling, markers. */
import type { ReactNode } from 'react';
import { borderBox, headerBar, ui } from '../../../theme/theme';
import type { MarkerShape } from '../../../theme/plotOptions';

/** Chart card: shaded #F3F4F6 header with bold black title, dark-grey divider, white boxed plot. */
export function ChartBox({ title, actions, children, h = 340 }: { title: string; actions?: ReactNode; children: ReactNode; h?: number }) {
  return (
    <section style={{ border: borderBox, background: ui.bg, borderRadius: 4, marginBottom: 16, overflow: 'hidden' }}>
      <header style={{ ...headerBar, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 12px', fontSize: 14 }}>
        <span>{title}</span>
        {actions && <div style={{ display: 'flex', gap: 6, fontWeight: 400 }}>{actions}</div>}
      </header>
      <div style={{ width: '100%', height: h, padding: '8px 8px 4px', boxSizing: 'border-box', background: ui.bg }}>{children}</div>
    </section>
  );
}

/** Card for non-chart content using the same box + header language. */
export function Box({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section style={{ border: borderBox, background: ui.bg, borderRadius: 4, marginBottom: 16, overflow: 'hidden' }}>
      {title && (
        <header style={{ ...headerBar, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 12px', fontSize: 14 }}>
          <span>{title}</span>{actions}
        </header>
      )}
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>{children}</div>
    </section>
  );
}

/** Recharts <Legend> props that place the legend inside the plot area (top-right). */
export const insideLegend = (margin: { top: number; right: number }, extraTop = 0) => ({
  verticalAlign: 'top' as const,
  align: 'right' as const,
  layout: 'vertical' as const,
  iconSize: 12,
  formatter: (value: string) => <span style={{ color: ui.text }}>{value}</span>,
  wrapperStyle: {
    top: margin.top + 6 + extraTop, right: margin.right + 8, width: 'auto', background: ui.bg, border: borderBox,
    borderRadius: 3, padding: '3px 8px', fontSize: 12, lineHeight: '17px', color: ui.text,
  },
});

/** Axis props: black ticks/labels, dark-grey axis lines. */
export const axisProps = {
  stroke: ui.border,
  tick: { fill: ui.text, fontSize: 12 },
  tickLine: { stroke: ui.border },
};
export const axisLabel = (value: string, position: 'bottom' | 'insideLeft' = 'bottom') =>
  ({ value, position, angle: position === 'insideLeft' ? -90 : 0, fill: ui.text, fontSize: 12, fontWeight: 600, ...(position === 'insideLeft' ? { style: { textAnchor: 'middle' } } : {}) });

export const gridProps = { stroke: ui.grid, strokeDasharray: undefined as string | undefined, vertical: true };

export const tooltipProps = {
  contentStyle: { background: ui.bg, border: borderBox, borderRadius: 3, color: ui.text, fontSize: 12 },
  labelStyle: { color: ui.text, fontWeight: 600 },
  itemStyle: { color: ui.text },
};

/** SVG observation marker (CE plane). Crisp, non-scaling 1.5 px strokes. */
export function Marker({ cx, cy, shape, size, color, opacity }: { cx?: number; cy?: number; shape: MarkerShape; size: number; color: string; opacity: number }) {
  if (cx === undefined || cy === undefined || !Number.isFinite(cx) || !Number.isFinite(cy)) return null;
  const r = size / 2;
  const sw = 1.5;
  switch (shape) {
    case 'plus':
      return <path d={`M${cx - r},${cy}H${cx + r}M${cx},${cy - r}V${cy + r}`} stroke={color} strokeWidth={sw} strokeOpacity={opacity} shapeRendering="crispEdges" />;
    case 'cross':
      return <path d={`M${cx - r},${cy - r}L${cx + r},${cy + r}M${cx - r},${cy + r}L${cx + r},${cy - r}`} stroke={color} strokeWidth={sw} strokeOpacity={opacity} />;
    case 'dot':
      return <circle cx={cx} cy={cy} r={Math.max(1, r * 0.7)} fill={color} fillOpacity={opacity} />;
    case 'circle':
      return <circle cx={cx} cy={cy} r={Math.max(1.5, r * 0.8)} fill="none" stroke={color} strokeWidth={sw * 0.8} strokeOpacity={opacity} />;
  }
}

/** Mean marker: solid black diamond with a crisp white outline so it stands out over "+" clusters. */
export function MeanMarker({ cx, cy, color = ui.text }: { cx?: number; cy?: number; color?: string }) {
  if (cx === undefined || cy === undefined) return null;
  const r = 8;
  return <path data-testid="ce-mean" d={`M${cx},${cy - r}L${cx + r},${cy}L${cx},${cy + r}L${cx - r},${cy}Z`} fill={color} stroke={ui.bg} strokeWidth={2} strokeLinejoin="miter" />;
}
