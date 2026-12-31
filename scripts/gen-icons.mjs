/**
 * Ribbon / add-in icon generator.
 *
 * Simple monochrome line-art on a 24-unit grid: #111111 strokes, round caps and joins, no fills,
 * 100% transparent background. Each icon is written as an SVG source plus PNGs at the Office
 * add-in sizes. Stroke widths are set per raster size so the rendered line is 1.5 px at 16×16 and
 * 2 px at 32×32; the 80×80 asset is the high-DPI (2.5×) version of the 32 px button, so it keeps
 * the same 2 px-at-32 proportion.
 *
 *   node scripts/gen-icons.mjs        → public/assets/icons/*.svg, *-16.png, *-32.png, *-80.png
 */
import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const INK = '#111111';
const OUT = 'public/assets/icons';

/** Icon bodies (24×24 viewBox). Only stroked shapes — never fills. */
export const ICONS = {
  distribution: `<path d="M3 19.5H21"/><path d="M3 18C7 18 8.2 5 12 5S17 18 21 18"/><path d="M12 5V19.5" stroke-dasharray="1.5 2"/>`,
  output: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.75"/><circle cx="12" cy="12" r="1"/>`,
  correlation: `<rect x="3.5" y="3.5" width="17" height="17" rx="1"/><path d="M9.17 3.5V20.5M14.83 3.5V20.5M3.5 9.17H20.5M3.5 14.83H20.5"/><circle cx="6.33" cy="6.33" r="0.6"/><circle cx="12" cy="12" r="0.6"/><circle cx="17.67" cy="17.67" r="0.6"/>`,
  simtable: `<rect x="3" y="4.5" width="18" height="15" rx="1"/><path d="M3 9H21M3 12.5H21M3 16H21M8.5 4.5V19.5"/>`,
  scenarios: `<circle cx="4.5" cy="12" r="1.75"/><path d="M6.25 12H9.5"/><path d="M9.5 12L14.5 6H20.5M9.5 12H20.5M9.5 12L14.5 18H20.5"/><path d="M18.5 4L20.5 6L18.5 8M18.5 10L20.5 12L18.5 14M18.5 16L20.5 18L18.5 20"/>`,
  settings: `<path d="M3 6H6M10 6H21M3 12H13M17 12H21M3 18H8M12 18H21"/><circle cx="8" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>`,
  preflight: `<rect x="5" y="4.5" width="14" height="16.5" rx="1.5"/><rect x="9" y="2.75" width="6" height="3.5" rx="1"/><path d="M8.75 13.25L11 15.5L15.5 11"/>`,
  simulate: `<path d="M8 4.75L19 12L8 19.25Z"/>`,
  dashboard: `<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 8H21M9.5 8V21M9.5 14.5H21"/>`,
  ceplane: `<path d="M12 3V21M3 12H21"/><path d="M15 6.5H18M16.5 5V8M17 10.5H20M18.5 9V12M5.5 16H8.5M7 14.5V17.5"/>`,
  ceac: `<path d="M4 3V20H21"/><path d="M5.5 18C11.5 18 11 6.5 20 6.5"/>`,
  evpi: `<path d="M3 20.5H21"/><rect x="4.5" y="13" width="3.5" height="7.5" rx="0.5"/><rect x="10.25" y="8.5" width="3.5" height="12" rx="0.5"/><rect x="16" y="4" width="3.5" height="16.5" rx="0.5"/>`,
  tornado: `<path d="M12 2.5V21.5"/><rect x="3.5" y="4" width="17" height="3" rx="0.5"/><rect x="6" y="9" width="11.5" height="3" rx="0.5"/><rect x="8.5" y="14" width="6.5" height="3" rx="0.5"/>`,
  exportSheet: `<rect x="3" y="3" width="11.5" height="18" rx="1"/><path d="M3 8H14.5M3 13H9.5M3 18H9.5M8 3V21"/><path d="M11.5 15.5H21M18 12.5L21 15.5L18 18.5"/>`,
  rBundle: `<path d="M12 2.75L19.5 5.75V11C19.5 15.9 16.3 19.6 12 21.25C7.7 19.6 4.5 15.9 4.5 11V5.75Z"/><path d="M8.75 12L11 14.25L15.5 9.75"/>`,
  briggs: `<path d="M12 6.5C10 4.9 6.5 4.3 3 4.75V18.5C6.5 18.1 10 18.7 12 20.25C14 18.7 17.5 18.1 21 18.5V4.75C17.5 4.3 14 4.9 12 6.5Z"/><path d="M12 6.5V20.25"/>`,
  about: `<circle cx="12" cy="12" r="9"/><path d="M12 11V16.75"/><path d="M12 7.6V7.7"/>`,
  /** Add-in (store / Home-tab) icon: CEAC curve over observation crosses. */
  app: `<path d="M4 3V20H21"/><path d="M5.5 18C11.5 18 11 6.5 20 6.5"/><path d="M13.5 15H16.5M15 13.5V16.5M17.5 11.5H20.5M19 10V13"/>`,
};

const STROKE_PX = { 16: 1.5, 32: 2, 80: 5 };
const svg = (body, strokeUnits) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${INK}" stroke-width="${strokeUnits}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`;

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) unlinkSync(`${OUT}/${f}`);
for (const [name, body] of Object.entries(ICONS)) {
  writeFileSync(`${OUT}/${name}.svg`, svg(body, 1.5)); // source at 2 px-per-32 weight
  for (const [size, px] of Object.entries(STROKE_PX)) {
    const units = (px * 24) / Number(size);
    const png = new Resvg(svg(body, +units.toFixed(3)), { fitTo: { mode: 'width', value: Number(size) }, background: 'rgba(0,0,0,0)' }).render().asPng();
    writeFileSync(`${OUT}/${name}-${size}.png`, png);
  }
}
console.log(`Wrote ${Object.keys(ICONS).length} icons × (svg + 3 png) to ${OUT}`);
