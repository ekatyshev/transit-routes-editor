import { Dataset, type Edits, sameTags, type Tx } from '../osm/dataset';
import { keyOf, type LonLat, type Member, type OsmElement, type OsmRelation, type OsmWay } from '../osm/types';
import { bearing, dist, lineLength, project } from './geo';
import { guessSchema, pathIndexes } from './members';
import { ends, isClosed, onewayFor, traceRoute, walkRing } from './trace';

const firstOf = (w: OsmWay) => w.nodes[0],
  lastOf = (w: OsmWay) => w.nodes[w.nodes.length - 1];
const endsOf = (w?: OsmWay): number[] => (!w?.nodes.length ? [] : isClosed(w) ? w.nodes : [firstOf(w), lastOf(w)]);

/**
 * Split a way at the given node positions and repair every loaded relation that uses it.
 * The longest piece keeps the id and history. Returns the piece ids in the way's own node order.
 * A closed way needs two positions or more, and its pieces start at the first of them (see loopCuts).
 * Refuses a road whose relations were not all read from OSM first (see prepareSplit), as those left out would break.
 */
export function splitWay(tx: Tx, wayId: number, at: number[]): number[] {
  const ds = tx.ds,
    w = ds.way(wayId);
  if (!w) throw new Error(`Way ${wayId} is not loaded`);
  const closed = isClosed(w),
    size = w.nodes.length - 1;
  const cuts = [...new Set(closed ? at.map(i => i % size) : at)]
    .filter(i => Number.isInteger(i) && (closed ? i >= 0 : i > 0) && i < size)
    .sort((a, b) => a - b);
  if (closed && cuts.length === 1) throw new Error(`Way ${wayId} is a closed loop and has to be split at two points`);
  if (!cuts.length) return [wayId];
  if (wayId > 0 && !ds.parentsKnown.has(wayId))
    throw new Error('This road cannot be split yet, because not all routes on it are loaded. Try again');
  const parents = ds.parents('way', wayId);
  if (wayId > 0 && (!ds.splitSeen.has(wayId) || ds.base.get('w' + wayId) === w)) {
    // Also a route that was taken out of the way while its roads are split. It may look unchanged afterwards, when its part keeps the id.
    const seen = Object.fromEntries(parents.map(r => [r.id, r.version ?? 0]));
    for (const r of ds.base.values())
      if (r.type === 'relation' && r.visible !== false && r.members.some(m => m.type === 'way' && m.ref === wayId))
        seen[r.id] ??= r.version ?? 0;
    ds.splitSeen.set(wayId, seen);
  }
  const bounds = [0, ...cuts, size];
  const pieces = closed
    ? cuts.map((a, i) =>
        i + 1 < cuts.length
          ? w.nodes.slice(a, cuts[i + 1] + 1)
          : [...w.nodes.slice(a, -1), ...w.nodes.slice(0, cuts[0] + 1)],
      )
    : bounds.slice(1).map((b, i) => w.nodes.slice(bounds[i], b + 1));
  const len = pieces.map(p => lineLength(p.map(n => ds.coord(n)).filter(Boolean) as LonLat[]));
  const keep = len.indexOf(Math.max(...len));
  const ids = pieces.map((nodes, i) => {
    if (i === keep) {
      tx.put({ ...w, nodes });
      return wayId;
    }
    return tx.create({ type: 'way', nodes, tags: { ...w.tags } });
  });
  for (const r of parents) repairRelation(tx, r, w, ids);
  return ids;
}

