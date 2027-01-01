import type { Dataset, Tx } from '../osm/dataset';
import type { LonLat, Member, OsmRelation } from '../osm/types';
import { applyStep, type Stand, type Step, seatOf } from './lay';
import { classify, pathIndexes } from './members';
import { cutsFor, pathEnd } from './paths';
import type { Span } from './router';
import { isClosed, isRing, type Leg, traceRoute } from './trace';

/**
 * Rerouting: from a chosen road on, the route gets a new shape. The roads after it leave the route at once, so that adding roads
 * works as for a route that ends there. How the route was before is kept in a relation of its own, which is never sent to OSM.
 * Being part of the data it follows undo, drafts and the splitting of roads by itself.
 */
export const REST = 'x-reroute';
/** Before the role of a road up to and including the chosen one. */
const KEPT = '\0';
const isKept = (m: Member) => m.role.startsWith(KEPT);
const plain = (m: Member): Member => (isKept(m) ? { ...m, role: m.role.slice(1) } : m);
export const isRest = (r: { type?: string; tags?: Record<string, string> } | null | undefined) =>
  r?.tags?.type === REST;

/** The old shape of the route, while it is being rerouted. */
export function restOf(ds: Dataset, id: number): OsmRelation | undefined {
  for (const e of ds.edits.values()) if (e?.type === 'relation' && isRest(e) && e.tags!.of === String(id)) return e;
  return undefined;
}
/** Routes being rerouted, and those among them that still exist. */
export const rerouted = (ds: Dataset): number[] =>
  [...ds.edits.values()].flatMap(e =>
    e?.type === 'relation' && isRest(e) && ds.relation(Number(e.tags!.of)) ? [Number(e.tags!.of)] : [],
  );

export const standOf = (l: Leg): Stand => ({
  from: l.nodes[0],
  before: l.nodes[l.nodes.length - 2],
  node: l.nodes[l.nodes.length - 1],
});

/** `index` is the last road that stays. */
export function startReroute(tx: Tx, id: number, index: number) {
  const r = tx.ds.relation(id)!,
    path = new Set(pathIndexes(tx.ds, r));
  tx.create({
    type: 'relation',
    tags: { type: REST, route: r.tags?.route ?? '', of: String(id) },
    members: r.members.map((m, i) => (path.has(i) && i <= index ? { ...m, role: KEPT + m.role } : m)),
  });
  tx.members(id, ms => ms.filter((_, i) => !path.has(i) || i <= index));
}
/** The old roads after the chosen one, in travel order. */
export const oldLegs = (ds: Dataset, rest: OsmRelation): Leg[] =>
  traceRoute(ds, rest).filter(l => !isKept(rest.members[l.index]));

/** The end of the last road that stayed, which is where the new part starts. */
export function keptStand(ds: Dataset, rest: OsmRelation): Stand | null {
  const l = traceRoute(ds, rest)
    .filter(l => isKept(rest.members[l.index]))
    .at(-1);
  return l && !l.missing ? standOf(l) : null;
}

/** The roads added since the start. */
export function newLegs(ds: Dataset, r: OsmRelation, rest: OsmRelation): Leg[] {
  const kept = rest.members.filter(isKept),
    legs = traceRoute(ds, r);
  let n = 0;
  while (n < kept.length && n < legs.length && legs[n].way === kept[n].ref) n++;
  return legs.slice(n);
}

/** Where the new roads meet the old route. `next` is the first old road that is kept, as a position in the old shape, or null when the old route ends there. */
export interface Join {
  node: number;
  at: LonLat | undefined;
  spans: Span[];
  next: number | null;
  dropped: number;
}
/** The meeting point on the road added last, the one furthest along it. */
export function findJoin(ds: Dataset, r: OsmRelation, rest: OsmRelation, stand?: Stand | null): Join | null {
  const l = newLegs(ds, r, rest).at(-1),
    w = l && !l.missing ? ds.way(l.way) : undefined;
  if (!l || !w) return null;
  const old = oldLegs(ds, rest),
    onOld = new Set(old.flatMap(o => o.nodes)),
    seat = seatOf(ds, r, stand),
    size = w.nodes.length - 1;
  // Positions along the road in the order they are passed, without the one where it is entered.
  let from: number, passed: number[];
  const walk = (a: number, b: number) =>
    Array.from({ length: Math.abs(b - a) }, (_, i) => a + (i + 1) * Math.sign(b - a));
  if (isClosed(w)) {
    if (l.gapBefore) return null;
    from = 0;
    passed = l.nodes
      .slice(1)
      .filter(n => n !== l.nodes[0])
      .map(n => w.nodes.indexOf(n))
      .reverse(); // on a roundabout the first exit counts
  } else if (seat) {
    from = seat.from;
    passed = walk(seat.from, seat.to);
  } else if (l.joinsMidway) {
    // Entered partway: whichever side reaches the old route sooner.
    const legs = traceRoute(ds, r),
      end = legs[legs.length - 2].nodes.at(-1)!;
    from = w.nodes.indexOf(end);
    const near = (p: number[]) => {
      const i = p.findIndex(x => onOld.has(w.nodes[x]));
      return i < 0 ? Infinity : i;
    };
    const a = walk(from, size),
      b = walk(from, 0),
      side = near(a) <= near(b) ? a : b;
    passed = side.slice(0, near(side) + 1);
  } else if (l.gapBefore) return null;
  else {
    from = l.dir === 1 ? 0 : size;
    passed = walk(from, size - from);
  }
  const to = passed.filter(i => onOld.has(w.nodes[i])).at(-1);
  if (to === undefined) return null;

  const node = w.nodes[to],
    k = old.findIndex(o => o.nodes.includes(node)),
    o = old[k],
    ow = ds.way(o.way)!,
    pos = o.nodes.indexOf(node),
    last = pos === o.nodes.length - 1;
  const dir = to > from ? 1 : -1;
  // The end of the new road is already a stretch of the old one, driven the same way: then nothing needs to be cut.
  const same = !isClosed(w) && o.way === w.id && o.dir === dir;
  const skip = last || same || (isRing(w) && o.way === w.id),
    n = skip ? old[k + 1] : o;
  const done = (spans: Span[]): Join => ({
    node,
    at: ds.coord(node),
    spans,
    next: n ? n.index : null,
    dropped: k + (skip ? 1 : 0),
  });
  if (same || !n) return done([]);
  const partway = !isClosed(w) && to > 0 && to < size,
    midway = n === o && pos > 0 && !isClosed(ow);
  if (!partway && !midway) return done([]);
  const nw = ds.way(n.way),
    end = (nw?.nodes.length ?? 2) - 1,
    at = midway ? (o.dir === 1 ? pos : end - pos) : n.dir === 1 ? 0 : end;
  return done([
    { way: w.id, from, to },
    { way: n.way, from: at, to: n.dir === 1 ? end : 0 },
  ]);
}
export const joinCuts = (ds: Dataset, j: Join) => cutsFor(ds, { spans: j.spans, length: 0 }, 'end');

