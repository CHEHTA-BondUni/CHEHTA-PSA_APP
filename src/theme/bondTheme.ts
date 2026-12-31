import {
  createDarkTheme,
  createLightTheme,
  type BrandVariants,
  type Theme,
} from '@fluentui/react-components';

/** Official brand tokens — single source of truth for colours. */
export const bond = {
  navy: '#003663',
  gold: '#F1B821',
  /** Text to use on gold backgrounds (accessibility). */
  onGold: '#003663',
  white: '#FFFFFF',
} as const;

/**
 * Colourblind-safe chart palette (Okabe–Ito derived) led by Bond Navy & Gold.
 * Order: primary series, secondary/WTP, then supporting series.
 */
export const chartPalette = [
  bond.navy,
  bond.gold,
  '#0072B2',
  '#009E73',
  '#D55E00',
  '#CC79A7',
  '#56B4E9',
] as const;

/** 16-step Fluent brand ramp centred on Bond Navy (#003663 at step 80). */
const bondBrand: BrandVariants = {
  10: '#00080F',
  20: '#00142A',
  30: '#001E3E',
  40: '#00274F',
  50: '#002E5B',
  60: '#00335F',
  70: '#003561',
  80: '#003663',
  90: '#1A4C77',
  100: '#33628A',
  110: '#4D789D',
  120: '#668EB0',
  130: '#80A4C3',
  140: '#99BAD6',
  150: '#B3D0E9',
  160: '#CCE5FB',
};

export const bondLightTheme: Theme = { ...createLightTheme(bondBrand) };
export const bondDarkTheme: Theme = {
  ...createDarkTheme(bondBrand),
  colorBrandForeground1: bondBrand[130],
  colorBrandForeground2: bondBrand[140],
};

/** Detect Excel dark/light via Office theme when available, else OS preference. */
export function prefersDark(): boolean {
  try {
    const t = (Office as unknown as { context?: { officeTheme?: { bodyBackgroundColor?: string } } })
      .context?.officeTheme;
    if (t?.bodyBackgroundColor) {
      const hex = t.bodyBackgroundColor.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return 0.299 * r + 0.587 * g + 0.114 * b < 128;
    }
  } catch {
    /* outside Office */
  }
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}
