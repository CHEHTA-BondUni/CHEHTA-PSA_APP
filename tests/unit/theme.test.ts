import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PALETTES, appTheme, ui } from '../../src/theme/theme';
import { DEFAULT_PLOT_OPTIONS, normalizePlotOptions } from '../../src/theme/plotOptions';
import { seriesStyle } from '../../src/exports/excelExporter';
import { PNG } from './pngHeader';

const root = join(__dirname, '..', '..');

describe('single light theme', () => {
  it('uses white surfaces, black text and dark-grey borders', () => {
    expect(appTheme.colorNeutralBackground1).toBe('#FFFFFF');
    expect(appTheme.colorNeutralForeground1).toBe('#000000');
    expect(appTheme.colorNeutralStroke1).toBe('#4B5563');
    expect(appTheme.colorNeutralForegroundOnBrand).toBe('#000000'); // no white-on-dark primary buttons
  });
  it('has no dark-mode code left in src/', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
    walk(join(root, 'src'));
    const hits = files.filter((f) => /createDarkTheme|prefersDark|bondDarkTheme|prefers-color-scheme/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});

describe('plot options', () => {
  it('defaults: all overlays on, solid "+" markers, monochrome', () => {
    expect(DEFAULT_PLOT_OPTIONS).toMatchObject({ wtpLine: true, ellipse: true, mean: true, gridlines: true, quadrants: true, marker: 'plus', opacity: 1, palette: 'monochrome' });
    expect(PALETTES.monochrome.marker).toBe('#111111');
  });
  it('normalises corrupt stored values', () => {
    expect(normalizePlotOptions({ marker: 'star', markerSize: 99, opacity: -1, palette: 'neon', ellipse: false })).toEqual({ ...DEFAULT_PLOT_OPTIONS, markerSize: 14, opacity: 0.1, ellipse: false });
    expect(normalizePlotOptions(null)).toEqual(DEFAULT_PLOT_OPTIONS);
  });
  it('Excel scatter series mirror the dashboard marker settings', () => {
    const spec = { type: 'scatter' as const, title: 'CE', xCol: 0, yCols: [1], xTitle: 'x', yTitle: 'y' };
    expect(seriesStyle(spec, 0, DEFAULT_PLOT_OPTIONS)).toMatchObject({ color: '#111111', markerStyle: 'Plus', markerFill: '#111111', markerSize: 6 });
    expect(seriesStyle(spec, 0, { ...DEFAULT_PLOT_OPTIONS, marker: 'circle', palette: 'okabeIto' })).toMatchObject({ markerStyle: 'Circle', markerFill: ui.bg });
    const line = { ...spec, type: 'line' as const, yCols: [1, 2] };
    expect(seriesStyle(line, 1, DEFAULT_PLOT_OPTIONS).lineStyle).toBe('Dash');
  });
});

describe('ribbon icons', () => {
  const xml = readFileSync(join(root, 'manifest.xml'), 'utf8');
  it('every button has its own resids and every image URL exists under the Pages base', () => {
    const controls = [...xml.matchAll(/<Control xsi:type="Button" id="Btn\.([A-Za-z]+)">[\s\S]*?<\/Control>/g)];
    expect(controls).toHaveLength(17);
    const sets = controls.map((c) => [...c[0].matchAll(/resid="(Icon\.[^"]+)"/g)].map((m) => m[1]).join());
    expect(new Set(sets).size).toBe(17);
    const urls = [...xml.matchAll(/<bt:Image id="[^"]+" DefaultValue="([^"]+)"/g)].map((m) => m[1]);
    expect(urls.length).toBe(66);
    for (const u of [...urls, ...[...xml.matchAll(/IconUrl DefaultValue="([^"]+)"/g)].map((m) => m[1])]) {
      expect(u.startsWith('https://chehta-bonduni.github.io/CHEHTA-PSA_APP/assets/icons/')).toBe(true);
      const file = join(root, 'public', u.replace('https://chehta-bonduni.github.io/CHEHTA-PSA_APP/', ''));
      expect(existsSync(file), file).toBe(true);
      const size = Number(/-(\d+)\.png$/.exec(u)![1]);
      expect(PNG.size(readFileSync(file))).toEqual({ width: size, height: size, alpha: true });
    }
  });
  it('icons are transparent line art (no solid squares)', () => {
    const dir = join(root, 'public', 'assets', 'icons');
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.svg'))) {
      const svg = readFileSync(join(dir, f), 'utf8');
      expect(svg).toContain('fill="none"');
      expect(svg).toContain('stroke="#111111"');
      expect(svg).not.toMatch(/fill="#/);
    }
    expect(existsSync(join(root, 'public', 'assets', 'icon-32.png'))).toBe(false);
  });
});
