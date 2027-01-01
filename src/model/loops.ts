import type { Dataset, Tx } from '../osm/dataset';
import type { LonLat, Member, OsmRelation, OsmWay } from '../osm/types';
import { lineLength } from './geo';
import { type Stand, seatOf } from './lay';
import { modeOf } from './modes';
import { cutsFor, pathEnd, realisePath, wayInsertIndex } from './paths';
import { wayCost } from './router';
import { loopCuts, piecesAlong, splitWay } from './split';
import { around, isRing, onewayFor, traceRoute } from './trace';

export { around };

/**
 * A closed way in a route. It has no ends that would tell where the route comes on to it and leaves it, so the user does:
 * for a roundabout by choosing one of its exits, for any other loop by two points.
 */

/** What a clicked loop would do in the route. */
export interface LoopPlace {
  way: number;
  round: boolean;
  /** Which end of the route meets the loop. With `none` it lies somewhere else, or the route has no roads yet. */
  side: 'end' | 'start' | 'none';
  /** The point where they meet, if any. */
  at: number | null;
  /** Position in the relation, and how many members from there on the loop takes the place of. */
  index: number;
  replace: number;
  /** The last road goes on beyond the point where the route turns on to the loop. */
  trim: { way: number; from: number; to: number } | null;
}
export const isRoundabout = (w: OsmWay) => /^(roundabout|circular)$/.test(w.tags?.junction ?? '');

/** Null when nothing has to be asked: the way is no loop, or it fills a gap that it touches on both sides. `ending`: only the end of the route can take it. */
export function placeLoop(
  ds: Dataset,
  r: OsmRelation,
  way: number,
  stand?: Stand | null,
  ending = false,
): LoopPlace | null {
  const w = ds.way(way);
  if (!w || !isRing(w)) return null;
  const legs = traceRoute(ds, r),
    last = legs.at(-1),
    on = (n?: number) => n !== undefined && w.nodes.includes(n),
    base = { way, round: isRoundabout(w), replace: 0, trim: null };
  const none: LoopPlace = {
    ...base,
    side: 'none',
    at: null,
    index: legs.length ? wayInsertIndex(ds, r, way) : pathEnd(ds, r),
  };
  if (!last) return none;
  // The loop is the last road already, as a whole: now it is said where the route ends on it, or goes on.
  if (last.way === way && !last.missing)
    return {
      ...none,
      side: legs.length > 1 && !last.gapBefore ? 'end' : 'none',
      at: legs.length > 1 && !last.gapBefore ? last.nodes[0] : null,
      index: last.index,
      replace: 1,
    };
  const end: LoopPlace = { ...base, side: 'end', at: null, index: pathEnd(ds, r) };
  const lw = ds.way(last.way),
    seat = seatOf(ds, r, stand),
    alone = legs.length === 1;
  // A road with a gap on both sides may be driven either way, so either of its ends will do.
  const meets = (i: number, end: 'head' | 'tail') => {
    const l = legs[i],
      n = l.missing ? [] : [l.nodes[0], l.nodes[l.nodes.length - 1]],
      single = (!i || l.gapBefore) && (!legs[i + 1] || legs[i + 1].gapBefore);
    if (end === 'tail') n.reverse();
    return (single ? n : n.slice(0, 1)).find(on);
  };
  const trimmed = (from: number, to: number): LoopPlace => ({
    ...end,
    at: lw!.nodes[to],
    index: last.index,
    replace: 1,
    trim: { way: last.way, from, to },
  });
  if (seat && on(stand!.node))
    return seat.to > 0 && seat.to < lw!.nodes.length - 1 ? trimmed(seat.from, seat.to) : { ...end, at: stand!.node };
  if (!ending && !alone) {
    const k = legs.findIndex(l => l.index === none.index),
      a = k > 0 ? meets(k - 1, 'tail') : undefined,
      b = k >= 0 ? meets(k, 'head') : undefined;
    if (a !== undefined && b !== undefined) return null;
    if (a !== undefined) return { ...end, at: a, index: none.index };
    if (b !== undefined) return { ...base, side: 'start', at: b, index: none.index };
  }
  const tail = meets(legs.length - 1, 'tail');
  if (tail !== undefined) return { ...end, at: tail };
  if (lw && !last.missing && !isRing(lw)) {
    const node = last.nodes.find((n, i) => i > 0 && on(n)); // the first time it is met
    if (node !== undefined) return trimmed(lw.nodes.indexOf(last.nodes[0]), lw.nodes.indexOf(node));
  }
  return ending ? { ...none, index: pathEnd(ds, r) } : none;
}

/** The directions in which the loop can be driven. */
export const loopDirs = (ds: Dataset, r: OsmRelation, way: number): (1 | -1)[] => {
  const one = onewayFor(ds.way(way)?.tags, modeOf(r.tags).rail);
  return one ? [one] : [1, -1];
};
export const coordsOf = (ds: Dataset, nodes: number[]) => nodes.map(n => ds.coord(n)).filter(Boolean) as LonLat[];

