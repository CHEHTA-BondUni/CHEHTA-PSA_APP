/** Cost-effectiveness plane: incremental scatter, quadrants, WTP line and 95% confidence ellipse. */
import type { PsaData } from './psaData';

export interface CePoint { dQ: number; dC: number }
export interface Quadrants {
  /** More effective, more costly. */
  NE: number;
  /** Less effective, more costly (dominated). */
  NW: number;
  /** More effective, less costly (dominant). */
  SE: number;
  /** Less effective, less costly. */
  SW: number;
}

export interface Ellipse { cx: number; cy: number; a: number; b: number; angle: number; points: CePoint[] }

export interface CePlane {
  points: CePoint[];
  quadrants: Quadrants;
  quadrantPct: Quadrants;
  meanDq: number;
  meanDc: number;
  /** Null when mean ΔQALY is 0 (ICER undefined). */
  icer: number | null;
  ellipse: Ellipse;
  wtpLine: CePoint[];
}

/** χ²₂ 95% quantile. */
export const CHI2_2_95 = 5.991464547107979;

export function confidenceEllipse(points: CePoint[], level = CHI2_2_95, nPts = 100): Ellipse {
  const n = points.length;
  const cx = points.reduce((s, p) => s + p.dQ, 0) / n, cy = points.reduce((s, p) => s + p.dC, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of points) { const dx = p.dQ - cx, dy = p.dC - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= n - 1; syy /= n - 1; sxy /= n - 1;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
  const angle = Math.abs(sxy) < 1e-300 ? (sxx >= syy ? 0 : Math.PI / 2) : Math.atan2(l1 - sxx, sxy);
  const a = Math.sqrt(level * l1), b = Math.sqrt(level * l2);
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const pts = Array.from({ length: nPts + 1 }, (_, k) => {
    const t = (2 * Math.PI * k) / nPts;
    const x = a * Math.cos(t), y = b * Math.sin(t);
    return { dQ: cx + x * ca - y * sa, dC: cy + x * sa + y * ca };
  });
  return { cx, cy, a, b, angle, points: pts };
}

/** Mahalanobis test: is a point inside the ellipse? */
export function insideEllipse(e: Ellipse, p: CePoint): boolean {
  const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
  const dx = p.dQ - e.cx, dy = p.dC - e.cy;
  const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
  return (u / e.a) ** 2 + (e.b > 0 ? (v / e.b) ** 2 : v === 0 ? 0 : Infinity) <= 1;
}

export function cePlane(d: PsaData, wtp: number, comparator = 0, intervention = 1): CePlane {
  const points = d.costs.map((c, i) => ({ dQ: d.effects[i][intervention] - d.effects[i][comparator], dC: c[intervention] - c[comparator] }));
  const q: Quadrants = { NE: 0, NW: 0, SE: 0, SW: 0 };
  for (const p of points) {
    if (p.dQ >= 0) { if (p.dC >= 0) q.NE++; else q.SE++; }
    else if (p.dC >= 0) q.NW++; else q.SW++;
  }
  const n = Math.max(1, points.length);
  const ellipse = confidenceEllipse(points);
  const maxQ = Math.max(...points.map((p) => Math.abs(p.dQ)), 1e-9);
  return {
    points,
    quadrants: q,
    quadrantPct: { NE: q.NE / n, NW: q.NW / n, SE: q.SE / n, SW: q.SW / n },
    meanDq: ellipse.cx,
    meanDc: ellipse.cy,
    icer: ellipse.cx === 0 || !Number.isFinite(ellipse.cy / ellipse.cx) ? null : ellipse.cy / ellipse.cx,
    ellipse,
    wtpLine: [{ dQ: -maxQ, dC: -maxQ * wtp }, { dQ: maxQ, dC: maxQ * wtp }],
  };
}
