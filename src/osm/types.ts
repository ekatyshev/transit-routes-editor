export type Kind = 'node' | 'way' | 'relation';
export type Tags = Record<string, string>;
export interface Member {
  type: Kind;
  ref: number;
  role: string;
}
interface Common {
  id: number;
  tags?: Tags;
  version?: number;
  timestamp?: string;
  user?: string;
  visible?: boolean;
}
export interface OsmNode extends Common {
  type: 'node';
  lat: number;
  lon: number;
}
export interface OsmWay extends Common {
  type: 'way';
  nodes: number[];
}
export interface OsmRelation extends Common {
  type: 'relation';
  members: Member[];
  center?: { lat: number; lon: number };
}
export type OsmElement = OsmNode | OsmWay | OsmRelation;
export type Key = string; // n1, w2, r-3
export type LonLat = [number, number];
export type BBox = [w: number, s: number, e: number, n: number];

export const keyOf = (type: Kind, id: number): Key => type[0] + id;
export const elKey = (e: OsmElement): Key => keyOf(e.type, e.id);
export const parseKey = (k: Key): { type: Kind; id: number } => ({
  type: k[0] === 'n' ? 'node' : k[0] === 'w' ? 'way' : 'relation',
  id: Number(k.slice(1)),
});
