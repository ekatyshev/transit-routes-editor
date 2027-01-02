import type { Dataset, Tx } from '../osm/dataset';
import type { LonLat, Member, OsmRelation, OsmWay } from '../osm/types';
import { dist, lineLength, project } from './geo';
import { classify, groupAt, pathIndexes, type ServedStop, servedStops, stopEntries } from './members';
import { modeOf } from './modes';
import type { Path, Router } from './router';
import { loopCuts, piecesAlong, splitWay } from './split';
import { around, isClosed, isRing, type Leg, legCoords, onewayFor, traceLine, traceRoute } from './trace';

const asMember = (ref: number): Member => ({ type: 'way', ref, role: '' });

/**
 * Where ways must be cut for the path to use whole ways only.
 * `loose` leaves the first and last road uncut beyond the terminus, as mappers usually do; with 'end' only the last one, with 'start' only the first.
 */
export type Loose = boolean | 'end' | 'start';
export function cutsFor(ds: Dataset, path: Path, loose: Loose): Map<number, number[]> {
  const cuts = new Map<number, number[]>();
  path.spans.forEach((s, k) => {
    const w = ds.way(s.way);
    if (!w || isClosed(w)) return;
    const pts = [
      ...((loose === true || loose === 'start') && k === 0 ? [] : [s.from]),
      ...((loose === true || loose === 'end') && k === path.spans.length - 1 ? [] : [s.to]),
    ].filter(i => i > 0 && i < w.nodes.length - 1);
    if (pts.length) cuts.set(s.way, [...new Set([...(cuts.get(s.way) ?? []), ...pts])]);
  });
  return cuts;
}

/** A stretch of the path over a closed way: where it comes on to it and leaves it. `at` and `size` tell which spans it takes. */
interface Over {
  way: number;
  from: number;
  to: number;
  dir: 1 | -1;
  at: number;
  size: number;
}
function overLoops(ds: Dataset, path: Path): Over[] {
  const out: Over[] = [];
  path.spans.forEach((s, k) => {
    const w = ds.way(s.way),
      l = out.at(-1);
    if (!w || !isRing(w) || s.from === s.to) return;
    if (l && l.way === s.way && l.at + l.size === k) {
      l.to = w.nodes[s.to];
      l.size++;
    } // over its first node
    else
      out.push({ way: s.way, from: w.nodes[s.from], to: w.nodes[s.to], dir: s.to > s.from ? 1 : -1, at: k, size: 1 });
  });
  return out;
}
/** Where closed ways must be cut for the path to use only the parts it drives. An end that is not settled yet, on the first or last road, needs no cut. */
export function ringCuts(
  ds: Dataset,
  path: Path,
  open: { start: boolean; end: boolean },
  besides?: number | OsmRelation,
): Map<number, number[]> {
  const cuts = new Map<number, number[]>();
  for (const o of overLoops(ds, path)) {
    if ((open.start && o.at === 0) || (open.end && o.at + o.size === path.spans.length)) continue;
    const at = loopCuts(ds, o.way, [o.from, o.to], besides);
    if (at.length)
      cuts.set(
        o.way,
        [...new Set([...(cuts.get(o.way) ?? []), ...at])].sort((a, b) => a - b),
      );
  }
  return cuts;
}