/** Where a road is to be cut: one of its points, or a place on its line that has none yet. */
export type Place = number | LonLat;
/** Put a point on the line of a road, so that the road keeps its shape. Where there is one within a hand's breadth already, that is taken. */
export function addPoint(tx: Tx, wayId: number, at: LonLat): number {
  const ds = tx.ds,
    w = ds.way(wayId);
  if (!w) throw new Error(`Way ${wayId} is not loaded`);
  let best = { d: Infinity, i: 0, at };
  for (let i = 1; i < w.nodes.length; i++) {
    const a = ds.coord(w.nodes[i - 1]),
      b = ds.coord(w.nodes[i]),
      p = a && b && project(at, [a, b]);
    if (p && p.d < best.d) best = { d: p.d, i, at: p.at };
  }
  if (!best.i) throw new Error(`The points of way ${wayId} are not loaded`);
  const have = [w.nodes[best.i - 1], w.nodes[best.i]].find(n => dist(ds.coord(n)!, best.at) < 0.1);
  if (have !== undefined) return have;
  // What is known about who uses the road is noted again when it is split.
  if (ds.base.get('w' + wayId) === w) ds.splitSeen.delete(wayId);
  const node = tx.create({
    type: 'node',
    lon: Number(best.at[0].toFixed(7)),
    lat: Number(best.at[1].toFixed(7)),
    tags: {},
  });
  tx.put({ ...w, nodes: [...w.nodes.slice(0, best.i), node, ...w.nodes.slice(best.i)] });
  return node;
}
/** Split a road at one place, or a closed one at two, in one change. Points are added where they are missing. */
export function splitAtPlaces(tx: Tx, wayId: number, places: Place[]): number[] {
  const nodes = places.map(p => (typeof p === 'number' ? p : addPoint(tx, wayId, p))),
    w = tx.ds.way(wayId)!;
  return splitWay(tx, wayId, isClosed(w) ? loopCuts(tx.ds, wayId, nodes) : nodes.map(n => w.nodes.indexOf(n)));
}
/** The same without changing anything: the points that would be cut, and the new ones. Null when that divides nothing. */
export function planPlaces(ds: Dataset, wayId: number, places: Place[]): { at: number[]; fresh: LonLat[] } | null {
  const w = ds.way(wayId);
  if (!w) return null;
  const trial = new Dataset();
  trial.base = ds.base;
  trial.edits = ds.edits;
  trial.splitSeen = new Map(ds.splitSeen);
  trial.reserveIds();
  return trial.change('', tx => {
    const nodes = places.map(p => (typeof p === 'number' ? p : addPoint(tx, wayId, p))),
      now = trial.way(wayId)!,
      size = now.nodes.length - 1,
      cuts = isClosed(now)
        ? loopCuts(trial, wayId, nodes)
        : nodes.map(n => now.nodes.indexOf(n)).filter(i => i > 0 && i < size);
    if (cuts.length < (isClosed(now) ? 2 : 1)) return null;
    const at = cuts.map(i => now.nodes[i]),
      old = at.filter(n => w.nodes.includes(n));
    return {
      at: old.map(n => w.nodes.indexOf(n)),
      fresh: at.filter(n => !old.includes(n)).map(n => trial.coord(n)!),
    };
  });
}

const isVia = (m: Member) => m.role === 'via' || m.role === 'intersection';
/** Junction-like relations: a road there means "arriving from" or "leaving to", not a stretch that is covered. The junction itself is not always a member. */
const isTurn = (ms: Member[]) =>
  ms.some(m => m.type === 'way' && (m.role === 'from' || m.role === 'to')) &&
  (ms.some(m => m.type === 'node') ||
    ms.some(isVia) ||
    (ms.some(m => m.role === 'from') && ms.some(m => m.role === 'to')));

/** `old` is the way as it was before the split; `ids` are its pieces in the old node order. */
export function repairRelation(tx: Tx, r: OsmRelation, old: OsmWay, ids: number[]) {
  const ds = tx.ds;
  tx.members(r.id, ms => {
    if (!ms.some(m => m.type === 'way' && m.ref === old.id)) return ms;
    return isTurn(ms)
      ? turnMembers(ds, r, ms, old, ids, () => tx.unsure?.add(r.id))
      : isClosed(old)
        ? loopMembers(ds, r, ms, old, ids)
        : lineMembers(ds, ms, old, ids);
  });
}

