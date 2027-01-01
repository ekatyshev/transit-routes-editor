import type { BBox, LonLat } from '../osm/types';

const R = 6371008.8,
  D = Math.PI / 180;
export function dist(a: LonLat, b: LonLat): number {
  const x = (b[0] - a[0]) * D * Math.cos(((a[1] + b[1]) / 2) * D),
    y = (b[1] - a[1]) * D;
  return Math.sqrt(x * x + y * y) * R;
}
export function lineLength(c: LonLat[]) {
  let s = 0;
  for (let i = 1; i < c.length; i++) s += dist(c[i - 1], c[i]);
  return s;
}
export function bearing(a: LonLat, b: LonLat): number {
  return Math.atan2((b[0] - a[0]) * Math.cos(a[1] * D), b[1] - a[1]) / D;
}
/** Smallest turn between two bearings, 0 (straight on) to 180 (U-turn). */
export function turn(b1: number, b2: number) {
  const d = Math.abs(b1 - b2) % 360;
  return d > 180 ? 360 - d : d;
}

export interface Projection {
  d: number;
  along: number;
  side: number;
  at: LonLat;
}
/** Nearest point on a line. side > 0 means the point lies to the right of the direction of travel. */
export function project(p: LonLat, line: LonLat[]): Projection {
  const k = Math.cos(p[1] * D);
  let best: Projection = { d: Infinity, along: 0, side: 0, at: line[0] },
    run = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i];
    const dx = (b[0] - a[0]) * k,
      dy = b[1] - a[1],
      px = (p[0] - a[0]) * k,
      py = p[1] - a[1];
    const l2 = dx * dx + dy * dy,
      t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const at: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = dist(p, at),
      seg = dist(a, b);
    if (d < best.d) best = { d, along: run + seg * t, side: Math.sign(py * -dx + px * dy), at };
    run += seg;
  }
  return best;
}
export const centroid = (c: LonLat[]): LonLat => {
  const closed = c.length > 2 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1];
  const p = closed ? c.slice(1) : c;
  return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
};

/** The box around these points, with `pad` degrees more on every side. There has to be one point at least. */
export function boxOf(points: LonLat[], pad = 0): BBox {
  const x = points.map(p => p[0]),
    y = points.map(p => p[1]);
  return [Math.min(...x) - pad, Math.min(...y) - pad, Math.max(...x) + pad, Math.max(...y) + pad];
}
/** The box with a margin on every side, as a part of its own width and height. */
export function growBox(b: BBox, by: number): BBox {
  const x = (b[2] - b[0]) * by,
    y = (b[3] - b[1]) * by;
  return [b[0] - x, b[1] - y, b[2] + x, b[3] + y];
}
/** Whether `inner` lies in `outer`. Rounding may put an edge a hair outside. */
export const boxContains = (outer: BBox, inner: BBox) =>
  outer[0] <= inner[0] + 1e-9 &&
  outer[1] <= inner[1] + 1e-9 &&
  outer[2] >= inner[2] - 1e-9 &&
  outer[3] >= inner[3] - 1e-9;
export const inBox = (b: BBox, p: LonLat) => b[0] <= p[0] && b[1] <= p[1] && b[2] >= p[0] && b[3] >= p[1];
export const boxCentre = (b: BBox): LonLat => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