/** Split what needs splitting and return the ways of the path in travel order. `rings` are the cuts on closed ways, and `parts` takes what became of them. */
export function realisePath(
  tx: Tx,
  path: Path,
  loose: Loose,
  pieces = new Map<number, { id: number; a: number; b: number }[]>(),
  rings = new Map<number, number[]>(),
  parts = new Map<number, number[]>(),
): Member[] {
  const ds = tx.ds,
    cuts = cutsFor(ds, path, loose),
    over = overLoops(ds, path)
      .filter(o => rings.has(o.way))
      .map(o => ({ ...o, nodes: around(ds.way(o.way)!, o.from, o.to, o.dir) }));
  for (const [way, at] of rings) parts.set(way, splitWay(tx, way, at));
  for (const [way, at] of cuts) {
    const n = ds.way(way)!.nodes.length,
      ids = splitWay(tx, way, at);
    const b = [0, ...at.slice().sort((x, y) => x - y), n - 1];
    pieces.set(
      way,
      ids.map((id, i) => ({ id, a: b[i], b: b[i + 1] })),
    );
  }
  const out: Member[] = [];
  let prev = 0;
  for (const [k, s] of path.spans.entries()) {
    const o = over.find(o => k >= o.at && k < o.at + o.size);
    if (o) {
      if (k === o.at) out.push(...piecesAlong(ds, parts.get(o.way)!, o.nodes).map(asMember));
      prev = s.way;
      continue;
    }
    const lo = Math.min(s.from, s.to),
      hi = Math.max(s.from, s.to),
      ps = pieces.get(s.way);
    if (!ps) {
      const w = ds.way(s.way);
      if (w && isRing(w) && prev === s.way) continue; // a roundabout crossed over its first node
      out.push(asMember(s.way));
    } else {
      const used = ps.filter(p => p.a < hi && p.b > lo);
      out.push(...(s.from > s.to ? used.reverse() : used).map(p => asMember(p.id)));
    }
    prev = s.way;
  }
  return out;
}

/** `rings`: closed ways to split, so that only the part that is driven goes into the route. */
export interface GapPlan {
  path: Path;
  first: number;
  last: number;
  rings?: Map<number, number[]>;
}
/** Connect the two sides of a gap. The ways on both sides are kept, trimmed to where the route leaves them. */
export function planGap(
  ds: Dataset,
  r: OsmRelation,
  legIndex: number,
  makeRouter: (prefer: Set<number>) => Router,
): GapPlan | null {
  const legs = traceRoute(ds, r),
    a = legs[legIndex - 1],
    b = legs[legIndex];
  if (!a || !b || a.missing || b.missing) return null;
  const router = makeRouter(new Set([a.way, b.way]));
  const alone = (l: Leg, before: boolean) => {
    const o = legs[before ? legIndex - 2 : legIndex + 1];
    return !o || o.missing || (before ? l.gapBefore : o.gapBefore);
  };
  const both = (l: Leg) => [l.nodes[0], l.nodes[l.nodes.length - 1]];
  const starts = alone(a, true) ? both(a) : [a.nodes[0]];
  const ends = alone(b, false) ? both(b) : [b.nodes[b.nodes.length - 1]];
  let best: GapPlan | null = null;
  for (const p of starts)
    for (const q of ends) {
      if (p === q) continue;
      const path = router.between(p, q);
      if (!path?.spans.some(s => s.way === a.way) || !path.spans.some(s => s.way === b.way)) continue;
      if (!best || path.length < best.path.length) best = { path, first: a.index, last: b.index };
    }
  if (best) {
    // A loop with nothing before or after it does not tell where the route comes on to it or leaves it.
    const { spans } = best.path,
      ring = (l: Leg, s: { way: number }) => s.way === l.way && isRing(ds.way(l.way)!);
    return {
      ...best,
      rings: ringCuts(ds, best.path, {
        start: alone(a, true) && ring(a, spans[0]),
        end: alone(b, false) && ring(b, spans[spans.length - 1]),
      }),
    };
  }
  // The shortest connection avoids one of the neighbours: keep both whole and join their near ends.
  const link = router.between(a.nodes[a.nodes.length - 1], b.nodes[0], a.way);
  return (
    link && {
      path: link,
      first: a.index + 1,
      last: b.index - 1,
      rings: ringCuts(ds, link, { start: false, end: false }),
    }
  );
}
/**
 * The two sides of a gap meet somewhere other than at the ends of their roads: the route turns off partway.
 * Cut there and keep only what is driven. `legal` is false when that would go against one-way.
 */
