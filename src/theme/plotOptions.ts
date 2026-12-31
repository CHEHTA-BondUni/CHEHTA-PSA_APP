/** User-editable chart options shared by the Results Dashboard and the Excel report exporter. */
import { PALETTES, type ChartPalette, type PaletteId } from './theme';

export type MarkerShape = 'plus' | 'cross' | 'dot' | 'circle';

export interface PlotOptions {
  /** CE-plane overlays (all on by default). */
  wtpLine: boolean;
  ellipse: boolean;
  mean: boolean;
  gridlines: boolean;
  quadrants: boolean;
  marker: MarkerShape;
  /** Marker size in px (2–14). */
  markerSize: number;
  /** Marker opacity (0.1–1). */
  opacity: number;
  palette: PaletteId;
}

export const DEFAULT_PLOT_OPTIONS: PlotOptions = {
  wtpLine: true, ellipse: true, mean: true, gridlines: true, quadrants: true,
  marker: 'plus', markerSize: 6, opacity: 1, palette: 'monochrome',
};

export const MARKER_LABELS: Record<MarkerShape, string> = { plus: '+  Plus', cross: '×  Cross', dot: '•  Dot', circle: '○  Circle' };

export const PLOT_OPTIONS_KEY = 'chehta.plotOptions.v1';

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Validate anything (e.g. parsed localStorage JSON) into complete PlotOptions. */
export function normalizePlotOptions(raw: unknown): PlotOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof PlotOptions, unknown>>;
  const d = DEFAULT_PLOT_OPTIONS;
  const bool = (k: 'wtpLine' | 'ellipse' | 'mean' | 'gridlines' | 'quadrants') => (typeof o[k] === 'boolean' ? (o[k] as boolean) : d[k]);
  return {
    wtpLine: bool('wtpLine'), ellipse: bool('ellipse'), mean: bool('mean'), gridlines: bool('gridlines'), quadrants: bool('quadrants'),
    marker: (['plus', 'cross', 'dot', 'circle'] as const).includes(o.marker as MarkerShape) ? (o.marker as MarkerShape) : d.marker,
    markerSize: clamp(o.markerSize, 2, 14, d.markerSize),
    opacity: clamp(o.opacity, 0.1, 1, d.opacity),
    palette: (o.palette as PaletteId) in PALETTES ? (o.palette as PaletteId) : d.palette,
  };
}

export function loadPlotOptions(): PlotOptions {
  try { return normalizePlotOptions(JSON.parse(globalThis.localStorage?.getItem(PLOT_OPTIONS_KEY) ?? 'null')); } catch { return { ...DEFAULT_PLOT_OPTIONS }; }
}

export function savePlotOptions(o: PlotOptions): void {
  try { globalThis.localStorage?.setItem(PLOT_OPTIONS_KEY, JSON.stringify(o)); } catch { /* storage unavailable */ }
}

export const paletteOf = (o: PlotOptions): ChartPalette => PALETTES[o.palette];