/** The pieces met on a walk along these points, in the order they are passed. */
export function piecesAlong(ds: Dataset, ids: number[], nodes: number[]): number[] {
  const on = new Map<string, number>(),
    out: number[] = [];
  for (const id of ids)
    ds.way(id)!.nodes.forEach((n, i, l) => {
      if (i) {
        on.set(`${l[i - 1]}|${n}`, id);
        on.set(`${n}|${l[i - 1]}`, id);
      }
    });
  for (let i = 1; i < nodes.length; i++) {
    const id = on.get(`${nodes[i - 1]}|${nodes[i]}`);
    if (id !== undefined && out.at(-1) !== id) out.push(id);
  }
  return out.length > 1 && out[0] === out.at(-1) ? out.slice(0, -1) : out;
}
/** The data as it was with a loop in one piece, to see how a route runs over it. */
function withLoop(ds: Dataset, loop: OsmWay): Dataset {
  const was = new Dataset();
  was.base = ds.base;
  was.edits = new Map(ds.edits).set('w' + loop.id, loop);
  return was;
}
/** Where routes come on to a loop and leave it. */
interface Pass {
  index: number;
  nodes: number[];
  joints: number[];
}
function passes(ds: Dataset, r: OsmRelation, loop: OsmWay): Pass[] {
  if (r.tags?.type !== 'route' && r.tags?.type !== 'x-reroute') return []; // also the old shape of a route that is being rerouted
  if (guessSchema(ds, r) !== 'v1') {
    const legs = traceRoute(ds, r);
    return legs.flatMap((l, k) => {
      if (l.way !== loop.id || l.missing) return [];
      const from = l.nodes[0],
        to = l.nodes[l.nodes.length - 1],
        on = k > 0 && !l.gapBefore && !legs[k - 1].missing,
        off = legs[k + 1] && !legs[k + 1].gapBefore && !legs[k + 1].missing;
      return [
        { index: l.index, nodes: on || off ? l.nodes : [], joints: [...(on ? [from] : []), ...(off ? [to] : [])] },
      ];
    });
  }
  // Both directions in one relation: all of the loop is used, from wherever its neighbours touch it.
  const path = pathIndexes(ds, r);
  return path.flatMap((i, k) => {
    if (r.members[i].ref !== loop.id) return [];
    const joints = [path[k - 1], path[k + 1]].flatMap(j => {
      const w = j === undefined ? undefined : ds.way(r.members[j].ref);
      return w && w.id !== loop.id ? [...new Set(ends(w))].filter(n => loop.nodes.includes(n)) : [];
    });
    return [{ index: i, nodes: joints.length ? walkRing(ds, loop, joints[0], joints[0]).nodes : [], joints }];
  });
}
/**
 * Where to cut a loop so that a route can use the part between these points. Every other route on it is cut free
 * at the points where it comes and goes as well, or its roads would no longer meet the pieces at their ends.
 * `besides` is a route that gets all its roads anew, so it does not matter where it ran, or one as it is without the roads it loses.
 */
export function loopCuts(ds: Dataset, wayId: number, at: number[], besides?: number | OsmRelation): number[] {
  const w = ds.way(wayId)!,
    own = [...new Set(at)].map(n => w.nodes.indexOf(n)).filter(i => i >= 0);
  if (own.length < 2) return [];
  return [
    ...new Set([
      ...own,
      ...ds
        .parents('way', wayId)
        .filter(r => r.id !== besides)
        .flatMap(r => passes(ds, typeof besides === 'object' && besides.id === r.id ? besides : r, w))
        .flatMap(p => p.joints)
        .map(n => w.nodes.indexOf(n)),
    ]),
  ].sort((a, b) => a - b);
}
/** A route keeps the part of the loop it runs over; boundaries, areas and streets keep all of it. */
function loopMembers(ds: Dataset, r: OsmRelation, ms: Member[], old: OsmWay, ids: number[]): Member[] {
  const was = withLoop(ds, old),
    parts = new Map(passes(was, { ...r, members: ms }, old).map(p => [p.index, piecesAlong(ds, ids, p.nodes)]));
  return ms.flatMap((m, i) =>
    m.type === 'way' && m.ref === old.id
      ? (parts.get(i)?.length ? parts.get(i)! : ids).map(ref => ({ ...m, ref }))
      : [m],
  );
}