export function planTurn(
  ds: Dataset,
  r: OsmRelation,
  legIndex: number,
): (GapPlan & { legal: boolean; node: number }) | null {
  const legs = traceRoute(ds, r),
    a = legs[legIndex - 1],
    b = legs[legIndex];
  if (!a || !b || a.missing || b.missing || !b.gapBefore || a.way === b.way) return null;
  const wa = ds.way(a.way)!,
    wb = ds.way(b.way)!;
  if (isClosed(wa) || isClosed(wb)) return null;
  const rail = modeOf(r.tags).rail,
    stops = servedStops(ds, r).filter(s => s.at);
  const outer = (w: OsmWay, o: Leg | undefined, gap: boolean, node: number) =>
    !o || o.missing || gap ? [w.nodes[0], w.nodes[w.nodes.length - 1]] : [node];
  const starts = outer(wa, legs[legIndex - 2], a.gapBefore, a.nodes[0]);
  const ends = outer(wb, legs[legIndex + 1], !!legs[legIndex + 1]?.gapBefore, b.nodes[b.nodes.length - 1]);
  const cost = (w: OsmWay, from: number, to: number, stop?: LonLat) => {
    const c = w.nodes
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .map(n => ds.coord(n))
        .filter(Boolean) as LonLat[],
      one = onewayFor(w.tags, rail);
    const bad = one !== 0 && one !== (to > from ? 1 : -1),
      len = lineLength(c);
    // When either half could be meant, the one with the terminus is, or else the longer one.
    return { bad, len, score: (bad ? 1e6 : 0) + (stop && c.length > 1 ? project(stop, c).d : 0) - len / 1000 };
  };
  let best: (GapPlan & { legal: boolean; node: number; score: number }) | null = null;
  for (const x of wa.nodes)
    for (const p of starts)
      for (const q of ends) {
        if (x === p || x === q || !wb.nodes.includes(x)) continue;
        const s1 = { way: wa.id, from: wa.nodes.indexOf(p), to: wa.nodes.indexOf(x) },
          s2 = { way: wb.id, from: wb.nodes.indexOf(x), to: wb.nodes.lastIndexOf(q) };
        const c1 = cost(wa, s1.from, s1.to, legIndex === 1 ? stops[0]?.at : undefined),
          c2 = cost(wb, s2.from, s2.to, legIndex === legs.length - 1 ? stops.at(-1)?.at : undefined),
          score = c1.score + c2.score;
        if (!best || score < best.score)
          best = {
            path: { spans: [s1, s2], length: c1.len + c2.len },
            first: a.index,
            last: b.index,
            legal: !c1.bad && !c2.bad,
            node: x,
            score,
          };
      }
  return best;
}
export function applyGap(tx: Tx, id: number, plan: GapPlan, loose: Loose = false) {
  const r = tx.ds.relation(id)!,
    marks = r.members.map((_, i) => i);
  const head = r.members.slice(0, plan.first),
    tail = r.members.slice(plan.last + 1);
  const between = marks
    .slice(plan.first, plan.last + 1)
    .map(i => r.members[i])
    .filter(m => classify(tx.ds, m) !== 'path');
  // Take the route's own members out first, so splitting does not repair a stretch that is being replaced.
  tx.put({ ...r, members: [...head, { type: 'relation', ref: 0, role: '\0hole' }, ...tail] });
  const ms = realisePath(tx, plan.path, loose, undefined, plan.rings);
  tx.members(id, cur => cur.flatMap(m => (m.role === '\0hole' ? [...between, ...ms] : [m])));
}

