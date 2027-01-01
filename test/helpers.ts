import { Dataset } from '../src/osm/dataset';
import type { Member, OsmElement, Tags } from '../src/osm/types';
// 0.001 deg lat = 111 m; near the equator lon is the same, so coordinates below are in "hundreds of metres".
export const N = (id: number, x: number, y: number, tags?: Tags): OsmElement => ({
  type: 'node',
  id,
  lon: x / 1000,
  lat: y / 1000,
  tags,
  version: 1,
});
export const W = (id: number, nodes: number[], tags: Tags = { highway: 'residential' }): OsmElement => ({
  type: 'way',
  id,
  nodes,
  tags,
  version: 1,
});
export const m = (s: string): Member => {
  const [k, role = ''] = s.split('@');
  return { type: k[0] === 'n' ? 'node' : k[0] === 'w' ? 'way' : 'relation', ref: Number(k.slice(1)), role };
};
export const Rel = (
  id: number,
  members: string,
  tags: Tags = { type: 'route', route: 'bus', ref: '1' },
): OsmElement => ({ type: 'relation', id, members: members.split(' ').filter(Boolean).map(m), tags, version: 1 });
/** Everything in it counts as read from OSM, the relations on every road included, so that roads can be split. */
export const world = (...els: OsmElement[]) => {
  const d = new Dataset();
  d.load(els, 'api');
  d.parentsComplete();
  return d;
};
export const ways = (d: Dataset, id: number) =>
  d
    .relation(id)!
    .members.filter(x => x.type === 'way')
    .map(x => x.ref);
