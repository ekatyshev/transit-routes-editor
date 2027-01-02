import type { Dataset, Tx } from '../osm/dataset';
import type { LonLat, Member, OsmRelation, OsmWay } from '../osm/types';
import { dist } from './geo';
import { classify } from './members';
import { isRoute, modeOf } from './modes';
import { isDirectional, type Leg, legCoords, onewayFor, traceRoute } from './trace';

/**
 * Finds a part of a route in other routes and puts a new path there. Paths are compared by their points and not by their ways,
 * so a road that was split on the way to the new path makes no difference.
 */

/** Stands between two roads that do not touch, or where a road is not known. */
const BREAK = 0;
/** The points of a path, and where each of its roads begins and ends among them. */
export interface Track {
  nodes: number[];
  legs: Leg[];
  from: number[];
  to: number[];
}
/** Nothing tells the direction of a road with a gap on either side, so it is taken to lead from the one before to the one after. */
function turned(ds: Dataset, legs: Leg[], i: number): boolean {
  const l = legs[i],
    p = legs[i - 1],
    n = legs[i + 1];
  if (l.missing || l.nodes.length < 2 || (p && !l.gapBefore) || (n && !n.gapBefore) || (!p && !n)) return false;
  const at = (x?: number) => (x === undefined ? undefined : ds.coord(x)),
    far = (a: number | undefined, b: number | undefined) => {
      const q = at(a),
        s = at(b);
      return q && s ? dist(q, s) : 0;
    },
    [a, z] = [l.nodes[0], l.nodes.at(-1)!],
    before = p && !p.missing ? p.nodes.at(-1) : undefined,
    after = n && !n.missing ? n.nodes[0] : undefined;
  return far(before, z) + far(a, after) < far(before, a) + far(z, after);
}
export function trackOf(ds: Dataset, r: OsmRelation): Track {
  const t: Track = { nodes: [], legs: [], from: [], to: [] };
  let lost = false;
  const all = traceRoute(ds, r);
  for (const [i, at] of all.entries()) {
    const l = turned(ds, all, i) ? { ...at, nodes: [...at.nodes].reverse(), dir: -at.dir as 1 | -1 } : at;
    if (l.missing || !l.nodes.length) {
      lost = true;
      continue;
    }
    if (t.nodes.length && (lost || l.gapBefore || t.nodes.at(-1) !== l.nodes[0])) t.nodes.push(BREAK, l.nodes[0]);
    else if (!t.nodes.length) t.nodes.push(l.nodes[0]);
    lost = false;
    t.legs.push(l);
    t.from.push(t.nodes.length - 1);
    t.nodes.push(...l.nodes.slice(1));
    t.to.push(t.nodes.length - 1);
  }
  return t;
}
/** The points from one road to another, both included. With only a gap in between when `b` comes right after it and `gap` is set. */
export const partOf = (t: Track, a: number, b: number, gap = false) =>
  gap ? t.nodes.slice(t.to[a], t.from[b] + 1) : t.nodes.slice(t.from[a], t.to[b] + 1);

export interface Swap {
  old: number[];
  /** The roads of the new path in order, and which way each is driven. */
  legs: { way: number; dir: 1 | -1 }[];
  line: LonLat[];
}
/** What a change has replaced, from where the path left the old one to where it came back. Null when nothing was replaced, or a gap is still open. */
export function swapBetween(ds: Dataset, was: number[], now: Track): Swap | null {
  const n = now.nodes,
    most = Math.min(was.length, n.length);
  let a = 0,
    z = 0;
  while (a < most && was[a] === n[a]) a++;
  while (z < most - a && was[was.length - 1 - z] === n[n.length - 1 - z]) z++;
  if (!a || !z || (a === was.length && a === n.length)) return null;
  a--; // the last point that both have before, and the first after
  let e = n.length - z;
  const starts = new Set(now.from),
    ends = new Set(now.to);
  while (a >= 0 && !(starts.has(a) || ends.has(a))) a--;
  while (e < n.length && !(starts.has(e) || ends.has(e))) e++;
  if (a < 0 || e >= n.length || e <= a) return null;
  const old = was.slice(a, was.length - (n.length - 1 - e)),
    inside = now.legs.filter((_, i) => now.from[i] >= a && now.to[i] <= e);
  if (old.length < 2 || !inside.length || n.slice(a, e + 1).includes(BREAK)) return null;
  return {
    old,
    legs: inside.map(l => ({ way: l.way, dir: l.dir as 1 | -1 })),
    line: inside.flatMap((l, i) => legCoords(ds, l).slice(i ? 1 : 0)),
  };
}

const keyAt = (t: number[], part: number[], i: number) => part.every((n, k) => t[i + k] === n);
function places(t: Track, part: number[]): { a: number; b: number }[] {
  const out: { a: number; b: number }[] = [];
  for (let i = 0; i + part.length <= t.nodes.length; i++)
    if (t.nodes[i] === part[0] && keyAt(t.nodes, part, i)) {
      out.push({ a: i, b: i + part.length - 1 });
      i += part.length - 2; // the next one may begin where this one ends
    }
  return out;
}

