import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { type App, BY_ITSELF } from '../app';
import { besideRing, beside as besideRoad, connect, type Px, partOf, type Spot } from '../model/curve';
import { dist, project } from '../model/geo';
import { seatOf } from '../model/lay';
import type { Layer } from '../model/layers';
import { classify, type ServedStop, servedStops, wayCoords } from '../model/members';
import { lineColorOf, modeOf, NEUTRAL_LINE } from '../model/modes';
import { repeatsOf } from '../model/repeats';
import { RAIL_FOR, wayCost } from '../model/router';
import type { Place } from '../model/split';
import { isClosed, joinLines, type Leg, legCoords, legWhole, shiftOf, traceRoute } from '../model/trace';
import { type BBox, keyOf, type LonLat, type OsmRelation, type OsmWay } from '../osm/types';
import { label } from './lang';
import { inkOn } from './parts';
import { token } from './tokens';

export interface Pick {
  at: { x: number; y: number };
  lonlat: LonLat;
  road?: number;
  stop?: { type: 'node' | 'way' | 'relation'; id: number };
  way?: number;
  member?: number;
  drive?: { key: string; edges: number };
  split?: Place;
  own: { way: number; index: number }[];
}
type FC = { type: 'FeatureCollection'; features: any[] };
const fc = (features: any[] = []): FC => ({ type: 'FeatureCollection', features });
const line = (coordinates: LonLat[] | LonLat[][], properties: object, multi = false) => ({
  type: 'Feature',
  geometry: { type: multi ? 'MultiLineString' : 'LineString', coordinates },
  properties,
});
const point = (coordinates: LonLat, properties: object) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties,
});
/** Routes that are not selected. Darker than any street of the background, lighter than a selected route without a colour. */
const others = () => token('--map-route-other');
/** Streets that can be clicked: a hint while no tool is on, clear while one is. */
const roads = (idle = false): any =>
  idle ? token('--map-road-idle') : ['case', ['get', 'odd'], token('--map-road-odd'), token('--map-road')];
/** The colour as it looks when faint on white, but solid. */
const mix = (hex: string) =>
  '#' +
  [1, 3, 5]
    .map(i =>
      Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.35)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
/** Zoom from which the stops of the open route carry their numbers. Further out they are small dots. */
const NUMBERS = 13;
const ANY_RAIL = new Set(Object.values(RAIL_FOR).flat());
const html = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** The name of who made the pictures comes from an index that many people edit, so nothing in it counts as HTML. */
const credit = ({ credit: c, photo }: Layer) =>
  c &&
  `${photo ? 'Imagery ' : ''}${/©|\(c\)|copyright/i.test(c.text) ? '' : '© '}${c.url ? `<a href="${html(c.url)}" target="_blank" rel="noreferrer">${html(c.text)}</a>` : html(c.text)}`;
/** The OSM map and others like it are toned down, so that the routes stand out. */
const QUIET = { 'raster-saturation': -0.75, 'raster-opacity': 0.75 };
/** How far beside the road the line of the open route is drawn, in pixels, by zoom. */
const BESIDE = [
  [11, 0],
  [12, 3.3],
  [14, 4.1],
  [18, 7],
];
const beside = (z: number) => {
  const i = BESIDE.findIndex(([at]) => z < at);
  if (i < 1) return BESIDE.at(i && -1)![1];
  const [a, x] = BESIDE[i - 1],
    [b, y] = BESIDE[i];
  return x + ((y - x) * (z - a)) / (b - a);
};
const byZoom = (a: number, b: number): any => ['interpolate', ['linear'], ['zoom'], 10, a, 17, b];

interface Drawn {
  c: LonLat[];
  off: number;
  color: string;
  run: number;
}
/** The part of a line that lies beside one road of the open route. */
interface Part {
  line: number;
  from: number;
  to: number;
}
/** Where the number of a stop is drawn. A stop that is passed twice has two, side by side. */
interface Mark {
  at: LonLat;
  shift: number;
  members: number[];
}
/** How far the numbers of one stop are to the left and right of it: they overlap by a quarter. */
const APART = 9.4;