/** Routes, boundaries, multipolygons, streets: all pieces take the place of the way, in the order they are passed. */
function lineMembers(ds: Dataset, ms: Member[], old: OsmWay, ids: number[]): Member[] {
  const isOld = (m?: Member) => m?.type === 'way' && m.ref === old.id;
  const ways = ms.flatMap((m, i) => (m.type === 'way' ? [i] : [])); // positions, skipping stops and the like
  const reversed = new Map<number, boolean>();
  for (let a = 0; a < ways.length; a++) {
    if (!isOld(ms[ways[a]])) continue;
    let b = a;
    while (isOld(ms[ways[b + 1]])) b++; // the same road several times in a row: there and back
    const enter = touching(ds, ms, ways, a, -1, old),
      leave = touching(ds, ms, ways, b, 1, old);
    let first: boolean;
    if (enter !== null) first = enter === lastOf(old);
    else if (leave !== null) first = (leave === firstOf(old)) !== ((b - a) % 2 === 1);
    else first = ms[ways[a]].role === 'backward';
    // An even number of passes that still gets across is no there and back but a road listed twice by mistake.
    const twice = enter !== null && leave !== null && enter !== leave && (b - a) % 2 === 1;
    for (let k = a; k <= b; k++) reversed.set(ways[k], first !== (!twice && (k - a) % 2 === 1));
    a = b;
  }
  return ms.flatMap((m, i) => {
    if (!isOld(m)) return [m];
    return (reversed.get(i) ? ids.slice().reverse() : ids).map(ref => ({ ...m, ref }));
  });
}

/** The end of the old way at which it meets its neighbour in the member list, or null when that is not clear. */
function touching(ds: Dataset, ms: Member[], ways: number[], k: number, step: 1 | -1, old: OsmWay): number | null {
  const at = (n: number) => {
    const m = ms[ways[n]];
    return m ? ds.way(m.ref) : undefined;
  };
  const next = at(k + step);
  if (!next) return null;
  const e = endsOf(next),
    f = e.includes(firstOf(old)),
    l = e.includes(lastOf(old));
  if (f !== l) return f ? firstOf(old) : lastOf(old);
  if (!f) return null;
  // The neighbour meets both ends. The road beyond it shows which of them it was reached by.
  const beyond = at(k + 2 * step),
    g = beyond ? endsOf(beyond) : [];
  const bf = g.includes(firstOf(old)),
    bl = g.includes(lastOf(old));
  return bf === bl ? null : bf ? lastOf(old) : firstOf(old);
}

/** The points where the turn happens. A via road counts with both its ends, using its shape from before the split. */
function junctionOf(ds: Dataset, ms: Member[], old: OsmWay): Set<number> {
  const via = ms
    .filter(isVia)
    .flatMap(m =>
      m.type === 'node' ? [m.ref] : m.type === 'way' ? endsOf(m.ref === old.id ? old : ds.way(m.ref)) : [],
    );
  if (ms.some(isVia)) return new Set(via);
  // Destination signs may leave the junction out. Then it is where "from" and "to" meet.
  const nodes = (role: string) =>
    new Set(
      ms
        .filter(m => m.role === role)
        .flatMap(m =>
          m.type === 'node' ? [m.ref] : m.type === 'way' ? ((m.ref === old.id ? old : ds.way(m.ref))?.nodes ?? []) : [],
        ),
    );
  const from = nodes('from'),
    to = nodes('to'),
    meet = new Set([...from].filter(n => to.has(n)));
  // A point listed under any other role, or none, tells which of several shared points is meant.
  const named = ms.filter(m => m.type === 'node' && meet.has(m.ref)).map(m => m.ref);
  if (named.length) return new Set(named);
  if (meet.size) return meet;
  const own = ms.some(m => m.role === 'from' && m.type === 'way' && m.ref === old.id);
  const other = own ? to : from; // they do not touch: the part nearest to the other road, or else to the sign
  return other.size ? other : new Set(ms.flatMap(m => (m.type === 'node' ? [m.ref] : [])));
}

