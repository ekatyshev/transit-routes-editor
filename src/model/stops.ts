import type { Dataset, Tx } from '../osm/dataset';
import { type Kind, keyOf, type OsmRelation, type OsmWay, type Tags } from '../osm/types';
import { isPlatformTags, isStopTags } from './members';

export const isStop = (t?: Tags) => isPlatformTags(t) || isStopTags(t);
/** Tags that are about the stop, as opposed to the point of the road it sits on, such as a crossing. */
const OF_STOP =
  /^(public_transport|bus|trolleybus|share_taxi|minibus|coach|tram|light_rail|train|subway|monorail|ferry|name|alt_name|official_name|short_name|loc_name|old_name|int_name|ref|local_ref|route_ref|operator|network|shelter|bench|bin|tactile_paving|departures_board|passenger_information_display)(:|$)/;
function withoutStop(t: Tags = {}): Tags {
  const out = Object.fromEntries(Object.entries(t).filter(([k]) => !OF_STOP.test(k)));
  if (/^(bus_stop|platform)$/.test(out.highway ?? '')) delete out.highway;
  if (/^(tram_stop|halt|station|stop|platform)$/.test(out.railway ?? '')) delete out.railway;
  if (out.amenity === 'ferry_terminal') delete out.amenity;
  return out;
}
export const waysOf = (ds: Dataset, node: number) =>
  ([...ds.all('way')] as OsmWay[]).filter(w => w.nodes.includes(node));
/** Relations in which a stop is a stop. A point that stays in its road must stay in the others, such as turn restrictions. */
export const isTransit = (r: OsmRelation) => ['route', 'route_master', 'public_transport'].includes(r.tags?.type ?? '');

/** Take a stop out of a relation. A stop area that has nothing else goes too. */
function takeOut(tx: Tx, from: OsmRelation, type: Kind, id: number) {
  const rest = from.members.filter(m => !(m.type === type && m.ref === id));
  if (!rest.length && from.tags?.type === 'public_transport') tx.remove('relation', from.id);
  else tx.members(from.id, () => rest);
}

/**
 * Delete a stop from the map data and from the relations that list it. What uses it has to be loaded.
 * A stop that is a point of a road only stops being a stop: taking the point out would bend or break the road.
 */
export function deleteStop(tx: Tx, type: Kind, id: number): 'deleted' | 'untagged' {
  if (type !== 'node') return deleteShape(tx, type, id);
  const inRoad = waysOf(tx.ds, id).length > 0;
  for (const p of tx.ds.parents(type, id)) if (!inRoad || isTransit(p)) takeOut(tx, p, type, id);
  if (inRoad) tx.tags(type, id, withoutStop);
  else tx.remove(type, id);
  return inRoad ? 'untagged' : 'deleted';
}

/** What a shape can be besides a platform, such as a footway or a roof. */
const FEATURE =
  /^(highway|railway|building|building:part|barrier|amenity|leisure|landuse|man_made|shop|tourism|natural|waterway|power|indoor|historic|emergency|aeroway|area:highway|boundary)$/;
const isMore = (t?: Tags) => Object.entries(withoutStop(t)).some(([k, v]) => FEATURE.test(k) && v !== 'no');
const isBare = (t: Tags = {}) => Object.keys(t).every(k => /^(source|created_by|type)$/.test(k));
const shapeWays = (ds: Dataset, type: Kind, id: number) =>
  type === 'way'
    ? [id]
    : (ds
        .relation(id)
        ?.members.filter(m => m.type === 'way')
        .map(m => m.ref) ?? []);
/** The corners of a platform drawn as a line or an area. */
export const shapeNodes = (ds: Dataset, type: Kind, id: number) =>
  type === 'node' ? [] : [...new Set(shapeWays(ds, type, id).flatMap(w => ds.way(w)?.nodes ?? []))];
/** A shape that is something else too, or part of another area, only stops being a platform. Otherwise it goes with all that nothing else uses. */
function deleteShape(tx: Tx, type: 'way' | 'relation', id: number): 'deleted' | 'untagged' {
  const { ds } = tx,
    parents = ds.parents(type, id),
    ways = shapeWays(ds, type, id);
  const stays = isMore(ds.get(keyOf(type, id))?.tags) || parents.some(p => !isTransit(p));
  for (const p of parents.filter(isTransit)) takeOut(tx, p, type, id);
  if (stays) {
    tx.tags(type, id, withoutStop);
    return 'untagged';
  }
  const corners = shapeNodes(ds, type, id);
  tx.remove(type, id);
  if (type === 'relation')
    for (const w of ways)
      if (ds.way(w) && isBare(withoutStop(ds.way(w)!.tags)) && !ds.parents('way', w).length) tx.remove('way', w);
  const used = new Set(([...ds.all('way')] as OsmWay[]).flatMap(w => w.nodes));
  for (const n of corners)
    if (!used.has(n) && ds.node(n) && isBare(ds.node(n)!.tags) && !ds.parents('node', n).length) tx.remove('node', n);
  return 'deleted';
}