export class MapView {
  map: maplibregl.Map;
  private ready = false;
  private sat = document.createElement('button');
  private here = document.createElement('button');
  private drawn: OsmWay[] = [];
  private edges: string[] = [];
  private last = {
    layer: null as Layer | null,
    areas: null as unknown,
    wanted: null as unknown,
    hover: '',
    use: '',
    roads: '',
    stops: '',
    sel: '',
    drive: '',
    split: '',
    move: '',
    swap: '',
    visible: null as unknown,
    offer: null as unknown,
    offerOff: null as unknown,
    base: false,
  };
  constructor(
    el: HTMLElement,
    private app: App,
    onPick: (p: Pick) => void,
    start: { center: LonLat; zoom: number },
    private demo: boolean,
    private onMenu: (p: Pick) => void,
  ) {
    maplibregl.setWorkerUrl(workerUrl);
    this.map = new maplibregl.Map({
      container: el,
      ...start,
      attributionControl: false,
      hash: !demo,
      dragRotate: false,
      pitchWithRotate: false,
      maxPitch: 0,
      style: {
        version: 8,
        sources: demo
          ? {}
          : {
              osm: {
                type: 'raster',
                tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
                tileSize: 256,
                maxzoom: 19,
                attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
              },
            },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': token('--map-ground') } },
          ...(demo ? [] : [{ id: 'osm', type: 'raster', source: 'osm', paint: QUIET } as any]),
        ],
      },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.boxZoom.disable(); // Shift + click removes things from the route
    this.map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    this.map.addControl(new maplibregl.ScaleControl(), 'bottom-left');
    // The position is asked for only on request, and the map does not follow it, so that nothing moves during editing. The sample town is nowhere.
    if (!demo)
      this.map.addControl(
        {
          onAdd: () => {
            const g = document.createElement('div'),
              b = this.here;
            g.className = 'maplibregl-ctrl maplibregl-ctrl-group here';
            b.type = 'button';
            b.innerHTML =
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.500 12a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0ZM14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3"/></svg>';
            b.setAttribute('aria-label', 'Find my position');
            b.dataset.tip = 'Find my position';
            b.dataset.name = '';
            b.onclick = () => this.locate();
            g.append(b);
            return g;
          },
          onRemove: () => {},
        },
        'bottom-right',
      );
    if (!demo)
      this.map.addControl(
        {
          onAdd: () => {
            const g = document.createElement('div'),
              b = this.sat;
            g.className = 'maplibregl-ctrl maplibregl-ctrl-group sat';
            b.type = 'button';
            b.innerHTML =
              '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.500 21 8.500 12 13.500 3 8.500zM3.500 12.500 12 17l8.500-4.500M3.500 16.500 12 21l8.500-4.500"/></svg>';
            b.setAttribute('aria-label', 'Background');
            b.onclick = () => app.set({ layersOpen: !app.layersOpen });
            g.append(b);
            return g;
          },
          onRemove: () => {},
        },
        'bottom-right',
      );
    app.view = () => {
      const b = this.map.getBounds();
      return { bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: this.map.getZoom() };
    };
    app.showPointed = () => this.renderPicked();
    app.flyTo = (t, near = 16) =>
      requestAnimationFrame(() => {
        this.map.resize();
        t.length === 4
          ? this.map.fitBounds(t as BBox, {
              padding:
                app.asking && this.map.getContainer().clientWidth > 700
                  ? { top: 60, bottom: 60, left: 60, right: 380 }
                  : 60,
              maxZoom: near,
              duration: 500,
            })
          : this.map.easeTo({ center: t as LonLat, zoom: Math.max(this.map.getZoom(), 15), duration: 400 });
      });
    this.map.on('load', () => this.setup(onPick));
  }

  /** Shows where the person is, with a circle that tells how exact that is, close enough for routes to be fetched. */
  private locate() {
    const { app, here: b } = this,
      say = (why: string) => app.say(`Your position could not be found. ${why}`, 'error', 'here'),
      done = () => {
        b.removeAttribute('aria-busy');
      };
    if (b.ariaBusy === 'true') return;
    app.retry('here');
    if (!navigator.geolocation) return say('This browser does not offer it');
    b.setAttribute('aria-busy', 'true');
    navigator.geolocation.getCurrentPosition(
      ({ coords: { longitude: x, latitude: y, accuracy: r } }) => {
        done();
        const dy = r / 111320,
          dx = dy / Math.cos((y * Math.PI) / 180),
          ring = Array.from(
            { length: 65 },
            (_, i): LonLat => [x + dx * Math.cos((i * Math.PI) / 32), y + dy * Math.sin((i * Math.PI) / 32)],
          );
        this.put('me', [
          { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} },
          point([x, y], {}),
        ]);
        const fit = this.map.cameraForBounds([x - dx, y - dy, x + dx, y + dy], { padding: 60 })?.zoom ?? 16;
        this.map.easeTo({
          center: [x, y],
          zoom: Math.max(BY_ITSELF[app.backend.name] + 0.2, Math.min(16, fit)),
          duration: 500,
        });
      },
      e => {
        done();
        say(
          e.code === 1
            ? 'Allow this site to use your location in the browser, and try again'
            : e.code === 3
              ? 'It took too long'
              : 'The device does not know it at the moment',
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  private setup(onPick: (p: Pick) => void) {
    const m = this.map;
    for (const s of [
      'base',
      'area',
      'wanted',
      'me',
      'routes',
      'use',
      'hover',
      'roads',
      'range',
      'old',
      'flow',
      'sel',
      'gaps',
      'stops',
      'selstops',
      'picked',
      'pickedstops',
      'offer',
      'offerpts',
      'drive',
      'drivepts',
      'drivekeys',
      'splitpts',
      'splitnew',
      'moveway',
      'movept',
    ])
      m.addSource(s, { type: 'geojson', data: fc(), ...(s === 'flow' && { tolerance: 0 }) }); // small curves would be simplified away
    const L = (id: string, source: string, type: string, paint: any, layout: any = {}, filter?: any) =>
      m.addLayer({
        id,
        source,
        type,
        paint,
        layout: { ...(type === 'line' ? { 'line-cap': 'round', 'line-join': 'round' } : {}), ...layout },
        ...(filter && { filter }),
      } as any);
    L('base-case', 'base', 'line', {
      'line-color': token('--map-street-edge'),
      'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 2, 18, ['*', 22, ['get', 'w']]],
    });
    L('base-line', 'base', 'line', {
      'line-color': token('--map-street'),
      'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 1, 18, ['*', 18, ['get', 'w']]],
    });
    L('area', 'area', 'line', { 'line-color': token('--map-area'), 'line-width': 2 });
    // Units whose routes are not loaded yet.
    L(
      'wanted',
      'wanted',
      'line',
      { 'line-color': token('--map-area'), 'line-width': 2, 'line-dasharray': [2, 2] },
      { 'line-cap': 'butt' },
    );
    // On imagery thin lines get a light edge. On the map, which is light itself, they need none.
    const edge = (id: string, source: string, a: number, b: number, filter?: any) => {
      L(
        id + '-edge',
        source,
        'line',
        { 'line-color': token('--map-edge'), 'line-width': byZoom(a, b) },
        { visibility: 'none' },
        filter,
      );
      this.edges.push(id + '-edge');
    };
    edge('area', 'area', 4, 4);
    edge('wanted', 'wanted', 4, 4);
    edge('roads', 'roads', 2, 5);
    edge('routes', 'routes', 3.5, 7);
    edge('use', 'use', 4.5, 8);
    // Everything is drawn in solid colours: see-through lines blend where they cross or lie over each other.
    L('roads', 'roads', 'line', { 'line-color': roads(), 'line-width': byZoom(1, 3) });
    L('routes', 'routes', 'line', { 'line-color': others(), 'line-width': byZoom(1.5, 4) });
    L('use', 'use', 'line', { 'line-color': NEUTRAL_LINE, 'line-width': byZoom(2.5, 5) });
    L('hover', 'hover', 'line', { 'line-color': ['get', 'color'], 'line-width': byZoom(4, 8) });
    L('range', 'range', 'line', { 'line-color': token('--app-selected'), 'line-width': byZoom(9, 18) });
    // Each leg is drawn beside the road on the side traffic uses; repeats move further out.
    const offset = [
      'interpolate',
      ['linear'],
      ['zoom'],
      ...BESIDE.flatMap(([z, px]) => [z, ['*', ['get', 'off'], px]]),
    ];
    L(
      'old',
      'old',
      'line',
      { 'line-color': ['get', 'color'], 'line-width': byZoom(3, 5.5), 'line-offset': offset },
      { 'line-join': 'miter', 'line-miter-limit': 4 },
    );
    // The line of the open route. Its roads are joined, because lines that are drawn beside the road cross or stick out where two of them meet at a corner.
    const corners = { 'line-join': 'miter', 'line-miter-limit': 4 };
    L('sel-case', 'flow', 'line', { 'line-color': token('--map-edge'), 'line-width': byZoom(5, 10) }, corners);
    L('sel-line', 'flow', 'line', { 'line-color': ['get', 'color'], 'line-width': byZoom(3, 6.5) }, corners);
    // The same line once more as one picture with its white edges and paler chevrons that point the way the route goes. So where two
    // lines cross, the upper one covers the lower one with its edges, arrows and all. The two layers above round off the ends.
    L(
      'flow',
      'flow',
      'line',
      {
        'line-pattern': ['step', ['zoom'], ['get', 'plain'], 12, ['get', 'arrow']],
        'line-width': byZoom(5, 10),
      },
      { ...corners, 'line-cap': 'butt' },
      ['has', 'arrow'],
    );
    // The chosen road and what is pointed at in a list: yellow on both sides of the line of the route, which is drawn once more on top.
    for (const main of [false, true]) {
      const id = main ? 'picked' : 'picked-also',
        of = ['==', ['get', 'main'], main];
      L(
        id,
        'picked',
        'line',
        { 'line-color': token(main ? '--app-selected' : '--map-selected-also'), 'line-width': byZoom(10, 18) },
        { 'line-cap': 'butt' },
        of,
      );
      L(
        id + '-line',
        'picked',
        'line',
        {
          'line-pattern': ['step', ['zoom'], ['get', 'plain'], 12, ['get', 'arrow']],
          'line-width': byZoom(5, 10),
        },
        { ...corners, 'line-cap': 'butt' },
        of,
      );
    }
    // Its roads one by one. They are not seen, only clicked.
    L('sel', 'sel', 'line', {
      'line-color': token('--map-edge'),
      'line-opacity': 0,
      'line-width': byZoom(5, 10),
      'line-offset': offset,
    });
    edge('gaps', 'gaps', 5, 6);
    L('gaps', 'gaps', 'line', { 'line-color': token('--map-gap'), 'line-width': 3, 'line-dasharray': [1, 2] });
    // What is suggested: green comes, red goes.
    L('offer-case', 'offer', 'line', { 'line-color': token('--map-edge'), 'line-width': byZoom(6, 11) }, {}, [
      '!=',
      ['get', 'part'],
      'gone',
    ]);
    L(
      'offer-add',
      'offer',
      'line',
      { 'line-color': token('--map-suggest-add'), 'line-width': byZoom(3, 6), 'line-dasharray': [1.2, 1.6] },
      {},
      ['!=', ['get', 'part'], 'gone'],
    );
    L(
      'offer-gone-case',
      'offer',
      'line',
      { 'line-color': token('--map-edge'), 'line-width': byZoom(5, 10), 'line-offset': offset },
      {},
      ['==', ['get', 'part'], 'gone'],
    );
    L(
      'offer-gone',
      'offer',
      'line',
      { 'line-color': token('--map-suggest-remove'), 'line-width': byZoom(3, 6.5), 'line-offset': offset },
      {},
      ['==', ['get', 'part'], 'gone'],
    );
    L('stops', 'stops', 'circle', {
      'circle-radius': byZoom(2, 6),
      'circle-color': ['case', ['get', 'platform'], token('--map-stop'), token('--map-stop-position')],
      'circle-stroke-color': token('--map-stop-border'),
      'circle-stroke-width': 1.8,
    });
    // What is pointed at in the list of stops, and the other places of a chosen stop that is in the route more than once.
    L('picked-dot', 'pickedstops', 'circle', { 'circle-radius': 8.5, 'circle-color': token('--map-selected-also') });
    m.setLayerZoomRange('picked-dot', 0, NUMBERS);
    L(
      'picked-stop',
      'pickedstops',
      'symbol',
      {},
      {
        'icon-image': ['get', 'mark'],
        'icon-offset': ['get', 'shift'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    );
    m.setLayerZoomRange('picked-stop', NUMBERS, 24);
    // Circle and number are one picture, so that a stop lying over another one covers its number as well.
    // From afar the same marks as below, without numbers: the picked stop is yellow inside a ring of the route's colour.
    L(
      'selstops',
      'selstops',
      'circle',
      {
        'circle-radius': ['case', ['get', 'active'], 8.5, 4.5],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': token('--map-edge'),
        'circle-stroke-width': 1.25,
      },
      { 'circle-sort-key': ['get', 'over'] },
    );
    L('selstops-on', 'selstops', 'circle', { 'circle-radius': 6, 'circle-color': token('--app-selected') }, {}, [
      'get',
      'active',
    ]);
    for (const l of ['selstops', 'selstops-on']) m.setLayerZoomRange(l, 0, NUMBERS);
    L(
      'selstops-n',
      'selstops',
      'symbol',
      {},
      {
        'icon-image': ['get', 'mark'],
        'icon-offset': ['get', 'shift'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'over'],
      },
    );
    m.setLayerZoomRange('selstops-n', NUMBERS, 24);
    // Suggested stops.
    const goes = ['==', ['get', 'part'], 'gone'];
    L('offer-pts', 'offerpts', 'circle', {
      'circle-radius': 9.5,
      'circle-color': ['case', goes, token('--map-suggest-remove'), token('--map-suggest-add')],
      'circle-stroke-color': token('--map-edge'),
      'circle-stroke-width': 1.5,
    });
    L(
      'offer-signs',
      'offerpts',
      'symbol',
      { 'text-color': token('--map-edge') },
      {
        'text-field': ['case', goes, '−', '+'],
        'text-size': 17,
        'text-font': ['Overpass Variable', 'sans-serif'],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
    );
    // Laying a route: what is laid, each direction up to the nearest intersection, dotted on to where routes turn.
    const part = (k: string) => ['==', ['get', 'part'], k];
    edge('drive-far', 'drive', 5, 8, part('far'));
    L(
      'drive-far',
      'drive',
      'line',
      { 'line-color': token('--map-direction'), 'line-width': byZoom(3, 5), 'line-dasharray': [0.1, 2] },
      {},
      part('far'),
    );
    L(
      'drive-near-case',
      'drive',
      'line',
      { 'line-color': token('--map-edge'), 'line-width': byZoom(6, 10) },
      {},
      part('near'),
    );
    L(
      'drive-near',
      'drive',
      'line',
      { 'line-color': token('--map-direction'), 'line-width': byZoom(3.5, 6) },
      {},
      part('near'),
    );
    L('drive-pts', 'drivepts', 'circle', {
      'circle-radius': ['match', ['get', 'kind'], 'minor', 4, 'pass', 5.5, 'near', 7, 'busy', 8, 'join', 11, 9],
      'circle-color': [
        'match',
        ['get', 'kind'],
        'head',
        ['get', 'color'],
        'busy',
        token('--app-selected'),
        'join',
        token('--app-selected'),
        token('--map-point'),
      ],
      'circle-stroke-color': ['match', ['get', 'kind'], 'head', token('--map-edge'), token('--map-direction')],
      'circle-stroke-width': ['match', ['get', 'kind'], 'minor', 1.5, 2.5],
    });
    // As with the stops, a key and its circle are one picture, so that one lying over another covers it whole.
    L(
      'drive-keys',
      'drivekeys',
      'symbol',
      {},
      {
        'icon-image': ['get', 'mark'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ['get', 'over'],
      },
    );
    L('me-round', 'me', 'fill', { 'fill-color': token('--map-me'), 'fill-opacity': 0.12 }, {}, [
      '==',
      ['geometry-type'],
      'Polygon',
    ]);
    L(
      'me',
      'me',
      'circle',
      {
        'circle-radius': 6,
        'circle-color': token('--map-me'),
        'circle-stroke-color': token('--map-edge'),
        'circle-stroke-width': 2.5,
      },
      {},
      ['==', ['geometry-type'], 'Point'],
    );
    const first = ['==', ['get', 'first'], true];
    L('splitpts', 'splitpts', 'circle', {
      'circle-radius': ['case', ['any', ['get', 'junction'], first], 9, 5],
      'circle-color': [
        'case',
        first,
        token('--map-direction'),
        ['get', 'junction'],
        token('--app-selected'),
        token('--map-point'),
      ],
      'circle-stroke-color': token('--map-direction'),
      'circle-stroke-width': 2,
    });
    // A new point for the split, which goes along the road under the mouse.
    L('splitnew', 'splitnew', 'circle', {
      'circle-radius': 6,
      'circle-color': token('--map-point'),
      'circle-stroke-color': token('--map-direction'),
      'circle-stroke-width': 2,
    });
    // The stop that can be dragged, and the road it stays on.
    L('moveway', 'moveway', 'line', { 'line-color': token('--map-direction'), 'line-width': byZoom(3, 5) });
    L('movept', 'movept', 'circle', {
      'circle-radius': 8,
      'circle-color': token('--app-selected'),
      'circle-stroke-color': token('--map-direction'),
      'circle-stroke-width': 2.5,
    });
    this.ready = true;
    // Marks drawn before the font has arrived are drawn again.
    document.fonts.load(FONT, '0123456789').then(
      () => {
        for (const id of this.marks) {
          const [what, n, color, on] = id.split(' ');
          if (what !== 'halo') m.updateImage(id, what === 'key' ? keyMark(n) : stopMark(n, color, !!on));
        }
      },
      () => {},
    );

    const near = (p: { x: number; y: number }, layers: string[], r: number) =>
      m.queryRenderedFeatures(
        [
          [p.x - r, p.y - r],
          [p.x + r, p.y + r],
        ],
        { layers },
      );
    /** Where the middle of a mark is on the screen. */
    const middle = (f: maplibregl.MapGeoJSONFeature) => {
      const q = m.project((f.geometry as any).coordinates);
      return { x: q.x + (f.layer.id === 'selstops-n' ? (f.properties.dx ?? 0) : 0), y: q.y };
    };
    // The mark of a stop on the route is large and may lie half over the stop across the road. The one whose middle is nearer is meant.
    const stopAt = (p: { x: number; y: number }, r: number, more: number) => {
      const far = (f?: maplibregl.MapGeoJSONFeature) => {
        if (!f) return Infinity;
        const q = middle(f);
        return Math.hypot(q.x - p.x, q.y - p.y);
      };
      const on = near(p, ['selstops', 'selstops-n'], r),
        place = String((on[0]?.geometry as any)?.coordinates),
        // Of two numbers of one stop the nearer one.
        sel = on
          .filter(f => String((f.geometry as any).coordinates) === place)
          .sort((a, b) => far(a) - far(b) || b.properties.over - a.properties.over)[0],
        stop = near(p, ['stops'], r + more).sort((a, b) => far(a) - far(b))[0];
      return far(stop) < far(sel) - 1 ? { stop } : { sel, stop };
    };
    m.on('click', e => {
      const p = e.point,
        tool = this.app.tool,
        free = this.free,
        { sel, stop } = stopAt(p, 4, 2);
      const roads = tool === 'pick' ? near(p, ['roads'], 6) : free ? near(p, ['roads', 'old', 'sel'], 5) : [];
      const own = free
        ? near(p, ['sel'], 4)
            .filter(f => f.properties.index !== undefined)
            .map(f => ({ way: f.properties.way as number, index: f.properties.index as number }))
        : [];
      const d = (
        near(p, ['drive-keys'], 1).sort((a, b) => b.properties.over - a.properties.over)[0] ??
        near(p, ['drive-pts'], 4).find(f => f.properties.key !== undefined) ??
        (tool === 'loop' ? near(p, ['drive-near'], 5)[0] : undefined)
      )?.properties as any;
      const s = (sel ?? stop)?.properties as any;
      // Zoomed out only the routes are drawn, and the road under the click is one of theirs.
      const road = free && !roads.length ? near(p, ['routes'], 5).map(f => f.properties.way as number) : [];
      onPick({
        road: road.length ? this.closest([e.lngLat.lng, e.lngLat.lat], road) : undefined,
        at: { x: p.x, y: p.y },
        lonlat: [e.lngLat.lng, e.lngLat.lat],
        stop: s && { type: s.type, id: s.ref },
        member: sel && sel.properties.index >= 0 ? (sel.properties.index as number) : undefined,
        own,
        split: tool === 'split' || tool === 'loop' ? this.cutAt(p) : undefined,
        drive: d && { key: d.key, edges: d.edges },
        way: roads.length
          ? this.closest(
              [e.lngLat.lng, e.lngLat.lat],
              roads.map(f => f.properties.way as number),
            )
          : undefined,
      });
    });
    this.drags();
    // Right click, or a long press where there is no mouse.
    const box = m.getCanvasContainer();
    let timer = 0,
      from = { x: 0, y: 0 },
      pressed = 0;
    const menu = (x: number, y: number, r: number) => {
      const c = box.getBoundingClientRect(),
        p = { x: x - c.left, y: y - c.top },
        l = m.unproject([p.x, p.y]),
        at: LonLat = [l.lng, l.lat];
      const { sel, stop } = stopAt({ x: p.x, y: p.y }, r, 2),
        s = (sel ?? stop)?.properties as any;
      let ways = s ? [] : near(p, ['roads', 'old', 'sel'], r + 1).map(f => f.properties.way as number);
      // Zoomed out only whole routes are drawn, so the road is one of theirs.
      if (!s && !ways.length) ways = near(p, ['routes'], r + 1).map(f => f.properties.way as number);
      this.onMenu({
        at: p,
        lonlat: at,
        own: near(p, ['sel'], r)
          .filter(f => f.properties.index !== undefined)
          .map(f => ({ way: f.properties.way as number, index: f.properties.index as number })),
        stop: s && { type: s.type, id: s.ref },
        way: ways.length ? this.closest(at, ways) : undefined,
      });
    };
    box.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!timer && Date.now() - pressed > 1000) menu(e.clientX, e.clientY, 4);
    });
    const stop = () => {
      clearTimeout(timer);
      timer = 0;
    };
    box.addEventListener(
      'touchstart',
      e => {
        stop();
        if (e.touches.length > 1) return;
        from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        timer = window.setTimeout(() => {
          timer = 0;
          pressed = Date.now();
          menu(from.x, from.y, 12);
        }, 550);
      },
      { passive: true },
    );
    box.addEventListener(
      'touchmove',
      e => {
        if (Math.hypot(e.touches[0].clientX - from.x, e.touches[0].clientY - from.y) > 10) stop();
      },
      { passive: true },
    );
    box.addEventListener('touchend', e => {
      if (pressed && Date.now() - pressed < 5000 && !timer) {
        e.preventDefault();
        pressed = Math.max(pressed, Date.now() - 500);
      }
      stop();
    });
    box.addEventListener('touchcancel', stop);
    // The name of the stop under the mouse, just above its circle.
    const tip = document.createElement('div');
    tip.className = 'stop-name';
    tip.hidden = true;
    box.append(tip);
    const hide = () => {
        tip.hidden = true;
      },
      hovers = matchMedia('(hover: hover)');
    box.addEventListener('mouseleave', () => {
      hide();
      this.preview(null);
    });
    m.on('movestart', hide);
    m.on('mousemove', e => {
      if (m.isMoving()) return;
      const at = hovers.matches && !m.isMoving() ? stopAt(e.point, 3, 0) : undefined,
        f = at?.sel ?? at?.stop,
        s = f?.properties as any;
      tip.hidden = !s;
      if (f) {
        const q = middle(f);
        tip.textContent = label(this.app.ds.get(keyOf(s.type, s.ref))?.tags) ?? 'Unnamed stop';
        tip.style.left = `${q.x}px`;
        tip.style.top = `${q.y - (f.layer.id === 'stops' ? 10 : 16)}px`;
      }
      const t = this.app.tool,
        cut = t === 'split' ? this.cutAt(e.point) : undefined,
        hit = near(
          e.point,
          t === 'drive'
            ? ['drive-keys', 'drive-pts', ...(this.free ? ['old', 'roads', 'selstops', 'selstops-n', 'stops'] : [])]
            : t === 'pick'
              ? ['stops', 'roads']
              : t === 'newstop'
                ? []
                : t === 'split'
                  ? ['splitpts']
                  : t === 'loop'
                    ? ['splitpts', 'drive-keys', 'drive-near']
                    : ['selstops', 'selstops-n', 'stops', ...(t === 'none' ? ['routes', 'roads', 'sel'] : [])],
          4,
        );
      this.preview(typeof cut === 'object' ? cut : null);
      m.getCanvas().style.cursor = this.onMoving(e.point, 12)
        ? 'move'
        : t === 'newstop'
          ? 'crosshair'
          : hit.length || cut !== undefined
            ? 'pointer'
            : '';
    });
    m.on('zoom', () => {
      if (Math.abs(m.getZoom() - this.route.zoom) > 0.3 && this.route.flow.length) this.drawLine();
    });
    m.on('movestart', () => {
      this.app.moving = true;
    });
    m.on('moveend', () => {
      this.app.moving = false;
      if (!this.demo) this.app.leaveLayer();
      this.app.fetchHere();
      this.app.emit();
      this.app.loadForTool();
    });
    if (!this.demo) this.app.leaveLayer();
    this.render();
    this.app.emit();
    this.app.loadForTool();
    this.app.fetchHere();
  }
  private previewed = '';
  private preview(at: LonLat | null) {
    const k = String(at);
    if (k === this.previewed) return;
    this.previewed = k;
    this.put('splitnew', at ? [point(at, {})] : []);
  }
  /** Where a road would be cut by a click here: at one of its points close by, or else right there on its line. */
  private cutAt(p: { x: number; y: number }): Place | undefined {
    const { app, map: m } = this,
      away = (at: LonLat) => {
        const q = m.project(at);
        return Math.hypot(q.x - p.x, q.y - p.y);
      };
    if (app.asking || app.splitting === null) return;
    const ready = app
      .splitPoints()
      .map(x => ({ ...x, d: away(x.at) }))
      .sort((a, b) => a.d - b.d)[0];
    if (ready?.d <= 10) return ready.node;
    if (app.loops.current) return;
    const c = wayCoords(app.ds, app.splitting),
      q = m.unproject([p.x, p.y]),
      on = c.length > 1 ? project([q.lng, q.lat], c).at : null;
    // Right at its end a road can not be split.
    if (!on || away(on) > 20) return;
    const w = app.ds.way(app.splitting)!;
    const end = isClosed(w) ? [] : [c[0], c[c.length - 1]];
    return end.some(e => dist(e, on) < 1 || away(e) < 8) ? undefined : on;
  }
  /** Whether this is the stop that can be dragged now. */
  private onMoving(p: { x: number; y: number }, r: number) {
    const at = this.app.moves.ready && this.app.moves.now,
      q = at && this.map.project(at);
    return !!q && Math.hypot(q.x - p.x, q.y - p.y) <= r;
  }
  private drags() {
    const m = this.map,
      { moves } = this.app;
    let from: { x: number; y: number } | null = null,
      to: LonLat | null = null;
    // Ten pixels on the screen, but never more than three metres.
    const snap = () =>
      Math.min(3, (10 * 156543 * Math.cos((m.getCenter().lat * Math.PI) / 180)) / 2 ** (m.getZoom() + 1));
    const down = (r: number) => (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      const one = e instanceof maplibregl.MapMouseEvent ? !e.originalEvent.button : e.points.length === 1;
      if (from && !one) return stop();
      if (!one || moves.at || !this.onMoving(e.point, r)) return;
      e.preventDefault(); // the map stays where it is
      from = e.point;
      to = null;
    };
    const go = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (!from || (!to && Math.hypot(e.point.x - from.x, e.point.y - from.y) < 4)) return;
      to = [e.lngLat.lng, e.lngLat.lat];
      moves.drag(to, snap());
    };
    const end = () => {
      if (from && to) moves.drop(to, snap());
      from = to = null;
    };
    const stop = () => {
      if (from && to) moves.cancel();
      from = to = null;
    };
    m.on('mousedown', down(12));
    m.on('touchstart', down(24));
    m.on('mousemove', go);
    m.on('touchmove', go);
    window.addEventListener('mouseup', end); // also outside the map
    m.on('touchend', end);
    m.on('touchcancel', stop);
  }
  /** Roads and stops can be clicked: no tool is on, or a route is being rerouted. */
  private get free() {
    return this.app.tool === 'none' || !!this.app.drive?.reroute;
  }
  private closest(p: LonLat, ways: number[]): number {
    const q = this.map.project(p);
    const d = (w: number) => {
      const c = wayCoords(this.app.ds, w).map(x => this.map.project(x));
      let b = Infinity;
      for (let i = 1; i < c.length; i++) {
        const dx = c[i].x - c[i - 1].x,
          dy = c[i].y - c[i - 1].y,
          t = Math.max(0, Math.min(1, ((q.x - c[i - 1].x) * dx + (q.y - c[i - 1].y) * dy) / (dx * dx + dy * dy || 1)));
        b = Math.min(b, Math.hypot(q.x - c[i - 1].x - t * dx, q.y - c[i - 1].y - t * dy));
      }
      return b;
    };
    return [...new Set(ways)].reduce((a, b) => (d(b) < d(a) ? b : a));
  }
  private path(r: OsmRelation) {
    const ds = this.app.ds;
    return r.members.flatMap(x => {
      const w = x.type === 'way' && classify(ds, x) === 'path' ? ds.way(x.ref) : undefined;
      return w && wayCoords(ds, w.id).length > 1 ? [w] : [];
    });
  }
  /** A whole route as one line in its own colour. */
  private whole(id: number) {
    const { ds } = this.app,
      r = ds.relation(id);
    return r
      ? [
          line(
            this.path(r).map(w => wayCoords(ds, w.id)),
            { color: lineColorOf(r.tags) },
            true,
          ),
        ]
      : [];
  }
  private put(id: string, features: any[]) {
    (this.map.getSource(id) as maplibregl.GeoJSONSource).setData(fc(features) as any);
  }

  /** Push what changed to the map. Sources are rebuilt only when their inputs differ. */
  render() {
    if (!this.ready) return;
    const { app, map: m } = this,
      ds = app.ds;
    if (this.demo && !this.last.base) {
      this.last.base = true;
      app.backend.roads([-1, -1, 1, 1], 'bus', new AbortController().signal).then(els =>
        this.put(
          'base',
          els
            .filter(e => e.type === 'way')
            .map(e =>
              line(
                (e as any).geometry.map((g: any) => [g.lon, g.lat]),
                { w: e.tags?.highway === 'secondary' ? 1.3 : 0.8 },
              ),
            ),
        ),
      );
    }
    if (app.layer !== this.last.layer && !this.demo) {
      const l = (this.last.layer = app.layer),
        show = (id: string, on: boolean) => m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      if (m.getLayer('layer')) {
        m.removeLayer('layer');
        m.removeSource('layer');
      }
      if (l) {
        m.addSource('layer', {
          type: 'raster',
          tiles: l.tiles,
          tileSize: l.size,
          minzoom: l.min,
          maxzoom: l.max,
          ...(l.tms && { scheme: 'tms' }),
          attribution: credit(l),
        });
        m.addLayer({ id: 'layer', type: 'raster', source: 'layer', paint: l.photo ? {} : QUIET } as any, 'base-case');
      }
      show('osm', !l);
      for (const id of this.edges) show(id, !!l?.photo);
    }
    this.sat.setAttribute('aria-pressed', String(!!app.layer));
    this.sat.setAttribute('aria-expanded', String(app.layersOpen));
    this.sat.dataset.tip = `Background\n${app.layer?.name ?? 'OpenStreetMap'}`;
    // A road is drawn once however many routes use it, and only sent to the map again when one of them has changed.
    const visible = app.routes();
    if (visible !== this.last.visible) {
      this.last.visible = visible;
      const ways = new Set<OsmWay>();
      for (const r of visible) for (const w of this.path(r)) ways.add(w);
      const list = [...ways],
        was = this.drawn;
      if (list.length !== was.length || list.some((w, i) => w !== was[i])) {
        this.drawn = list;
        this.put(
          'routes',
          list.map(w => line(wayCoords(ds, w.id), { way: w.id })),
        );
      }
    }
    const over = [app.hover ?? []].flat(),
      hk = over.length ? `${ds.rev}|${over}` : '';
    if (hk !== this.last.hover) {
      this.last.hover = hk;
      this.put(
        'hover',
        over.flatMap(i => this.whole(i)),
      );
    }
    const use = app.picked?.routes ?? [],
      uk = use.length ? `${ds.rev}|${use}` : '';
    if (uk !== this.last.use) {
      this.last.use = uk;
      this.put(
        'use',
        use.flatMap(i => this.whole(i)),
      );
    }

    if (this.last.wanted !== app.wanted) {
      this.last.wanted = app.wanted;
      this.put(
        'wanted',
        app.wanted.flatMap(a => (a.outline ? [{ type: 'Feature', geometry: a.outline, properties: {} }] : [])),
      );
    }
    if (this.last.areas !== app.areas) {
      this.last.areas = app.areas;
      this.put(
        'area',
        app.areas.flatMap(a =>
          a.on && a.area.outline ? [{ type: 'Feature', geometry: a.area.outline, properties: {} }] : [],
        ),
      );
    }

    const mode = modeOf({ route: app.toolMode }),
      idle = this.free && app.closeUp,
      any = (idle && !app.editing) || app.tool === 'pick',
      rk = app.tool === 'pick' || idle ? `${ds.rev}|${any ? '*' : mode.id}` : '';
    m.setPaintProperty('roads', 'line-color', roads(idle));
    if (rk !== this.last.roads) {
      this.last.roads = rk;
      this.put(
        'roads',
        !rk
          ? []
          : ([...ds.all('way')] as OsmWay[]).flatMap(w => {
              const k = wayCost(w.tags, mode) || (any && ANY_RAIL.has(w.tags?.railway ?? '') ? 1 : 0),
                c = k ? wayCoords(ds, w.id) : [];
              return c.length > 1 ? [line(c, { way: w.id, odd: k > 20 })] : [];
            }),
      );
    }
    const wantStops = app.tool === 'newstop' || app.tool === 'pick' || idle,
      sk = wantStops ? String(ds.rev) : '';
    if (sk !== this.last.stops) {
      this.last.stops = sk;
      this.put(
        'stops',
        !wantStops
          ? []
          : app.stopNodes().map(n =>
              point([n.lon, n.lat], {
                type: 'node',
                ref: n.id,
                platform: n.tags!.public_transport !== 'stop_position',
              }),
            ),
      );
    }
    const ask = app.dialog?.kind === 'split' ? app.dialog.roads : [];
    const k2 = `${ds.rev}|${app.selected}|${app.member}|${[...app.chosen]}|${app.leftHand}|${app.picked?.type}${app.picked?.id}|${app.splitting}|${ask.map(r => r.way)}|${app.drive?.laid.at(-1)?.stand.node}|${app.rerouting.rest?.id}|${app.onLine ? app.line?.members.map(m => m.ref) : ''}`;
    if (k2 !== this.last.sel) {
      this.last.sel = k2;
      this.renderSelected();
    } else if (Math.abs(m.getZoom() - this.route.zoom) > 0.02) this.drawLine();
    this.renderDrive();
    // The old and the new path for other routes are shown in place of a suggestion.
    const rp = app.replacing.now?.stage === 'preview' ? app.replacing.now : null,
      o = rp ? null : app.suggestions.offer,
      swapKey = rp ? `${ds.rev}|${rp.old}|${[...rp.on]}` : '';
    if (o !== this.last.offer || app.suggestions.skipped !== this.last.offerOff || swapKey !== this.last.swap) {
      this.last.swap = swapKey;
      const swap = rp && app.replacing.lines();
      this.last.offer = o;
      this.last.offerOff = app.suggestions.skipped;
      const dot = (part: string) => (x: { at: LonLat; member: { type: 'node' | 'way' | 'relation'; ref: number } }) =>
        app.suggestions.skipped.has(keyOf(x.member.type, x.member.ref)) ? [] : [point(x.at, { part })];
      // What goes lies where the line of the route is or was.
      const off = (app.leftHand ? -1 : 1) * 0.8;
      this.put(
        'offer',
        o
          ? [
              ...o.gone.map(c => line(c, { part: 'gone', off })),
              ...(o.kind === 'path' ? o.add.map(c => line(c, { part: 'add' })) : []),
            ]
          : [
              ...(swap?.gone ?? []).map(c => line(c, { part: 'gone', off })),
              ...(swap?.add ?? []).map(c => line(c, { part: 'add' })),
            ],
      );
      this.put('offerpts', o?.kind === 'stops' ? [...o.add.flatMap(dot('add')), ...o.drop.flatMap(dot('gone'))] : []);
    }
    const mk = app.moves.ready ? `${ds.rev}|${app.stopEdit?.id}|${app.moves.at}` : '';
    if (mk !== this.last.move) {
      this.last.move = mk;
      const at = mk && app.moves.now;
      this.put('moveway', mk ? app.moves.lines().map(c => line(c, {})) : []);
      this.put('movept', at ? [point(at, {})] : []);
    }
    const pk = ask.length
      ? `ask|${ask.map(r => r.way)}`
      : app.splitting === null
        ? ''
        : `${ds.rev}|${app.splitting}|${app.loops.current?.pointing}|${app.firstCut}|${app.selected}`;
    if (pk !== this.last.split) {
      this.preview(null);
      this.last.split = pk;
      this.put(
        'splitpts',
        ask.length
          ? ask.flatMap(r => r.cuts.map(c => point(c.at, { junction: true })))
          : app
              .splitPoints()
              .map(p =>
                point(p.at, { node: p.node, junction: p.junction, first: String(p.node) === String(app.firstCut) }),
              )
              .sort((a, b) => Number((a.properties as any).junction) - Number((b.properties as any).junction)),
      );
    }
  }
  private renderDrive() {
    const { app, map: m } = this,
      v = app.drive,
      ds = app.ds;
    if (app.loops.current) return this.renderLoop();
    // Keys sit at a fixed distance on the screen, so they move with the zoom.
    const k = v
      ? `${ds.rev}|${v.laid.length}|${v.choices.map(c => c.edges.at(-1)?.id).join()}|${m.getZoom().toFixed(2)}`
      : '';
    if (k === this.last.drive) return;
    this.last.drive = k;
    if (!v) {
      for (const s of ['drive', 'drivepts', 'drivekeys']) this.put(s, []);
      return;
    }
    const join = (es: { coords: LonLat[] }[]) => es.flatMap((e, i) => (i ? e.coords.slice(1) : e.coords)),
      color = lineColorOf(ds.relation(v.route)?.tags),
      last = v.laid.at(-1);
    const lines: any[] = [],
      pts: any[] = [],
      keys: any[] = [];
    for (const c of v.choices) {
      if (!c.uturn && c.busy > c.near) lines.push(line(join(c.edges.slice(c.near)), { part: 'far' }));
      if (!c.uturn) lines.push(line(join(c.edges.slice(0, c.near)), { part: 'near' }));
      for (const p of c.points) if (!c.uturn) pts.push(point(p.at, { kind: p.kind, key: c.key, edges: p.edges }));
      const far = !c.uturn && c.busy > c.near ? c.points.find(p => p.edges === c.busy) : undefined,
        over = 9 - Number(c.key);
      // Ways over a roundabout share its first pieces. The key lies on the exit, or where this one parts from all others when its exit is the road that key 0 turns back on.
      const back = v.choices.find(o => o.uturn)?.first.id,
        own = Math.min(
          c.near - 1,
          Math.max(
            0,
            c.uturn || c.first.id === back ? 0 : c.edges.indexOf(c.first),
            ...v.choices.map(o =>
              o === c || o.uturn || c.uturn ? 0 : c.edges.findIndex((e, i) => o.edges[i]?.id !== e.id),
            ),
          ),
        );
      if (far) keys.push(point(far.at, { key: c.key, edges: c.busy, mark: this.key('⇧' + c.key), over }));
      keys.push(
        point(this.along(join(c.edges.slice(own, c.near)), last || !v.start ? 46 : Infinity), {
          key: c.key,
          edges: c.near,
          mark: this.key(c.key),
          over: over + 10,
        }),
      );
    }
    const head = last ? ds.coord(last.stand.node) : (v.start?.at ?? v.choices[0]?.edges[0].coords[0]);
    const j = v.reroute ? app.rerouting.join() : null;
    if (head) pts.push(point(head, { kind: 'head', color }));
    if (j?.at) pts.push(point(j.at, { kind: 'join', key: 'join', edges: 0 }));
    const stay = app.loops.stayTip();
    if (stay) keys.push(this.stayKey(stay));
    this.put('drive', lines);
    this.put(
      'drivepts',
      pts.sort((a, b) => Number(a.properties.kind === 'join') - Number(b.properties.kind === 'join')),
    );
    this.put('drivekeys', keys);
  }
  /** In the middle of the loop, under the keys of the exits where it is small. */
  private stayKey(s: { key: string; at: LonLat }) {
    return point(s.at, { key: 'stay', edges: 0, mark: this.key(s.key), over: -99 });
  }
  /** The exits of a roundabout, or both ways round a loop, and the points that are settled. */
  private renderLoop() {
    const { app, map: m } = this,
      l = app.loops.current!,
      choices = app.loops.choices(),
      k = `loop|${app.ds.rev}|${l.place.way}|${l.points}|${l.pointing}|${l.busy}|${choices.length}|${m.getZoom().toFixed(2)}`;
    if (k === this.last.drive) return;
    this.last.drive = k;
    const px = (c: LonLat[]) => {
      const q = c.map(p => m.project(p));
      return q.slice(1).reduce((s, b, i) => s + Math.hypot(b.x - q[i].x, b.y - q[i].y), 0);
    };
    const color = lineColorOf(app.ds.relation(l.route)?.tags),
      at = [l.place.at, ...l.points].map(n => (n === null ? undefined : app.ds.coord(n))).filter(Boolean) as LonLat[];
    this.put(
      'drive',
      choices.map(c => line(c.coords, { part: 'near', key: c.key, edges: 0 })),
    );
    const stay = app.loops.stayTip();
    this.put(
      'drivekeys',
      l.busy
        ? []
        : [
            ...(stay ? [this.stayKey(stay)] : []),
            ...choices.map(c =>
              point(this.along(c.coords, c.arm ? 46 : px(c.coords) / 2), {
                key: c.key,
                edges: 0,
                mark: this.key(c.key),
                over: -Number(c.key),
              }),
            ),
          ],
    );
    this.put(
      'drivepts',
      at.map(p => point(p, { kind: 'head', color })),
    );
  }
  /** The point that many pixels along a line; on a short line, just before its end. */
  private along(c: LonLat[], px: number): LonLat {
    const q = c.map(p => this.map.project(p)),
      len = q.slice(1).reduce((s, b, i) => s + Math.hypot(b.x - q[i].x, b.y - q[i].y), 0);
    let left = Math.min(px, Math.max(len * 0.55, len - 26));
    for (let i = 1; i < q.length; i++) {
      const d = Math.hypot(q[i].x - q[i - 1].x, q[i].y - q[i - 1].y);
      if (d >= left && d) {
        const p = this.map.unproject([
          q[i - 1].x + ((q[i].x - q[i - 1].x) * left) / d,
          q[i - 1].y + ((q[i].y - q[i - 1].y) * left) / d,
        ]);
        return [p.lng, p.lat];
      }
      left -= d;
    }
    return c[c.length - 1];
  }
  private marks = new Set<string>();
  /** The name of a picture of a stop: a filled circle with its number. Drawn when it is needed for the first time. */
  private mark(n: string, color: string, on: boolean): string {
    const id = `stop ${n} ${color} ${on ? 'on' : ''}`;
    if (!this.marks.has(id)) {
      this.marks.add(id);
      if (this.map.hasImage(id)) this.map.removeImage(id);
      this.map.addImage(id, stopMark(n, color, on), { pixelRatio: MARK });
    }
    return id;
  }
  private key(n: string): string {
    const id = `key ${n}`;
    if (!this.marks.has(id)) {
      this.marks.add(id);
      if (this.map.hasImage(id)) this.map.removeImage(id);
      this.map.addImage(id, keyMark(n), { pixelRatio: MARK });
    }
    return id;
  }
  private halo(): string {
    const id = 'halo';
    if (!this.marks.has(id)) {
      this.marks.add(id);
      if (this.map.hasImage(id)) this.map.removeImage(id);
      this.map.addImage(id, haloMark(), { pixelRatio: MARK });
    }
    return id;
  }
  private arrow(color: string, plain = false): string {
    const id = (plain ? 'plain ' : 'arrow ') + color;
    if (!this.map.hasImage(id)) this.map.addImage(id, arrowMark(color, plain), { pixelRatio: MARK });
    return id;
  }
  /** The line of the open route: what is only shown, and the way it goes. Stretches of one `run` follow each other without a gap. */
  private route: {
    plain: Drawn[];
    flow: Drawn[];
    zoom: number;
    legs: Map<number, LonLat[]>;
    whole: Map<number, number>;
  } = NO_LINE;
  /** The same as it is drawn at this zoom, in degrees, and which part of it each road has. */
  private shaped: { lines: Spot[][]; plain: LonLat[][]; parts: Map<number, Part[]> } = {
    lines: [],
    plain: [],
    parts: new Map(),
  };
  private stopMarks: Mark[] = [];
  /** Curves and the distance from the road are as large on the screen at every zoom, so the line is worked out again when that has changed. */
  private drawLine() {
    const m = this.map,
      zoom = m.getZoom(),
      k = beside(zoom),
      width = 5 + (5 * Math.max(0, Math.min(7, zoom - 10))) / 7,
      { plain, flow } = this.route;
    this.route.zoom = zoom;
    const px = (l: Drawn) => ({ ...l, off: l.off * k, c: l.c.map(p => m.project(p) as Px) }),
      back = (c: Px[]) =>
        c.map((p): LonLat => {
          const l = m.unproject([p.x, p.y]);
          return [l.lng, l.lat];
        }),
      dots = (c: Spot[]): LonLat[] => c.map(p => [p.x, p.y]);
    const list = flow.map(px),
      look = (color: string) => ({ color, arrow: this.arrow(color), plain: this.arrow(color, true) }),
      joints: any[] = [];
    list.forEach((b, i) => {
      const a = list[i - 1],
        p = a?.c.at(-1);
      if (!a || a.run !== b.run || k < 0.5 || p!.x !== b.c[0].x || p!.y !== b.c[0].y) return;
      const c = connect(a, b, width);
      if (c) joints.push(line(back(c), look(b.color)));
    });
    const lines = list.map(l =>
        besideRoad(l, width).map((p): Spot => {
          const g = m.unproject([p.x, p.y]);
          return { x: g.lng, y: g.lat, at: p.at };
        }),
      ),
      rest = plain.map(l => {
        const s = px(l),
          [a, z] = [s.c[0], s.c[s.c.length - 1]];
        return back(s.c.length > 3 && a.x === z.x && a.y === z.y ? besideRing(s, width) : besideRoad(s, width));
      });
    this.put('flow', [
      ...rest.map((c, i) => line(c, { color: plain[i].color })),
      ...lines.map((c, i) => line(dots(c), look(list[i].color))),
      ...joints,
    ]);
    // Every road has brought its own points into the line, which tells where its part is.
    const of = new Map<LonLat, number>(),
      parts = new Map<number, Part[]>();
    for (const [index, c] of this.route.legs) for (const p of c) of.set(p, index);
    flow.forEach((l, i) => {
      let run = 0;
      l.c.forEach((p, k) => {
        const index = of.get(p),
          q = list[i].c,
          from = run;
        if (k) run += Math.hypot(q[k].x - q[k - 1].x, q[k].y - q[k - 1].y);
        if (index === undefined || !k) return;
        const mine = parts.get(index) ?? [],
          last = mine[mine.length - 1];
        if (last?.line === i && last.to === from) last.to = run;
        else mine.push({ line: i, from, to: run });
        parts.set(index, mine);
      });
    });
    this.shaped = { lines, plain: rest, parts };
    this.renderPicked();
  }
  /** The chosen road, the other times the route takes it, and what is pointed at in a list. Nothing else is drawn for that, so it is quick. */
  renderPicked() {
    const { app } = this,
      r = app.route;
    if (!this.ready) return;
    if (!r || app.onLine) {
      this.put('picked', []);
      this.put('pickedstops', []);
      return;
    }
    const main = new Set(app.chosen.size ? app.chosen : app.member === null ? [] : [app.member]),
      same = app.member === null || app.chosen.size ? [] : (repeatsOf(r).get(app.member)?.all ?? []),
      also = new Set([...same, ...app.pointed].filter(i => !main.has(i)));
    const color = lineColorOf(r.tags),
      look = { arrow: this.arrow(color), plain: this.arrow(color, true) },
      { lines, plain, parts } = this.shaped;
    // On the inside of a very sharp turn nearly nothing of a short road may be left of the line. Then the road itself is shown.
    const seen = (cs: LonLat[][]) =>
      cs.some(c => {
        const q = c.map(p => this.map.project(p));
        return q.some(p => Math.hypot(p.x - q[0].x, p.y - q[0].y) > 8);
      });
    const of = (i: number, on: boolean) => {
      const whole = this.route.whole.get(i),
        drawn = (parts.get(i) ?? [])
          .map(p => partOf(lines[p.line], p.from, p.to).map((p): LonLat => [p.x, p.y]))
          .filter(c => c.length > 1),
        road = this.route.legs.get(i);
      return [
        ...(whole === undefined ? [] : [line(plain[whole], { main: on, arrow: look.plain, plain: look.plain })]),
        ...(seen(drawn) || !road || road.length < 2 ? drawn : [road]).map(c => line(c, { main: on, ...look })),
      ];
    };
    this.put('picked', [...[...also].flatMap(i => of(i, false)), ...[...main].flatMap(i => of(i, true))]);
    this.put(
      'pickedstops',
      this.stopMarks
        .filter(s => s.members.some(i => also.has(i)) && !s.members.some(i => main.has(i)))
        .map(s => point(s.at, { mark: this.halo(), shift: [s.shift, 0] })),
    );
  }
  private renderSelected() {
    const { app } = this,
      ds = app.ds,
      r = app.route;
    const ask =
      app.dialog?.kind === 'split'
        ? app.dialog.roads
            .map(r => wayCoords(ds, r.way))
            .filter(c => c.length > 1)
            .map(c => line(c, {}))
        : [];
    // What was clicked to see its routes, with or without a route open.
    const p = app.picked,
      pickedRoad = p?.type === 'way' && wayCoords(ds, p.id).length > 1 ? [line(wayCoords(ds, p.id), {})] : [];
    const pickedStop =
      p && p.type !== 'way'
        ? [
            point(p.at, {
              mark: this.mark('', NEUTRAL_LINE, true),
              color: NEUTRAL_LINE,
              over: 2e6,
              index: -1,
              type: p.type,
              ref: p.id,
              active: true,
            }),
          ]
        : [];
    if (!r) {
      this.route = NO_LINE;
      this.stopMarks = [];
      for (const s of ['old', 'sel', 'flow', 'gaps', 'selstops', 'range', 'picked', 'pickedstops']) this.put(s, []);
      const cut = app.splitting !== null ? wayCoords(ds, app.splitting) : [];
      if (cut.length > 1) this.put('range', [line(cut, {})]);
      if (ask.length) this.put('range', ask);
      else if (pickedRoad.length) this.put('range', pickedRoad);
      this.put('selstops', pickedStop);
      return;
    }
    const color = lineColorOf(r.tags),
      legs = traceRoute(ds, r),
      side = app.leftHand ? -1 : 1,
      gaps: any[] = [];
    legs.forEach((l, i) => {
      const a = legs[i - 1],
        p = a && ds.coord(a.nodes[a.nodes.length - 1]),
        q = ds.coord(l.nodes[0]);
      if (l.gapBefore && p && q) gaps.push(line([p, q], {}));
    });
    // While roads are being laid, what the last one has beyond the end of the step is drawn faintly.
    const stand = app.drive?.laid.at(-1)?.stand,
      end = legs.at(-1),
      seat = stand && end && !end.missing ? seatOf(ds, r, stand) : null;
    // Roads of one run follow each other. Another route, a gap or a road that is left out begins a new one.
    let run = 0,
      last = '';
    const runOf = (of: number, i: number, l: Leg) => {
      if (l.gapBefore || last !== `${of}|${i - 1}`) run++;
      last = `${of}|${i}`;
      return run;
    };
    const offOf = (l: Leg) => side * (0.8 + shiftOf(ds, l) * 1.6);
    const lines = legs
      .filter(l => !l.missing)
      .flatMap((l): { c: LonLat[]; all: LonLat[]; off: number; faint?: boolean; run: number; p: object }[] => {
        const run = runOf(r.id, legs.indexOf(l), l),
          off = offOf(l),
          p = { way: l.way, index: l.index },
          at = l === end && seat ? l.nodes.lastIndexOf(stand!.node) : -1;
        if (at < 1 || at > l.nodes.length - 2) return [{ c: legCoords(ds, l), all: legWhole(ds, l), off, run, p }];
        const c = (n: number[]) => n.map(i => ds.coord(i)).filter(Boolean) as LonLat[];
        const parts = [l.nodes.slice(at), l.nodes.slice(0, at + 1)],
          [rest, done] = (l.dir === seat!.dir ? parts : parts.reverse()).map(c); // a single road is read the same way whichever end it is entered from
        return [
          { c: rest, all: rest, off, run, p, faint: true },
          { c: done, all: done, off, run, p },
        ];
      });
    // With the whole line chosen all its variants are drawn alike, each on its own side of the road. What several share is drawn once.
    const key = (l: Leg) => `${l.way}|${l.nodes[0]}|${l.nodes.at(-1)}|${l.dir}|${shiftOf(ds, l)}`;
    const drawn = new Set(legs.map(key)),
      rest = !app.onLine
        ? []
        : (app.line?.members ?? []).flatMap(m => {
            const v = m.type === 'relation' && m.ref !== r.id ? ds.relation(m.ref) : undefined;
            return v
              ? traceRoute(ds, v).flatMap((l, i) => {
                  const k = key(l);
                  if (l.missing || drawn.has(k)) return [];
                  drawn.add(k);
                  return [
                    {
                      c: legCoords(ds, l),
                      all: legWhole(ds, l),
                      off: offOf(l),
                      run: runOf(v.id, i, l),
                      color: lineColorOf(v.tags),
                    },
                  ];
                })
              : [];
          });
    this.put(
      'sel',
      lines.map(l => line(l.all, { ...l.p, off: l.off })),
    );
    // First what the route has but does not drive: the rest of a loop, or of the road being laid. It gets no arrows. Then the way it goes.
    const own = lines.map(l => ({
        ...l,
        index: (l.p as { index: number }).index,
        color: l.faint ? mix(color) : color,
      })),
      every = [...rest.map(l => ({ ...l, index: -1, faint: false })), ...own];
    const extra = every.filter(l => l.faint || l.all.length > l.c.length),
      plain = extra.map(l => ({ c: l.all, off: l.off, color: l.color, run: l.run }));
    const flow = joinLines(
      every.filter(l => !l.faint).map(({ c, off, color, run }) => ({ c, off, color, run })),
      (a, b) => a.off === b.off && a.run === b.run,
      200, // it goes round where the road ends
    );
    this.route = {
      plain,
      flow,
      zoom: -1,
      legs: new Map(own.filter(l => !l.faint).map(l => [l.index, l.c])),
      whole: new Map(extra.flatMap((l, i) => (l.index >= 0 && !l.faint ? [[l.index, i]] : []))),
    };
    this.stopMarks = [];
    const marks = this.numbers(r, color);
    this.drawLine();
    this.put(
      'old',
      app.rerouting
        .oldRoads()
        .filter(l => !l.missing)
        .map(l => line(legWhole(ds, l), { way: l.way, color: mix(color), off: offOf(l) })),
    );
    this.put('gaps', gaps);
    const cutting =
      app.splitting === null
        ? []
        : (app.loops.current?.arcs
            ? [...new Set([...app.loops.current.arcs.values()].flatMap(es => es.map(e => e.way)))]
            : [app.splitting]
          )
            .map(w => wayCoords(ds, w))
            .filter(c => c.length > 1)
            .map(c => line(c, {}));
    this.put('range', ask.length ? ask : cutting.length ? cutting : pickedRoad);
    this.put('selstops', [...pickedStop, ...marks]);
  }
  /** The numbers of the stops. Where the route stops twice at one place they are side by side, and from three on the others are only counted. */
  private numbers(r: OsmRelation, color: string) {
    const { app } = this,
      here = new Map<string, { i: number; s: ServedStop }[]>();
    servedStops(app.ds, r).forEach((s, i) => {
      if (!s.at) return;
      const k = s.at.join(),
        l = here.get(k);
      l ? l.push({ i, s }) : here.set(k, [{ i, s }]);
    });
    const active = (s: ServedStop) => s.entries.some(e => e.index === app.member);
    return [...here.values()].flatMap(l => {
      const on = Math.max(
          0,
          l.findIndex(x => active(x.s)),
        ),
        shown = l.length > 2 ? [l[on], l[(on + 1) % l.length]] : l;
      return shown.map(({ i, s }, k) => {
        const dx = l.length === 1 ? 0 : k ? APART : -APART,
          more = l.length > 2 && k === 1,
          lit = !more && active(s);
        this.stopMarks.push({
          at: s.at!,
          shift: dx,
          members: (more ? l.filter((_, n) => n !== on).map(x => x.s) : [s]).flatMap(s => s.entries.map(e => e.index)),
        });
        return point(s.at!, {
          mark: this.mark(more ? `+${l.length - 1}` : String(i + 1), color, lit),
          over: lit ? 1e6 : more ? i - 0.5 : i,
          color,
          dx,
          shift: [dx, 0],
          index: s.entries[0].index,
          type: s.entries[0].member.type,
          ref: s.entries[0].member.ref,
          active: lit,
        });
      });
    });
  }
}
/** No route is open. */
const NO_LINE = { plain: [], flow: [], zoom: -1, legs: new Map(), whole: new Map() };
const MARK = 3,
  FONT = '750 11px "Overpass Variable"';
/** A disc in the route's colour with a thin white border, as the route line has. The picked stop is yellow with a ring of that colour. */
function stopMark(n: string, color: string, on: boolean) {
  const radius = on ? 14.5 : 12.5,
    s = radius * 2 * MARK,
    c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d')!,
    gap = 0.4;
  x.scale(MARK, MARK);
  const disc = (r: number, c: string) => {
    x.fillStyle = c;
    x.beginPath();
    x.arc(radius, radius, r, 0, Math.PI * 2);
    x.fill();
  };
  disc(radius, token('--map-edge'));
  disc(radius - 1.5, color);
  if (on) disc(radius - 4.5, token('--app-selected'));
  x.font = `${FONT}, sans-serif`;
  x.fillStyle = inkOn(on ? token('--app-selected') : color);
  x.textBaseline = 'alphabetic';
  // Digit by digit, because not every browser can space letters on a canvas.
  const w = [...n].map(d => x.measureText(d).width),
    box = x.measureText('0');
  let at = radius - (w.reduce((a, b) => a + b, 0) + gap * (n.length - 1)) / 2;
  [...n].forEach((d, i) => {
    x.fillText(d, at, radius + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
    at += w[i] + gap;
  });
  return x.getImageData(0, 0, s, s);
}
/** What lies behind the number of a stop that is pointed at. */
function haloMark() {
  const r = 17,
    s = r * 2 * MARK,
    c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d')!;
  x.fillStyle = token('--map-selected-also');
  x.beginPath();
  x.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2);
  x.fill();
  return x.getImageData(0, 0, s, s);
}
/** A key of the keyboard at the road it chooses: yellow on dark, and the other way round with ⇧, which goes further. */
function keyMark(n: string) {
  const far = n.length > 1,
    r = 16,
    s = r * 2 * MARK,
    c = document.createElement('canvas');
  c.width = c.height = s;
  const x = c.getContext('2d')!,
    disc = (r2: number, c: string) => {
      x.fillStyle = c;
      x.beginPath();
      x.arc(r, r, r2, 0, Math.PI * 2);
      x.fill();
    };
  x.scale(MARK, MARK);
  disc(16, token(far ? '--map-direction' : '--map-edge'));
  disc(far ? 13.5 : 14, token(far ? '--app-selected' : '--map-direction'));
  x.font = `500 ${far ? 14 : 16}px "Overpass Variable", sans-serif`;
  x.fillStyle = token(far ? '--map-direction' : '--app-selected');
  x.textAlign = 'center';
  x.textBaseline = 'alphabetic';
  const box = x.measureText('0');
  x.fillText(n, r, r + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  return x.getImageData(0, 0, s, s);
}
/** One step of a line with its white edges and a chevron pointing right: paler than the line, or darker where the line itself is light. */
function arrowMark(color: string, plain: boolean) {
  const w = 12,
    edge = 3.25,
    step = STEP,
    thick = (8 * step) / 24,
    rise = 4,
    c = document.createElement('canvas');
  c.width = step * MARK;
  c.height = (w + 2 * edge) * MARK;
  const x = c.getContext('2d')!;
  x.scale(MARK, MARK);
  x.fillStyle = token('--map-edge');
  x.fillRect(0, 0, step, w + 2 * edge);
  x.fillStyle = color;
  x.fillRect(0, edge, step, w);
  x.translate(0, edge);
  x.fillStyle = blend(color, inkOn(color), 0.4);
  if (plain) return x.getImageData(0, 0, c.width, c.height);
  // Twice, because the tip goes on in the next step.
  for (const at of [0, -step]) {
    x.beginPath();
    x.moveTo(at + step - thick, 0);
    x.lineTo(at + step, 0);
    x.lineTo(at + step + rise, w / 2);
    x.lineTo(at + step, w);
    x.lineTo(at + step - thick, w);
    x.lineTo(at + step - thick + rise, w / 2);
    x.closePath();
    x.fill();
  }
  return x.getImageData(0, 0, c.width, c.height);
}
const STEP = 18;
const blend = (a: string, b: string, k: number) => {
  const n = (h: string, i: number) =>
    parseInt((h.length === 4 ? '#' + [...h.slice(1)].map(c => c + c).join('') : h).slice(i, i + 2), 16);
  return (
    '#' +
    [1, 3, 5]
      .map(i =>
        Math.round(n(a, i) * (1 - k) + n(b, i) * k)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};