/** Continue a route: the path goes after its last road, whole ways only. */
export function appendPath(tx: Tx, id: number, path: Path, loose: Loose = false, rings?: Map<number, number[]>) {
  const was = tx.ds.relation(id)!,
    end = pathEnd(tx.ds, was) - 1,
    on = was.members[end];
  // It ends on this loop already, as a whole. Now it is known where it leaves it.
  if (on?.type === 'way' && on.ref === path.spans[0]?.way && rings?.has(on.ref))
    tx.members(id, cur => cur.filter((_, i) => i !== end));
  const ms = realisePath(tx, path, loose, undefined, rings),
    r = tx.ds.relation(id)!,
    at = pathEnd(tx.ds, r),
    last = r.members[at - 1],
    w = tx.ds.way(ms[0]?.ref);
  if (w && isRing(w) && last?.type === 'way' && last.ref === w.id) ms.shift(); // already on this roundabout
  tx.members(id, cur => [...cur.slice(0, at), ...ms, ...cur.slice(at)]);
}
export function setPath(tx: Tx, id: number, path: Path, rings?: Map<number, number[]>) {
  tx.members(id, ms => ms.filter(m => classify(tx.ds, m) !== 'path'));
  const ways = realisePath(tx, path, true, undefined, rings);
  tx.members(id, ms => stopsFirst(tx.ds, ms, ways));
}
export function stopsFirst(ds: Dataset, ms: Member[], ways?: Member[]): Member[] {
  const cls = ms.map(m => classify(ds, m));
  return [
    ...ms.filter((_, i) => cls[i] === 'stop' || cls[i] === 'platform'),
    ...(ways ?? ms.filter((_, i) => cls[i] === 'path')),
    ...ms.filter((_, i) => cls[i] === 'other'),
  ];
}

export function removeMembers(tx: Tx, id: number, indexes: Set<number>) {
  tx.members(id, ms => ms.filter((_, i) => !indexes.has(i)));
}
/** Puts members before another one. `before` is its position, or the number of members for the end. */
export function moveMembers(tx: Tx, id: number, which: number[], before: number) {
  const set = new Set(which);
  tx.members(id, ms => [
    ...ms.filter((_, i) => i < before && !set.has(i)),
    ...which.map(i => ms[i]),
    ...ms.filter((_, i) => i >= before && !set.has(i)),
  ]);
}

/** Where a clicked road belongs: a gap it touches, else an end it touches, else the nearest gap. */
export function wayInsertIndex(ds: Dataset, r: OsmRelation, wayId: number): number {
  const legs = traceRoute(ds, r).filter(l => !l.missing),
    w = ds.way(wayId);
  if (!legs.length || !w) return pathEnd(ds, r);
  const touch = isRing(w) ? w.nodes : [w.nodes[0], w.nodes[w.nodes.length - 1]];
  const tail = (l: Leg) => l.nodes[l.nodes.length - 1];
  const gaps = legs.flatMap((l, i) => (l.gapBefore ? [i] : []));
  const hit = gaps.find(i => touch.includes(tail(legs[i - 1]))) ?? gaps.find(i => touch.includes(legs[i].nodes[0]));
  if (hit !== undefined) return legs[hit].index;
  if (touch.includes(tail(legs[legs.length - 1]))) return legs[legs.length - 1].index + 1;
  if (touch.includes(legs[0].nodes[0])) return legs[0].index;
  if (legs.length === 1 && touch.some(n => legs[0].nodes.includes(n))) return legs[0].index + 1;
  if (gaps.length) {
    const c = ds.coord(w.nodes[w.nodes.length >> 1]);
    const d = (i: number) => {
      const p = ds.coord(tail(legs[i - 1])),
        q = ds.coord(legs[i].nodes[0]);
      return c && p && q ? dist(c, p) + dist(c, q) : Infinity;
    };
    return legs[gaps.reduce((a, b) => (d(b) < d(a) ? b : a))].index;
  }
  return pathEnd(ds, r);
}
export const pathEnd = (ds: Dataset, r: OsmRelation) => {
  const p = pathIndexes(ds, r);
  return p.length ? p[p.length - 1] + 1 : r.members.length;
};

