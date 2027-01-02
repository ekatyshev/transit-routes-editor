import { describe, expect, it } from 'vitest';
import { syncTags, unevenTags } from '../src/model/sync';
import { Rel, world } from './helpers';

const line = (master: object, a: object, b: object) =>
  world(
    Rel(1, '', { type: 'route', route: 'bus', ref: '5', from: 'A', to: 'B', ...a }),
    Rel(2, '', { type: 'route', route: 'bus', ref: '5', from: 'B', to: 'A', ...b }),
    Rel(3, 'r1 r2 r99', { type: 'route_master', route_master: 'bus', ref: '5', name: 'Bus 5', ...master }),
  );
describe('tags of a line', () => {
  it('that agree are not mentioned, nor are those of one direction', () => {
    const d = line({ colour: 'red' }, { colour: 'red', name: 'x', interval: '10' }, { colour: 'red' });
    expect(unevenTags(d, d.relation(3)!)).toEqual([]);
  });
  it('that clash are found, with the most common value first and the route_master winning a tie', () => {
    const d = line({ operator: 'M', network: 'N' }, { operator: 'X', network: 'O' }, { operator: 'X' });
    expect(unevenTags(d, d.relation(3)!)).toMatchObject([
      {
        key: 'network',
        values: [
          { value: 'N', ids: [3] },
          { value: 'O', ids: [1] },
        ],
        missing: [2],
        clash: true,
      },
      {
        key: 'operator',
        values: [
          { value: 'X', ids: [1, 2] },
          { value: 'M', ids: [3] },
        ],
        missing: [],
        clash: true,
      },
    ]);
  });
  it('that only one side has can be synced but are not pointed out', () => {
    const d = line({ colour: 'red' }, { operator: 'X' }, { operator: 'X', 'network:wikidata': 'Q1' });
    expect(unevenTags(d, d.relation(3)!).map(t => [t.key, t.clash, t.notable])).toEqual([
      ['colour', false, false],
      ['network:wikidata', false, true],
      ['operator', false, false],
    ]);
  });
  it('are common when more than two thirds of the variants agree and the route_master does not say otherwise', () => {
    const d = world(
      Rel(1, '', { type: 'route', route: 'bus', operator: 'X', colour: 'red', network: 'N' }),
      Rel(2, '', { type: 'route', route: 'bus', operator: 'X', colour: 'red', network: 'N' }),
      Rel(4, '', { type: 'route', route: 'bus', operator: 'X', colour: 'blue' }),
      Rel(3, 'r1 r2 r4', { type: 'route_master', route_master: 'bus', operator: 'Y' }),
    );
    const t = Object.fromEntries(unevenTags(d, d.relation(3)!).map(x => [x.key, x.common]));
    // Two of three are enough.
    expect(t).toEqual({ operator: undefined, colour: 'red', network: 'N' });
    const half = line({}, { colour: 'red' }, {});
    expect(unevenTags(half, half.relation(3)!)[0].common).toBeUndefined();
  });
  it('are set on the route_master and its variants, the vehicle under the right key', () => {
    const d = line({ route_master: 'tram' }, { operator: 'X' }, {});
    expect(unevenTags(d, d.relation(3)!)[0]).toMatchObject({
      key: 'route',
      values: [{ value: 'bus' }, { value: 'tram' }],
    });
    d.change('sync', tx => syncTags(tx, 3, { route: 'bus', operator: 'X' }));
    expect(d.relation(3)!.tags).toEqual({
      type: 'route_master',
      route_master: 'bus',
      ref: '5',
      name: 'Bus 5',
      operator: 'X',
    });
    expect(d.relation(2)!.tags).toMatchObject({ route: 'bus', operator: 'X', from: 'B' });
    expect(d.relation(2)!.tags).not.toHaveProperty('route_master');
    expect(unevenTags(d, d.relation(3)!)).toEqual([]);
    expect([...d.edits.keys()].sort()).toEqual(['r2', 'r3']); // the first variant was right already
  });
});
