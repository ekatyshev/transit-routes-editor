import { boxOf } from '../model/geo';
import { isPlatformTags, isStopTags } from '../model/members';
import { isMaster, modeOf } from '../model/modes';
import { wayCost } from '../model/router';
import type { Area, Backend, SignedFetch, Target, Wanted } from '../osm/backend';
import type { Incoming } from '../osm/dataset';
import { Dataset } from '../osm/dataset';
import { commitUpload, type DiffRow } from '../osm/osc';
import {
  type BBox,
  elKey,
  type LonLat,
  type OsmElement,
  type OsmNode,
  type OsmRelation,
  type OsmWay,
} from '../osm/types';

/** Serves a fixed set of elements in place of OSM. "Uploads" change only this copy. */
export class DemoBackend implements Backend {
  readonly name = 'demo';
  readonly areas = true;
  private ds = new Dataset();
  private next = 900000;
  constructor(
    els: Incoming[],
    private place: { name: string; id: number },
  ) {
    this.ds.load(els, 'api');
  }
  private copy(els: OsmElement[]) {
    return structuredClone(els) as Incoming[];
  }
  private inside(e: OsmElement, [w, s, x, n]: BBox): boolean {
    if (e.type === 'node') return e.lon >= w && e.lon <= x && e.lat >= s && e.lat <= n;
    if (e.type === 'way')
      return e.nodes.some(i => {
        const q = this.ds.node(i);
        return q && this.inside(q, [w, s, x, n]);
      });
    return e.members.some(m => {
      const q = this.ds.get(m.type[0] + m.ref);
      return q && q.type !== 'relation' && this.inside(q, [w, s, x, n]);
    });
  }
  private world: BBox = [-180, -90, 180, 90];
  private withNodes(ws: OsmWay[]): Incoming[] {
    return this.copy(ws).map(
      w => ({ ...w, geometry: (w as OsmWay).nodes.map(i => this.ds.node(i) ?? null) }) as Incoming,
    );
  }
  async routes(t: Target, modes: string[]) {
    const b = 'bbox' in t ? t.bbox : this.world;
    const rs = ([...this.ds.all('relation')] as OsmRelation[]).filter(
      r => r.tags?.type === 'route' && modes.includes(modeOf(r.tags).id) && this.inside(r, b),
    );
    const ids = new Set(rs.map(r => r.id));
    return this.copy([
      ...rs,
      ...([...this.ds.all('relation')] as OsmRelation[]).filter(
        r => isMaster(r.tags) && r.members.some(m => ids.has(m.ref)),
      ),
    ]);
  }
  async geometry(want: Wanted, _s: AbortSignal, onPart: (e: Incoming[]) => void) {
    const ms = want.routes.flatMap(i => this.ds.relation(i)?.members ?? []);
    const get = (t: string) => [...new Set(ms.filter(m => m.type === t).map(m => m.ref))];
    onPart([
      ...this.withNodes(
        get('way')
          .map(i => this.ds.way(i)!)
          .filter(Boolean),
      ),
      ...this.copy(
        get('node')
          .map(i => this.ds.node(i)!)
          .filter(Boolean),
      ),
    ]);
  }
  async stops(b: BBox) {
    return this.copy(
      ([...this.ds.all('node')] as OsmNode[]).filter(
        n => (isPlatformTags(n.tags) || isStopTags(n.tags)) && this.inside(n, b),
      ),
    );
  }
  async roads(b: BBox, mode: string) {
    const m = modeOf({ route: mode });
    return [
      ...this.withNodes(([...this.ds.all('way')] as OsmWay[]).filter(w => wayCost(w.tags, m) > 0 && this.inside(w, b))),
      ...this.copy(([...this.ds.all('relation')] as OsmRelation[]).filter(r => r.tags?.type === 'restriction')),
    ];
  }
  async streets(b: BBox) {
    return [
      ...this.withNodes(([...this.ds.all('way')] as OsmWay[]).filter(w => this.inside(w, b))),
      ...(await this.stops(b)),
      ...this.copy(([...this.ds.all('relation')] as OsmRelation[]).filter(r => this.inside(r, b))),
    ];
  }
  async roadsAlong(_l: LonLat[], mode: string) {
    return this.roads(this.world, mode);
  }
  async stopsAlong() {
    return this.stops(this.world);
  }
  private area(): Area {
    const b = boxOf(
      ([...this.ds.all('node')] as OsmNode[]).map(n => [n.lon, n.lat]),
      0.001,
    );
    return {
      ...this.place,
      detail: 'Sample area',
      level: '8',
      bbox: b,
      outline: {
        type: 'Polygon',
        coordinates: [
          [
            [b[0], b[1]],
            [b[2], b[1]],
            [b[2], b[3]],
            [b[0], b[3]],
            [b[0], b[1]],
          ],
        ],
      },
    };
  }
  async findAreas() {
    return [this.area()];
  }
  async suggestAreas() {
    return [this.area()];
  }
  async leftHandAt() {
    return false;
  }
  async outline() {
    return this.area();
  }
  async full(id: number) {
    const r = this.ds.relation(id);
    if (!r) throw new Error('Not found in OSM');
    const ws = r.members
      .filter(m => m.type === 'way')
      .map(m => this.ds.way(m.ref))
      .filter(Boolean) as OsmWay[];
    const ns = new Set([...ws.flatMap(w => w.nodes), ...r.members.filter(m => m.type === 'node').map(m => m.ref)]);
    return this.copy([...[...ns].map(i => this.ds.node(i)!).filter(Boolean), ...new Set(ws), r]);
  }
  async current(k: { nodes?: number[]; ways?: number[]; relations?: number[] }) {
    return this.copy(
      [
        ...(k.nodes ?? []).map(i => 'n' + i),
        ...(k.ways ?? []).map(i => 'w' + i),
        ...(k.relations ?? []).map(i => 'r' + i),
      ].flatMap(i => {
        const e = this.ds.base.get(i);
        return e ? [e] : [];
      }),
    );
  }
  async waysOf(node: number) {
    return this.copy(([...this.ds.all('way')] as OsmWay[]).filter(w => w.nodes.includes(node)));
  }
  async parents(type: 'way' | 'relation' | 'node', id: number) {
    return this.copy(this.ds.parents(type, id));
  }
  /** Takes the pending edits directly; there is no server to send XML to. */
  accept(edits: Map<string, OsmElement | null>): { changeset: number; rows: DiffRow[] } {
    const rows: DiffRow[] = [];
    this.ds.edits = structuredClone(edits);
    for (const [k, e] of edits) {
      const type = k[0] === 'n' ? 'node' : k[0] === 'w' ? 'way' : 'relation',
        old = Number(k.slice(1));
      rows.push(e ? { type, old, id: old < 0 ? this.next++ : old, version: (e.version ?? 0) + 1 } : { type, old });
    }
    commitUpload(this.ds, rows);
    return { changeset: 1, rows };
  }
  async upload(
    _o: (c: number) => string,
    _t: Record<string, string>,
    _s: SignedFetch,
  ): Promise<{ changeset: number; rows: DiffRow[] }> {
    throw new Error('The sample has no server');
  }
}
export { elKey };