export interface StopPosition {
  along: number | null;
  d: number;
  inOrder: boolean;
}
/**
 * Position of each stop along the line, picking for repeats and loops the first pass after the previous stop.
 * The ways of a circular route may be listed from any place, not only from the first stop. Where that is so,
 * the count goes past the end of the line: positions are then larger than its length.
 */
export function stopPositions(line: LonLat[], stops: { at?: LonLat }[], reach = 80): StopPosition[] {
  const near = stops.map(s => (s.at && line.length > 1 ? passes(s.at, line, reach) : [])),
    off = stops.map(s => (s.at && line.length > 1 ? project(s.at, line).d : Infinity));
  const count = (out: StopPosition[]) => out.filter(p => !p.inOrder).length;
  const walk = (start: number, round: number): StopPosition[] => {
    // The longest row of stops that follow each other along the line. All others are out of order.
    type Seat = { i: number; along: number; d: number; prev: Seat | null };
    const rows: Seat[] = []; // of each length the one that ends first
    near.forEach((c, i) => {
      const on = (round ? [...c, ...c.map(p => ({ ...p, along: p.along + round }))] : c)
        .filter(p => p.along >= start - 30 && (!round || p.along <= start + round + 30))
        .sort((a, b) => a.along - b.along);
      if (!on.length) return;
      for (let n = rows.length; n >= 0; n--) {
        const prev = n ? rows[n - 1] : null,
          p = prev ? on.find(p => p.along >= prev.along - 30) : on[0];
        if (p && (!rows[n] || p.along < rows[n].along)) rows[n] = { ...p, i, prev };
      }
    });
    const row = new Map<number, Seat>();
    for (let s: Seat | null = rows.at(-1) ?? null; s; s = s.prev) row.set(s.i, s);
    return near.map((c, i) => {
      if (!c.length) return { along: null, d: off[i], inOrder: true };
      const ok = row.get(i),
        pick = ok ?? c.reduce((a, b) => (b.d < a.d ? b : a));
      return { along: pick.along, d: pick.d, inOrder: !!ok };
    });
  };
  let best = walk(-Infinity, 0);
  if (!count(best) || line.length < 4 || dist(line[0], line[line.length - 1]) > 1) return best;
  const round = lineLength(line);
  // Any of the first stops may itself be the one in the wrong place.
  for (const p of near
    .filter(c => c.length)
    .slice(0, 2)
    .flat()) {
    const other = walk(p.along, round);
    if (count(other) < count(best)) best = other;
  }
  return best;
}
/** Brings a place on the line into the same count as the stops: where that goes past the end, what lies before the first stop comes last. */
export function inCount(line: LonLat[], pos: StopPosition[]): (along: number) => number {
  const round = lineLength(line),
    first = pos.find(p => p.along !== null)?.along ?? 0;
  return pos.some(p => p.inOrder && p.along !== null && p.along > round + 1)
    ? along => (along < first - 30 ? along + round : along)
    : along => along;
}
/** The ways of a circular route, listed from the road with the first stop. Null when they start there already or the route is not a closed loop. */
export function fromFirstStop(ds: Dataset, r: OsmRelation): Member[] | null {
  const legs = traceRoute(ds, r);
  if (legs.length < 2 || countGaps(legs) || legs.some(l => l.missing)) return null;
  const line = traceLine(ds, legs),
    round = lineLength(line),
    pos = stopPositions(line, servedStops(ds, r));
  if (!pos.some(p => p.inOrder && p.along !== null && p.along > round + 1)) return null;
  const first = pos.find(p => p.along !== null)!.along! % round;
  let run = 0;
  const k = legs.findIndex(l => (run += lineLength(legCoords(ds, l))) > first + 1);
  if (k < 1) return null;
  const ways = [...legs.slice(k), ...legs.slice(0, k)].map(l => r.members[l.index]);
  return countGaps(traceRoute(ds, { ...r, members: ways })) ? null : ways;
}
/** Every separate time the line comes near the point. */
export function passes(p: LonLat, line: LonLat[], reach: number) {
  const out: { along: number; d: number }[] = [];
  let run = 0,
    open = false;
  for (let i = 1; i < line.length; i++) {
    const seg = [line[i - 1], line[i]],
      pr = project(p, seg),
      along = run + pr.along;
    if (pr.d <= reach) {
      const l = out[out.length - 1];
      if (open && l) {
        if (pr.d < l.d) {
          l.d = pr.d;
          l.along = along;
        }
      } else out.push({ along, d: pr.d });
      open = true;
    } else open = false;
    run += lineLength(seg);
  }
  return out;
}