function turnMembers(
  ds: Dataset,
  r: OsmRelation,
  ms: Member[],
  old: OsmWay,
  ids: number[],
  unsure = () => {},
): Member[] {
  const isOld = (m: Member) => m.type === 'way' && m.ref === old.id;
  const via = junctionOf(ds, ms, old);
  const pieceFor = (m: Member): number => {
    const hits = ids.filter(id => endsOf(ds.way(id)).some(n => via.has(n)));
    if (hits.length === 1) return hits[0];
    if (!hits.length) return nearest(ds, ids, via) ?? old.id;
    const best = bestFit(ds, r, ms, m, hits, via);
    if (best === null) unsure();
    return best ?? (hits.includes(old.id) ? old.id : hits[0]);
  };
  const viaRoads = ms.filter(m => isVia(m) && m.type === 'way');
  return ms.flatMap(m => {
    if (!isOld(m)) return [m];
    if (!isVia(m))
      return m.role === 'from' || m.role === 'to' ? [{ ...m, ref: pieceFor(m) }] : ids.map(ref => ({ ...m, ref }));
    // Via roads are listed from "from" towards "to".
    const k = viaRoads.indexOf(m),
      before =
        k > 0 ? ds.way(viaRoads[k - 1].ref) : ds.way(ms.find(x => x.role === 'from' && x.type === 'way')?.ref ?? 0);
    const after =
      k < viaRoads.length - 1
        ? ds.way(viaRoads[k + 1].ref)
        : ds.way(ms.find(x => x.role === 'to' && x.type === 'way')?.ref ?? 0);
    const b = endsOf(before),
      a = endsOf(after);
    if (isClosed(old)) {
      const on = old.nodes.find(n => b.includes(n)),
        off = old.nodes.find(n => a.includes(n));
      const part = on === undefined || off === undefined ? [] : piecesAlong(ds, ids, walkRing(ds, old, on, off).nodes);
      return (part.length ? part : ids).map(ref => ({ ...m, ref }));
    }
    const back =
      (b.includes(lastOf(old)) && !b.includes(firstOf(old))) ||
      (a.includes(firstOf(old)) && !a.includes(lastOf(old)) && !b.includes(firstOf(old)));
    return (back ? ids.slice().reverse() : ids).map(ref => ({ ...m, ref }));
  });
}
/** For relations that were already broken: the piece closest to the junction. */
function nearest(ds: Dataset, ids: number[], via: Set<number>): number | undefined {
  const pts = [...via].map(n => ds.coord(n)).filter(Boolean) as LonLat[];
  if (!pts.length) return undefined;
  const d = (id: number) =>
    Math.min(
      ...ds.way(id)!.nodes.flatMap(n => {
        const c = ds.coord(n);
        return c ? pts.map(p => dist(c, p)) : [];
      }),
      Infinity,
    );
  return ids.reduce((a, b) => (d(b) < d(a) ? b : a));
}

/** Signed change of heading, positive to the right. */
const swing = (a: number, b: number) => {
  const d = ((b - a + 540) % 360) - 180;
  return d === -180 ? 180 : d;
};
/**
 * The road ran through the junction, so both pieces meet it. One-way direction and
 * the kind of turn tell which piece the rule was written for.
 */
function bestFit(
  ds: Dataset,
  r: OsmRelation,
  ms: Member[],
  m: Member,
  hits: number[],
  via: Set<number>,
): number | null {
  const arriving = m.role === 'from',
    other = ms.find(x => x.type === 'way' && x.ref !== m.ref && x.role === (arriving ? 'to' : 'from'));
  /** Heading at the junction: towards it for "from", away from it for "to". */
  const heading = (id: number, inward: boolean): number | null => {
    const w = ds.way(id);
    if (!w) return null;
    const i = w.nodes.findIndex(n => via.has(n));
    if (i < 0) return null;
    const a = ds.coord(w.nodes[i]),
      b = ds.coord(w.nodes[i === 0 ? 1 : i - 1]);
    return a && b ? (inward ? bearing(b, a) : bearing(a, b)) : null;
  };
  const legal = hits.filter(id => {
    const w = ds.way(id)!,
      one = onewayFor(w.tags);
    if (!one) return true;
    const start = via.has(one === 1 ? firstOf(w) : lastOf(w)),
      end = via.has(one === 1 ? lastOf(w) : firstOf(w));
    return arriving ? end : start;
  });
  if (legal.length === 1) return legal[0];
  const rule = Object.entries(r.tags ?? {}).find(([k]) => /^restriction/.test(k))?.[1] ?? '';
  const want = /left/.test(rule)
    ? -90
    : /right/.test(rule)
      ? 90
      : /straight/.test(rule)
        ? 0
        : /u_turn/.test(rule)
          ? 180
          : null;
  if (want === null || !other) return null;
  let best: number | null = null,
    score = Infinity;
  for (const id of legal.length ? legal : hits) {
    const inn = heading(arriving ? id : other.ref, true),
      out = heading(arriving ? other.ref : id, false);
    if (inn === null || out === null) continue;
    const s = Math.abs(swing(want, swing(inn, out)));
    if (s < score) {
      score = s;
      best = id;
    }
  }
  return best;
}

