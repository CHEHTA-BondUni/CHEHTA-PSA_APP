/**
 * CHEHTA-PSA_APP visual system — a single light White / Black / Dark-Grey theme.
 * There is deliberately no dark mode and no theme toggle.
 */
import { createLightTheme, type BrandVariants, type Theme } from '@fluentui/react-components';

/** Core UI tokens — single source of truth for every surface, border and text colour. */
export const ui = {
  bg: '#FFFFFF',
  text: '#000000',
  ink: '#111111',
  border: '#4B5563',
  header: '#F3F4F6',
  grid: '#E5E7EB',
  muted: '#4B5563',
} as const;

export const borderBox = `1px solid ${ui.border}`;

/** Shaded header bar used for dashboard headers, table headers and active tabs. */
/** Extra styling for primary buttons (Fluent primary has no border). */
export const primaryButton = { border: `1px solid ${ui.border}`, fontWeight: 700 } as const;

export const headerBar = { background: ui.header, color: ui.text, fontWeight: 700, borderBottom: borderBox } as const;

/** Bond University brand colours — used only by the optional "Navy Accent" palette and R plots. */
export const brand = { navy: '#003663', gold: '#F1B821' } as const;

/** Neutral charcoal ramp: primary buttons, checkboxes and focus states render black/charcoal. */
const greyRamp: BrandVariants = {
  10: '#000000', 20: '#050505', 30: '#0A0A0A', 40: '#0D0D0D', 50: '#0F0F0F', 60: '#101010', 70: '#374151', 80: '#111111',
  90: '#1F2937', 100: '#374151', 110: '#4B5563', 120: '#6B7280', 130: '#9CA3AF', 140: '#D1D5DB', 150: '#E5E7EB', 160: '#F3F4F6',
};

export const appTheme: Theme = {
  ...createLightTheme(greyRamp),
  colorNeutralBackground1: ui.bg,
  colorNeutralBackground1Hover: ui.header,
  colorNeutralBackground1Selected: ui.header,
  colorNeutralBackground2: ui.bg,
  colorNeutralBackground3: ui.header,
  colorNeutralBackground4: ui.bg,
  colorNeutralForeground1: ui.text,
  colorNeutralForeground2: ui.text,
  colorNeutralForeground3: ui.text,
  colorNeutralForeground4: ui.muted,
  colorBrandForeground1: ui.text,
  colorBrandForeground2: ui.text,
  colorBrandForegroundLink: ui.text,
  colorNeutralStroke1: ui.border,
  colorNeutralStroke2: ui.border,
  colorNeutralStroke3: ui.grid,
  colorNeutralStrokeAccessible: ui.border,
  colorSubtleBackgroundHover: ui.header,
  colorSubtleBackgroundSelected: ui.header,
  // Primary buttons: shaded light-grey with black text (no white-on-dark text anywhere).
  colorBrandBackground: ui.header,
  colorBrandBackgroundHover: ui.grid,
  colorBrandBackgroundPressed: '#D1D5DB',
  colorBrandBackgroundSelected: ui.grid,
  colorNeutralForegroundOnBrand: ui.text,
  shadow2: 'none',
  shadow4: 'none',
};

// ---------------------------------------------------------------- chart palettes

export type PaletteId = 'monochrome' | 'navy' | 'okabeIto';

export interface ChartPalette {
  id: PaletteId;
  label: string;
  /** Series colours in order. */
  series: string[];
  /** Dash patterns per series (monochrome distinguishes series by line style). */
  dashes: string[];
  /** Observation markers (CE-plane points). */
  marker: string;
  /** Bars and areas. */
  bar: string;
  /** Second bar series (e.g. P97.5 in the one-way tornado). */
  bar2: string;
  /** Reference lines (WTP threshold, mean). */
  reference: string;
  /** Frontier / highlight line (CEAF). */
  highlight: string;
}

export const PALETTES: Record<PaletteId, ChartPalette> = {
  monochrome: {
    id: 'monochrome', label: 'Monochrome',
    series: ['#111111', '#4B5563', '#000000', '#6B7280', '#374151', '#9CA3AF', '#1F2937'],
    dashes: ['', '6 3', '2 3', '8 3 2 3', '10 4', '1 2', '4 2 1 2'],
    marker: '#111111', bar: '#374151', bar2: '#9CA3AF', reference: '#374151', highlight: '#000000',
  },
  navy: {
    id: 'navy', label: 'Navy Accent',
    series: [brand.navy, '#111111', '#6B7280', '#4D789D', '#374151', '#99BAD6', '#9CA3AF'],
    dashes: ['', '', '6 3', '', '2 3', '', '8 3 2 3'],
    marker: brand.navy, bar: brand.navy, bar2: '#9CA3AF', reference: '#111111', highlight: '#000000',
  },
  okabeIto: {
    id: 'okabeIto', label: 'Colorblind-Safe',
    // Okabe & Ito (2008) colour-universal-design palette.
    series: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000'],
    dashes: ['', '', '', '', '', '', ''],
    marker: '#000000', bar: '#0072B2', bar2: '#E69F00', reference: '#D55E00', highlight: '#000000',
  },
};
