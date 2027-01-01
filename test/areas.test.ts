import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import { DemoBackend } from '../src/demo/backend';
import { photonAreas, type Area, type Target } from '../src/osm/backend';
import { N, Rel, W } from './helpers';

vi.stubGlobal('window', globalThis);
const box = (w: number, e: number) => ({ type: 'Polygon', coordinates: [[[w, -1], [e, -1], [e, 1], [w, 1], [w, -1]]] });
const A: Area = { id: 10, name: 'A', detail: '', bbox: [0, -1, 1, 1], outline: box(0, 1) }, B: Area = { id: 20, name: 'B', detail: '', bbox: [1, -1, 2, 1], outline: box(1, 2) };
/** Route 1 lies in A, 2 in A and B, 3 in B and 4 in neither. */
const IN: Record<number, number[]> = { 10: [1, 2], 20: [2, 3] };
function start() {
  const back = new DemoBackend([N(1, 0, 0), N(2, 1, 0), W(1, [1, 2]), ...[1, 2, 3, 4].map(i => Rel(i, 'w1', { type: 'route', route: 'bus', ref: String(i) }))], { name: 'x', id: 1 }), all = back.routes.bind(back);
  const asked: (() => void)[] = []; let slow = false;
  back.routes = async (t: Target, m: string[], s?: AbortSignal) => { if (slow) await new Promise<void>((f, no) => { asked.push(f); s?.addEventListener('abort', () => no(new Error('aborted'))); }); const els = await all({ bbox: [-1, -1, 1, 1] }, m); return 'area' in t ? els.filter(e => e.type !== 'relation' || IN[t.area].includes(e.id)) : els; };
  const a = new App(back); a.view = () => ({ bbox: [5, 5, 6, 6], zoom: 14 });
  return { a, asked, hold: (on: boolean) => { slow = on; }, list: () => a.routes().map(r => r.id) };
}
const soon = () => new Promise(f => setTimeout(f, 20));

describe('administrative units', () => {
  it('lists only their routes, each once, until they are removed', async () => {
    const { a, list } = start(); await a.loadView(); expect(list()).toEqual([1, 2, 3, 4]);
    await a.addArea(A); expect(list()).toEqual([1, 2]); await a.addArea(B); expect(list()).toEqual([1, 2, 3]);
    expect(a.areas.map(x => [x.state, x.ids])).toEqual([['done', [1, 2]], ['done', [2, 3]]]);
    expect(a.fetching).toBe('ask'); // no fetching by itself while there are units
    a.view = () => ({ bbox: [0.5, -0.5, 1.5, 0.5], zoom: 14 }); expect(a.fetching).toBe('have'); // across both
    a.removeArea(10); expect(list()).toEqual([2, 3]);
  });
  it('adds the routes of the view on request, and keeps the units', async () => {
    const { a, list } = start(); await a.addArea(A); await a.loadView();
    expect(list()).toEqual([1, 2, 3, 4]); expect(a.areas.length).toBe(1); expect(a.fetching).toBe('have');
    a.removeArea(10); expect(list()).toEqual([1, 2, 3, 4]); // all of them are in the view as well
  });
  it('hides a unit and shows it again without reading, and clears the filters', async () => {
    const { a, list } = start(); await a.addArea(A); await a.addArea(B); a.checkAll([1, 2]);
    a.toggleArea(10); expect(list()).toEqual([2, 3]); expect([...a.checked]).toEqual([2]); expect(a.filtered).toBe(true);
    a.set({ onlyIssues: true }); a.toggleMode('bus'); a.clearFilters(); expect(list()).toEqual([1, 2, 3]); expect(a.filtered).toBe(false); expect(a.areas.length).toBe(2);
  });
  it('keeps the open route and edited ones', async () => {
    const { a, list } = start(); await a.addArea(A); await a.addArea(B);
    a.checkAll([1]); await a.bulkTags({ kind: 'set', key: 'operator', value: 'X', onlyMissing: false }); await a.open(3);
    a.removeArea(10); a.removeArea(20); expect(list()).toEqual([1, 3]);
  });
  it('reads units one after the other, goes on after something else, and stops when cancelled', async () => {
    const { a, asked, hold, list } = start(); hold(true);
    a.addArea(A); a.addArea(B); await soon(); expect(a.areas.map(x => x.state)).toEqual(['reading', 'waiting']);
    hold(false); await a.loadView(); await soon(); await soon(); // takes the place of the first one, which then starts again
    expect(a.areas.map(x => x.state)).toEqual(['done', 'done']); expect(list()).toEqual([1, 2, 3, 4]);
    asked.forEach(f => f()); hold(true); a.removeArea(10); a.addArea(A); await soon(); a.cancel(); expect(a.areas.map(x => x.state)).toEqual(['done', 'failed']);
    asked.forEach(f => f()); hold(false); await soon(); expect(a.areas[1].state).toBe('failed'); await a.addArea(A); expect(a.areas[1].state).toBe('done');
  });
});

it('suggestions from the search have a border and come once', () => {
  const p = (x: object) => ({ properties: { osm_type: 'R', osm_id: 1, name: 'Tbilisi', country: 'Georgia', extent: [44.6, 41.8, 45, 41.6], ...x } });
  expect(photonAreas({ features: [p({}), p({ osm_key: 'place' }), p({ osm_type: 'N', osm_id: 2 }), p({ osm_id: 3, name: 'Vake', state: 'Tbilisi', extent: undefined })] })).toEqual([
    { id: 1, name: 'Tbilisi', detail: 'Georgia', bbox: [44.6, 41.6, 45, 41.8] }, { id: 3, name: 'Vake', detail: 'Tbilisi, Georgia' }]);
  expect(photonAreas({})).toEqual([]);
});