/** Index in relation.members at which a new stop belongs, judged by its position along the route. */
export function stopInsertIndex(ds: Dataset, r: OsmRelation, at: LonLat | undefined): number {
  const stops = stopEntries(ds, r),
    end = stops.length ? stops[stops.length - 1].index + 1 : 0;
  const line = traceLine(ds, traceRoute(ds, r));
  if (!at || line.length < 2 || !stops.length) return end;
  const me = passes(at, line, 80).sort((a, b) => a.d - b.d)[0];
  if (!me) {
    // Off the path: between the two stops where it is the least way round, or before the first or after the last.
    const on = servedStops(ds, r).filter(s => s.at),
      extra = on.map((s, i) =>
        i ? dist(on[i - 1].at!, at) + dist(at, s.at!) - dist(on[i - 1].at!, s.at!) : dist(at, s.at!),
      );
    if (!on.length) return end;
    const best = extra.reduce((b, x, i) => (x < extra[b] ? i : b), 0);
    return dist(on.at(-1)!.at!, at) <= extra[best] ? end : on[best].entries[0].index;
  }
  const pos = stopPositions(line, stops),
    along = inCount(line, pos)(me.along);
  const after = pos.findIndex(p => p.along !== null && p.inOrder && p.along > along);
  return after < 0 ? end : Math.min(...groupAt(ds, r, stops[after].index));
}

export const countGaps = (legs: Leg[]) => legs.filter(l => l.gapBefore).length;
export interface Repair {
  ways: Member[];
  /** What it does, in words. */
  about: string;
  complete: boolean;
}
/**
 * Put a broken path right while moving as little as possible: turn round stretches listed backwards,
 * drop a road repeated at a break, and only then chain everything from scratch.
 */
