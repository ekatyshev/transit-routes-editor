import type { Dataset } from '../osm/dataset';
import type { LonLat, Member, OsmRelation } from '../osm/types';
import { pathLine, planV2, type V2Plan } from './create';
import { dist, lineLength, project } from './geo';
import { canonicalRole, classify, type ServedStop, servedStops } from './members';
import { countGaps, cutsFor, fromFirstStop, stopPositions, stopsFirst } from './paths';
import { legCoords, traceLine, traceRoute } from './trace';

/** One of the two routes a relation is split into. `ways` is null when they have to be looked up in the road network. */
export interface Half {
  stops: Member[];
  ways: Member[] | null;
  line: LonLat[];
}
export interface Directions {
  /** The stop where the route turns back, counted from 0. Null when the members are not in the order there and back. */
  turn: number | null;
  turns: { stop: number; name: string }[];
  there: Half;
  back: Half;
  unused: Member[];
  leftWays: number;
}

/** What a relation that holds both directions would be split into. `turn` overrules the farthest stop. */
export function planDirections(
  ds: Dataset,
  r: OsmRelation,
  leftHand: boolean,
  turn?: number,
): Directions | { error: string } {
  const inOrder = alongOrder(ds, r, turn);
  if (inOrder) return inOrder;
  const p = planV2(ds, r, leftHand);
  if ('error' in p) return p;
  if (p.oneWayOnly) return { error: 'Only one direction can be driven on these roads, so there is nothing to split' };
  const half = (h: V2Plan['there']): Half => ({ stops: h.stops, ways: null, line: pathLine(ds, h.path) });
  return { turn: null, turns: [], there: half(p.there), back: half(p.back), unused: p.unused, leftWays: p.leftWays };
}

/** Where roads must be split for both directions to use whole roads only. */
export function cutsOfBoth(ds: Dataset, p: V2Plan): Map<number, number[]> {
  const cuts = new Map<number, number[]>();
  for (const path of [p.there.path, p.back.path])
    for (const [w, at] of cutsFor(ds, path, false)) cuts.set(w, [...new Set([...(cuts.get(w) ?? []), ...at])]);
  return cuts;
}

/** A route listed in the order it runs, there and then back: it only has to be parted in the middle. */
function alongOrder(ds: Dataset, r: OsmRelation, wanted?: number): Directions | null {
  const moved = fromFirstStop(ds, r);
  if (moved) r = { ...r, members: stopsFirst(ds, r.members, moved) };
  const clean = { ...r, members: r.members.map(m => (classify(ds, m) === 'path' ? { ...m, role: '' } : m)) };
  const legs = traceRoute(ds, clean),
    stops = servedStops(ds, r),
    line = traceLine(ds, legs),
    n = stops.length;
  if (legs.length < 2 || n < 3 || line.length < 3 || countGaps(legs) || legs.some(l => l.missing)) return null;
  const pos = stopPositions(line, stops),
    first = line[0],
    far = stops.map((s, i) => (s.at && i > 0 && i < n - 1 ? dist(s.at, first) : -1)),
    most = Math.max(...far);
  if (pos.filter(p => p.along !== null && p.inOrder).length < n * 0.8) return null;
  if (most <= 0 || dist(line[line.length - 1], first) > most / 2) return null;
  // At the turn there is often a stop on each side of the street. The route gets there at the first one.
  const turn = wanted !== undefined && wanted > 0 && wanted < n - 1 ? wanted : far.findIndex(d => d >= most - 60);
  const along = (i: number): number => pos[i]?.along ?? (i <= 0 ? 0 : along(i - 1)),
    at = along(turn),
    next = turn + 1 < n ? along(turn + 1) : Infinity,
    before = along(turn - 1);
  let sum = 0;
  const ends = legs.map(l => (sum += lineLength(legCoords(ds, l)))); // how far along each road ends
  const back = legs.flatMap((l, i) => (i && l.way === legs[i - 1].way && l.dir !== legs[i - 1].dir ? [i - 1] : []));
  // `a` is the last road of the way there, `b` the first one of the way back.
  let a =
      back.find(i => ends[i] >= at - 1 && ends[i] <= next + 1) ??
      back.find(i => ends[i] < at && ends[i] >= before && at - ends[i] < 150),
    b = a === undefined ? 0 : a + 1;
  if (a === undefined) {
    const near = ends.slice(0, -1).reduce((m, e, i) => (Math.abs(e - at) < Math.abs(ends[m] - at) ? i : m), 0);
    if (Math.abs(ends[near] - at) < 40) {
      a = near;
      b = near + 1;
    } else
      a = b = Math.max(
        0,
        ends.findIndex(e => e >= at),
      ); // the stop is partway along a road, which both directions then use
  }
  const ways = (from: number, to: number) =>
    legs.slice(from, to).map(l => ({ ...r.members[l.index], role: canonicalRole(ds, r.members[l.index]) }));
  const list = (ss: ServedStop[]) =>
    ss.flatMap(s => s.entries.map(e => ({ ...e.member, role: canonicalRole(ds, e.member) })));
  // The way back starts across the street when there is a stop of its own, otherwise at the same stop.
  const t = stops[turn],
    o = stops[turn + 1],
    across = !!o && !!t.at && !!o.at && dist(t.at, o.at) < 120 && (!t.name || !o.name || t.name === o.name);
  const half = (ss: ServedStop[], from: number, to: number): Half => ({
    stops: list(ss),
    ways: ways(from, to),
    line: traceLine(ds, legs.slice(from, to)),
  });
  return {
    turn,
    turns: stops.slice(1, -1).map((s, i) => ({ stop: i + 1, name: s.name })),
    there: half(stops.slice(0, turn + 1), 0, a + 1),
    back: half(stops.slice(across ? turn + 1 : turn), b, legs.length),
    unused: [],
    leftWays: 0,
  };
}

/** Add a stop to a direction, where that one passes it. */
export function withStop(ds: Dataset, ms: Member[], stop: ServedStop, line: LonLat[]): Member[] {
  const have = servedStops(ds, { type: 'relation', id: 0, members: ms }),
    add = stop.entries.map(e => ({ ...e.member, role: canonicalRole(ds, e.member) }));
  if (!stop.at || line.length < 2) return [...ms, ...add];
  const me = project(stop.at, line).along,
    k = have.findIndex(s => s.at && project(s.at, line).along > me),
    at = k < 0 ? ms.length : have[k].entries[0].index;
  return [...ms.slice(0, at), ...add, ...ms.slice(at)];
}
