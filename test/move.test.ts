import { describe, expect, it } from 'vitest';
import { dist } from '../src/model/geo';
import { detachStop, moveAlong, moveFree, partTags, placeOf, spotOn, stopOnWay, tracksOf } from '../src/model/move';
import { piecesOf, splitWay } from '../src/model/split';
import type { Dataset } from '../src/osm/dataset';
import { describeChanges } from '../src/osm/describe';
import { rebase, resolve } from '../src/osm/merge';
import type { LonLat, OsmWay } from '../src/osm/types';
import { N, Rel, W, world } from './helpers';

const pole = { public_transport: 'platform', highway: 'bus_stop', bus: 'yes', name: 'Mill' },
  position = { public_transport: 'stop_position', bus: 'yes', name: 'Mill' };
const at = (x: number, y = 0): LonLat => [x / 1000, y / 1000];
const along = (d: Dataset, id: number, p: LonLat, snap = 3) => {
  const spot = spotOn(d, tracksOf(d, id), p, snap, { id, tags: partTags(d.node(id)!.tags).stop });
  d.change('Move stop', tx => moveAlong(tx, id, spot!));
};
/** The line of a way without points that lie straight between their neighbours. */
const shape = (d: Dataset, id: number) => {
  const c = d.way(id)!.nodes.map(n => d.coord(n)!);
  return c
    .filter((p, i) => {
      const a = c[i - 1],
        b = c[i + 1];
      return !a || !b || Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > 1e-12;
    })
    .map(p => p.map(x => +(x * 1000).toFixed(3)));
};
// A road with a bend at 3, the stop at 2, and a side road from 4.
const road = (stop = position, extra: Record<string, string> = {}) =>
  world(
    N(1, 0, 0),
    N(2, 1, 0, { ...stop, ...extra }),
    N(3, 2, 0),
    N(4, 2, 2),
    N(5, 2, 4),
    N(6, 3, 2),
    W(1, [1, 2, 3, 4, 5]),
    W(2, [4, 6]),
    Rel(1, 'n2@stop w1'),
    Rel(2, 'n2@stop w1'),
  );

describe('a stop on a way', () => {
  it('moves along it past other points, and keeps its id and the shape of the road', () => {
    const d = road();
    along(d, 2, at(2.1, 1));
    expect(d.way(1)!.nodes).toEqual([1, 3, 2, 4, 5]);
    expect(d.coord(2)).toEqual(at(2, 1));
    expect(shape(d, 1)).toEqual([
      [0, 0],
      [2, 0],
      [2, 4],
    ]);
    expect(d.edits.has('r1')).toBe(false);
    expect(describeChanges(d)).toBe('Move 1 stop');
    d.undo();
    expect(d.edits.size).toBe(0);
  });
  it('leaves a point where the road needs one, with the tags of the road', () => {
    const d = road(position, { highway: 'crossing', crossing: 'marked', wheelchair: 'yes' });
    along(d, 2, at(0.5));
    const left = d.way(1)!.nodes[2];
    expect(left).toBeLessThan(0);
    expect(d.node(left)!.tags).toEqual({ highway: 'crossing', crossing: 'marked' });
    expect(d.node(2)!.tags).toEqual({ ...position, wheelchair: 'yes' });
    expect(describeChanges(d)).toBe('Move 1 stop');
  });
  it('leaves a point at a bend, a junction, an end, and where a turn restriction needs it', () => {
    for (const from of [1, 3, 4, 5]) {
      const d = road();
      d.load(
        [N(from, 0, 0, pole)].map(n => ({ ...n, ...d.node(from)!, tags: pole, version: 2 })),
        'api',
      );
      const was = shape(d, 1);
      along(d, from, at(2, 3));
      expect(shape(d, 1)).toEqual(was);
      expect(d.way(1)!.nodes.length).toBe(6);
      if (from === 4) expect(d.way(2)!.nodes[0]).toBe(d.way(1)!.nodes[3]);
    }
    const d = road();
    d.load([Rel(3, 'w1@from n2@via w1@to', { type: 'restriction' })], 'api');
    along(d, 2, at(0.5));
    expect(d.relation(3)!.members[1].ref).toBe(d.way(1)!.nodes[2]);
  });
  it('stops at the end of the way and becomes one with a point that is very close', () => {
    const d = road();
    along(d, 2, at(9, 9));
    expect(d.way(1)!.nodes).toEqual([1, 3, 4, 2]);
    expect(d.node(5)).toBeUndefined();
    along(d, 2, at(2.01, 2));
    expect(d.way(1)!.nodes.length).toBe(4);
    expect(d.way(2)!.nodes[0]).toBe(2);
    expect(shape(d, 1)).toEqual([
      [0, 0],
      [2, 0],
      [2, 4],
    ]);
  });
  it('keeps away from a point that is another stop or has tags that do not fit', () => {
    const d = road(pole);
    d.load([{ ...d.node(5)!, tags: { highway: 'turning_circle' }, version: 2 }], 'api');
    along(d, 2, at(2, 9));
    expect(d.way(1)!.nodes.length).toBe(5);
    expect(dist(d.coord(2)!, d.coord(5)!)).toBeCloseTo(0.5, 1);
  });
  it('can be detached and then moved freely', () => {
    const d = road(pole);
    expect(placeOf(d, 'node', 2)).toBe('way');
    expect(placeOf(road(), 'node', 2)).toBe('position');
    d.change('x', tx => detachStop(tx, 2));
    expect(d.way(1)!.nodes).toEqual([1, 3, 4, 5]);
    expect(placeOf(d, 'node', 2)).toBe('free');
    d.change('x', tx => moveFree(tx, 2, at(1, 1)));
    expect(d.coord(2)).toEqual(at(1, 1));
  });
  it('keeps the pieces of a road that was split together', () => {
    const d = road(),
      origin = d.base.get('w1') as OsmWay;
    d.change('split', tx => splitWay(tx, 1, [2]));
    expect(piecesOf(d, origin)!.length).toBe(2);
    along(d, 2, at(2, 1));
    expect(piecesOf(d, origin, true)).toBeNull();
    expect(piecesOf(d, origin)!.length).toBe(2);
    expect(describeChanges(d)).toMatch(/split 1 road/);
  });
  it('goes back when the road is taken as someone else has changed it', () => {
    const d = road(position, { highway: 'crossing' });
    along(d, 2, at(2, 1));
    d.load([N(7, 2, 3), { ...W(1, [1, 2, 3, 4, 7, 5]), version: 2 }], 'api');
    const [c] = rebase(d);
    resolve(d, c, 'theirs');
    expect(d.way(1)!.nodes).toEqual([1, 2, 3, 4, 7, 5]);
    expect(d.coord(2)).toEqual(at(1));
    expect(d.node(2)!.tags).toEqual({ ...position, highway: 'crossing' });
    expect([...d.edits.keys()].filter(k => k.startsWith('n-'))).toEqual([]);
  });
});
it('a new stop position is put into the road, or an old point becomes it', () => {
  const d = road(),
    put = (p: LonLat) => d.change('x', tx => stopOnWay(tx, position, spotOn(d, [1], p, 3, { tags: position })!));
  const id = put(at(0.5, 0.1));
  expect(d.way(1)!.nodes).toEqual([1, id, 2, 3, 4, 5]);
  expect(put(at(2.01, 2))).toBe(4);
  expect(d.node(4)!.tags).toEqual(position);
  expect(describeChanges(d)).toBe('Add 2 stops');
});