/** A route that has the old path, or a part of it. */
export interface Found {
  route: number;
  /** It runs the other way. */
  back: boolean;
  ok: boolean;
  note: string;
  removed: number;
  added: number;
  /** The old path in this route. */
  gone: LonLat[][];
}
interface Cut {
  from: number;
  to: number;
}
function cutsOf(t: Track, part: number[]): Cut[] | null {
  const out: Cut[] = [];
  for (const { a, b } of places(t, part)) {
    const on = t.legs.map((_, i) => i).filter(i => t.from[i] < b && t.to[i] > a);
    if (on.some(i => t.from[i] < a || t.to[i] > b)) return null;
    const next = t.legs[t.from.findIndex(x => x >= b)];
    if (on.length) out.push({ from: t.legs[on[0]].index, to: t.legs[on.at(-1)!].index + 1 });
    else if (next) out.push({ from: next.index, to: next.index });
  }
  return out;
}
/** How the old path would be replaced in a route. Without `legs` it only tells where the path is. One answer for each direction that has it. */
export function findIn(ds: Dataset, r: OsmRelation, s: { old: number[]; legs?: Swap['legs'] }): Found[] {
  const t = trackOf(ds, r),
    rail = modeOf(r.tags).rail,
    both = !isDirectional(ds, r),
    free = (back: boolean) =>
      (s.legs ?? []).every(l => {
        const o = onewayFor(ds.way(l.way)?.tags, rail);
        return !o || o === (back ? -l.dir : l.dir);
      });
  const no = (note: string, back = false): Found => ({
    route: r.id,
    back,
    ok: false,
    note,
    removed: 0,
    added: 0,
    gone: [],
  });
  const out = [false, true].flatMap((back): Found[] => {
    const part = back ? [...s.old].reverse() : s.old;
    if (!places(t, part).length) return [];
    const cuts = cutsOf(t, part);
    if (!cuts) return [no('The path begins or ends in the middle of a road', back)];
    if (both && s.legs && !(free(true) && free(false)))
      return [no('Holds both directions, and the new roads are one-way', back)];
    if (back && !free(true)) return [no('Runs the other way, and the new roads are one-way', back)];
    const gone = t.legs.filter(l => cuts.some(c => l.index >= c.from && l.index < c.to));
    return [
      {
        route: r.id,
        // For a relation with both directions neither is the other way.
        back: back && !both,
        ok: true,
        note: '',
        removed: gone.length,
        added: (s.legs?.length ?? 0) * cuts.length,
        gone: gone.map(l => legCoords(ds, l)).filter(c => c.length > 1),
      },
    ];
  });
  return both ? out.slice(0, 1) : out;
}
/** The roads that have these points, in no order. Of a mere gap those on both sides. */
export function waysAlong(ds: Dataset, part: number[]): number[] {
  const pairs = new Set<string>();
  part.forEach((n, i) => {
    if (i && n !== BREAK && part[i - 1] !== BREAK) pairs.add(`${n}|${part[i - 1]}`).add(`${part[i - 1]}|${n}`);
  });
  const ends = new Set(part);
  return ([...ds.all('way')] as OsmWay[])
    .filter(w =>
      pairs.size
        ? w.nodes.some((n, i) => i && pairs.has(`${n}|${w.nodes[i - 1]}`))
        : ends.has(w.nodes[0]) || ends.has(w.nodes.at(-1)!),
    )
    .map(w => w.id);
}
/** All loaded routes with the old path. With `partly` also those that only have some of its roads. */
export function findAll(
  ds: Dataset,
  s: { old: number[]; legs?: Swap['legs'] },
  except: number,
  rail: boolean,
  partly = false,
): Found[] {
  const on = new Set(waysAlong(ds, s.old).flatMap(w => ds.parents('way', w).map(r => r.id)));
  return [...on].flatMap(id => {
    const r = ds.relation(id);
    if (!r || id === except || !isRoute(r.tags) || modeOf(r.tags).rail !== rail) return [];
    const f = findIn(ds, r, s);
    return f.length || !partly
      ? f
      : [
          {
            route: id,
            back: false,
            ok: false,
            note: 'Has only some of these ways in a row',
            removed: 0,
            added: 0,
            gone: [],
          },
        ];
  });
}
/** Puts the new path in place of the old one in one direction of a route. Everything that is not a road stays. */
export function applySwap(tx: Tx, route: number, s: Swap, back: boolean): boolean {
  const r = tx.ds.relation(route);
  if (!r) return false;
  const f = findIn(tx.ds, r, s).find(x => x.ok && x.back === back);
  if (!f) return false;
  const t = trackOf(tx.ds, r),
    there = cutsOf(t, s.old) ?? [],
    cuts = back || !there.length ? (cutsOf(t, [...s.old].reverse()) ?? []) : there,
    turned = back || !there.length,
    ways = turned ? [...s.legs].reverse() : s.legs;
  tx.members(route, ms => {
    for (const c of [...cuts].reverse())
      ms = [
        ...ms.slice(0, c.from),
        ...ms.slice(c.from, c.to).filter(m => classify(tx.ds, m) !== 'path'),
        ...ways.map((l): Member => ({ type: 'way', ref: l.way, role: '' })),
        ...ms.slice(c.to),
      ];
    return ms;
  });
  return cuts.length > 0;
}
