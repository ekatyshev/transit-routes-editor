import { expect, it } from 'vitest';
import { covers, layersAt, readIndex, sampleTile } from '../src/model/layers';

const here = {
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [20, 20],
        [21, 20],
        [21, 21],
        [20, 20],
      ],
    ],
    [
      [
        [0, 0],
        [2, 0],
        [2, 2],
        [0, 2],
        [0, 0],
      ],
    ],
  ],
};
const f = (id: string, p: object = {}, geometry: unknown = here) => ({
  geometry,
  properties: { id, name: id, type: 'tms', category: 'photo', url: `https://${id}/{zoom}/{x}/{y}.png`, ...p },
});
const ids = (...l: unknown[]) => readIndex({ features: l }).map(x => x.id);

it('leaves out what cannot be shown', () => {
  expect(
    ids(
      f('ok'),
      f('plain', { url: 'http://x/{zoom}/{x}/{y}' }),
      f('key', { url: 'https://x/{zoom}/{x}/{y}?k={apikey}' }),
      f('token', { url: 'https://x/{zoom}/{x}/{y}?access_token=1' }),
      f('headers', { 'custom-http-headers': {} }),
      f('over', { overlay: true }),
      f('qa', { category: 'qa' }),
      f('bing', { type: 'bing' }),
      f('wmts', { type: 'wmts' }),
      f('MAPNIK'),
      f('odd', { url: 'https://x/{zoom}/{x}/{y}/{time}' }),
    ),
  ).toEqual(['ok']);
});
it('writes addresses the way the map wants them', () => {
  const wms = (url: string, available_projections = ['EPSG:3857']) =>
    f('w', { type: 'wms', url, available_projections });
  const [a, b, c] = readIndex({
    features: [
      f('t', { url: 'https://{switch:a,b}.x/{zoom}/{x}/{-y}' }),
      wms('https://x?CRS={proj}&WIDTH={width}&HEIGHT={height}&BBOX={bbox}'),
      wms('https://x?bboxSR={wkid}&bbox={bbox}'),
    ],
  });
  expect(a).toMatchObject({ tiles: ['https://a.x/{z}/{x}/{y}', 'https://b.x/{z}/{x}/{y}'], tms: true });
  expect(b.tiles).toEqual(['https://x?CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}']);
  expect(c.tiles).toEqual(['https://x?bboxSR=3857&bbox={bbox-epsg-3857}']);
  expect(
    readIndex({
      features: [wms('https://x?CRS={proj}&BBOX={bbox}', ['EPSG:4326']), wms('https://x?CRS=EPSG:4326&BBOX={bbox}')],
    }),
  ).toEqual([]);
});
it('offers what covers the place: the best first, new before old, the rest under More', () => {
  const all = readIndex({
      features: [
        f('world', {}, null),
        f('map', { category: 'map' }),
        f('p19', { end_date: '2019' }),
        f('p24', { end_date: '2024-05' }),
        f('best', { best: true, end_date: '2020' }),
        f('old', { category: 'historicphoto' }),
      ],
    }),
    at = layersAt(all, [1, 1]);
  expect(at.here.map(l => l.id)).toEqual(['best', 'p24', 'p19', 'map']);
  expect(at.more.map(l => l.id)).toEqual(['old', 'world']);
  expect(layersAt(all, [5, 5]).here).toEqual([]);
  expect(layersAt(all, [5, 5]).more.map(l => l.id)).toEqual(['world']);
  expect(covers(all.find(l => l.id === 'map')!, [20.8, 20.2])).toBe(true);
});
it('asks for a picture at the place, in both kinds of address', () => {
  const [t, w] = readIndex({
    features: [
      f('t', { url: 'https://x/{zoom}/{x}/{-y}', max_zoom: 1 }),
      f('w', {
        type: 'wms',
        available_projections: ['EPSG:3857'],
        url: 'https://x?CRS={proj}&BBOX={bbox}',
        max_zoom: 1,
      }),
    ],
  });
  expect(sampleTile(t, [1, 1], 15)).toBe('https://x/1/1/1'); // the northern half, counted from the south
  expect(sampleTile(w, [1, 1], 15)).toBe('https://x?CRS=EPSG:3857&BBOX=0,0,20037508.342789244,20037508.342789244');
});
