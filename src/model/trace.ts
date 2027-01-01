import type { Dataset } from '../osm/dataset';
import type { LonLat, OsmRelation, OsmWay, Tags } from '../osm/types';
import { lineLength } from './geo';
import { modeOf } from './modes';
import { guessSchema, pathIndexes } from './members';

/** One way of the route in the order and direction it is travelled. */
export interface Leg {
  index: number;       // position in relation.members
  way: number;
  nodes: number[];     // nodes in travel order; part of the ring for roundabouts
  dir: 1 | -1;
  missing: boolean;    // way not downloaded, or deleted in OSM
  gapBefore: boolean;
  /** The previous leg ends inside this way rather than at its end: the road needs splitting there. */
  joinsMidway: boolean;
  /** How many times this way was already travelled in the same direction. Used to draw repeats side by side. */
  lane: number;
}

export const isClosed = (w: OsmWay) => w.nodes.length > 2 && w.nodes[0] === w.nodes[w.nodes.length - 1];
export const isRing = (w: OsmWay) => isClosed(w) && w.tags?.area !== 'yes';

/** 1 = only along the way, -1 = only against it, 0 = both. `rail` ignores road-only defaults. */
export function onewayFor(t: Tags = {}, rail = false): 1 | -1 | 0 {
  for (const k of ['oneway:bus', 'oneway:psv']) {
    if (rail) break;
    if (t[k] === 'no') return 0;
    if (t[k] === 'yes') return 1;
    if (t[k] === '-1') return -1;
  }
  if (!rail && (/opposite/.test(t.busway ?? '') || t['busway:left'] === 'opposite_lane' || t['busway:right'] === 'opposite_lane')) return 0;
  const v = t.oneway;
  if (v === 'yes' || v === '1' || v === 'true') return 1;
  if (v === '-1' || v === 'reverse') return -1;
  if (v === 'no') return 0;
  if (!rail && (t.junction === 'roundabout' || t.junction === 'circular' || t.highway === 'motorway')) return 1;
  return 0;
}

export function walkRing(ds: Dataset, w: OsmWay, from: number, to: number): { nodes: number[]; dir: 1 | -1 } {
  const ring = w.nodes.slice(0, -1), n = ring.length, a = ring.indexOf(from), b = ring.indexOf(to);
  const go = (step: 1 | -1) => {
    const out = [ring[a]];
    for (let i = a; i !== b || out.length === 1; ) { i = (i + step + n) % n; out.push(ring[i]); if (i === b) break; }
    return out;
  };
  const one = onewayFor(w.tags);
  if (one) return { nodes: go(one), dir: one };
  const len = (ns: number[]) => lineLength(ns.map(i => ds.coord(i)).filter(Boolean) as LonLat[]);
  const f = go(1), r = go(-1);
  return len(f) <= len(r) ? { nodes: f, dir: 1 } : { nodes: r, dir: -1 };
}

export const ends = (w: OsmWay) => (isRing(w) ? w.nodes : [w.nodes[0], w.nodes[w.nodes.length - 1]]);

function step(ds: Dataset, w: OsmWay, enter: number, next?: OsmWay): { nodes: number[]; dir: 1 | -1 } | null {
  if (isRing(w)) {
    if (!w.nodes.includes(enter)) return null;
    const exits = next ? w.nodes.filter(n => ends(next).includes(n) && n !== enter) : [];
    if (exits.length) return exits.map(x => walkRing(ds, w, enter, x)).sort((a, b) => a.nodes.length - b.nodes.length)[0];
    return walkRing(ds, w, enter, enter);
  }
  if (w.nodes[0] === enter) return { nodes: w.nodes, dir: 1 };
  if (w.nodes[w.nodes.length - 1] === enter) return { nodes: w.nodes.slice().reverse(), dir: -1 };
  return null;
}