export function repairOrder(ds: Dataset, r: OsmRelation): Repair | null {
  const start = traceRoute(ds, r);
  if (!countGaps(start) || start.some(l => l.missing)) return null;
  const score = (ms: Member[]) => {
    const legs = traceRoute(ds, { ...r, members: ms });
    const wrong = legs.filter(l => {
      const o = onewayFor(ds.way(l.way)?.tags, modeOf(r.tags).rail);
      return o !== 0 && o !== l.dir;
    }).length;
    return { legs, gaps: countGaps(legs), wrong };
  };
  let ways = start.map(l => r.members[l.index]),
    now = score(ways),
    turned = 0,
    dropped = 0;
  const better = (a: { gaps: number; wrong: number }, b: { gaps: number; wrong: number }) =>
    a.gaps < b.gaps || (a.gaps === b.gaps && a.wrong < b.wrong);
  for (let round = 0; round < 20 && now.gaps; round++) {
    const cuts = [0, ...now.legs.flatMap((l, i) => (l.gapBefore ? [i] : [])), ways.length];
    if (cuts.length > 40) break;
    let best: { ways: Member[]; s: ReturnType<typeof score>; drop: boolean } | null = null;
    const consider = (w: Member[], drop: boolean) => {
      const s = score(w);
      if (better(s, best?.s ?? now)) best = { ways: w, s, drop };
    };
    for (let k = 1; k < cuts.length; k++)
      if (cuts[k] - cuts[k - 1] > 1)
        consider(
          [...ways.slice(0, cuts[k - 1]), ...ways.slice(cuts[k - 1], cuts[k]).reverse(), ...ways.slice(cuts[k])],
          false,
        );
    if (!best)
      for (const c of cuts.slice(1, -1))
        for (const i of [c - 1, c])
          if (ways.filter(m => m.ref === ways[i].ref).length > 1)
            consider(
              ways.filter((_, x) => x !== i),
              true,
            );
    if (!best) break;
    const b = best as { ways: Member[]; s: ReturnType<typeof score>; drop: boolean };
    ways = b.ways;
    now = b.s;
    b.drop ? dropped++ : turned++;
  }
  const sorted = now.gaps ? sortedWays(ds, r) : null;
  if (sorted && score(sorted).gaps < now.gaps)
    return { ways: sorted, about: 'Puts the ways in order', complete: false };
  if (!turned && !dropped) return null;
  return {
    ways,
    complete: !now.gaps && !now.wrong,
    about: [
      turned && 'Turns reversed ways round',
      dropped && `${turned ? 'drops' : 'Drops'} ${dropped === 1 ? 'a repeated way' : `${dropped} repeated ways`}`,
    ]
      .filter(Boolean)
      .join(' and '),
  };
}
/** Chain ways end to end. Returns null when that would not reduce the number of gaps. */
export function sortedWays(ds: Dataset, r: OsmRelation): Member[] | null {
  const before = traceRoute(ds, r);
  if (before.some(l => l.missing) || !countGaps(before)) return null;
  const idx = pathIndexes(ds, r),
    ms = idx.map(i => r.members[i]),
    ways = ms.map(m => ds.way(m.ref)!);
  const ends = ways.map(w => (isRing(w) ? w.nodes : [w.nodes[0], w.nodes[w.nodes.length - 1]]));
  const at = new Map<number, number[]>();
  ends.forEach((e, i) => new Set(e).forEach(n => at.set(n, [...(at.get(n) ?? []), i])));
  const firstStop = servedStops(ds, r).find(s => s.at)?.at;
  const loose = ways.map((_, i) => i).filter(i => ends[i].some(n => at.get(n)!.length === 1));
  const near = (i: number) => (firstStop ? Math.min(...legNodes(ds, ways[i]).map(c => dist(c, firstStop))) : i);
  const pool = loose.length ? loose : ways.map((_, i) => i);
  const order: number[] = [],
    used = new Set<number>();
  let cur: number | undefined = pool.reduce((a, b) => (near(b) < near(a) ? b : a));
  let node = ends[cur].find(n => at.get(n)!.length > 1) ?? ends[cur][0];
  while (order.length < ways.length) {
    if (cur === undefined) {
      const c = ds.coord(node),
        left = ways.map((_, i) => i).filter(i => !used.has(i));
      const d = (i: number) =>
        c
          ? Math.min(
              ...ends[i].map(n => {
                const q = ds.coord(n);
                return q ? dist(c, q) : Infinity;
              }),
            )
          : i;
      cur = left.reduce((a, b) => (d(b) < d(a) ? b : a));
      const e = ends[cur],
        dn = (n: number) => {
          const q = ds.coord(n);
          return c && q ? dist(c, q) : 0;
        };
      node = isRing(ways[cur]) ? e[0] : dn(e[0]) > dn(e[1]) ? e[0] : e[1];
    }
    order.push(cur);
    used.add(cur);
    const out: number[] = isRing(ways[cur]) ? ways[cur].nodes : [node];
    let next: number | undefined,
      via = node;
    for (const n of out) {
      const f = (at.get(n) ?? []).filter(i => !used.has(i)).sort((a, b) => a - b)[0];
      if (f !== undefined) {
        next = f;
        via = n;
        break;
      }
    }
    if (next !== undefined && !isRing(ways[next])) node = ends[next][0] === via ? ends[next][1] : ends[next][0];
    else if (next !== undefined) node = via;
    cur = next;
  }
  const sorted = order.map(i => ms[i]);
  const test: OsmRelation = { ...r, members: stopsFirst(ds, r.members, sorted) };
  return countGaps(traceRoute(ds, test)) < countGaps(before) ? sorted : null;
}
const legNodes = (ds: Dataset, w: OsmWay) => w.nodes.map(n => ds.coord(n)).filter(Boolean) as LonLat[];

