import type { LonLat } from '../osm/types';

/** A background of the map. `area` holds the outlines it has pictures for; without them it covers the world. */
export interface Layer {
  id: string;
  name: string;
  tiles: string[];
  size: number;
  min: number;
  max: number;
  /** Rows are counted from the bottom. */
  tms?: boolean;
  area?: LonLat[][];
  /** Pictures from above, on which thin lines need a light edge. */
  photo?: boolean;
  /** The one the index holds for the best here. */
  best?: boolean;
  /** The last year of the pictures, where it is known. */
  year?: number;
  /** Old, special or worldwide: not what is looked for first. */
  more?: boolean;
  credit?: { text: string; url?: string };
}

export const OSM_MAP = 'osm',
  ESRI = 'esri';
/** Esri allows OSM mappers to draw from its imagery; its licence asks for the credit on the map. */
export const ESRI_LAYER: Layer = {
  id: ESRI,
  name: 'Esri World Imagery',
  photo: true,
  size: 256,
  min: 0,
  max: 19,
  tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
  credit: { text: 'Esri', url: 'https://wiki.openstreetmap.org/wiki/Esri' },
};

/** About 7 MB, so it is read only when someone wants to choose from it. */
export const INDEX_URL = 'https://osmlab.github.io/editor-layer-index/imagery.geojson';
/** In the menu already. */
const KNOWN = new Set(['MAPNIK', 'EsriWorldImagery']);
const SHOWN = ['photo', 'map', 'osmbasedmap', 'historicphoto', 'historicmap', 'other', 'elevation'];

/** The address in the form the map wants, or null when it cannot be shown: another projection, a key, or a kind of server that is not supported. */
function tilesOf(p: any): { tiles: string[]; tms?: boolean } | null {
  let u = String(p.url);
  if (!/^https:\/\//.test(u) || p['custom-http-headers'] || /\{apikey\}|access_token=|[?&](api_?)?key=/i.test(u))
    return null;
  if (p.type === 'wms') {
    if (!(p.available_projections ?? []).includes('EPSG:3857') || !/\{proj\}|\{wkid\}|(EPSG:|SR=)3857/i.test(u))
      return null;
    u = u
      .replaceAll('{proj}', 'EPSG:3857')
      .replaceAll('{wkid}', '3857')
      .replaceAll('{width}', '256')
      .replaceAll('{height}', '256')
      .replaceAll('{bbox}', '{bbox-epsg-3857}');
  } else if (p.type === 'tms') u = u.replaceAll('{zoom}', '{z}');
  else return null;
  const tms = u.includes('{-y}'),
    hosts = u.match(/\{switch:([^}]*)\}/);
  u = u.replaceAll('{-y}', '{y}');
  const tiles = hosts ? hosts[1].split(',').map(h => u.replaceAll(hosts[0], h)) : [u];
  // Anything still in braces is something the map would not fill in.
  if (tiles.some(t => /\{(?!(z|x|y|bbox-epsg-3857)\})/.test(t))) return null;
  return { tiles, ...(tms && { tms }) };
}

/** The layers of the Editor Layer Index that can be shown here. */
export function readIndex(json: any): Layer[] {
  return (json.features as any[]).flatMap(({ properties: p, geometry: g }): Layer[] => {
    const t = !p.overlay && !KNOWN.has(p.id) && SHOWN.includes(p.category) && tilesOf(p);
    if (!t) return [];
    const area: LonLat[][] | undefined = g
        ? g.type === 'Polygon'
          ? [g.coordinates[0]]
          : g.coordinates.map((c: any) => c[0])
        : undefined,
      year = Number(String(p.end_date ?? '').slice(0, 4)) || undefined;
    const url = /^https?:\/\//.test(p.attribution?.url ?? '') ? p.attribution.url : undefined;
    return [
      {
        id: p.id,
        name: p.name,
        ...t,
        size: p['tile-size'] ?? 256,
        min: p.min_zoom ?? 0,
        max: p.max_zoom ?? 20,
        photo: /photo/.test(p.category),
        ...(area && { area }),
        ...(p.best && { best: true }),
        ...(year && { year }),
        ...((!area || !/^(photo|map)$/.test(p.category)) && { more: true }),
        credit: { text: p.attribution?.text || p.name, ...(url && { url }) },
      },
    ];
  });
}

/** Whether a point lies inside one of the outlines. */
export function within(at: LonLat, area: LonLat[][]): boolean {
  return area.some(ring => {
    let inside = false;
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const [x, y] = ring[i],
        [u, v] = ring[k];
      if (y > at[1] !== v > at[1] && at[0] < ((u - x) * (at[1] - y)) / (v - y) + x) inside = !inside;
    }
    return inside;
  });
}
export const covers = (l: Layer, at: LonLat) => !l.area || within(at, l.area);

/** What to offer at a point: the best first, then photos before maps and new before old. */
export function layersAt(all: Layer[], at: LonLat): { here: Layer[]; more: Layer[] } {
  const order = (a: Layer, b: Layer) =>
    Number(!!b.best) - Number(!!a.best) ||
    Number(!!b.area) - Number(!!a.area) ||
    Number(!!b.photo) - Number(!!a.photo) ||
    (b.year ?? 0) - (a.year ?? 0) ||
    a.name.localeCompare(b.name);
  const list = all.filter(l => covers(l, at)).sort(order);
  return { here: list.filter(l => !l.more), more: list.filter(l => l.more) };
}

/** The address of the picture at a point, to try a server before its layer is shown. */
export function sampleTile(l: Layer, [lon, lat]: LonLat, zoom: number): string {
  const z = Math.max(l.min, Math.min(l.max, Math.round(zoom))),
    n = 2 ** z,
    r = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n),
    y = Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n);
  const w = (2 * 20037508.342789244) / n,
    left = x * w - 20037508.342789244,
    top = 20037508.342789244 - y * w;
  return l.tiles[0]
    .replaceAll('{z}', String(z))
    .replaceAll('{x}', String(x))
    .replaceAll('{y}', String(l.tms ? n - 1 - y : y))
    .replaceAll('{bbox-epsg-3857}', [left, top - w, left + w, top].join());
}
