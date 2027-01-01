import { describe, expect, it } from 'vitest';
import { applyDirections, applyV2, planV2 } from '../src/model/create';
import { cutsOfBoth, type Directions, planDirections, withStop } from '../src/model/directions';
import { servedStops } from '../src/model/members';
import { modeOf } from '../src/model/modes';
import { applyGap, planGap, realisePath, ringCuts, setPath } from '../src/model/paths';
import { Router } from '../src/model/router';
import { splitWay } from '../src/model/split';
import { traceRoute } from '../src/model/trace';
import type { Member, Tags } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

const bus = modeOf({ route: 'bus' }),
  P = (name: string): Tags => ({ highway: 'bus_stop', name });
const V2 = {
  type: 'route',
  route: 'bus',
  ref: '1',
  'public_transport:version': '2',
  roundtrip: 'yes',
  name: 'Bus 1: Park => Zoo => Park',
};
/** A street of three roads, with a stop on each side at both inner points and one stop at the far end. */
const street = (members: string, tags: Tags = V2) =>
  world(
    ...[0, 1, 2, 3].map(i => N(i + 1, i * 5, 0)),
    W(1, [1, 2]),
    W(2, [2, 3]),
    W(3, [3, 4]),
    N(10, 0.1, -0.1, P('Park')),
    N(11, 5, -0.1, P('Bridge')),
    N(12, 10, -0.1, P('Market')),
    N(13, 14.9, -0.1, P('Zoo')),
    N(14, 10, 0.1, P('Market')),
    N(15, 5, 0.1, P('Bridge')),
    N(16, 0.1, 0.1, P('Park')),
    N(17, 14.9, 0.1, P('Zoo')),
    Rel(1, members, tags),
  );
const ok = (p: Directions | { error: string }) => {
  if ('error' in p) throw new Error(p.error);
  return p;
};
const refs = (ms: Member[] | null) => ms?.map(x => x.ref);

describe('splitting a route into two directions', () => {
  it('parts a PTv2 route that runs there and back at the farthest stop', () => {
    const d = street('n10 n11 n12 n13 n14 n15 n16 w1 w2 w3 w3 w2 w1'),
      p = ok(planDirections(d, d.relation(1)!, false));
    expect([
      p.turn,
      p.turns.length,
      refs(p.there.stops),
      refs(p.there.ways),
      refs(p.back.stops),
      refs(p.back.ways),
    ]).toEqual([3, 5, [10, 11, 12, 13], [1, 2, 3], [13, 14, 15, 16], [3, 2, 1]]);
    const [a, b] = d.change('x', tx =>
      applyDirections(tx, 1, { stops: p.there.stops, ways: p.there.ways! }, () => ({
        stops: p.back.stops,
        ways: p.back.ways!,
      })),
    );
    expect(a).toBe(1);
    expect(b).toBeLessThan(0);
    expect(d.relation(1)!.tags).toMatchObject({ from: 'Park', to: 'Zoo', name: 'Bus 1: Park => Zoo' });
    expect(d.relation(b!)!.tags).toMatchObject({ from: 'Zoo', to: 'Park', name: 'Bus 1: Zoo => Park' });
    for (const i of [1, b!]) expect(traceRoute(d, d.relation(i)!).some(l => l.gapBefore)).toBe(false);
    expect(d.parents('relation', 1)[0].members.map(x => x.ref)).toEqual([1, b]);
    d.undo();
    expect(ways(d, 1)).toEqual([1, 2, 3, 3, 2, 1]);
  });
  it('starts the way back at the stop across the street', () => {
    const d = street('n10 n11 n13 n17 n15 n16 w1 w2 w3 w3 w2 w1'),
      p = ok(planDirections(d, d.relation(1)!, false));
    expect([refs(p.there.stops), refs(p.back.stops)]).toEqual([
      [10, 11, 13],
      [17, 15, 16],
    ]);
  });
  it('turns back at another stop when told so', () => {
    const d = street('n10 n11 n12 n13 n14 n15 n16 w1 w2 w3 w3 w2 w1'),
      p = ok(planDirections(d, d.relation(1)!, false, 2));
    expect([refs(p.there.stops), refs(p.there.ways), refs(p.back.ways)]).toEqual([
      [10, 11, 12],
      [1, 2],
      [3, 3, 2, 1],
    ]);
  });
  it('uses the road network when the members are not in order', () => {
    const d = street('n10@forward:stop n16@backward:stop n11@forward:stop n15@backward:stop n13@stop w1 w2 w3', {
        type: 'route',
        route: 'bus',
        ref: '1',
      }),
      p = ok(planDirections(d, d.relation(1)!, false));
    expect([p.turn, p.there.ways, refs(p.there.stops), refs(p.back.stops)]).toEqual([
      null,
      null,
      [10, 11, 13],
      [13, 15, 16],
    ]);
  });
  it('puts a moved stop where the other direction passes it', () => {
    const d = street('n10 n11 n13 n14 n15 n16 w1 w2 w3 w3 w2 w1'),
      p = ok(planDirections(d, d.relation(1)!, false));
    const s = servedStops(d, d.relation(1)!).find(x => x.entries[0].member.ref === 14)!;
    expect(refs(withStop(d, p.there.stops, s, p.there.line))).toEqual([10, 11, 14, 13]);
  });
  it('says so when the roads can be driven one way only', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 5, 0),
      N(3, 10, 0),
      W(1, [1, 2], { highway: 'primary', oneway: 'yes' }),
      W(2, [2, 3], { highway: 'primary', oneway: 'yes' }),
      Rel(1, 'w1 w2'),
    );
    expect(planDirections(d, d.relation(1)!, false)).toHaveProperty('error');
  });
  it('splits a road that the way back joins partway', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 5, 0),
      N(3, 10, 0),
      N(4, 10, 5),
      W(1, [1, 2, 3]),
      W(2, [3, 4], { highway: 'primary', oneway: 'yes' }),
      W(3, [4, 2], { highway: 'primary', oneway: 'yes' }),
      N(10, 0.1, -0.1, P('Park')),
      N(13, 10.1, 4.9, P('Zoo')),
      N(16, 0.1, 0.1, P('Park')),
      Rel(1, 'n10 n13 n16 w1 w2@forward w3@backward'),
    );
    const r = d.relation(1)!,
      p = planV2(d, r, false);
    if ('error' in p) throw new Error(p.error);
    const cuts = cutsOfBoth(d, p);
    expect([...cuts]).toEqual([[1, [1]]]);
    const [, b] = d.change('x', tx => {
      for (const [w, at] of cuts) splitWay(tx, w, at);
      const q = planV2(tx.ds, tx.ds.relation(1)!, false);
      if ('error' in q) throw new Error(q.error);
      return applyV2(tx, 1, q, x => realisePath(tx, x, false));
    });
    const run = (i: number) => traceRoute(d, d.relation(i)!).flatMap((l, k) => l.nodes.slice(k ? 1 : 0));
    expect([run(1), run(b!)]).toEqual([
      [1, 2, 3, 4],
      [4, 2, 1],
    ]);
  });
});