/** Turn rules in the middle of a road that is about to be cut exactly there, where nothing tells which part they were written for. */
export function unsureTurns(ds: Dataset, cuts: Map<number, number[]>): number[] {
  const trial = new Dataset(),
    found = new Set<number>();
  trial.base = ds.base;
  trial.edits = ds.edits;
  trial.parentsKnown = ds.parentsKnown;
  try {
    trial.change('', tx => {
      tx.unsure = found;
      for (const [w, at] of cuts) splitWay(tx, w, at);
    });
  } catch {
    /* the real split reports it */
  }
  return [...found];
}

/**
 * Last check before saving. Someone may have put a road into a relation after we looked it up and split it.
 * Finds such relations among those just downloaded and adds the missing pieces. Returns how many were repaired.
 */
export function repairLate(tx: Tx): number {
  const ds = tx.ds;
  let n = 0;
  for (const origin of ds.origins.values()) {
    if (origin.type !== 'way') continue;
    const ids = piecesOf(ds, origin),
      seen = ds.splitSeen.get(origin.id);
    if (!ids || ids.length < 2 || !seen) continue;
    for (const r of ds.parents('way', origin.id)) {
      // Unchanged since the split: whatever it holds now is what the user left it with.
      if (ds.edits.has('r' + r.id) || seen[r.id] === r.version) continue;
      if (isTurn(r.members) && turnMembers(ds, r, r.members, origin, ids).every((m, i) => m.ref === r.members[i]?.ref))
        continue;
      repairRelation(tx, r, origin, ids);
      n++;
    }
  }
  return n;
}
/**
 * The present pieces of a way that was split in this session, in its old node order; null if they no longer add up to it.
 * A stop that has been moved along the road, or taken off it, changes the points but not the shape, unless they have to be the `same`.
 */
export function piecesOf(ds: Dataset, origin: OsmWay, same = false): number[] | null {
  const pool = [
    ds.way(origin.id),
    ...[...ds.edits.values()].filter((e): e is OsmWay => e?.type === 'way' && e.id < 0),
  ].filter((w): w is OsmWay => !!w);
  const exact = adding(pool, origin);
  if (exact || same || !ds.way(origin.id)) return exact;
  // Points are the same when they are at the same place. Those that are only in the old road or only in the pieces do not count.
  const place = (id: number, n?: OsmElement) =>
      n?.type === 'node' ? `${n.lat.toFixed(7)},${n.lon.toFixed(7)}` : `n${id}`,
    ids = new Map<string, number>(),
    idOf = (s: string) => ids.get(s) ?? ids.set(s, ids.size).get(s)!;
  const was = origin.nodes.map(n => idOf(place(n, ds.base.get(keyOf('node', n))))),
    now = pool.map(w => ({ ...w, nodes: w.nodes.map(n => idOf(place(n, ds.node(n)))) })),
    old = new Set(was),
    have = new Set(now.flatMap(w => w.nodes));
  return adding(
    now.map(w => ({ ...w, nodes: w.nodes.filter(n => old.has(n)) })),
    { ...origin, nodes: was.filter(n => have.has(n)) },
  );
}
function adding(pool: OsmWay[], origin: OsmWay): number[] | null {
  const size = origin.nodes.length - 1,
    loop = isClosed(origin);
  const from = (start: number): number[] | null => {
    const out: number[] = [];
    for (let at = start; at < start + size; ) {
      const w = pool.find(
        p =>
          !out.includes(p.id) &&
          p.nodes.length > 1 &&
          at + p.nodes.length - 1 <= start + size &&
          p.nodes.every((n, i) => n === origin.nodes[loop ? (at + i) % size : at + i]),
      );
      if (!w) return null;
      out.push(w.id);
      at += w.nodes.length - 1;
    }
    return out;
  };
  // The pieces of a loop may begin anywhere on it.
  for (let i = 0; i < (loop ? size : 1); i++) {
    const out = from(i);
    if (out) return out;
  }
  return null;
}