/** Go on along the old route from the meeting point. The old roads before it are left out for good. */
export function joinOld(tx: Tx, id: number, j: Join) {
  const ds = tx.ds,
    rest = restOf(ds, id)!,
    k = j.next;
  // Only what is appended stays in the old shape, so that splitting a road that is passed again repairs it there too.
  const keep =
      k === null
        ? []
        : rest.members.filter((m, i) => (j.spans.length ? i > k : i >= k) && classify(ds, m) === 'path').map(plain),
    role = k === null ? '' : rest.members[k].role;
  tx.put({ ...rest, members: keep });
  if (j.spans.length) {
    applyStep(tx, id, {
      path: { spans: j.spans, length: 0 },
      loose: 'end',
      replace: true,
      same: false,
      stand: { from: 0, before: 0, node: 0 },
    });
    if (role) {
      const r = ds.relation(id)!,
        at = pathEnd(ds, r) - 1;
      tx.members(id, ms => ms.map((m, i) => (i === at ? { ...m, role } : m)));
    }
  }
  const at = pathEnd(ds, ds.relation(id)!),
    more = ds.relation(rest.id)!.members;
  tx.members(id, ms => [...ms.slice(0, at), ...more, ...ms.slice(at)]);
  tx.remove('relation', rest.id);
}
/** The route ends where the new roads end. */
export function endReroute(tx: Tx, id: number) {
  const rest = restOf(tx.ds, id);
  if (rest) tx.remove('relation', rest.id);
}
/** Back to the old shape. Stops changed meanwhile stay as they are now. */
export function cancelReroute(tx: Tx, id: number) {
  const ds = tx.ds,
    rest = restOf(ds, id),
    r = ds.relation(id);
  if (!rest || !r) return;
  const old = rest.members.map(plain),
    others = (ms: Member[]) => ms.filter(m => classify(ds, m) !== 'path'),
    said = (ms: Member[]) => JSON.stringify(others(ms).map(m => [m.type, m.ref, m.role]));
  const at = pathIndexes(ds, r)[0] ?? r.members.length;
  tx.members(id, ms =>
    said(ms) === said(old)
      ? old
      : [...others(ms.slice(0, at)), ...old.filter(m => classify(ds, m) === 'path'), ...others(ms.slice(at))],
  );
  tx.remove('relation', rest.id);
}

/**
 * Add a clicked road after the end of the route. When it is met partway it is driven towards the clicked side and cut where it is entered.
 * Null when it does not touch the end.
 */
export function stepOnto(
  ds: Dataset,
  r: OsmRelation,
  stand: Stand | null | undefined,
  way: number,
  side: (nodes: number[]) => number,
): Step | null {
  const w = ds.way(way),
    l = traceRoute(ds, r).at(-1);
  if (!w || !l || l.missing || isClosed(w) || w.nodes.length < 2) return null;
  const lw = ds.way(l.way)!,
    ring = isClosed(lw),
    at = ring ? null : seatOf(ds, r, stand) ? stand! : standOf(l),
    seat = seatOf(ds, r, at),
    size = w.nodes.length - 1;
  const from = ring
    ? ([0, size, ...w.nodes.keys()].find(i => lw.nodes.includes(w.nodes[i])) ?? -1)
    : w.nodes.indexOf(at!.node);
  if (from < 0 || (!ring && !seat)) return null;
  const to =
    from === 0 ? size : from === size ? 0 : side(w.nodes.slice(0, from + 1)) < side(w.nodes.slice(from)) ? 0 : size;
  const next = { way, from, to };
  return {
    path: { spans: seat ? [{ way: seat.way, from: seat.from, to: seat.to }, next] : [next], length: 0 },
    loose: seat ? true : 'end',
    replace: !!seat,
    same: false,
    stand: { from: w.nodes[from], node: w.nodes[to], before: w.nodes[to + (to ? -1 : 1)] },
  };
}
