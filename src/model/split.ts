import { Dataset, type Tx } from '../osm/dataset';
import type { LonLat, Member, OsmRelation, OsmWay } from '../osm/types';
import { bearing, dist, lineLength } from './geo';
import { isClosed, onewayFor } from './trace';

const firstOf = (w: OsmWay) => w.nodes[0], lastOf = (w: OsmWay) => w.nodes[w.nodes.length - 1];
const endsOf = (w?: OsmWay): number[] => (!w || !w.nodes.length ? [] : isClosed(w) ? w.nodes : [firstOf(w), lastOf(w)]);

/**
 * Split a way at the given node positions and repair every loaded relation that uses it.
 * The longest piece keeps the id and history. Returns the piece ids in the way's own node order.
 * Callers must have downloaded all parent relations first (see prepareSplit).
 */
export function splitWay(tx: Tx, wayId: number, at: number[]): number[] {
  const ds = tx.ds, w = ds.way(wayId);
  if (!w) throw new Error(`Way ${wayId} is not loaded`);
  if (isClosed(w)) throw new Error(`Way ${wayId} is a closed loop and cannot be split automatically`);
  const cuts = [...new Set(at)].filter(i => Number.isInteger(i) && i > 0 && i < w.nodes.length - 1).sort((a, b) => a - b);
  if (!cuts.length) return [wayId];
  const parents = ds.parents('way', wayId);
  if (wayId > 0 && (!ds.splitSeen.has(wayId) || ds.base.get('w' + wayId) === w)) ds.splitSeen.set(wayId, Object.fromEntries(parents.map(r => [r.id, r.version ?? 0])));
  const bounds = [0, ...cuts, w.nodes.length - 1];
  const pieces = bounds.slice(1).map((b, i) => w.nodes.slice(bounds[i], b + 1));
  const len = pieces.map(p => lineLength(p.map(n => ds.coord(n)).filter(Boolean) as LonLat[]));
  const keep = len.indexOf(Math.max(...len));
  const ids = pieces.map((nodes, i) => {
    if (i === keep) { tx.put({ ...w, nodes }); return wayId; }
    return tx.create({ type: 'way', nodes, tags: { ...w.tags } });
  });
  for (const r of parents) repairRelation(tx, r, w, ids);
  return ids;
}

const isVia = (m: Member) => m.role === 'via' || m.role === 'intersection';
/** Junction-like relations: a road there means "arriving from" or "leaving to", not a stretch that is covered. The junction itself is not always a member. */
const isTurn = (ms: Member[]) => ms.some(m => m.type === 'way' && (m.role === 'from' || m.role === 'to')) && (ms.some(m => m.type === 'node') || ms.some(isVia) || (ms.some(m => m.role === 'from') && ms.some(m => m.role === 'to')));

/** `old` is the way as it was before the split; `ids` are its pieces in the old node order. */
export function repairRelation(tx: Tx, r: OsmRelation, old: OsmWay, ids: number[]) {
  const ds = tx.ds;
  tx.members(r.id, ms => {
    if (!ms.some(m => m.type === 'way' && m.ref === old.id)) return ms;
    return isTurn(ms) ? turnMembers(ds, r, ms, old, ids, () => tx.unsure?.add(r.id)) : lineMembers(ds, ms, old, ids);
  });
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
    const enter = touching(ds, ms, ways, a, -1, old), leave = touching(ds, ms, ways, b, 1, old);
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
  const at = (n: number) => { const m = ms[ways[n]]; return m ? ds.way(m.ref) : undefined; };
  const next = at(k + step);
  if (!next) return null;
  const e = endsOf(next), f = e.includes(firstOf(old)), l = e.includes(lastOf(old));
  if (f !== l) return f ? firstOf(old) : lastOf(old);
  if (!f) return null;
  // The neighbour meets both ends. The road beyond it shows which of them it was reached by.
  const beyond = at(k + 2 * step), g = beyond ? endsOf(beyond) : [];
  const bf = g.includes(firstOf(old)), bl = g.includes(lastOf(old));
  return bf === bl ? null : bf ? lastOf(old) : firstOf(old);
}

/** The points where the turn happens. A via road counts with both its ends, using its shape from before the split. */
function junctionOf(ds: Dataset, ms: Member[], old: OsmWay): Set<number> {
  const via = ms.filter(isVia).flatMap(m => (m.type === 'node' ? [m.ref] : m.type === 'way' ? endsOf(m.ref === old.id ? old : ds.way(m.ref)) : []));
  if (ms.some(isVia)) return new Set(via);
  // Destination signs may leave the junction out. Then it is where "from" and "to" meet.
  const nodes = (role: string) => new Set(ms.filter(m => m.role === role).flatMap(m => (m.type === 'node' ? [m.ref] : m.type === 'way' ? (m.ref === old.id ? old : ds.way(m.ref))?.nodes ?? [] : [])));
  const from = nodes('from'), to = nodes('to'), meet = new Set([...from].filter(n => to.has(n)));
  // A point listed under any other role, or none, tells which of several shared points is meant.
  const named = ms.filter(m => m.type === 'node' && meet.has(m.ref)).map(m => m.ref);
  if (named.length) return new Set(named);
  if (meet.size) return meet;
  const own = ms.some(m => m.role === 'from' && m.type === 'way' && m.ref === old.id);
  const other = own ? to : from; // they do not touch: the part nearest to the other road, or else to the sign
  return other.size ? other : new Set(ms.flatMap(m => (m.type === 'node' ? [m.ref] : [])));
}

