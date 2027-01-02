import type { Dataset, Tx } from '../osm/dataset';
import type { LonLat, Member, OsmNode, OsmRelation, OsmWay, Tags } from '../osm/types';
import { dist, project } from './geo';
import {
  canonicalRole,
  classify,
  isPlatformTags,
  memberName,
  memberPoint,
  platformsOf,
  type ServedStop,
  servedStops,
} from './members';
import { isMaster, modeOf } from './modes';
import { nameByRule, nameParts } from './names';
import { stopsFirst } from './paths';
import { type Path, Router } from './router';
import { onewayFor, traceRoute } from './trace';

/**
 * A name in the local style. `like` is another route's tags to imitate, so that a Georgian network
 * gets Georgian names; the plain English pattern is used only when there is nothing to follow.
 * A template from Settings comes before both. `line` is the name of the route_master.
 */
export function autoName(t: Tags, like?: Tags, line?: string): string {
  const own = t.from && t.to ? nameByRule(t, line) : undefined;
  if (own) return own;
  const p = nameParts(like?.name),
    sameRef = !!like?.ref && !!p && p.prefix.includes(like.ref);
  const prefix =
    p && sameRef && t.ref
      ? p.prefix.replace(like!.ref!, () => t.ref!)
      : `${modeOf(t).label} ${t.ref ?? ''}`.trim() + ': ';
  return t.from && t.to ? prefix + t.from + (p?.arrow ?? ' => ') + t.to : prefix.replace(/[:：]\s*$/, '');
}
/** What comes before the stops: "Bus 5", "ავტობუსი #337". Falls back to the plain pattern. */
export const lineName = (t: Tags) =>
  nameParts(t.name)?.prefix.replace(/[:：]\s*$/, '') || autoName({ ...t, from: '', to: '' });

