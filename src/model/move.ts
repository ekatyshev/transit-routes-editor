import type { Dataset, Tx } from '../osm/dataset';
import { type Kind, keyOf, type LonLat, type OsmWay, type Tags } from '../osm/types';
import { dist, project } from './geo';
import { isPlatformTags, isStopTags } from './members';
import { isStop, isTransit, waysOf } from './stops';

/** What a stop is on the map: a point of its own, a point of a way, or a stop position, which never leaves its way. */
export type Place = 'free' | 'way' | 'position';
/** Undefined for a stop drawn as a line or an area, which stays where it is. */
export function placeOf(ds: Dataset, type: Kind, id: number): Place | undefined {
  if (type !== 'node' || !ds.node(id)) return undefined;
  return !waysOf(ds, id).length ? 'free' : isStopTags(ds.node(id)!.tags) ? 'position' : 'way';
}

const MAIN = /^(highway|railway|barrier|traffic_calming|ford|noexit|junction|entrance|power|man_made)$/;
/** Tags that say more about what MAIN has found. */
const MORE =
  /^(crossing|crossing_ref|traffic_signals|traffic_sign|direction|stop|button_operated|tactile_paving|kerb|bicycle|foot|segregated|island|supervised|access|motor_vehicle|maxheight|maxwidth)(:|$)/;
const ofStop: Record<string, RegExp> = {
  highway: /^(bus_stop|platform)$/,
  railway: /^(tram_stop|halt|station|stop|platform)$/,
};
/** The tags of a stop on a road: what is about the road, such as a crossing, and what is about the stop. */
export function partTags(t: Tags = {}): { road: Tags; stop: Tags } {
  const main = (k: string, v: string) => MAIN.test(k) && !ofStop[k]?.test(v),
    any = Object.entries(t).some(([k, v]) => main(k, v)),
    road: Tags = {},
    stop: Tags = {};
  for (const [k, v] of Object.entries(t))
    (main(k, v) || (any ? MORE.test(k) : /^(crossing|traffic_signals)$/.test(k)) ? road : stop)[k] = v;
  return { road, stop };
}

/** The ways a stop can move along. */
export function tracksOf(ds: Dataset, id: number): number[] {
  const all = waysOf(ds, id),
    roads = all.filter(w => (w.tags?.highway || w.tags?.railway) && !isPlatformTags(w.tags));
  return (roads.length ? roads : all).map(w => w.id);
}

interface Nearest {
  way: number;
  a: number;
  b: number;
  at: LonLat;
  d: number;
}
export function nearestOn(ds: Dataset, ways: number[], p: LonLat): Nearest | null {
  let best: Nearest | null = null;
  for (const way of ways) {
    const ns = ds.way(way)?.nodes ?? [];
    for (let i = 1; i < ns.length; i++) {
      const a = ds.coord(ns[i - 1]),
        b = ds.coord(ns[i]);
      if (!a || !b) continue;
      const q = project(p, [a, b]);
      if (!best || q.d < best.d) best = { way, a: ns[i - 1], b: ns[i], at: q.at, d: q.d };
    }
  }
  return best;
}

