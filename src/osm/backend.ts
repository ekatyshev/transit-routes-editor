import { boxOf } from '../model/geo';
import { isMaster, MODES } from '../model/modes';
import type { NameRule } from '../model/names';
import { RAIL_FOR, ROAD_CLASSES } from '../model/router';
import type { Dataset, Incoming } from './dataset';
import { changesetXml, type DiffRow, parseDiff } from './osc';
import { type BBox, type Kind, keyOf, type LonLat, type OsmElement } from './types';

export interface Area {
  id: number;
  name: string;
  detail: string;
  level?: string;
  bbox?: BBox;
  outline?: unknown;
}
export type Target = { bbox: BBox } | { area: number };
export interface Settings {
  server: 'live' | 'sandbox';
  /** Changes may be sent to the real map. Only on request: without it the real data can be viewed and edited, and the changes downloaded. */
  saving?: boolean;
  overpass: string[];
  clientId: { live: string; sandbox: string };
  /** Templates for route names; null takes them from the routes in the list. */
  names?: NameRule[] | null;
  /** False hides what may be wrong but is not certain to be. */
  maybe?: boolean;
  /** Adding a platform also adds its stop position, when there is one. */
  addPositions?: boolean;
  /** Adding a platform creates a stop position on the road, when there is none. */
  makePositions?: boolean;
}
export const DEFAULT_OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
/** Lists that were the default before. Someone who never changed theirs gets the new one. */
export const OLD_OVERPASS = [DEFAULT_OVERPASS.slice(0, 2)];
/** The practice server always takes changes, the real one only when that was chosen in Settings. */
export const canSave = (s: Pick<Settings, 'server' | 'saving'>) => s.server !== 'live' || s.saving === true;
/** The relation as saved in OSM, in other editors. JOSM always works with the server set in JOSM itself, so it is only offered for the live one. */
export const editorLinks = (id: number, server: 'live' | 'sandbox' | 'demo') =>
  id < 0 || server === 'demo'
    ? []
    : [
        ...(server === 'live'
          ? [
              {
                name: 'JOSM',
                url: `http://127.0.0.1:8111/load_object?new_layer=true&relation_members=true&objects=r${id}`,
              },
            ]
          : []),
        { name: 'iD', url: `${SERVERS[server].web}/edit?editor=id&relation=${id}` },
      ];
/**
 * The same place in other editors, with the stop or road that was clicked chosen there. Both open close enough to edit.
 * JOSM is asked by its Remote Control, which loads the surroundings of the point.
 */
export function placeLinks(
  at: LonLat,
  zoom: number,
  server: 'live' | 'sandbox' | 'demo',
  on?: { type: Kind; id: number },
) {
  if (server === 'demo') return [];
  const el = on && on.id > 0 ? on : undefined,
    z = Math.min(20, Math.max(17, Math.round(zoom))),
    n = (x: number) => x.toFixed(6),
    dy = 0.0012 * 2 ** (18 - z),
    dx = dy / Math.cos((at[1] * Math.PI) / 180);
  return [
    {
      name: 'iD',
      url: `${SERVERS[server].web}/edit?editor=id${el ? `&${el.type}=${el.id}` : ''}#map=${z}/${n(at[1])}/${n(at[0])}`,
    },
    ...(server === 'live'
      ? [
          {
            name: 'JOSM',
            url: `http://127.0.0.1:8111/load_and_zoom?left=${n(at[0] - dx)}&right=${n(at[0] + dx)}&bottom=${n(at[1] - dy)}&top=${n(at[1] + dy)}${el ? `&select=${el.type}${el.id}` : ''}`,
          },
        ]
      : []),
  ];
}
export const SERVERS = {
  live: { api: 'https://api.openstreetmap.org', web: 'https://www.openstreetmap.org' },
  sandbox: { api: 'https://master.apis.dev.openstreetmap.org', web: 'https://master.apis.dev.openstreetmap.org' },
};
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
/** The upload was sent but its answer never came, so it may or may not be in OSM. */
export class LostAnswer extends Error {
  constructor(public changeset: number) {
    super(
      `OSM did not confirm changeset ${changeset}. Your changes are kept. Press Save again: whether they have arrived is checked first`,
    );
  }
}
/** A signed request; supplied by the sign-in code so that this file has no opinion on OAuth. */
export type SignedFetch = (path: string, init: { method: string; body?: string }) => Promise<Response>;