/** A road that leaves the roundabout, or for the start of a route one that leads on to it. */
export interface Arm {
  node: number;
  way: number;
  from: number;
  to: number;
  back: boolean;
  dir: 1 | -1;
  coords: LonLat[];
}
/** In the order they are passed. The road the route came by is the last one. */
export function armsOf(ds: Dataset, r: OsmRelation, p: LoopPlace): Arm[] {
  const w = ds.way(p.way)!,
    mode = modeOf(r.tags),
    out = p.side !== 'start',
    dir = loopDirs(ds, r, p.way)[0];
  const order = around(w, p.at!, p.at!, dir).slice(1),
    met = new Map<number, OsmWay[]>(),
    ring = new Set(w.nodes);
  if (!out) order.reverse().push(order.shift()!); // counted back from where the route leaves it
  for (const o of ds.all('way') as Generator<OsmWay>) {
    const cost = o.id === p.way ? 0 : wayCost(o.tags, mode);
    if (cost && cost < 20 && o.nodes.length > 1 && !isRing(o))
      for (const n of new Set(o.nodes)) if (ring.has(n)) met.set(n, [...(met.get(n) ?? []), o]);
  }
  return order.flatMap(node =>
    (met.get(node) ?? []).flatMap(o => {
      const j = o.nodes.indexOf(node),
        size = o.nodes.length - 1,
        one = onewayFor(o.tags, mode.rail);
      return ([1, -1] as const).flatMap((d): Arm[] => {
        const far = d === 1 ? size : 0;
        if (far === j || one === (out ? -d : d)) return [];
        // The next point of the road is on the loop as well: a piece of the loop itself drawn twice, not a way out.
        if (ring.has(o.nodes[j + d])) return [];
        const [from, to] = out ? [j, far] : [far, j],
          part = o.nodes.slice(Math.min(j, far), Math.max(j, far) + 1);
        return [
          {
            node,
            way: o.id,
            from,
            to,
            back: node === p.at,
            dir,
            coords: coordsOf(ds, d === 1 ? part : part.reverse()),
          },
        ];
      });
    }),
  );
}

export interface LoopPlan {
  place: LoopPlace;
  arm: Arm | null;
  from: number;
  to: number;
  dir: 1 | -1;
  cuts: Map<number, number[]>;
}
/** Over the roundabout and on along a road. Only the part that is driven goes into the route, so the roundabout is split unless the route goes all the way round. */
export function planExit(ds: Dataset, p: LoopPlace, arm: Arm): LoopPlan {
  const spans = [...(p.trim ? [p.trim] : []), arm].map(({ way, from, to }) => ({ way, from, to }));
  const [from, to] = p.side === 'start' ? [arm.node, p.at!] : [p.at!, arm.node],
    cuts = cutsFor(ds, { spans, length: 0 }, false),
    at = loopCuts(ds, p.way, [from, to]);
  if (at.length) cuts.set(p.way, at);
  return { place: p, arm, from, to, dir: arm.dir, cuts };
}
/** Only the part of the loop between two points. */
export function planPart(ds: Dataset, p: LoopPlace, from: number, to: number, dir: 1 | -1): LoopPlan | null {
  const w = ds.way(p.way);
  if (!w || !isRing(w) || !w.nodes.includes(from) || !w.nodes.includes(to)) return null;
  const cuts = p.trim ? cutsFor(ds, { spans: [p.trim], length: 0 }, false) : new Map<number, number[]>(),
    at = loopCuts(ds, p.way, [from, to]);
  if (at.length) cuts.set(p.way, at);
  return { place: p, arm: null, from, to, dir, cuts };
}
export function applyLoop(tx: Tx, id: number, plan: LoopPlan) {
  const ds = tx.ds,
    r = ds.relation(id)!,
    { place: p, arm } = plan,
    w = ds.way(p.way)!,
    gone = r.members.slice(p.index, p.index + p.replace),
    whole: Member = { type: 'way', ref: p.way, role: '' };
  // The place is kept free while roads are split, so that only the rest of the route is repaired.
  tx.put({
    ...r,
    members: [
      ...r.members.slice(0, p.index),
      { type: 'relation', ref: 0, role: '\0hole' },
      ...r.members.slice(p.index + p.replace),
    ],
  });
  let ms: Member[];
  const over = () => {
    const at = plan.cuts.get(p.way);
    return (at ? piecesAlong(ds, splitWay(tx, p.way, at), around(w, plan.from, plan.to, plan.dir)) : [p.way]).map(
      ref => ({ ...whole, ref }),
    );
  };
  if (arm) {
    const span = { way: arm.way, from: arm.from, to: arm.to },
      made = realisePath(tx, { spans: [...(p.trim ? [p.trim] : []), span], length: 0 }, false),
      k = p.trim ? 1 : 0;
    ms = p.side === 'start' ? [...made, ...over()] : [...made.slice(0, k), ...over(), ...made.slice(k)];
  } else {
    const head = p.trim ? realisePath(tx, { spans: [p.trim], length: 0 }, false) : [];
    ms = [...head, ...over()];
  }
  if (gone[0]?.role && ms[0]) ms[0] = { ...ms[0], role: gone[0].role };
  tx.members(id, cur => cur.flatMap(m => (m.role === '\0hole' ? ms : [m])));
}
export const lengthOf = (ds: Dataset, w: OsmWay, from: number, to: number, dir: 1 | -1) =>
  lineLength(coordsOf(ds, around(w, from, to, dir)));
