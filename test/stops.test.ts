import { expect, it } from 'vitest';
import { isCircular } from '../src/model/members';
import { deleteStop } from '../src/model/stops';
import { validateRoute } from '../src/model/validate';
import { describeChanges } from '../src/osm/describe';
import { N, Rel, W, world } from './helpers';

const stop = { public_transport: 'platform', highway: 'bus_stop', bus: 'yes', name: 'Mill' };
it('a stop beside the road is deleted and leaves every relation that lists it', () => {
  const d = world(
    N(1, 0, 0, stop),
    N(2, 0, 0, stop),
    Rel(1, 'n1@platform n2@platform'),
    Rel(2, 'n2@platform n1@platform'),
    Rel(3, 'n1@platform', { type: 'public_transport', public_transport: 'stop_area' }),
  );
  expect(d.change('x', tx => deleteStop(tx, 'node', 1))).toBe('deleted');
  expect(d.node(1)).toBeUndefined();
  expect(d.relation(1)!.members.map(m => m.ref)).toEqual([2]);
  expect(d.relation(2)!.members.map(m => m.ref)).toEqual([2]);
  expect(d.relation(3)).toBeUndefined();
  expect(describeChanges(d)).toMatch(/delete 1 stop/);
  d.undo();
  expect(d.edits.size).toBe(0);
  expect(d.relation(1)!.members.length).toBe(2);
});
it('a stop on the road leaves its point, the road and the turn restriction as they are', () => {
  const d = world(
    N(1, 0, 0),
    N(2, 1, 0, { public_transport: 'stop_position', bus: 'yes', name: 'Mill', 'name:en': 'Mill', highway: 'crossing' }),
    N(3, 2, 0),
    W(1, [1, 2, 3]),
    Rel(1, 'n2@stop w1'),
    Rel(2, 'w1@from n2@via w1@to', { type: 'restriction' }),
  );
  expect(d.change('x', tx => deleteStop(tx, 'node', 2))).toBe('untagged');
  expect(d.node(2)!.tags).toEqual({ highway: 'crossing' });
  expect(d.way(1)!.nodes).toEqual([1, 2, 3]);
  expect(d.relation(1)!.members.map(m => m.type)).toEqual(['way']);
  expect(d.edits.has('r2')).toBe(false);
  expect(describeChanges(d)).toMatch(/delete 1 stop/);
});
it('a renamed stop is named in the changeset comment', () => {
  const d = world(N(1, 0, 0, stop));
  d.change('x', tx => tx.tags('node', 1, t => ({ ...t, name: 'Mill Lane' })));
  expect(describeChanges(d)).toBe('Update name of 1 stop');
});

it('a route that ends where it starts is circular and is not asked for a route_master', () => {
  const at = (id: number, x: number, name: string) => N(id, x, 0, { ...stop, name }),
    d = world(
      at(1, 0, 'A'),
      at(2, 1, 'B'),
      at(3, 2, 'C'),
      at(4, 0.0003, 'A'),
      at(5, 9, 'A'),
      Rel(1, 'n1@platform n2@platform n3@platform n1@platform'),
      Rel(2, 'n1@platform n2@platform n3@platform'),
      Rel(3, 'n1@platform n2@platform n3@platform n4@platform'),
      Rel(4, 'n1@platform n2@platform n3@platform n5@platform'),
    );
  expect([1, 2, 3, 4].map(i => isCircular(d, d.relation(i)!))).toEqual([true, false, true, false]);
  expect([1, 2].map(i => validateRoute(d, d.relation(i)!).some(x => x.code === 'master'))).toEqual([false, true]);
});

it('a platform drawn as a shape is deleted with the corners that nothing else uses', () => {
  const p = { public_transport: 'platform', highway: 'platform', name: 'Mill', surface: 'paved' };
  const d = world(
    N(1, 0, 0),
    N(2, 1, 0),
    N(3, 1, 1),
    N(4, 0, 1, { natural: 'tree' }),
    N(5, 2, 0),
    W(1, [1, 2, 3, 4, 1], { ...p, area: 'yes' }),
    W(2, [2, 5], { highway: 'footway' }),
    N(6, 9, 0, stop),
    Rel(1, 'w1@platform n6@platform w2'),
  );
  expect(d.change('x', tx => deleteStop(tx, 'way', 1))).toBe('deleted');
  expect(d.way(1)).toBeUndefined();
  expect([1, 2, 3, 4, 5].map(i => !!d.node(i))).toEqual([false, true, false, true, true]);
  expect(d.relation(1)!.members.map(m => m.ref)).toEqual([6, 2]);
  expect(describeChanges(d)).toMatch(/delete 1 stop/);
});
it('a shape that is also something else, or part of another area, only stops being a platform', () => {
  const d = world(
    N(1, 0, 0),
    N(2, 1, 0),
    N(3, 2, 0),
    W(1, [1, 2], { highway: 'footway', public_transport: 'platform', name: 'Mill', lit: 'yes' }),
    W(2, [2, 3], { railway: 'platform' }),
    Rel(1, 'w1@platform w2@platform'),
    Rel(2, 'w2@outer', { type: 'multipolygon', building: 'yes' }),
  );
  expect(d.change('x', tx => [deleteStop(tx, 'way', 1), deleteStop(tx, 'way', 2)])).toEqual(['untagged', 'untagged']);
  expect(d.way(1)!.tags).toEqual({ highway: 'footway', lit: 'yes' });
  expect(d.relation(1)!.members).toEqual([]);
  expect(d.relation(2)!.members).toHaveLength(1);
  expect(d.node(1)).toBeDefined();
});
it('a platform that is a multipolygon goes with its bare outlines', () => {
  const d = world(
    N(1, 0, 0),
    N(2, 1, 0),
    N(3, 1, 1),
    W(1, [1, 2, 3, 1], {}),
    Rel(9, 'w1@outer', { type: 'multipolygon', public_transport: 'platform', railway: 'platform' }),
    Rel(1, 'r9@platform'),
  );
  expect(d.change('x', tx => deleteStop(tx, 'relation', 9))).toBe('deleted');
  expect([d.way(1), d.node(1), d.relation(9)]).toEqual([undefined, undefined, undefined]);
  expect(d.relation(1)!.members).toEqual([]);
});