export interface Wanted {
  routes: number[];
  node: number[];
  way: number[];
  relation: number[];
}

export interface Backend {
  readonly name: 'live' | 'sandbox' | 'demo';
  readonly areas: boolean;
  routes(t: Target, modes: string[], signal: AbortSignal): Promise<Incoming[]>;
  /** Download the members of routes. Each element is asked for once, however many routes share it. */
  geometry(want: Wanted, signal: AbortSignal, onPart: (els: Incoming[]) => void): Promise<void>;
  stops(b: BBox, signal: AbortSignal): Promise<Incoming[]>;
  roads(b: BBox, mode: string, signal: AbortSignal): Promise<Incoming[]>;
  /** Everything on a few streets at once, straight from the OSM database, or null when the box is too large for that. */
  streets?(b: BBox, signal: AbortSignal): Promise<Incoming[]> | null;
  roadsAlong(line: LonLat[], mode: string, signal: AbortSignal): Promise<Incoming[]>;
  /** Stops near a line, which may cross a whole city. */
  stopsAlong(line: LonLat[], signal: AbortSignal): Promise<Incoming[]>;
  /** By a whole name, asked for once the name has been typed. */
  findAreas(q: string, signal: AbortSignal): Promise<Area[]>;
  /** By the start of a name, while it is being typed. `near` puts what is close to the map first. */
  suggestAreas(q: string, near: LonLat | null, signal: AbortSignal): Promise<Area[]>;
  /** Whether traffic keeps left at a place, or null when that is not known. */
  leftHandAt(p: LonLat, signal: AbortSignal): Promise<boolean | null>;
  outline(id: number, signal: AbortSignal): Promise<Area | null>;
  /** Current versions straight from the OSM database. */
  full(relation: number): Promise<Incoming[]>;
  current(keys: { nodes?: number[]; ways?: number[]; relations?: number[] }): Promise<Incoming[]>;
  parents(type: 'way' | 'relation' | 'node', id: number): Promise<Incoming[]>;
  /** The ways a point is part of. */
  waysOf(node: number): Promise<Incoming[]>;
  upload(
    osc: (changeset: number) => string,
    tags: Record<string, string>,
    signed: SignedFetch,
  ): Promise<{ changeset: number; rows: DiffRow[] }>;
  /** Whether anything was saved in a changeset. An upload is saved as a whole or not at all. */
  arrived?(changeset: number): Promise<boolean>;
}

const chunk = <T>(a: T[], n: number) =>
  Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const bb = ([w, s, e, n]: BBox) => [s, w, n, e].map(v => v.toFixed(6)).join(',');
const STOPS = [
  'nwr["public_transport"="platform"]',
  'node["public_transport"="stop_position"]',
  'node["highway"="bus_stop"]',
  'node["railway"~"^(tram_stop|halt|station)$"]',
  'node["amenity"="ferry_terminal"]',
];
function roadFilter(mode: string): string {
  if (mode === 'ferry') return '["route"="ferry"]';
  if (mode === 'aerialway') return '["aerialway"]';
  if (RAIL_FOR[mode]) return `["railway"~"^(${RAIL_FOR[mode].join('|')})$"]`;
  return `["highway"~"^(${ROAD_CLASSES.join('|')})(_link)?$"]["area"!="yes"]`;
}