/** Walk the ways as listed and work out direction, gaps and repeats. Never fails on a broken relation. */
export function traceRoute(ds: Dataset, r: OsmRelation): Leg[] {
  const idx = pathIndexes(ds, r);
  const ways = idx.map(i => ds.way(r.members[i].ref));
  const legs: Leg[] = [];
  const seen = new Map<string, number>();

  /** How many ways can be followed when the run starting at i is entered at `node`. */
  const reach = (i: number, node: number) => {
    let at = node, k = i;
    for (; k < ways.length && k < i + 8; k++) {
      const w = ways[k];
      if (!w || w.nodes.length < 2) break;
      const s = step(ds, w, at, ways[k + 1]);
      if (!s) break;
      at = s.nodes[s.nodes.length - 1];
    }
    return k;
  };

  let at: number | null = null;
  for (let i = 0; i < ways.length; i++) {
    const w = ways[i], next = ways[i + 1];
    if (!w || w.nodes.length < 2) {
      legs.push({ index: idx[i], way: r.members[idx[i]].ref, nodes: [], dir: 1, missing: true, gapBefore: false, joinsMidway: false, lane: 0 });
      at = null;
      continue;
    }
    let s: ReturnType<typeof step> = at === null ? null : step(ds, w, at, next);
    const gapBefore: boolean = at !== null && !s;
    const joinsMidway = gapBefore && !isRing(w) && w.nodes.includes(at!);
    if (!s) {
      let start = w.nodes[0];
      if (isRing(w)) {
        const x = next && w.nodes.find(n => ends(next).includes(n));
        s = x ? walkRing(ds, w, x, x) : { nodes: w.nodes, dir: 1 };
      } else {
        const last = w.nodes[w.nodes.length - 1], f = reach(i, start), b = reach(i, last);
        if (b > f || (b === f && onewayFor(w.tags) === -1)) start = last;
        s = step(ds, w, start, next)!;
      }
    }
    const lk = w.id + ':' + s.dir, lane = seen.get(lk) ?? 0;
    seen.set(lk, lane + 1);
    legs.push({ index: idx[i], way: w.id, nodes: s.nodes, dir: s.dir, missing: false, gapBefore, joinsMidway, lane });
    at = s.nodes[s.nodes.length - 1];
  }
  return legs;
}

/** How one row of the list of ways continues the row above, on each line of travel. */
export interface Link { rail: 0 | 1; dir: 1 | -1; ring: boolean; first: boolean; last: boolean; gap: boolean; missing: boolean; against: boolean }
/**
 * The line drawn beside the ways. Relations that mark ways as forward and backward get two lines,
 * each checked by itself; all others get one that follows the order of travel.
 */
export function linksOf(ds: Dataset, r: OsmRelation, legs = traceRoute(ds, r)): Link[][] {
  const role = (l: Leg) => r.members[l.index].role, two = legs.some(l => /^(forward|backward)/.test(role(l)));
  const out: Link[][] = legs.map(() => []);
  const rail = modeOf(r.tags).rail;
  for (const side of two ? ([0, 1] as const) : ([0] as const)) {
    const on = legs.flatMap((l, i) => (two && (side ? /^forward/ : /^backward/).test(role(l)) ? [] : [i]));
    on.forEach((i, k) => {
      const l = legs[i], w = ds.way(l.way), p = k ? legs[on[k - 1]] : undefined, pw = p && ds.way(p.way), one = onewayFor(w?.tags, rail);
      const gap = !p || !w || !pw || l.missing || p.missing ? false : two ? !ends(pw).some(n => ends(w).includes(n)) : l.gapBefore;
      const dir = two && /^backward/.test(role(l)) ? -1 : two ? 1 : l.dir;
      out[i].push({ rail: side, dir, ring: !!w && isRing(w), first: !k, last: k === on.length - 1, gap, missing: l.missing, against: !two && one !== 0 && one !== dir });
    });
  }
  return out;
}

export const legCoords = (ds: Dataset, l: Leg) => l.nodes.map(n => ds.coord(n)).filter(Boolean) as LonLat[];
export function traceLine(ds: Dataset, legs: Leg[]): LonLat[] {
  const out: LonLat[] = [];
  for (const l of legs) {
    const c = legCoords(ds, l), p = out[out.length - 1];
    out.push(...(p && c[0] && p[0] === c[0][0] && p[1] === c[0][1] ? c.slice(1) : c));
  }
  return out;
}
/** Gap checks assume one direction of travel, which is not how PTv1 relations are built. */
export const isDirectional = (ds: Dataset, r: OsmRelation) => guessSchema(ds, r) !== 'v1';

