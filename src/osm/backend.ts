import { MODES } from '../model/modes';
import { RAIL_FOR, ROAD_CLASSES } from '../model/router';
import type { Dataset, Incoming } from './dataset';
import { changesetXml, parseDiff, type DiffRow } from './osc';
import { keyOf, type BBox, type LonLat, type OsmElement, type OsmRelation, type OsmWay } from './types';

export interface Area { id: number; name: string; detail: string; level?: string; bbox?: BBox; outline?: unknown }
export type Target = { bbox: BBox } | { area: number };
export interface Settings {
  server: 'live' | 'sandbox';
  overpass: string[];
  clientId: { live: string; sandbox: string };
}
export const DEFAULT_OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
export const SERVERS = {
  live: { api: 'https://api.openstreetmap.org', web: 'https://www.openstreetmap.org' },
  sandbox: { api: 'https://master.apis.dev.openstreetmap.org', web: 'https://master.apis.dev.openstreetmap.org' },
};
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
/** A signed request; supplied by the sign-in code so that this file has no opinion on OAuth. */
export type SignedFetch = (path: string, init: { method: string; body?: string }) => Promise<Response>;

export interface Backend {
  readonly name: 'live' | 'sandbox' | 'demo';
  readonly areas: boolean;
  routes(t: Target, modes: string[], signal: AbortSignal): Promise<Incoming[]>;
  geometry(ids: number[], signal: AbortSignal, onPart: (els: Incoming[], done: number) => void): Promise<void>;
  stops(b: BBox, signal: AbortSignal): Promise<Incoming[]>;
  roads(b: BBox, mode: string, signal: AbortSignal): Promise<Incoming[]>;
  roadsAlong(line: LonLat[], mode: string, signal: AbortSignal): Promise<Incoming[]>;
  findAreas(q: string, signal: AbortSignal): Promise<Area[]>;
  areasAt(p: LonLat, signal: AbortSignal): Promise<{ areas: Area[]; leftHand: boolean | null }>;
  outline(id: number, signal: AbortSignal): Promise<Area | null>;
  /** Current versions straight from the OSM database. */
  full(relation: number): Promise<Incoming[]>;
  current(keys: { nodes?: number[]; ways?: number[]; relations?: number[] }): Promise<Incoming[]>;
  parents(type: 'way' | 'relation' | 'node', id: number): Promise<Incoming[]>;
  upload(osc: (changeset: number) => string, tags: Record<string, string>, signed: SignedFetch): Promise<{ changeset: number; rows: DiffRow[] }>;
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const bb = ([w, s, e, n]: BBox) => [s, w, n, e].map(v => v.toFixed(6)).join(',');
const STOPS = ['nwr["public_transport"="platform"]', 'node["public_transport"="stop_position"]', 'node["highway"="bus_stop"]', 'node["railway"~"^(tram_stop|halt|station)$"]', 'node["amenity"="ferry_terminal"]'];
function roadFilter(mode: string): string {
  if (mode === 'ferry') return '["route"="ferry"]';
  if (mode === 'aerialway') return '["aerialway"]';
  if (RAIL_FOR[mode]) return `["railway"~"^(${RAIL_FOR[mode].join('|')})$"]`;
  return `["highway"~"^(${ROAD_CLASSES.join('|')})(_link)?$"]["area"!="yes"]`;
}

export class LiveBackend implements Backend {
  readonly name: 'live' | 'sandbox' = 'live';
  readonly areas: boolean = true;
  constructor(protected s: Settings) {}
  protected get api() { return SERVERS[this.s.server].api + '/api/0.6'; }