export const SMALL = 0.0008; // square degrees, about 2 by 3 km in the middle latitudes
const around = (line: LonLat[]) => boxOf(line, 0.006);
const CELL = 0.02; // degrees; a dense city centre has about 10 000 points in such a square, and one answer may hold 50 000
/** Boxes that together cover the surroundings of a line, without the rest of the city between its ends. */
export function boxesAlong(line: LonLat[]): BBox[] {
  const all = around(line);
  if ((all[2] - all[0]) * (all[3] - all[1]) <= CELL * CELL) return [all];
  const cells = new Map<string, BBox>(),
    near = 0.006;
  line.forEach((q, i) => {
    const p = line[i - 1] ?? q,
      n = Math.max(1, Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])) / (near / 2)));
    for (let k = 0; k <= n; k++)
      for (const dx of [-near, near])
        for (const dy of [-near, near]) {
          const x = Math.floor((p[0] + ((q[0] - p[0]) * k) / n + dx - all[0]) / CELL + 1e-9),
            y = Math.floor((p[1] + ((q[1] - p[1]) * k) / n + dy - all[1]) / CELL + 1e-9);
          const b: BBox = [
            all[0] + x * CELL,
            all[1] + y * CELL,
            Math.min(all[2], all[0] + (x + 1) * CELL),
            Math.min(all[3], all[1] + (y + 1) * CELL),
          ];
          if (b[2] - b[0] > 1e-6 && b[3] - b[1] > 1e-6) cells.set(`${x},${y}`, b);
        }
  });
  return [...cells.values()];
}
const isWanted = (e: Incoming, modes: string[]) =>
  e.type === 'relation' &&
  (isMaster(e.tags) ||
    (e.tags?.type === 'route' && modes.some(m => (e.tags!.route ?? '').split(';').some(v => v.trim() === m))));

/** The Overpass server that answered last is asked first next time. */
let working = '';

export class LiveBackend implements Backend {
  readonly name: 'live' | 'sandbox' = 'live';
  readonly areas: boolean = true;
  constructor(protected s: Settings) {}
  protected get api() {
    return SERVERS[this.s.server].api + '/api/0.6';
  }

