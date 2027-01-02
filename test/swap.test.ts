import { describe, expect, it } from 'vitest';
import { applySwap, findAll, findIn, swapBetween, trackOf } from '../src/model/swap';
import type { Tags } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

/** A street 1-2-3-4-5, the detour 2-7-8-4 round its middle, and a spur at 3. */
const town = (detour: Tags = { highway: 'residential' }) =>
  world(
    N(1, 0, 0),
    N(2, 1, 0),
    N(3, 2, 0),
    N(4, 3, 0),
    N(5, 4, 0),
    N(6, 2, -2),
    N(7, 1, 1),
    N(8, 3, 1),
    W(1, [1, 2]),
    W(2, [2, 3]),
    W(3, [4, 3]),
    W(4, [4, 5]),
    W(5, [3, 6]),
    W(6, [2, 7, 8], detour),
    W(7, [8, 4], detour),
    Rel(1, 'w1 w2 w3 w4'),
    Rel(2, 'n1@platform w1 w2 w3 w4'),
    Rel(3, 'w4 w3 w2 w1'),
    Rel(4, 'w1 w2 w5'),
    Rel(5, 'w1 w4'),
  );
const reroute = (d: ReturnType<typeof town>) => {
  const was = trackOf(d, d.relation(1)!).nodes;
  d.change('x', tx => tx.members(1, () => ['w1', 'w6', 'w7', 'w4'].map(w => ({ type: 'way', ref: +w[1], role: '' }))));
  return swapBetween(d, was, trackOf(d, d.relation(1)!))!;
};

describe('a new path for other routes', () => {
  it('is what lies between leaving the old path and meeting it again', () => {
    const d = town(),
      s = reroute(d);
    expect(s.old).toEqual([2, 3, 4]);
    expect(s.legs).toEqual([
      { way: 6, dir: 1 },
      { way: 7, dir: 1 },
    ]);
    const t = trackOf(d, d.relation(1)!);
    expect(swapBetween(d, t.nodes, t)).toBeNull();
  });
  it('replaces the old one in both directions and keeps the stops', () => {
    const d = town(),
      s = reroute(d);
    const all = findAll(d, s, 1, false, true).sort((a, b) => a.route - b.route);
    expect(all.map(f => [f.route, f.ok, f.back])).toEqual([
      [2, true, false],
      [3, true, true],
      [4, false, false],
    ]);
    d.change('x', tx => {
      applySwap(tx, 2, s, false);
      applySwap(tx, 3, s, true);
    });
    expect(ways(d, 2)).toEqual([1, 6, 7, 4]);
    expect(d.relation(2)!.members[0]).toMatchObject({ type: 'node', ref: 1 });
    expect(ways(d, 3)).toEqual([4, 7, 6, 1]);
    d.undo();
    expect(ways(d, 2)).toEqual([1, 2, 3, 4]);
  });
  it('is not offered against a one-way road', () => {
    const d = town({ highway: 'residential', oneway: 'yes' }),
      s = reroute(d);
    expect(findIn(d, d.relation(2)!, s)[0].ok).toBe(true);
    expect(findIn(d, d.relation(3)!, s)[0]).toMatchObject({ ok: false, back: true });
  });
  it('closes the same gap in several routes, but leaves a route alone that has no gap', () => {
    const d = town();
    d.load([Rel(6, 'w1 w4'), Rel(7, 'w1 w2 w3 w4')], 'api');
    const was = trackOf(d, d.relation(5)!).nodes;
    expect(was).toEqual([1, 2, 0, 4, 5]);
    d.change('x', tx => tx.members(5, ms => [ms[0], { ...ms[0], ref: 2 }, { ...ms[0], ref: 3 }, ms[1]]));
    const s = swapBetween(d, was, trackOf(d, d.relation(5)!))!;
    expect(s.old).toEqual([2, 0, 4]);
    expect(findAll(d, s, 5, false).map(f => f.route)).toEqual([6]);
    d.change('x', tx => applySwap(tx, 6, s, false));
    expect(ways(d, 6)).toEqual([1, 2, 3, 4]);
  });
  it('makes one step to undo of several', () => {
    const d = town();
    reroute(d);
    d.change('y', tx => tx.tags('relation', 2, t => ({ ...t, ref: '9' })));
    d.squash(0);
    expect(d.past.length).toBe(1);
    d.undo();
    expect(d.edits.size).toBe(0);
  });
});