/** A place where a road was split in this session, between two of its present pieces. */
interface Seam {
  key: string;
  origin: OsmWay;
  left: number;
  right: number;
  needed: boolean;
  /** No point of the road was changed since. */
  exact: boolean;
}
/** What `r` lists is meant as it stands. A relation found only after the split still means the whole road, see repairLate. */
const literal = (ds: Dataset, r: OsmRelation, way: number) =>
  ds.edits.has('r' + r.id) || ds.splitSeen.get(way)?.[r.id] === (r.version ?? 0);
/** The positions of ways that stand for both pieces together, as [first, second], or null when a piece is used without the other. */
function pairs(ms: Member[], left: number, right: number): [number, number][] | null {
  const ways = ms.flatMap((m, i) => (m.type === 'way' ? [i] : [])),
    out: [number, number][] = [];
  for (let k = 0; k < ways.length; k++) {
    const m = ms[ways[k]],
      other = m.ref === left ? right : m.ref === right ? left : undefined,
      next = ms[ways[k + 1]];
    if (other === undefined) continue;
    if (next?.ref !== other || next.role !== m.role) return null;
    out.push([ways[k], ways[++k]]);
  }
  return out;
}
function seams(ds: Dataset): Seam[] {
  return [...ds.origins.values()].flatMap(origin => {
    const ids = origin.type === 'way' ? piecesOf(ds, origin) : null;
    if (origin.type !== 'way' || !ids || ids.length < 2) return [];
    const exact = !!piecesOf(ds, origin, true);
    return (isClosed(origin) ? [...ids.slice(1), ids[0]] : ids.slice(1)).map((right, i) => {
      const left = ids[i],
        a = ds.way(left)!,
        users = [...new Map([left, right].flatMap(w => ds.parents('way', w)).map(r => [r.id, r])).values()];
      const needed =
        !sameTags(a.tags, ds.way(right)!.tags) ||
        users.some(r => literal(ds, r, origin.id) && !isTurn(r.members) && !pairs(r.members, left, right));
      return { key: `${origin.id}|${lastOf(a)}`, origin, left, right, needed, exact };
    });
  });
}
/**
 * Undo splits that a route needed before this change, and nothing needs any more. `before` are the edits as they were.
 * A split made by hand stays until a route has made use of it. Roads that were separate in OSM are never touched.
 * Returns the roads that were put together.
 */
export function undoSplits(tx: Tx, before: Edits): OsmWay[] {
  const ds = tx.ds,
    old = new Dataset(),
    done = new Map<number, OsmWay>();
  old.base = ds.base;
  old.edits = before;
  old.origins = ds.origins;
  old.splitSeen = ds.splitSeen;
  const was = new Set(
    seams(old)
      .filter(s => s.needed)
      .map(s => s.key),
  );
  // One at a time, because the pieces of the next one may be what this one has just made.
  for (;;) {
    const s = was.size ? seams(ds).find(x => !x.needed && was.has(x.key)) : undefined;
    if (!s) return [...done.values()];
    const a = ds.way(s.left)!,
      b = ds.way(s.right)!,
      keep = s.right === s.origin.id ? b : a,
      gone = keep === a ? b : a;
    const users = [...new Map([a.id, b.id].flatMap(w => ds.parents('way', w)).map(r => [r.id, r])).values()].filter(r =>
      literal(ds, r, s.origin.id),
    );
    const nodes = [...a.nodes, ...b.nodes.slice(1)];
    tx.put({
      ...keep,
      nodes: isClosed(s.origin) && nodes[0] === nodes[nodes.length - 1] && s.exact ? s.origin.nodes : nodes,
    });
    for (const r of users)
      tx.members(r.id, ms => {
        const both = pairs(ms, a.id, b.id),
          drop = new Set(both?.map(p => p[1]));
        // A turn rule had been left with the part at its junction.
        return ms.flatMap((m, i) =>
          drop.has(i) ? [] : [m.type === 'way' && m.ref === gone.id ? { ...m, ref: keep.id } : m],
        );
      });
    tx.remove('way', gone.id);
    done.set(s.origin.id, s.origin);
  }
}