export interface Spot {
  way: number;
  at: LonLat;
  /** A point of the way that is there already. The stop takes its place. */
  onto?: number;
}
/** Two points are never closer than this, in metres, unless they become one. */
const APART = 0.5;
/** Whether a stop with these tags can become one with a point of a road. */
const joins = (ds: Dataset, tags: Tags, node: number) => {
  const t = ds.node(node)?.tags ?? {};
  return !isStop(t) && Object.entries(t).every(([k, v]) => tags[k] === undefined || tags[k] === v);
};
/** Where on these ways a stop goes for a place on the map. It snaps to a point that is not farther than `snap` metres. */
export function spotOn(
  ds: Dataset,
  ways: number[],
  p: LonLat,
  snap: number,
  stop: { id?: number; tags: Tags },
): Spot | null {
  const n = nearestOn(ds, ways, p);
  if (!n) return null;
  const close = [...new Set(ds.way(n.way)!.nodes)]
    .flatMap(id => {
      const at = ds.coord(id),
        d = at ? dist(at, n.at) : Infinity;
      return d <= Math.max(snap, APART) ? [{ id, at: at!, d }] : [];
    })
    .sort((x, y) => x.d - y.d);
  const onto = close.find(c => c.id === stop.id || joins(ds, stop.tags, c.id));
  if (onto) return { way: n.way, at: onto.at, onto: onto.id };
  const a = ds.coord(n.a)!,
    b = ds.coord(n.b)!,
    len = dist(a, b),
    least = Math.min(0.5, APART / (len || 1)),
    t = Math.min(1 - least, Math.max(least, dist(a, n.at) / (len || 1)));
  return { way: n.way, at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
}

const round = (p: LonLat) => ({ lon: +p[0].toFixed(7), lat: +p[1].toFixed(7) });
const swap = (w: OsmWay, from: number, to: number): OsmWay => ({
  ...w,
  nodes: w.nodes.map(n => (n === from ? to : n)),
});
/** Whether the road needs a point where the stop is now, because it bends, ends or meets another there, or has something else. */
function holds(ds: Dataset, id: number, ways: OsmWay[]): boolean {
  if (ways.length > 1 || Object.keys(partTags(ds.node(id)?.tags).road).length) return true;
  if (ds.parents('node', id).some(r => !isTransit(r))) return true;
  return ways.some(w => {
    const i = w.nodes.indexOf(id),
      at = [w.nodes[i - 1], id, w.nodes[i + 1]].map(n => ds.coord(n));
    if (i < 1 || i === w.nodes.length - 1 || w.nodes.lastIndexOf(id) !== i || !at[0] || !at[2]) return true;
    return project(at[1]!, [at[0], at[2]]).d > 0.05;
  });
}
/** Takes a stop out of all its ways, which keep their shape. What uses it has to be loaded. */
export function detachStop(tx: Tx, id: number) {
  const { ds } = tx,
    n = ds.node(id)!,
    ways = waysOf(ds, id);
  if (!ways.length) return;
  if (!holds(ds, id, ways)) {
    for (const w of ways) tx.put({ ...w, nodes: w.nodes.filter(x => x !== id) });
    return;
  }
  const { road, stop } = partTags(n.tags),
    stays = tx.create({ type: 'node', lat: n.lat, lon: n.lon, tags: road });
  for (const w of ways) tx.put(swap(w, id, stays));
  for (const r of ds.parents('node', id))
    if (!isTransit(r))
      tx.members(r.id, ms => ms.map(m => (m.type === 'node' && m.ref === id ? { ...m, ref: stays } : m)));
  tx.tags('node', id, () => stop);
}
export const moveFree = (tx: Tx, id: number, at: LonLat) => tx.put({ ...tx.ds.node(id)!, ...round(at) });

/** Puts a point that is in no way yet into the way at a spot. */
function attach(tx: Tx, id: number, spot: Spot) {
  const { ds } = tx,
    v = spot.onto === undefined ? undefined : ds.node(spot.onto);
  if (v) {
    for (const w of waysOf(ds, v.id)) tx.put(swap(w, v.id, id));
    for (const r of ds.parents('node', v.id))
      tx.members(r.id, ms => {
        const has = ms.some(m => m.type === 'node' && m.ref === id);
        return ms.flatMap(m => (m.type !== 'node' || m.ref !== v.id ? [m] : has ? [] : [{ ...m, ref: id }]));
      });
    tx.put({ ...ds.node(id)!, lat: v.lat, lon: v.lon });
    tx.tags('node', id, t => ({ ...v.tags, ...t }));
    tx.remove('node', v.id);
    return;
  }
  const n = nearestOn(ds, [spot.way], spot.at)!,
    w = ds.way(spot.way)!,
    i = w.nodes.findIndex((x, k) => x === n.a && w.nodes[k + 1] === n.b);
  tx.put({ ...ds.node(id)!, ...round(n.at) });
  tx.put({ ...w, nodes: [...w.nodes.slice(0, i + 1), id, ...w.nodes.slice(i + 1)] });
}
/** Moves a stop along its way. It keeps its id, and so its place in all relations. */
export function moveAlong(tx: Tx, id: number, spot: Spot) {
  if (spot.onto === id) return;
  detachStop(tx, id);
  attach(tx, id, spot);
}
/** A new stop on a way. A point that is there already becomes it. */
export function stopOnWay(tx: Tx, tags: Tags, spot: Spot): number {
  if (spot.onto !== undefined) {
    tx.tags('node', spot.onto, t => ({ ...t, ...tags }));
    return spot.onto;
  }
  const id = tx.create({ type: 'node', lon: spot.at[0], lat: spot.at[1], tags });
  attach(tx, id, spot);
  return id;
}
/** What is changed by this has to be read from OSM first, or others' data would be overwritten. */
export const pointsOf = (ds: Dataset, ways: number[]) => [...new Set(ways.flatMap(w => ds.way(w)?.nodes ?? []))];
/** A point moved here within a way that is taken as someone else has shaped it goes back to where it was in OSM. */
export function putBack(ds: Dataset, way: number) {
  const base = ds.base.get(keyOf('way', way));
  if (base?.type !== 'way') return;
  for (const n of base.nodes ?? []) {
    const k = keyOf('node', n),
      e = ds.edits.get(k),
      b = ds.base.get(k);
    if (e === undefined || b?.type !== 'node' || b.visible === false) continue;
    if (e === null || (e.type === 'node' && (e.lat !== b.lat || e.lon !== b.lon))) {
      if (e && isStop(e.tags)) ds.edits.set(k, { ...b, tags: { ...b.tags, ...e.tags } });
      else ds.edits.delete(k);
    }
  }
  // Points that were left in the road in place of a stop.
  const used = new Set(([...ds.all('way')] as OsmWay[]).flatMap(w => w.nodes));
  for (const [k, e] of ds.edits)
    if (e?.type === 'node' && e.id < 0 && !used.has(e.id) && !isStop(e.tags) && !ds.parents('node', e.id).length)
      ds.edits.delete(k);
}