  protected async overpass(q: string, signal: AbortSignal): Promise<any> {
    const failed: string[] = [];
    for (const url of [...this.s.overpass].sort((a, b) => Number(b === working) - Number(a === working))) {
      try {
        const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal });
        if (!r.ok)
          throw new HttpError(
            r.status,
            r.status === 429 ? `${new URL(url).host} is busy` : `${new URL(url).host} answered ${r.status}`,
          );
        const j = await r.json();
        // Overpass reports timeouts and memory limits inside a successful answer.
        if (/error|timed out/i.test(j.remark ?? ''))
          throw new Error(
            /timed out/.test(j.remark)
              ? 'Overpass ran out of time. Choose a smaller area or fewer route types'
              : `Overpass: ${j.remark}`,
          );
        working = url;
        return j;
      } catch (e) {
        if (signal.aborted) throw e;
        failed.push(e instanceof TypeError ? `${new URL(url).host} could not be reached` : (e as Error).message);
      }
    }
    throw new Error(
      failed.length
        ? `Overpass is not available: ${[...new Set(failed)].join(', ')}. Try again in a minute, or set another Overpass server in Settings`
        : 'No Overpass server is set in Settings',
    );
  }
  private async get(path: string): Promise<any> {
    const r = await fetch(this.api + path, { headers: { Accept: 'application/json' } });
    if (!r.ok)
      throw new HttpError(
        r.status,
        r.status === 410
          ? 'It has been deleted in OSM'
          : r.status === 404
            ? 'Not found in OSM'
            : `OSM answered ${r.status}`,
      );
    return r.json();
  }

  /** Everything in a box, from the OSM database itself. Only sensible for a few streets at a time. */
  protected map(b: BBox, signal: AbortSignal): Promise<Incoming[]> {
    // Stops, roads and routes of one view are asked for together, and one answer holds them all.
    const key = b.join(),
      old = this.lastMap;
    if (old?.key === key && old.signal === signal) return old.got;
    const got = this.readMap(b, signal);
    this.lastMap = { key, signal, got };
    return got;
  }
  private lastMap: { key: string; signal: AbortSignal; got: Promise<Incoming[]> } | null = null;
  private async readMap(b: BBox, signal: AbortSignal) {
    const r = await fetch(`${this.api}/map.json?bbox=${b.map(v => v.toFixed(6)).join()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!r.ok)
      throw new HttpError(
        r.status,
        r.status === 400 ? 'There is too much data in this view. Zoom in to fetch it' : `OSM answered ${r.status}`,
      );
    return (await r.json()).elements as Incoming[];
  }
  /** Everything along a line from the OSM database, a few streets at a time. A box that is still too full is read in quarters. */
  protected async mapAlong(line: LonLat[], signal: AbortSignal): Promise<Incoming[]> {
    const todo = boxesAlong(line).map(b => ({ b, deep: 0 })),
      got = new Map<string, Incoming>();
    let failed = false;
    const reader = async () => {
      for (let t = todo.shift(); t && !failed; t = todo.shift()) {
        const {
          b: [w, s, e, n],
          deep,
        } = t;
        try {
          for (const x of await this.readMap(t.b, signal)) got.set(`${x.type}${x.id}`, x);
        } catch (err) {
          if (!(err instanceof HttpError && err.status === 400 && deep < 4)) {
            failed = true;
            throw err instanceof HttpError && err.status === 400
              ? new HttpError(400, 'OSM has too much data along this line to read it')
              : err;
          }
          const x = (w + e) / 2,
            y = (s + n) / 2;
          todo.unshift(
            ...(
              [
                [w, s, x, y],
                [x, s, e, y],
                [w, y, x, n],
                [x, y, e, n],
              ] as BBox[]
            ).map(b => ({ b, deep: deep + 1 })),
          );
        }
      }
    };
    await Promise.all([reader(), reader()]);
    return [...got.values()];
  }
  streets(b: BBox, signal: AbortSignal) {
    return (b[2] - b[0]) * (b[3] - b[1]) > SMALL ? null : this.map(b, signal);
  }
  /** Overpass first; when it is down and the box is small, the OSM database. */
  private async orMap(
    b: BBox,
    signal: AbortSignal,
    ask: () => Promise<Incoming[]>,
    keep: (e: Incoming) => boolean,
    view = true,
  ): Promise<Incoming[]> {
    try {
      return await ask();
    } catch (e) {
      if (signal.aborted) throw e;
      if ((b[2] - b[0]) * (b[3] - b[1]) > SMALL)
        throw !view
          ? e
          : new Error(
              `${(e as Error).message}. You can also zoom in to a few streets, which are then read from OSM directly`,
            );
      return (await this.map(b, signal)).filter(e => keep(e) || e.type !== 'relation');
    }
  }
  async routes(t: Target, modes: string[], signal: AbortSignal) {
    if ('bbox' in t)
      return this.orMap(
        t.bbox,
        signal,
        () => this.queryRoutes(t, modes, signal),
        e => isWanted(e, modes),
      );
    return this.queryRoutes(t, modes, signal);
  }
  private async queryRoutes(t: Target, modes: string[], signal: AbortSignal) {
    const all = modes.length === MODES.length,
      re = `(^|;) *(${modes.join('|')}) *(;|$)`;
    const f = `relation["type"="route"]["route"~"${all ? `(^|;) *(${MODES.map(m => m.id).join('|')}) *(;|$)` : re}"]`;
    const q = 'bbox' in t ? `${f}(${bb(t.bbox)})` : `area(id:${3600000000 + t.area})->.a;${f}(area.a)`;
    const j = await this.overpass(
      `[out:json][timeout:120];${q}->.r;.r out meta;rel(br.r)["type"="route_master"];out meta;`,
      signal,
    );
    return j.elements as Incoming[];
  }
  async geometry(want: Wanted, signal: AbortSignal, onPart: (e: Incoming[]) => void) {
    const fetchPart = async (kind: 'node' | 'way' | 'relation', ids: number[]): Promise<void> => {
      const out = kind === 'way' ? 'out meta geom qt' : kind === 'node' ? 'out meta qt' : 'out meta center qt';
      try {
        onPart(
          (
            await this.overpass(
              `[out:json][timeout:60];${kind === 'relation' ? 'rel' : kind}(id:${ids.join()});${out};`,
              signal,
            )
          ).elements,
        );
      } catch (e) {
        // A busy server often manages a smaller request.
        if (signal.aborted || ids.length < 400) throw e;
        const h = ids.length >> 1;
        await fetchPart(kind, ids.slice(0, h));
        await fetchPart(kind, ids.slice(h));
      }
    };
    for (const kind of ['way', 'node', 'relation'] as const)
      for (const ids of chunk(want[kind], kind === 'relation' ? 200 : 2500)) await fetchPart(kind, ids);
  }
  async stops(b: BBox, signal: AbortSignal) {
    return this.orMap(
      b,
      signal,
      () => this.queryStops(b, signal),
      e => e.tags?.public_transport === 'platform',
    );
  }
  private async queryStops(b: BBox, signal: AbortSignal): Promise<Incoming[]> {
    return (
      (
        await this.overpass(`[out:json][timeout:60][bbox:${bb(b)}];(${STOPS.join(';')};);out meta geom qt;`, signal)
      ).elements
        // `geom` on a relation adds geometry to its members; only the centre is needed.
        .map((e: any) =>
          e.type === 'relation' && e.bounds
            ? {
                ...e,
                center: { lat: (e.bounds.minlat + e.bounds.maxlat) / 2, lon: (e.bounds.minlon + e.bounds.maxlon) / 2 },
                members: e.members.map((m: any) => ({ type: m.type, ref: m.ref, role: m.role })),
              }
            : e,
        )
    );
  }
  async roads(b: BBox, mode: string, signal: AbortSignal) {
    return this.orMap(
      b,
      signal,
      () => this.roadQuery(`way${roadFilter(mode)}(${bb(b)})`, signal),
      e => e.tags?.type === 'restriction',
    );
  }
  async roadsAlong(line: LonLat[], mode: string, signal: AbortSignal) {
    const pts = line.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join();
    return this.orMap(
      around(line),
      signal,
      () => this.roadQuery(`way${roadFilter(mode)}(around:700,${pts})`, signal),
      e => e.tags?.type === 'restriction',
      false,
    );
  }
  async stopsAlong(line: LonLat[], signal: AbortSignal) {
    return this.orMap(
      around(line),
      signal,
      () => this.queryStops(around(line), signal),
      e => e.tags?.public_transport === 'platform',
      false,
    );
  }
  private async roadQuery(q: string, signal: AbortSignal) {
    return (
      await this.overpass(
        `[out:json][timeout:90];${q}->.w;.w out meta geom qt;rel(bw.w)["type"="restriction"];out meta qt;`,
        signal,
      )
    ).elements as Incoming[];
  }

  async findAreas(q: string, signal: AbortSignal) {
    const u = new URL('https://nominatim.openstreetmap.org/search');
    u.search = new URLSearchParams({
      q,
      format: 'jsonv2',
      limit: '20',
      polygon_geojson: '1',
      polygon_threshold: '0.0005',
      'accept-language': navigator.language,
    }).toString();
    const r = await fetch(u, { signal });
    if (!r.ok) throw new HttpError(r.status, `The place search answered ${r.status}`);
    return ((await r.json()) as any[]).filter(x => x.osm_type === 'relation' && x.category === 'boundary').map(toArea);
  }
  /**
   * Nominatim does not allow searching while typing, and Photon is made for it. It is a free public server meant for light use, so an answer is
   * kept, and the list waits for a pause in typing. It knows local, English, German and French names; for others there is `findAreas`.
   */
  async suggestAreas(q: string, near: LonLat | null, signal: AbortSignal) {
    const l = navigator.language.slice(0, 2),
      u = new URL('https://photon.komoot.io/api/'),
      p = new URLSearchParams({ q, limit: '15' });
    if (['en', 'de', 'fr'].includes(l)) p.set('lang', l);
    if (near) {
      p.set('lon', near[0].toFixed(0));
      p.set('lat', near[1].toFixed(0));
      p.set('zoom', '7');
    }
    for (const x of ['city', 'district', 'county', 'state']) p.append('layer', x);
    u.search = p.toString();
    const known = this.suggested.get(u.search);
    if (known) return known;
    const r = await fetch(u, { signal });
    if (!r.ok) throw new HttpError(r.status, `The place search answered ${r.status}`);
    const got = photonAreas(await r.json());
    this.suggested.set(u.search, got);
    return got;
  }
  private suggested = new Map<string, Area[]>();
  async outline(id: number, signal: AbortSignal) {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/lookup?osm_ids=R${id}&format=jsonv2&polygon_geojson=1&polygon_threshold=0.0005`,
      { signal },
    );
    const j = r.ok ? await r.json() : [];
    return j[0] ? toArea(j[0]) : null;
  }
  async leftHandAt(p: LonLat, signal: AbortSignal) {
    const j = await this.overpass(
      `[out:json][timeout:25];is_in(${p[1].toFixed(6)},${p[0].toFixed(6)})->.a;area.a["driving_side"];out tags;`,
      signal,
    );
    const side = (j.elements as { tags: Record<string, string> }[])[0]?.tags.driving_side;
    return side ? side === 'left' : null;
  }

  async full(id: number) {
    return (await this.get(`/relation/${id}/full.json`)).elements as Incoming[];
  }
  async current(k: { nodes?: number[]; ways?: number[]; relations?: number[] }) {
    const jobs = (['nodes', 'ways', 'relations'] as const).flatMap(t =>
      chunk(
        [...new Set(k[t] ?? [])].filter(i => i > 0),
        400,
      ).map(ids => `/${t}.json?${t}=${ids.join()}`),
    );
    const out: Incoming[] = [];
    for (const j of jobs) out.push(...(await this.get(j)).elements);
    return out;
  }
  async waysOf(node: number) {
    return node < 0 ? [] : ((await this.get(`/node/${node}/ways.json`)).elements as Incoming[]);
  }
  async parents(type: 'way' | 'relation' | 'node', id: number) {
    return id < 0 ? [] : ((await this.get(`/${type}/${id}/relations.json`)).elements as Incoming[]);
  }

  async upload(osc: (c: number) => string, tags: Record<string, string>, signed: SignedFetch) {
    if (!canSave(this.s))
      throw new Error('OpenStreetMap is open for reading only. To save, choose “OSM with saving” in Settings');
    const send = async (path: string, method: string, body?: string) => {
      const r = await signed(this.api + path, { method, body }),
        text = await r.text();
      if (!r.ok) throw new HttpError(r.status, text.slice(0, 300) || `OSM answered ${r.status}`);
      return text;
    };
    const changeset = Number(await send('/changeset/create', 'PUT', changesetXml(tags)));
    let rows: DiffRow[],
      sent = false;
    try {
      const body = osc(changeset);
      sent = true;
      rows = parseDiff(await send(`/changeset/${changeset}/upload`, 'POST', body));
    } catch (e) {
      await send(`/changeset/${changeset}/close`, 'PUT').catch(() => {});
      // A refusal is certain. A dropped connection or a server that gave up waiting says nothing about the data.
      throw sent && !(e instanceof HttpError && e.status < 500) ? new LostAnswer(changeset) : e;
    }
    await send(`/changeset/${changeset}/close`, 'PUT').catch(() => {}); // OSM closes it by itself after an hour
    return { changeset, rows };
  }
  async arrived(changeset: number) {
    return (await this.get(`/changeset/${changeset}.json`)).changeset.changes_count > 0;
  }
}
/** Only units with a border can be asked for their routes, and those are relations. */
export function photonAreas(j: any): Area[] {
  const seen = new Set<number>();
  return ((j.features ?? []) as any[])
    .flatMap(({ properties: p }) => {
      if (p?.osm_type !== 'R' || !p.name || seen.has(p.osm_id)) return [];
      seen.add(p.osm_id);
      const e = p.extent as number[] | undefined;
      return [
        {
          id: p.osm_id,
          name: p.name,
          detail: [...new Set([p.county, p.state, p.country])].filter(x => x && x !== p.name).join(', '),
          ...(e?.length === 4 && { bbox: [e[0], e[3], e[2], e[1]] as BBox }),
        },
      ];
    })
    .slice(0, 7);
}
const toArea = (x: any): Area => ({
  id: x.osm_id,
  name: x.name || x.display_name.split(',')[0],
  detail: x.display_name,
  bbox: [Number(x.boundingbox[2]), Number(x.boundingbox[0]), Number(x.boundingbox[3]), Number(x.boundingbox[1])],
  outline: /Polygon/.test(x.geojson?.type ?? '') ? x.geojson : undefined,
});

