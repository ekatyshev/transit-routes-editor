import type { Dataset, Tx } from '../osm/dataset';
import type { LonLat, Member, OsmNode, OsmRelation, OsmWay, Tags } from '../osm/types';
import { dist, project } from './geo';
import { classify, isPlatformTags, memberName, memberPoint, servedStops, type ServedStop } from './members';
import { modeOf } from './modes';
import { stopsFirst } from './paths';
import { Router, type Path } from './router';

export function autoName(t: Tags): string {
  const ends = [t.from, t.to].every(Boolean) ? `: ${t.from} => ${t.to}` : '';
  return `${modeOf(t).label} ${t.ref ?? ''}`.trim() + ends;
}
/** Does the name follow the PTv2 pattern, so that it is safe to regenerate? */
export const nameIsGenerated = (t: Tags) => !t.name || /(=>|⇒|→)/.test(t.name);

export function swapDirection(t: Tags): Tags {
  const out: Tags = { ...t };
  const set = (k: string, v?: string) => { if (v) out[k] = v; else delete out[k]; };
  for (const k of Object.keys(t)) {
    const m = k.match(/^(from|to)(:.+)?$/);
    if (m) { const o = (m[1] === 'from' ? 'to' : 'from') + (m[2] ?? ''); set(o, t[k]); if (!t[o]) delete out[k]; }
  }
  if (t.via) out.via = t.via.split(';').map(s => s.trim()).reverse().join(';');
  // These describe one particular direction and would be wrong on the copy.
  for (const k of Object.keys(out)) if (/^(gtfs:|ref:|source|note|fixme|wikidata|wikipedia|duration|distance)/.test(k)) delete out[k];
  if (nameIsGenerated(t)) {
    for (const k of Object.keys(out)) if (/^name:/.test(k)) delete out[k];
    out.name = autoName(out);
  } else delete out.name;
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export interface Match { stop: ServedStop; platform: Member | null; how: 'name' | 'near' | 'same' | 'none' }
/** Pair each stop with the platform across the street, for the return trip. */
export function matchOpposite(ds: Dataset, r: OsmRelation): Match[] {
  const used = new Set(r.members.filter(m => m.type === 'node').map(m => m.ref));
  const stops = servedStops(ds, r);
  const pool = ([...ds.all('node')] as OsmNode[]).filter(n => isPlatformTags(n.tags));
  return stops.map((stop, i): Match => {
    const at = stop.at, own = stop.entries.find(e => e.cls === 'platform') ?? stop.entries[0];
    if (i === stops.length - 1) return { stop, platform: { ...own.member, role: own.cls }, how: 'same' };
    if (!at) return { stop, platform: null, how: 'none' };
    const near = pool.filter(n => !used.has(n.id)).map(n => ({ n, d: dist(at, [n.lon, n.lat]) })).filter(x => x.d < 300).sort((a, b) => a.d - b.d);
    const named = stop.name ? near.find(x => x.n.tags?.name && norm(x.n.tags.name) === norm(stop.name)) : undefined;
    const pick = named ?? near.find(x => x.d < 70 && (!x.n.tags?.name || !stop.name));
    if (pick) return { stop, platform: { type: 'node', ref: pick.n.id, role: 'platform' }, how: named ? 'name' : 'near' };
    return { stop, platform: null, how: 'none' };
  }).reverse();
}

export function createOpposite(tx: Tx, r: OsmRelation, matches: Match[]): number {
  const members = matches.flatMap(m => (m.platform ? [m.platform] : []));
  const id = tx.create({ type: 'relation', tags: swapDirection(r.tags ?? {}), members });
  joinMaster(tx, id, r.id);
  return id;
}

export const masterOf = (ds: Dataset, id: number) => ds.parents('relation', id).find(p => p.tags?.type === 'route_master');
const MASTER_KEYS = ['ref', 'operator', 'network', 'colour', 'network:wikidata', 'operator:wikidata', 'network:short'];
/** Put a route next to its sibling under one route_master, making the master when there is none. */
export function joinMaster(tx: Tx, id: number, sibling: number) {
  const m = masterOf(tx.ds, sibling);
  if (m) return tx.members(m.id, ms => (ms.some(x => x.type === 'relation' && x.ref === id) ? ms : [...ms, { type: 'relation', ref: id, role: '' }]));
  createMaster(tx, [sibling, id]);
}
export function createMaster(tx: Tx, ids: number[]): number {
  const t = tx.ds.relation(ids[0])?.tags ?? {}, tags: Tags = { type: 'route_master', route_master: t.route ?? 'bus' };
  const all = ids.map(i => tx.ds.relation(i)?.tags ?? {});
  for (const k of MASTER_KEYS) if (t[k] && all.every(x => x[k] === t[k])) tags[k] = t[k];
  tags.name = `${modeOf(t).label} ${t.ref ?? ''}`.trim();
  return tx.create({ type: 'relation', tags, members: ids.map(ref => ({ type: 'relation', ref, role: '' })) });
}
export function duplicateRoute(tx: Tx, r: OsmRelation): number {
  const tags = { ...r.tags };
  for (const k of Object.keys(tags)) if (/^gtfs:/.test(k)) delete tags[k];
  const id = tx.create({ type: 'relation', tags, members: r.members.map(m => ({ ...m })) });
  joinMaster(tx, id, r.id);
  return id;
}

export interface V2Plan { there: { path: Path; stops: Member[] }; back: { path: Path; stops: Member[] }; unused: Member[]; oneWayOnly: boolean }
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
  for (const id of ids) { const w = ds.way(id) as OsmWay; for (const n of [w.nodes[0], w.nodes.at(-1)!]) deg.set(n, (deg.get(n) ?? 0) + 1); w.nodes.slice(1, -1).forEach(n => { if (deg.has(n)) deg.set(n, deg.get(n)! + 1); }); }
  let ends = [...deg].filter(([, d]) => d === 1).map(([n]) => n);
  if (ends.length < 2) {
    const all = [...deg.keys()].filter(n => ds.coord(n));
    if (all.length < 2) return { error: 'The route has too few ways to work from' };
    const far = (n: number) => all.reduce((a, b) => (dist(ds.coord(b)!, ds.coord(n)!) > dist(ds.coord(a)!, ds.coord(n)!) ? b : a));
    const a = far(all[0]);
    ends = [a, far(a)];
  }
  let best: { there: Path; back: Path | null; score: number } | null = null;
  for (const a of ends.slice(0, 12)) for (const b of ends.slice(0, 12)) if (a !== b) {
    const there = router.between(a, b);
    if (!there) continue;
    const back = router.between(b, a), score = there.length + (back?.length ?? 0) * (back ? 1 : 0);
    if (!best || score > best.score) best = { there, back, score };
  }
  if (!best) return { error: 'The ways of this route are not connected. Fill the gaps first' };
  const stops = r.members.filter(m => ['stop', 'platform'].includes(classify(ds, m)));
  // Keep the direction the author started with: the first listed stop belongs near the start.
  const p0 = stops.map(m => memberPoint(ds, m)).find(Boolean), start = pathLine(ds, best.there)[0], finish = pathLine(ds, best.there).at(-1)!;
  if (best.back && p0 && dist(p0, finish) < dist(p0, start)) best = { there: best.back, back: best.there, score: best.score };
  const used = new Set<Member>();
  const pick = (path: Path) => {
    const line = pathLine(ds, path);
    const total = line.length;
    return stops.flatMap(m => {
      const at = memberPoint(ds, m);
      if (!at || total < 2) return [];
      const p = project(at, line);
      if (p.d > 60) return [];
      const side = leftHand ? -p.side : p.side;
      const role = m.role.toLowerCase();
      const terminal = p.along < 40 || p.along > lineEnd(line) - 40;
      if (side < 0 && p.d > 2 && !terminal) return [];
      if (path === best!.there ? /backward/.test(role) : /forward/.test(role)) return [];
      return [{ m, along: p.along }];
    }).sort((a, b) => a.along - b.along).map(({ m }) => {
      used.add(m);
      return { ...m, role: (classify(ds, m) === 'platform' ? 'platform' : 'stop') + (m.role.match(/_(entry|exit)_only$/)?.[0] ?? '') };
    });
  };
  const there = { path: best.there, stops: pick(best.there) };
  const back = best.back ? { path: best.back, stops: pick(best.back) } : { path: { spans: [], length: 0 }, stops: [] };
  return { there, back, unused: stops.filter(m => !used.has(m)), oneWayOnly: !best.back };
}
const lineEnd = (l: LonLat[]) => l.reduce((s, p, i) => (i ? s + dist(l[i - 1], p) : 0), 0);
export function pathLine(ds: Dataset, p: Path): LonLat[] {
  return p.spans.flatMap(s => {
    const w = ds.way(s.way)!, a = Math.min(s.from, s.to), b = Math.max(s.from, s.to), c = w.nodes.slice(a, b + 1).map(n => ds.coord(n)).filter(Boolean) as LonLat[];
    return s.from > s.to ? c.reverse() : c;
  });
}
/** Turn the original into the outbound route, keeping its history, and add the return route beside it. */
export function applyV2(tx: Tx, id: number, plan: V2Plan, realise: (p: Path) => Member[]): [number, number | null] {
  const r = tx.ds.relation(id)!, others = r.members.filter(m => classify(tx.ds, m) === 'other');
  const name = (ms: Member[], end: 0 | -1) => ms.length ? memberName(tx.ds, ms.at(end)!) : '';
  const base: Tags = { ...r.tags, type: 'route', 'public_transport:version': '2' };
  const from = name(plan.there.stops, 0) || base.from, to = name(plan.there.stops, -1) || base.to;
  if (from) base.from = from;
  if (to) base.to = to;
  base.name = autoName(base);
  tx.put({ ...r, tags: base, members: stopsFirst(tx.ds, [...plan.there.stops, ...others], realise(plan.there.path)) });
  if (plan.oneWayOnly) return [id, null];
  const back = tx.create({ type: 'relation', tags: swapDirection(base), members: stopsFirst(tx.ds, plan.back.stops, realise(plan.back.path)) });
  joinMaster(tx, back, id);
  return [id, back];
}