  protected async overpass(q: string, signal: AbortSignal): Promise<any> {
    let last: Error = new Error('No Overpass server is configured');
    for (const url of this.s.overpass) {
      try {
        const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal });
        if (!r.ok) throw new HttpError(r.status, r.status === 429 ? 'Overpass is busy (too many requests)' : `Overpass answered ${r.status}`);
        const j = await r.json();
        // Overpass reports timeouts and memory limits inside a successful answer.
        if (/error|timed out/i.test(j.remark ?? '')) throw new Error(/timed out/.test(j.remark) ? 'Overpass ran out of time. Choose a smaller area or fewer route types' : `Overpass: ${j.remark}`);
        return j;
      } catch (e) {
        if (signal.aborted) throw e;
        last = e instanceof TypeError ? new Error(`${new URL(url).host} could not be reached`) : (e as Error);
      }
    }
    throw last;
  }
  private async get(path: string): Promise<any> {
    const r = await fetch(this.api + path, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new HttpError(r.status, r.status === 410 ? 'It has been deleted in OSM' : r.status === 404 ? 'Not found in OSM' : `OSM answered ${r.status}`);
    return r.json();
  }

  async routes(t: Target, modes: string[], signal: AbortSignal) {
    const all = modes.length === MODES.length, re = `(^|;) *(${modes.join('|')}) *(;|$)`;
    const f = `relation["type"="route"]["route"~"${all ? `(^|;) *(${MODES.map(m => m.id).join('|')}) *(;|$)` : re}"]`;
    const q = 'bbox' in t ? `${f}(${bb(t.bbox)})` : `area(id:${3600000000 + t.area})->.a;${f}(area.a)`;
    const j = await this.overpass(`[out:json][timeout:120];${q}->.r;.r out meta;rel(br.r)["type"="route_master"];out meta;`, signal);
    return j.elements as Incoming[];
  }
  async geometry(ids: number[], signal: AbortSignal, onPart: (e: Incoming[], done: number) => void) {
    let done = 0;
    for (const part of chunk(ids, 150)) {
      const j = await this.overpass(`[out:json][timeout:180];rel(id:${part.join()})->.r;way(r.r);out meta geom qt;node(r.r);out meta qt;rel(r.r);out meta center qt;`, signal);
      onPart(j.elements, (done += part.length));
    }
  }
  async stops(b: BBox, signal: AbortSignal) {
    return (await this.overpass(`[out:json][timeout:60][bbox:${bb(b)}];(${STOPS.join(';')};);out meta geom qt;`, signal)).elements
      // `geom` on a relation adds geometry to its members; only the centre is needed.
      .map((e: any) => (e.type === 'relation' && e.bounds ? { ...e, center: { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 }, members: e.members.map((m: any) => ({ type: m.type, ref: m.ref, role: m.role })) } : e));
  }
  async roads(b: BBox, mode: string, signal: AbortSignal) {
    return this.roadQuery(`way${roadFilter(mode)}(${bb(b)})`, signal);
  }
  async roadsAlong(line: LonLat[], mode: string, signal: AbortSignal) {
    const pts = line.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join();
    return this.roadQuery(`way${roadFilter(mode)}(around:700,${pts})`, signal);
  }
  private async roadQuery(q: string, signal: AbortSignal) {
    return (await this.overpass(`[out:json][timeout:90];${q}->.w;.w out meta geom qt;rel(bw.w)["type"="restriction"];out meta qt;`, signal)).elements as Incoming[];
  }

  async findAreas(q: string, signal: AbortSignal) {
    const u = new URL('https://nominatim.openstreetmap.org/search');
    u.search = new URLSearchParams({ q, format: 'jsonv2', limit: '20', polygon_geojson: '1', polygon_threshold: '0.0005', 'accept-language': navigator.language }).toString();
    const r = await fetch(u, { signal });
    if (!r.ok) throw new HttpError(r.status, `The place search answered ${r.status}`);
    return ((await r.json()) as any[]).filter(x => x.osm_type === 'relation' && x.category === 'boundary').map(toArea);
  }
  async outline(id: number, signal: AbortSignal) {
    const r = await fetch(`https://nominatim.openstreetmap.org/lookup?osm_ids=R${id}&format=jsonv2&polygon_geojson=1&polygon_threshold=0.0005`, { signal });
    const j = r.ok ? await r.json() : [];
    return j[0] ? toArea(j[0]) : null;
  }
  async areasAt(p: LonLat, signal: AbortSignal) {
    const j = await this.overpass(`[out:json][timeout:25];is_in(${p[1].toFixed(6)},${p[0].toFixed(6)})->.a;(area.a["boundary"="administrative"];area.a["driving_side"];);out tags;`, signal);
    const els = j.elements as { id: number; tags: Record<string, string> }[];
    const side = els.find(e => e.tags.driving_side)?.tags.driving_side;
    return {
      areas: els.filter(e => e.id >= 3600000000 && e.tags.boundary === 'administrative' && Number(e.tags.admin_level) >= 3)
        .map(e => ({ id: e.id - 3600000000, name: e.tags.name ?? e.tags['name:en'] ?? '?', detail: e.tags['name:en'] ?? '', level: e.tags.admin_level }))
        .sort((a, b) => Number(a.level) - Number(b.level)),
      leftHand: side ? side === 'left' : null,
    };
  }

  async full(id: number) { return (await this.get(`/relation/${id}/full.json`)).elements as Incoming[]; }
  async current(k: { nodes?: number[]; ways?: number[]; relations?: number[] }) {
    const jobs = (['nodes', 'ways', 'relations'] as const).flatMap(t => chunk([...new Set(k[t] ?? [])].filter(i => i > 0), 400).map(ids => `/${t}.json?${t}=${ids.join()}`));
    const out: Incoming[] = [];
    for (const j of jobs) out.push(...(await this.get(j)).elements);
    return out;
  }
  async parents(type: 'way' | 'relation' | 'node', id: number) { return id < 0 ? [] : ((await this.get(`/${type}/${id}/relations.json`)).elements as Incoming[]); }

  async upload(osc: (c: number) => string, tags: Record<string, string>, signed: SignedFetch) {
    const send = async (path: string, method: string, body?: string) => {
      const r = await signed(this.api + path, { method, body }), text = await r.text();
      if (!r.ok) throw new HttpError(r.status, text.slice(0, 300) || `OSM answered ${r.status}`);
      return text;
    };
    const changeset = Number(await send('/changeset/create', 'PUT', changesetXml(tags)));
    let rows: DiffRow[];
    try { rows = parseDiff(await send(`/changeset/${changeset}/upload`, 'POST', osc(changeset))); }
    catch (e) {
      if (!(e instanceof HttpError)) throw new Error(`The connection dropped while saving. The upload may have gone through: check changeset ${changeset} on OSM before trying again`);
      await send(`/changeset/${changeset}/close`, 'PUT').catch(() => {});
      throw e;
    }
    await send(`/changeset/${changeset}/close`, 'PUT').catch(() => {}); // OSM closes it by itself after an hour
    return { changeset, rows };
  }
}
const toArea = (x: any): Area => ({
  id: x.osm_id, name: x.name || x.display_name.split(',')[0], detail: x.display_name,
  bbox: [Number(x.boundingbox[2]), Number(x.boundingbox[0]), Number(x.boundingbox[3]), Number(x.boundingbox[1])],
  outline: /Polygon/.test(x.geojson?.type ?? '') ? x.geojson : undefined,
});

