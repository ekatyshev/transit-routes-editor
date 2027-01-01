import { describe, expect, it } from 'vitest';
import { splitWay } from '../src/model/split';
import { LostAnswer, SandboxBackend, type Settings } from '../src/osm/backend';
import type { Dataset } from '../src/osm/dataset';
import { mustUnsplit, rebase, resolve } from '../src/osm/merge';
import { summarise, toOsc } from '../src/osm/osc';
import type { OsmElement } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

const v2 = (e: OsmElement) => ({ ...e, version: 2 }) as OsmElement;
/** A road of four points, cut at the third, on a route that goes on along the next road. */
function cut(members = 'w10 w11') {
  const d = world(
    ...[1, 2, 3, 4, 5].map(i => N(i, i * i, 0)),
    N(6, 2, 1),
    W(10, [1, 2, 3, 4]),
    W(11, [4, 5]),
    Rel(9, members),
  );
  const ids = d.change('Split road', tx => splitWay(tx, 10, [2]));
  return { d, ids };
}
const shape = (d: Dataset, ids: number[]) => ids.map(i => d.way(i)?.nodes);

describe('a split road that someone else has changed', () => {
  it('follows the new shape and tags', () => {
    const { d, ids } = cut();
    d.load([v2(W(10, [1, 6, 2, 3, 4], { highway: 'residential', maxspeed: '30' }))], 'api');
    expect(rebase(d)).toEqual([]);
    expect(shape(d, ids)).toEqual([
      [1, 6, 2, 3],
      [3, 4],
    ]);
    for (const i of ids) expect(d.way(i)!.tags).toEqual({ highway: 'residential', maxspeed: '30' });
    expect(d.way(10)!.version).toBe(2);
    expect(ways(d, 9)).toEqual([...ids, 11]);
    expect(rebase(d)).toEqual([]); // and stays so when saving is tried again
  });
  it('can only be made whole again when the point of the split is gone', () => {
    const { d, ids } = cut('w10 w11 w10');
    d.load([v2(W(10, [1, 2, 4]))], 'api');
    const c = rebase(d);
    expect(c).toHaveLength(1);
    expect(mustUnsplit(c[0])).toBe(true);
    resolve(d, c[0], 'theirs');
    expect(shape(d, ids).filter(Boolean)).toEqual([[1, 2, 4]]);
    expect(ways(d, 9)).toEqual([10, 11, 10]);
    expect(d.edits.size).toBe(0);
    expect(rebase(d)).toEqual([]);
  });
  it('keeps both passes of a route that turns back on it', () => {
    const { d, ids } = cut('w10 w10');
    expect(ways(d, 9)).toHaveLength(4);
    d.load([v2(W(10, [4, 3, 2, 1]))], 'api'); // reversed
    resolve(d, rebase(d)[0], 'theirs');
    expect(ways(d, 9)).toEqual([10, 10]);
    expect(d.way(ids.find(i => i < 0)!)).toBeUndefined();
  });
  it('does not bring a piece back with a relation that is decided later', () => {
    const { d } = cut();
    d.load([v2(W(10, [1, 2, 4])), v2(Rel(9, 'w10 w11 w12'))], 'api');
    const list = rebase(d),
      road = list.find(c => c.key === 'w10')!,
      route = list.find(c => c.key === 'r9')!;
    expect(list).toHaveLength(2);
    resolve(d, road, 'theirs', [route]);
    resolve(d, route, 'mine');
    expect(ways(d, 9)).toEqual([10, 11]);
    expect(toOsc(d)).not.toContain('ref="-');
  });
  it('is taken out of routes when the road was deleted', () => {
    const { d } = cut();
    d.load([{ type: 'way', id: 10, version: 2, visible: false } as any], 'api');
    resolve(d, rebase(d)[0], 'theirs');
    expect(ways(d, 9)).toEqual([11]);
    expect(d.way(10)).toBeUndefined();
  });
  it.each(['mine', 'theirs'] as const)('stays split when only a tag is decided: %s', side => {
    const { d, ids } = cut();
    d.change('t', tx => tx.tags('way', 10, t => ({ ...t, name: 'A' })));
    d.load([v2(W(10, [1, 6, 2, 3, 4], { highway: 'residential', name: 'B' }))], 'api');
    const c = rebase(d);
    expect(c[0].reasons).toEqual(['Tag name']);
    expect(mustUnsplit(c[0])).toBe(false);
    resolve(d, c[0], side);
    expect(shape(d, ids)).toEqual([
      [1, 6, 2, 3],
      [3, 4],
    ]);
    expect(d.way(10)!.tags!.name).toBe(side === 'mine' ? 'A' : 'B');
    expect(rebase(d)).toEqual([]);
  });
});

it('a stop deleted by both sides is not deleted again', () => {
  const d = world(N(1, 0, 0), N(2, 1, 0));
  d.change('Delete stop', tx => {
    tx.remove('node', 1);
    tx.remove('node', 2);
  });
  d.load([{ type: 'node', id: 1, version: 2, visible: false } as any], 'api'); // OSM leaves out the place of a deleted point
  expect(rebase(d)).toEqual([]);
  expect(summarise(d).deleted.map(e => e.id)).toEqual([2]);
  expect(() => toOsc(d)).not.toThrow();
});

describe('an upload', () => {
  const settings: Settings = { server: 'sandbox', overpass: [], clientId: { live: '', sandbox: 'x' } };
  const upload = (answer: () => Response, osc = () => '') =>
    new SandboxBackend(settings).upload(osc, {}, async p => (p.endsWith('/upload') ? answer() : new Response('7')));
  it('is uncertain when the server gives up or the connection drops', async () => {
    await expect(upload(() => new Response('', { status: 504 }))).rejects.toMatchObject({ changeset: 7 });
    await expect(
      upload(() => {
        throw new TypeError('Failed to fetch');
      }),
    ).rejects.toBeInstanceOf(LostAnswer);
  });
  it('is certain to have failed when OSM refuses it or it was never sent', async () => {
    await expect(upload(() => new Response('Version mismatch', { status: 409 }))).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      upload(
        () => new Response(''),
        () => {
          throw new Error('bad data');
        },
      ),
    ).rejects.toThrow('bad data');
  });
});