export interface SegmentPlan {
  route: number;
  ok: boolean;
  note: string;
  removed: number;
  added: number;
  from: number;
  to: number;
}
/** Work out how a stretch of ways would replace the matching stretch of another route. */
export function planSegment(ds: Dataset, target: OsmRelation, segment: Leg[]): SegmentPlan {
  const S = segment[0].nodes[0],
    E = segment[segment.length - 1].nodes.at(-1)!;
  const legs = traceRoute(ds, target).filter(l => !l.missing);
  const no = (note: string): SegmentPlan => ({
    route: target.id,
    ok: false,
    note,
    removed: 0,
    added: 0,
    from: 0,
    to: 0,
  });
  if (!legs.length)
    return {
      ...no('Route has no ways yet; the segment becomes its path'),
      ok: true,
      added: segment.length,
      from: target.members.length,
      to: target.members.length,
    };
  const yes = (a: number, b: number): SegmentPlan => {
    // replace legs a..b-1
    const old = legs.slice(a, b).map(l => l.way),
      neu = segment.map(l => l.way);
    if (old.length === neu.length && old.every((w, i) => w === neu[i])) return no('Already has this path');
    const from = a < legs.length ? legs[a].index : legs[legs.length - 1].index + 1;
    return {
      route: target.id,
      ok: true,
      note: '',
      removed: old.length,
      added: neu.length,
      from,
      to: b > a ? legs[b - 1].index + 1 : from,
    };
  };
  const startAt = legs.findIndex(l => l.nodes[0] === S),
    endAfter = legs.findIndex(l => l.nodes.at(-1) === S);
  const i = startAt >= 0 ? startAt : endAfter >= 0 ? endAfter + 1 : -1;
  if (i >= 0) {
    for (let j = i; j < legs.length; j++) if (legs[j].nodes.at(-1) === E) return yes(i, j + 1);
    for (let j = i; j < legs.length; j++) if (legs[j].nodes[0] === E) return yes(i, j);
    // At its last stop a route can be extended, unless that would send it straight back over the same road.
    if (i === legs.length) return legs.at(-1)!.way === segment[0].way ? no('Runs the other way') : yes(i, i);
  }
  if (legs[0].nodes[0] === E) return legs[0].way === segment.at(-1)!.way ? no('Runs the other way') : yes(0, 0);
  const has = (n: number) => legs.some(l => l.nodes.includes(n));
  if (has(S) && has(E)) {
    const p = legs.findIndex(l => l.nodes.includes(S)),
      q = legs.findIndex(l => l.nodes.includes(E));
    return no(p > q ? 'Runs the other way' : 'Joins in the middle of a road; split that road first');
  }
  return no(has(S) || has(E) ? 'Meets only one end of the path' : 'Does not meet the path');
}
export function applySegment(tx: Tx, plan: SegmentPlan, segment: Leg[]) {
  tx.members(plan.route, ms => {
    const kept = ms.slice(plan.from, plan.to).filter(m => classify(tx.ds, m) !== 'path');
    return [...ms.slice(0, plan.from), ...kept, ...segment.map(l => asMember(l.way)), ...ms.slice(plan.to)];
  });
}
export const routeLength = (ds: Dataset, legs: Leg[]) => legs.reduce((s, l) => s + lineLength(legCoords(ds, l)), 0);
export type { ServedStop };