/** The OSM practice server. It has its own small dataset, which Overpass does not know, so everything comes from its API. */
export class SandboxBackend extends LiveBackend {
  override readonly name = 'sandbox';
  override readonly areas = false;
  private async map(b: BBox, signal: AbortSignal) {
    const r = await fetch(`${this.api}/map.json?bbox=${b.map(v => v.toFixed(6)).join()}`, { signal });
    if (!r.ok) throw new HttpError(r.status, r.status === 400 ? 'The view is too large for the practice server. Zoom in' : `OSM answered ${r.status}`);
    return (await r.json()).elements as Incoming[];
  }
  override async routes(t: Target, modes: string[], signal: AbortSignal) {
    if (!('bbox' in t)) throw new Error('Areas are not available on the practice server');
    return (await this.map(t.bbox, signal)).filter(e => e.type === 'relation' && (e.tags?.type === 'route_master' || (e.tags?.type === 'route' && modes.some(m => (e.tags!.route ?? '').split(';').includes(m)))));
  }
  override async geometry(ids: number[], _s: AbortSignal, onPart: (e: Incoming[], done: number) => void) {
    let n = 0;
    for (const id of ids) onPart(await this.full(id), ++n);
  }
  override async stops(b: BBox, signal: AbortSignal) { return this.map(b, signal); }
  override async roads(b: BBox, _m: string, signal: AbortSignal) { return this.map(b, signal); }
  override async roadsAlong(line: LonLat[], _m: string, signal: AbortSignal) {
    const p = 0.006, x = line.map(q => q[0]), y = line.map(q => q[1]);
    return this.map([Math.min(...x) - p, Math.min(...y) - p, Math.max(...x) + p, Math.max(...y) + p], signal);
  }
  override async areasAt() { return { areas: [], leftHand: null }; }
}

/**
 * Bring ways that are about to be split, with every relation that uses them, up to date from the OSM database.
 * Returns the ways whose shape turned out to differ from what was loaded, so the caller can plan again.
 */
export async function prepareSplit(b: Backend, ds: Dataset, wayIds: number[]): Promise<number[]> {
  const ids = wayIds.filter(i => i > 0 && !ds.edits.has(keyOf('way', i)));
  if (!ids.length) return [];
  const before = new Map(ids.map(i => [i, ds.way(i)?.nodes.join()]));
  ds.load(await b.current({ ways: ids }), 'api');
  const nodes = ids.flatMap(i => ds.way(i)?.nodes ?? []).filter(n => !ds.base.get(keyOf('node', n))?.version);
  if (nodes.length) ds.load(await b.current({ nodes }), 'api');
  const parents: OsmRelation[] = [];
  for (const part of chunk(ids, 4)) for (const els of await Promise.all(part.map(i => b.parents('way', i)))) { ds.load(els, 'api'); parents.push(...(els.filter(e => e.type === 'relation') as OsmRelation[])); }
  // The neighbours in each member list show which way round the pieces go.
  const need = new Set<number>(), split = new Set(ids);
  for (const p of parents) {
    const w = p.members.filter(m => m.type === 'way');
    w.forEach((m, i) => { if (split.has(m.ref)) for (const o of [w[i - 1], w[i + 1]]) if (o && !ds.base.has(keyOf('way', o.ref))) need.add(o.ref); });
    if (/^restriction/.test(p.tags?.type ?? '')) w.forEach(m => { if (!ds.base.has(keyOf('way', m.ref))) need.add(m.ref); });
  }
  if (need.size) ds.load(await b.current({ ways: [...need] }), 'api');
  return ids.filter(i => (ds.get(keyOf('way', i)) as OsmWay | undefined)?.nodes.join() !== before.get(i));
}
export const isOsm = (e: Incoming): e is OsmElement => !!e;