/** The OSM practice server. It has its own small dataset, which Overpass does not know, so everything comes from its API. */
export class SandboxBackend extends LiveBackend {
  override readonly name = 'sandbox';
  override readonly areas = false;
  override async routes(t: Target, modes: string[], signal: AbortSignal) {
    if (!('bbox' in t)) throw new Error('Areas are not available on the practice server');
    return (await this.map(t.bbox, signal)).filter(e => isWanted(e, modes));
  }
  override async geometry(want: Wanted, _s: AbortSignal, onPart: (e: Incoming[]) => void) {
    for (const part of chunk(want.routes, 4)) await Promise.all(part.map(async id => onPart(await this.full(id))));
  }
  override async stops(b: BBox, signal: AbortSignal) {
    return this.map(b, signal);
  }
  override async roads(b: BBox, _m: string, signal: AbortSignal) {
    return this.map(b, signal);
  }
  override async roadsAlong(line: LonLat[], _m: string, signal: AbortSignal) {
    return this.mapAlong(line, signal);
  }
  override async stopsAlong(line: LonLat[], signal: AbortSignal) {
    return this.mapAlong(line, signal);
  }
  override async leftHandAt() {
    return null;
  }
}

/**
 * Bring ways that are about to be split, with every relation that uses them, up to date from the OSM database.
 * Returns the ways whose shape turned out to differ from what was loaded, so the caller can plan again.
 */