function turnMembers(ds: Dataset, r: OsmRelation, ms: Member[], old: OsmWay, ids: number[], unsure = () => {}): Member[] {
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
    if (!isVia(m)) return m.role === 'from' || m.role === 'to' ? [{ ...m, ref: pieceFor(m) }] : ids.map(ref => ({ ...m, ref }));
    // Via roads are listed from "from" towards "to".
    const k = viaRoads.indexOf(m), before = k > 0 ? ds.way(viaRoads[k - 1].ref) : ds.way(ms.find(x => x.role === 'from' && x.type === 'way')?.ref ?? 0);
    const after = k < viaRoads.length - 1 ? ds.way(viaRoads[k + 1].ref) : ds.way(ms.find(x => x.role === 'to' && x.type === 'way')?.ref ?? 0);
    const b = endsOf(before), a = endsOf(after);
    const back = (b.includes(lastOf(old)) && !b.includes(firstOf(old))) || (a.includes(firstOf(old)) && !a.includes(lastOf(old)) && !b.includes(firstOf(old)));
    return (back ? ids.slice().reverse() : ids).map(ref => ({ ...m, ref }));
  });
}
/** For relations that were already broken: the piece closest to the junction. */
function nearest(ds: Dataset, ids: number[], via: Set<number>): number | undefined {
  const pts = [...via].map(n => ds.coord(n)).filter(Boolean) as LonLat[];
  if (!pts.length) return undefined;
  const d = (id: number) => Math.min(...ds.way(id)!.nodes.flatMap(n => { const c = ds.coord(n); return c ? pts.map(p => dist(c, p)) : []; }), Infinity);
  return ids.reduce((a, b) => (d(b) < d(a) ? b : a));
}

/** Signed change of heading, positive to the right. */
const swing = (a: number, b: number) => { const d = (b - a + 540) % 360 - 180; return d === -180 ? 180 : d; };
/**
 * The road ran through the junction, so both pieces meet it. One-way direction and
 * the kind of turn tell which piece the rule was written for.
 */
function bestFit(ds: Dataset, r: OsmRelation, ms: Member[], m: Member, hits: number[], via: Set<number>): number | null {
  const arriving = m.role === 'from', other = ms.find(x => x.type === 'way' && x.ref !== m.ref && x.role === (arriving ? 'to' : 'from'));
  /** Heading at the junction: towards it for "from", away from it for "to". */
  const heading = (id: number, inward: boolean): number | null => {
    const w = ds.way(id);
    if (!w) return null;
    const i = w.nodes.findIndex(n => via.has(n));
    if (i < 0) return null;
    const a = ds.coord(w.nodes[i]), b = ds.coord(w.nodes[i === 0 ? 1 : i - 1]);
    return a && b ? (inward ? bearing(b, a) : bearing(a, b)) : null;
  };
  const legal = hits.filter(id => {
    const w = ds.way(id)!, one = onewayFor(w.tags);
    if (!one) return true;
    const start = via.has(one === 1 ? firstOf(w) : lastOf(w)), end = via.has(one === 1 ? lastOf(w) : firstOf(w));
    return arriving ? end : start;
  });
  if (legal.length === 1) return legal[0];
  const rule = Object.entries(r.tags ?? {}).find(([k]) => /^restriction/.test(k))?.[1] ?? '';
  const want = /left/.test(rule) ? -90 : /right/.test(rule) ? 90 : /straight/.test(rule) ? 0 : /u_turn/.test(rule) ? 180 : null;
  if (want === null || !other) return null;
  let best: number | null = null, score = Infinity;
  for (const id of legal.length ? legal : hits) {
    const inn = heading(arriving ? id : other.ref, true), out = heading(arriving ? other.ref : id, false);
    if (inn === null || out === null) continue;
    const s = Math.abs(swing(want, swing(inn, out)));
    if (s < score) { score = s; best = id; }
  }
  return best;
}

/** Turn rules in the middle of a road that is about to be cut exactly there, where nothing tells which part they were written for. */
export function unsureTurns(ds: Dataset, cuts: Map<number, number[]>): number[] {
  const trial = new Dataset(), found = new Set<number>();
  trial.base = ds.base; trial.edits = ds.edits;
  try { trial.change('', tx => { tx.unsure = found; for (const [w, at] of cuts) splitWay(tx, w, at); }); } catch { /* the real split reports it */ }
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
    const ids = piecesOf(ds, origin), seen = ds.splitSeen.get(origin.id);
    if (!ids || ids.length < 2 || !seen) continue;
    for (const r of ds.parents('way', origin.id)) {
      // Unchanged since the split: whatever it holds now is what the user left it with.
      if (ds.edits.has('r' + r.id) || seen[r.id] === r.version) continue;
      if (isTurn(r.members) && turnMembers(ds, r, r.members, origin, ids).every((m, i) => m.ref === r.members[i]?.ref)) continue;
      repairRelation(tx, r, origin, ids);
      n++;
    }
  }
  return n;
}
/** The present pieces of a way that was split in this session, in its old node order; null if they no longer add up to it. */
export function piecesOf(ds: Dataset, origin: OsmWay): number[] | null {
  const pool = [ds.way(origin.id), ...[...ds.edits.values()].filter((e): e is OsmWay => e?.type === 'way' && e.id < 0)].filter((w): w is OsmWay => !!w);
  const out: number[] = [];
  let at = 0;
  while (at < origin.nodes.length - 1) {
    const w = pool.find(p => !out.includes(p.id) && p.nodes.length > 1 && p.nodes.every((n, i) => n === origin.nodes[at + i]));
    if (!w) return null;
    out.push(w.id);
    at += w.nodes.length - 1;
  }
  return out;
}