export function swapDirection(t: Tags): Tags {
  const out: Tags = { ...t };
  const set = (k: string, v?: string) => {
    if (v) out[k] = v;
    else delete out[k];
  };
  for (const k of Object.keys(t)) {
    const m = k.match(/^(from|to)(:.+)?$/);
    if (m) {
      const o = (m[1] === 'from' ? 'to' : 'from') + (m[2] ?? '');
      set(o, t[k]);
      if (!t[o]) delete out[k];
    }
  }
  if (t.via)
    out.via = t.via
      .split(';')
      .map(s => s.trim())
      .reverse()
      .join(';');
  // These describe one particular direction and would be wrong on the copy.
  for (const k of Object.keys(out))
    if (/^(gtfs:|ref:|source|note|fixme|wikidata|wikipedia|duration|distance)/.test(k)) delete out[k];
  // Turn the stops in each name round and keep its wording. Names without stops suit both directions.
  for (const k of Object.keys(t))
    if (/^name(:|$)/.test(k)) {
      const p = nameParts(t[k]);
      if (p) out[k] = p.prefix + p.stops.reverse().join(p.arrow);
    }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export interface Match {
  stop: ServedStop;
  platform: Member | null;
  how: 'name' | 'near' | 'same' | 'none';
}
/** Pair each stop with the platform across the street, for the return trip. */
export function matchOpposite(ds: Dataset, r: OsmRelation): Match[] {
  const used = new Set(r.members.filter(m => m.type === 'node').map(m => m.ref));
  const stops = servedStops(ds, r);
  const pool = ([...ds.all('node')] as OsmNode[]).filter(n => isPlatformTags(n.tags));
  return stops
    .map((stop, i): Match => {
      const at = stop.at,
        own = stop.entries.find(e => e.cls === 'platform') ?? stop.entries[0];
      if (i === stops.length - 1) return { stop, platform: { ...own.member, role: own.cls }, how: 'same' };
      if (!at) return { stop, platform: null, how: 'none' };
      const near = pool
        .filter(n => !used.has(n.id))
        .map(n => ({ n, d: dist(at, [n.lon, n.lat]) }))
        .filter(x => x.d < 300)
        .sort((a, b) => a.d - b.d);
      const named = stop.name ? near.find(x => x.n.tags?.name && norm(x.n.tags.name) === norm(stop.name)) : undefined;
      const pick = named ?? near.find(x => x.d < 70 && (!x.n.tags?.name || !stop.name));
      if (pick)
        return { stop, platform: { type: 'node', ref: pick.n.id, role: 'platform' }, how: named ? 'name' : 'near' };
      return { stop, platform: null, how: 'none' };
    })
    .reverse();
}

export function createOpposite(tx: Tx, r: OsmRelation, matches: Match[]): number {
  const members = matches.flatMap(m => (m.platform ? [m.platform] : []));
  const id = tx.create({ type: 'relation', tags: swapDirection(r.tags ?? {}), members });
  joinMaster(tx, id, r.id);
  return id;
}

export const isLine = (r?: OsmRelation) => isMaster(r?.tags);
/** A line that no route belongs to. */
export const isEmptyLine = (r?: OsmRelation) => isLine(r) && !r!.members.some(m => m.type === 'relation');
export const masterOf = (ds: Dataset, id: number) => ds.parents('relation', id).find(isLine);
const MASTER_KEYS = [
  'ref',
  'operator',
  'network',
  'colour',
  'network:wikidata',
  'operator:wikidata',
  'network:short',
  'operator:short',
];
/** Put a route next to its sibling under one route_master, making the master when there is none. */
export function joinMaster(tx: Tx, id: number, sibling: number) {
  const m = masterOf(tx.ds, sibling);
  if (m)
    return tx.members(m.id, ms =>
      ms.some(x => x.type === 'relation' && x.ref === id) ? ms : [...ms, { type: 'relation', ref: id, role: '' }],
    );
  createMaster(tx, [sibling, id]);
}
export function createMaster(tx: Tx, ids: number[]): number {
  const t = tx.ds.relation(ids[0])?.tags ?? {},
    tags: Tags = { type: 'route_master', route_master: t.route ?? 'bus' };
  const all = ids.map(i => tx.ds.relation(i)?.tags ?? {});
  for (const k of MASTER_KEYS) if (t[k] && all.every(x => x[k] === t[k])) tags[k] = t[k];
  tags.name = lineName(t);
  return tx.create({ type: 'relation', tags, members: ids.map(ref => ({ type: 'relation', ref, role: '' })) });
}
/**
 * A new, empty route of a line. It has the tags that describe the whole line, from the line itself and what that lacks from `like`,
 * a route of it. A route without a line gets one for both. What is about one variant, such as its ends, is not copied.
 */
export function createVariant(tx: Tx, line: number | undefined, like: number | undefined): number {
  const m = line === undefined ? {} : (tx.ds.relation(line)?.tags ?? {}),
    r = like === undefined ? {} : (tx.ds.relation(like)?.tags ?? {});
  const same = Object.fromEntries(
    MASTER_KEYS.flatMap(k => {
      const v = m[k] ?? r[k];
      return v ? [[k, v]] : [];
    }),
  );
  const id = tx.create({
    type: 'relation',
    tags: { type: 'route', route: m.route_master ?? r.route ?? 'bus', 'public_transport:version': '2', ...same },
    members: [],
  });
  if (line !== undefined) tx.members(line, ms => [...ms, { type: 'relation', ref: id, role: '' }]);
  else if (like !== undefined) createMaster(tx, [like, id]);
  return id;
}
/** Delete a relation and take it out of everything that contains it, as OSM refuses it otherwise. A line left without routes stays, unless it was never saved. All parents must be loaded. */
export function removeRelation(tx: Tx, id: number) {
  const parents = tx.ds.parents('relation', id).map(p => p.id);
  tx.remove('relation', id);
  for (const i of parents) {
    const p = tx.ds.relation(i)!,
      rest = p.members.filter(m => !(m.type === 'relation' && m.ref === id));
    if (!rest.length && i < 0 && isLine(p)) removeRelation(tx, i);
    else tx.members(i, () => rest);
  }
}
export function duplicateRoute(tx: Tx, r: OsmRelation): number {
  const tags = { ...r.tags };
  for (const k of Object.keys(tags)) if (/^gtfs:/.test(k)) delete tags[k];
  const id = tx.create({ type: 'relation', tags, members: r.members.map(m => ({ ...m })) });
  joinMaster(tx, id, r.id);
  return id;
}

/**
 * Whether a relation already stands for one direction or one round trip, so that PTv2 needs no second route.
 * PTv1 allows both forms: one relation per direction, or a single one whose ways are used there and back.
 */
export function isOneDirection(ds: Dataset, r: OsmRelation, leftHand: boolean): boolean {
  const t = r.tags ?? {},
    directional = r.members.some(m => /^(forward|backward)/.test(m.role));
  const legs = traceRoute(ds, {
    ...r,
    members: r.members.map(m => (classify(ds, m) === 'path' ? { ...m, role: '' } : m)),
  });
  if (!legs.length) return !directional;
  const rail = modeOf(t).rail,
    sound = legs.every(l => {
      const o = onewayFor(ds.way(l.way)?.tags, rail);
      return !l.missing && !l.gapBefore && (!o || o === l.dir);
    });
  const same = (a?: string, b?: string) => !!a && !!b && norm(a) === norm(b);
  const opposite = (masterOf(ds, r.id)?.members ?? []).some(m => {
    const o = m.type === 'relation' && m.ref !== r.id ? ds.relation(m.ref)?.tags : undefined;
    return same(o?.from, t.to) && same(o?.to, t.from);
  });
  if (opposite && (sound || !directional)) return true;
  if (sound && t['public_transport:version'] === '2') return true;
  const again = 1 - new Set(legs.map(l => l.way)).size / legs.length,
    closed = sound && legs[0].nodes[0] === legs.at(-1)!.nodes.at(-1);
  if (t.roundtrip === 'yes' && !directional) return true;
  if (closed) return t.roundtrip === 'yes' || again < 0.4; // mostly the same roads twice is there and back, not a loop
  if (directional || t['public_transport:version'] === '1') return false;
  // Nothing says which it is, so the stops decide: with both directions in it, a good part of them serves only the way back.
  const p = planV2(ds, r, leftHand);
  if ('error' in p) return true;
  const there = new Set(p.there.stops.map(m => m.type + m.ref)),
    only = p.back.stops.filter(m => !there.has(m.type + m.ref)).length;
  return only < 2 || only < (there.size + only) / 4;
}
/** The same route in the PTv2 form: stops first in order, standard roles, ways without roles. */
export function normaliseV2(tx: Tx, id: number) {
  const r = tx.ds.relation(id)!,
    stops = servedStops(tx.ds, r),
    tags: Tags = { ...r.tags, type: 'route', 'public_transport:version': '2' };
  const from = tags.from || stops[0]?.name,
    to = tags.to || stops.at(-1)?.name;
  if (from) tags.from = from;
  if (to) tags.to = to;
  tx.put({ ...r, tags, members: stopsFirst(tx.ds, r.members).map(m => ({ ...m, role: canonicalRole(tx.ds, m) })) });
}

export interface V2Plan {
  there: { path: Path; stops: Member[] };
  back: { path: Path; stops: Member[] };
  unused: Member[];
  leftWays: number;
  oneWayOnly: boolean;
}
/**
 * Derive two one-direction routes from a relation that describes both.
 * Works from the road network inside the relation, so it does not depend on member order or on roles being right.
 */
export function planV2(ds: Dataset, r: OsmRelation, leftHand: boolean): V2Plan | { error: string } {
  const ids = new Set(r.members.filter(m => classify(ds, m) === 'path').map(m => m.ref));
  const missing = [...ids].filter(i => !ds.way(i));
  if (missing.length) return { error: `${missing.length} ways of this route could not be loaded` };
  if (!ids.size) return { error: 'The route has no ways to work from' };
  const router = new Router(ds, modeOf(r.tags), new Set(), ids);
  const deg = new Map<number, number>();
  for (const id of ids) {
    const w = ds.way(id) as OsmWay;
    for (const n of [w.nodes[0], w.nodes.at(-1)!]) deg.set(n, (deg.get(n) ?? 0) + 1);
    w.nodes.slice(1, -1).forEach(n => {
      if (deg.has(n)) deg.set(n, deg.get(n)! + 1);
    });
  }
  let ends = [...deg].filter(([, d]) => d === 1).map(([n]) => n);
  if (ends.length < 2) {
    const all = [...deg.keys()].filter(n => ds.coord(n));
    if (all.length < 2) return { error: 'The route has too few ways to work from' };
    const far = (n: number) =>
      all.reduce((a, b) => (dist(ds.coord(b)!, ds.coord(n)!) > dist(ds.coord(a)!, ds.coord(n)!) ? b : a));
    const a = far(all[0]);
    ends = [a, far(a)];
  }
  let best: { there: Path; back: Path | null; score: number } | null = null;
  for (const a of ends.slice(0, 12))
    for (const b of ends.slice(0, 12))
      if (a !== b) {
        const there = router.between(a, b);
        if (!there) continue;
        const back = router.between(b, a),
          score = there.length + (back?.length ?? 0) * (back ? 1 : 0);
        if (!best || score > best.score) best = { there, back, score };
      }
  if (!best) return { error: 'The ways of this route are not connected. Fill the gaps first' };
  const stops = r.members.filter(m => ['stop', 'platform'].includes(classify(ds, m)));
  // Keep the direction the author started with: the first listed stop belongs near the start.
  const p0 = stops.map(m => memberPoint(ds, m)).find(Boolean),
    start = pathLine(ds, best.there)[0],
    finish = pathLine(ds, best.there).at(-1)!;
  if (best.back && p0 && dist(p0, finish) < dist(p0, start))
    best = { there: best.back, back: best.there, score: best.score };
  const used = new Set<Member>();
  const passed = (path: Path) => {
    const line = pathLine(ds, path);
    return stops
      .flatMap(m => {
        const at = memberPoint(ds, m);
        if (!at || line.length < 2) return [];
        const p = project(at, line);
        if (p.d > 60) return [];
        const side = leftHand ? -p.side : p.side;
        const role = m.role.toLowerCase();
        const terminal = p.along < 40 || p.along > lineEnd(line) - 40;
        if (side < 0 && p.d > 2 && !terminal) return [];
        if (path === best!.there ? /backward/.test(role) : /forward/.test(role)) return [];
        return [{ m, along: p.along }];
      })
      .sort((a, b) => a.along - b.along);
  };
  const ways = [best.there, ...(best.back ? [best.back] : [])].map(passed),
    served = new Set(ways.flatMap(l => l.map(x => x.m)));
  // A stop position lies on the road of both directions, and goes with its platform.
  const tied = [...platformsOf(ds, r)].filter(([, p]) => served.has(p)),
    isTied = new Set(tied.flat());
  const pick = (on: { m: Member; along: number }[]) => {
    return on
      .filter(x => !tied.some(([m]) => m === x.m))
      .flatMap(x => [...tied.filter(([, p]) => p === x.m).map(([m]) => ({ m, along: x.along })), x])
      .map(({ m, along }) => {
        used.add(m);
        return { m: { ...m, role: canonicalRole(ds, m) }, along, tied: isTied.has(m) };
      })
      .reduce<{ m: Member; along: number; tied: boolean }[]>((out, x) => {
        // At one stop the stop position comes before its platform.
        const p = out.at(-1),
          a = p && memberName(ds, p.m),
          b = memberName(ds, x.m);
        if (
          p?.m.role.startsWith('platform') &&
          x.m.role.startsWith('stop') &&
          !x.tied &&
          !p.tied &&
          x.along - p.along < 30 &&
          (!a || !b || a === b)
        )
          out.splice(-1, 0, x);
        else out.push(x);
        return out;
      }, [])
      .map(x => x.m);
  };
  const there = { path: best.there, stops: pick(ways[0]) };
  const back = best.back ? { path: best.back, stops: pick(ways[1]) } : { path: { spans: [], length: 0 }, stops: [] };
  const driven = new Set([...there.path.spans, ...back.path.spans].map(s => s.way));
  return {
    there,
    back,
    unused: stops.filter(m => !used.has(m)),
    leftWays: [...ids].filter(i => !driven.has(i)).length,
    oneWayOnly: !best.back,
  };
}
const lineEnd = (l: LonLat[]) => l.reduce((s, p, i) => (i ? s + dist(l[i - 1], p) : 0), 0);
export function pathLine(ds: Dataset, p: Path): LonLat[] {
  return p.spans.flatMap(s => {
    const w = ds.way(s.way)!,
      a = Math.min(s.from, s.to),
      b = Math.max(s.from, s.to),
      c = w.nodes
        .slice(a, b + 1)
        .map(n => ds.coord(n))
        .filter(Boolean) as LonLat[];
    return s.from > s.to ? c.reverse() : c;
  });
}
/** Turn the original into the outbound route, keeping its history, and add the return route beside it. */
export function applyV2(tx: Tx, id: number, plan: V2Plan, realise: (p: Path) => Member[]): [number, number | null] {
  const r = tx.ds.relation(id)!;
  // On these stretches passengers may board anywhere, which PTv2 keeps as a role of the way.
  const hail = new Set(r.members.filter(m => m.type === 'way' && m.role === 'hail_and_ride').map(m => m.ref));
  const ways = (p: Path) => realise(p).map(m => (hail.has(m.ref) ? { ...m, role: 'hail_and_ride' } : m));
  return applyDirections(
    tx,
    id,
    { stops: plan.there.stops, ways: ways(plan.there.path) },
    plan.oneWayOnly ? null : () => ({ stops: plan.back.stops, ways: ways(plan.back.path) }),
  );
}
interface Direction {
  stops: Member[];
  ways: Member[];
}
export function applyDirections(
  tx: Tx,
  id: number,
  there: Direction,
  back: (() => Direction) | null,
): [number, number | null] {
  const r = tx.ds.relation(id)!,
    others = r.members.filter(m => classify(tx.ds, m) === 'other');
  const name = (ms: Member[], end: 0 | -1) => (ms.length ? memberName(tx.ds, ms.at(end)!) : '');
  const base: Tags = { ...r.tags, type: 'route', 'public_transport:version': '2' };
  const from = name(there.stops, 0) || base.from,
    to = name(there.stops, -1) || base.to;
  if (from) base.from = from;
  if (to) base.to = to;
  if (base.from && base.to) {
    const p = nameParts(base.name),
      arrow = p?.arrow ?? ' => ';
    // A name that already says from where to where keeps its wording; any other gets the usual one.
    base.name =
      (p ? undefined : nameByRule(base, masterOf(tx.ds, id)?.tags?.name)) ??
      (p ? p.prefix : `${base.name ?? lineName(base)}: `) + base.from + arrow + base.to;
  }
  tx.put({ ...r, tags: base, members: stopsFirst(tx.ds, [...there.stops, ...others], there.ways) });
  if (!back) return [id, null];
  const b = back(),
    other = tx.create({ type: 'relation', tags: swapDirection(base), members: stopsFirst(tx.ds, b.stops, b.ways) });
  joinMaster(tx, other, id);
  return [id, other];
}