export async function prepareSplit(b: Backend, ds: Dataset, wayIds: number[]): Promise<number[]> {
  const known = [...new Set(wayIds)].filter(i => i > 0); // pieces made here are only in relations we already hold
  const before = new Map(known.map(i => [i, ds.way(i)?.nodes.join()]));
  if (known.length) ds.load(await b.current({ ways: known }), 'api');
  await loadParents(b, ds, known);
  const nodes = wayIds
    .flatMap(i => ds.way(i)?.nodes ?? [])
    .filter(n => n > 0 && !ds.base.get(keyOf('node', n))?.version);
  if (nodes.length) ds.load(await b.current({ nodes }), 'api');
  await loadNeighbours(b, ds, wayIds);
  return known.filter(i => ds.way(i)?.nodes.join() !== before.get(i));
}
/** Every relation that uses these ways, as OSM has it now. Any failure throws: splitting on partial knowledge would break relations. */
export async function loadParents(b: Backend, ds: Dataset, ways: number[], again = false) {
  const ask = ways.filter(i => i > 0 && (again || !ds.parentsKnown.has(i)));
  for (const part of chunk(ask, 4)) {
    const got = await Promise.all(part.map(i => b.parents('way', i)));
    got.forEach((els, k) => {
      ds.load(els, 'api');
      ds.parentsKnown.add(part[k]);
    });
  }
}
/** The roads listed around a split road show which way round its pieces go; at a turn restriction their shape matters too. */
export async function loadNeighbours(b: Backend, ds: Dataset, ways: number[]) {
  const need = new Set<number>(),
    shape = new Set<number>(),
    split = new Set(ways);
  for (const p of new Map(ways.flatMap(i => ds.parents('way', i)).map(r => [r.id, r])).values()) {
    const w = p.members.filter(m => m.type === 'way'),
      turn = w.some(m => m.role === 'from' || m.role === 'to');
    w.forEach((m, i) => {
      if (turn) {
        shape.add(m.ref);
        return;
      }
      if (split.has(m.ref)) for (const d of [-3, -2, -1, 1, 2, 3]) if (w[i + d]) need.add(w[i + d].ref);
    });
    if (turn)
      for (const m of p.members)
        if (m.type === 'node' && !ds.base.has(keyOf('node', m.ref)) && m.ref > 0) need.add(-m.ref);
  }
  const lack = [...new Set([...need, ...shape])].filter(i => i > 0 && !ds.base.has(keyOf('way', i)));
  if (lack.length) ds.load(await b.current({ ways: lack }), 'api');
  const nodes = [
    ...[...need].filter(i => i < 0).map(i => -i),
    ...[...shape].flatMap(i => ds.way(i)?.nodes ?? []),
  ].filter(n => n > 0 && !ds.base.has(keyOf('node', n)));
  if (nodes.length) ds.load(await b.current({ nodes }), 'api');
}
export const isOsm = (e: Incoming): e is OsmElement => !!e;