/** A road of the route as it is shown: a closed way entirely, from where the route comes on to it and in the direction it is driven. */
export function legWhole(ds: Dataset, l: Leg): LonLat[] {
  const w = ds.way(l.way);
  if (!w || !isRing(w) || !l.nodes.length) return legCoords(ds, l);
  const ring = w.nodes.slice(0, -1), i = ring.indexOf(l.nodes[0]), on = [...ring.slice(i), ...ring.slice(0, i), ring[i]];
  return (l.dir === 1 ? on : on.reverse()).map(n => ds.coord(n)).filter(Boolean) as LonLat[];
}
/** The points from one to the other. The same point twice is once all the way round. */
export function around(w: OsmWay, from: number, to: number, dir: 1 | -1): number[] {
  const ring = w.nodes.slice(0, -1), n = ring.length, b = ring.indexOf(to);
  let i = ring.indexOf(from);
  if (i < 0 || b < 0) return [];
  const out = [ring[i]];
  do { i = (i + dir + n) % n; out.push(ring[i]); } while (i !== b);
  return out;
}
/** How many lines further from the road this pass is drawn. On a roundabout or another loop all passes lie on one circle, so that they meet the roads beside it. */
export const shiftOf = (ds: Dataset, l: Leg) => { const w = ds.way(l.way); return w && (isRing(w) || /^(roundabout|circular)$/.test(w.tags?.junction ?? '')) ? 0 : l.lane; };
/** The change of heading at b, in degrees. */
const turnAt = (a: LonLat, b: LonLat, c: LonLat) => {
  const k = Math.cos((b[1] * Math.PI) / 180), h = (p: LonLat, q: LonLat) => Math.atan2(q[1] - p[1], (q[0] - p[0]) * k);
  const d = Math.abs(h(a, b) - h(b, c)) * 180 / Math.PI;
  return Math.min(d, 360 - d);
};
/**
 * Roads that follow each other joined to one line each, so that it turns corners cleanly although it is drawn beside the road.
 * `same` tells which may be joined. Where the line turns back, it ends and a new one begins.
 */
export function joinLines<T extends { c: LonLat[] }>(list: T[], same: (a: T, b: T) => boolean, back = 150): T[] {
  const out: T[] = [], eq = (a: LonLat, b: LonLat) => a[0] === b[0] && a[1] === b[1];
  for (const x of list) {
    const last = out.at(-1), on = last && x.c.length && same(last, x) && eq(last.c.at(-1)!, x.c[0]);
    let cur = on ? last : undefined;
    for (const p of x.c) {
      if (cur && eq(cur.c.at(-1)!, p)) continue;
      const n = cur?.c.length ?? 0;
      if (cur && (n < 2 || turnAt(cur.c[n - 2], cur.c[n - 1], p) <= back)) cur.c.push(p);
      else out.push((cur = { ...x, c: cur ? [cur.c[n - 1], p] : [p] }));
    }
  }
  return out.filter(x => x.c.length > 1);
}
type Px = { x: number; y: number };
/**
 * Two lines drawn a and b pixels to the right of a road that turns at p, where the second starts because the distance changes.
 * How far the first has to go on, and the second to start later, for them to meet in a corner. Null where the road goes nearly straight on or turns back.
 */
export function cornerOf(from: Px, p: Px, to: Px, a: number, b: number): [number, number] | null {
  const unit = (q: Px, r: Px) => { const d = Math.hypot(r.x - q.x, r.y - q.y) || 1; return { x: (r.x - q.x) / d, y: (r.y - q.y) / d }; };
  const u = unit(from, p), v = unit(p, to), sin = u.x * v.y - u.y * v.x, cos = u.x * v.x + u.y * v.y; // y points down, so a turn to the right is positive
  return Math.abs(sin) < 0.4 ? null : [(a * cos - b) / sin, (a - b * cos) / sin];
}
