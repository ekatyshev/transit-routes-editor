import type { Dataset, Tx } from '../osm/dataset';
import { keyOf, type LonLat, type Member, type OsmNode, type OsmRelation, type Tags } from '../osm/types';
import { dist } from './geo';
import { classify, isPlatformTags, isStopTags, memberName, memberPoint, platformsOf } from './members';
import { FALLBACK, modeOf } from './modes';
import { nearestOn, type Spot, spotOn, stopOnWay } from './move';
import { waysOf } from './stops';
import { servesMode } from './suggest';
import { traceRoute } from './trace';

/** A platform, or the place and name of one that is about to be made. */
export interface Platform {
  at: LonLat;
  tags: Tags;
  member?: Member;
}
export function platformOf(ds: Dataset, member: Member): Platform | null {
  const at = memberPoint(ds, member);
  return at ? { at, member, tags: ds.get(keyOf(member.type, member.ref))?.tags ?? {} } : null;
}
/** A stop position farther than this from its platform is not created, in metres. */
const REACH = 30;
/** Points of a road closer than this become the stop position. */
const SNAP = 3;
const roadsOf = (ds: Dataset, r: OsmRelation) => [
  ...new Set(
    traceRoute(ds, r)
      .filter(l => !l.missing)
      .map(l => l.way),
  ),
];

/** The stop position in OSM that belongs to a platform: on the road of the route where that passes, the nearest one of the same name. */
export function positionFor(ds: Dataset, r: OsmRelation, p: Platform): OsmNode | null {
  const mode = modeOf(r.tags),
    roads = roadsOf(ds, r),
    passes = (nearestOn(ds, roads, p.at)?.d ?? Infinity) <= REACH,
    on = new Set(roads.flatMap(w => ds.way(w)!.nodes)),
    areas = p.member ? ds.parents(p.member.type, p.member.ref).filter(a => a.tags?.type === 'public_transport') : [],
    together = new Set(areas.flatMap(a => a.members.flatMap(m => (m.type === 'node' ? [m.ref] : []))));
  let best: { n: OsmNode; d: number } | null = null;
  for (const n of ds.all('node') as Generator<OsmNode>) {
    if (!n.tags || !isStopTags(n.tags) || isPlatformTags(n.tags) || !servesMode(n.tags, mode)) continue;
    if (passes && !on.has(n.id)) continue;
    const d = dist(p.at, [n.lon, n.lat]),
      a = p.tags.name,
      b = n.tags.name;
    if (a && b && a !== b) continue;
    if (d > (a && b ? 60 : 30) && !(together.has(n.id) && d < 120)) continue;
    if (!best || d < best.d) best = { n, d };
  }
  return best?.n ?? null;
}
/** Where a stop position for a platform goes, on the road of the route. `far` when the route has no road beside it. */
export function spotFor(ds: Dataset, r: OsmRelation, p: Platform): Spot | 'far' | null {
  // A stop on the road itself needs no second point.
  if (p.member?.type === 'node' && waysOf(ds, p.member.ref).length) return null;
  const roads = roadsOf(ds, r),
    n = nearestOn(ds, roads, p.at);
  if (!n || n.d > REACH) return 'far';
  return spotOn(ds, [n.way], p.at, SNAP, { tags: positionTags(r, p) });
}
function positionTags(r: OsmRelation, p: Platform): Tags {
  const mode = modeOf(r.tags);
  return {
    public_transport: 'stop_position',
    ...(mode !== FALLBACK && { [mode.id]: 'yes' }),
    ...Object.fromEntries(Object.entries(p.tags).filter(([k]) => /^name(:|$)/.test(k))),
  };
}
export const makePosition = (tx: Tx, r: OsmRelation, p: Platform, spot: Spot) =>
  stopOnWay(tx, positionTags(r, p), spot);

/** Lists a stop position right before its platform. */
export function joinPosition(tx: Tx, id: number, platform: Member, node: number) {
  tx.members(id, ms => {
    const i = ms.findIndex(m => m.type === platform.type && m.ref === platform.ref && classify(tx.ds, m) !== 'path');
    return i < 0 || ms.some(m => m.type === 'node' && m.ref === node)
      ? ms
      : [...ms.slice(0, i), { type: 'node', ref: node, role: 'stop' }, ...ms.slice(i)];
  });
}
/** Whether a platform in this route has its stop position in it too. */
export const hasPosition = (ds: Dataset, r: OsmRelation, platform: Member) =>
  [...platformsOf(ds, r).values()].some(m => m.type === platform.type && m.ref === platform.ref);

/** Where a platform or stop position goes that makes one stop with one that is listed alone. Null when there is none. */
export function besidePartner(ds: Dataset, r: OsmRelation, m: Member): number | null {
  const at = memberPoint(ds, m),
    cls = classify(ds, m),
    name = memberName(ds, m);
  if (!at || (cls !== 'stop' && cls !== 'platform')) return null;
  const pairs = platformsOf(ds, r),
    taken = new Set([...pairs.keys(), ...pairs.values()]);
  let best: { i: number; d: number } | null = null;
  for (const [i, x] of r.members.entries()) {
    const c = classify(ds, x),
      q = memberPoint(ds, x),
      n = memberName(ds, x);
    if (!q || taken.has(x) || c === cls || (c !== 'stop' && c !== 'platform') || (n && name && n !== name)) continue;
    const d = dist(at, q);
    if (d <= (n && name ? 60 : 30) && (!best || d < best.d)) best = { i, d };
  }
  return best && (cls === 'stop' ? best.i : best.i + 1);
}