describe('a roundabout on a path that is looked up', () => {
  const ring = (members: string) =>
    world(
      N(1, 0, 0),
      N(2, 2, 0),
      N(3, 3, 1),
      N(4, 4, 0),
      N(5, 3, -1),
      N(6, 6, 0),
      W(1, [1, 2]),
      W(2, [2, 5, 4, 3, 2], { highway: 'primary', junction: 'roundabout' }),
      W(3, [4, 6]),
      Rel(1, members),
      Rel(2, 'w1 w2 w3'),
    );
  const driven = (d: ReturnType<typeof ring>, id: number) =>
    traceRoute(d, d.relation(id)!).flatMap((l, i) => l.nodes.slice(i ? 1 : 0));
  it('gives the route only the driven part when the path is built from stops', () => {
    const d = ring(''),
      r = new Router(d, bus).through([{ at: [0.0005, 0] }, { at: [0.0055, 0] }]);
    if (!('path' in r)) throw new Error('no path');
    const rings = ringCuts(d, r.path, { start: true, end: true }, 1);
    expect([...rings]).toEqual([[2, [0, 2]]]);
    d.change('x', tx => setPath(tx, 1, r.path, rings));
    expect(ways(d, 1)).toHaveLength(3);
    expect(driven(d, 1)).toEqual([1, 2, 5, 4, 6]);
    expect(driven(d, 2)).toEqual([1, 2, 5, 4, 6]);
    expect(d.way(ways(d, 1)[1])!.nodes).toEqual([2, 5, 4]);
  });
  it('does the same when a gap is filled', () => {
    const d = ring('w1 w3'),
      p = planGap(d, d.relation(1)!, 1, x => new Router(d, bus, x))!;
    expect([...p.rings!.keys()]).toEqual([2]);
    d.change('x', tx => applyGap(tx, 1, p));
    expect(driven(d, 1)).toEqual([1, 2, 5, 4, 6]);
    expect(d.way(ways(d, 1)[1])!.nodes).toEqual([2, 5, 4]);
  });
  it('leaves one whole where the route begins on it', () => {
    const d = ring(''),
      r = new Router(d, bus).through([{ at: [0.0024, -0.0006] }, { at: [0.0055, 0] }]);
    if (!('path' in r)) throw new Error('no path');
    expect(ringCuts(d, r.path, { start: true, end: true }, 1).size).toBe(0);
  });
});
