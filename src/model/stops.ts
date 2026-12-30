import type { Dataset, Tx } from '../osm/dataset';
import type { Kind, OsmRelation, OsmWay, Tags } from '../osm/types';
import { isPlatformTags, isStopTags } from './members';

export const isStop = (t?: Tags) => isPlatformTags(t) || isStopTags(t);
/** Tags that are about the stop, as opposed to the point of the road it sits on, such as a crossing. */
const OF_STOP = /^(public_transport|bus|trolleybus|share_taxi|minibus|coach|tram|light_rail|train|subway|monorail|ferry|name|alt_name|official_name|short_name|loc_name|old_name|int_name|ref|local_ref|route_ref|operator|network|shelter|bench|bin|tactile_paving|departures_board|passenger_information_display)(:|$)/;
function withoutStop(t: Tags = {}): Tags {
  const out = Object.fromEntries(Object.entries(t).filter(([k]) => !OF_STOP.test(k)));
  if (/^(bus_stop|platform)$/.test(out.highway ?? '')) delete out.highway;
  if (/^(tram_stop|halt|station|stop|platform)$/.test(out.railway ?? '')) delete out.railway;
  if (out.amenity === 'ferry_terminal') delete out.amenity;
  return out;
}
const waysOf = (ds: Dataset, node: number) => ([...ds.all('way')] as OsmWay[]).filter(w => w.nodes.includes(node));
/** Relations in which a stop is a stop. A point that stays in its road must stay in the others, such as turn restrictions. */
const isTransit = (r: OsmRelation) => ['route', 'route_master', 'public_transport'].includes(r.tags?.type ?? '');

/**
 * Delete a stop from the map data and from the relations that list it. What uses it has to be loaded.
 * A stop that is a point of a road only stops being a stop: taking the point out would bend or break the road.
 */
export function deleteStop(tx: Tx, type: Kind, id: number): 'deleted' | 'untagged' {
  if (type !== 'node') throw new Error('Only stops drawn as a point can be deleted here');
  const inRoad = waysOf(tx.ds, id).length > 0;
  for (const p of tx.ds.parents(type, id)) {
    if (inRoad && !isTransit(p)) continue;
    const rest = p.members.filter(m => !(m.type === type && m.ref === id));
    if (!rest.length && p.tags?.type === 'public_transport') tx.remove('relation', p.id); else tx.members(p.id, () => rest);
  }
  if (inRoad) tx.tags(type, id, withoutStop); else tx.remove(type, id);
  return inRoad ? 'untagged' : 'deleted';
}
