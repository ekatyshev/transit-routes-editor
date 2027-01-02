import { describe, expect, it } from 'vitest';
import { applyGap, countGaps } from '../src/model/paths';
import { splitWay } from '../src/model/split';
import { offerPath, offerStops, shapeOf, withStops } from '../src/model/suggest';
import { traceRoute } from '../src/model/trace';
import type { Dataset } from '../src/osm/dataset';
import type { Member, OsmElement, Tags } from '../src/osm/types';
import { m, N, Rel, W, ways, world } from './helpers';

const BUS: Tags = { highway: 'bus_stop' };
/** Main street 1..6 along y=0 by ways 1..5 to the east; a parallel street 12..15 at y=2 with links at 2, 4 and 5. Stops stand on the right, to the south. */
const town = (route: string, ...more: OsmElement[]) =>
  world(
    ...[1, 2, 3, 4, 5, 6].map(i => N(i, i * 2, 0)),
    ...[12, 13, 14, 15].map(i => N(i, (i - 10) * 2, 2)),
    W(1, [1, 2]),
    W(2, [2, 3]),
    W(3, [3, 4]),
    W(4, [4, 5]),
    W(5, [5, 6]),
    W(20, [2, 12]),
    W(21, [12, 13, 14]),
    W(22, [14, 4]),
    W(23, [14, 15]),
    W(24, [15, 5]),
    N(50, 3, -0.1, { ...BUS, name: 'A' }),
    N(51, 7, -0.1, { ...BUS, name: 'B' }),
    N(52, 11, -0.1, { ...BUS, name: 'C' }),
    N(60, 6.5, 1.9, { ...BUS, name: 'North' }),
    N(61, 6.5, 2.1, { ...BUS, name: 'North' }),
    N(62, 5, -0.1, { ...BUS, name: 'M' }),
    Rel(100, route),
    ...more,
  );
const ALL = 'n50@platform n51@platform n52@platform w1 w2 w3 w4 w5';
const change = (d: Dataset, f: (ms: Member[]) => Member[]) => d.change('x', tx => tx.members(100, f));
const base = (d: Dataset) => shapeOf(d, d.relation(100)!);
const stops = (d: Dataset) =>
  d
    .relation(100)!
    .members.filter(x => x.type === 'node')
    .map(x => x.ref);
const names = (l: { name: string }[]) => l.map(x => x.name);
const lay = (d: Dataset, was: ReturnType<typeof base>) => {
  const o = offerPath(d, d.relation(100)!, was, false)!;
  d.change('y', tx => applyGap(tx, 100, o.plan, o.plan.loose));
  return o;
};

describe('stops for changed ways', () => {
  const north = (d: Dataset) =>
    change(d, ms =>
      ms.flatMap(x =>
        x.ref === 2 && x.type === 'way' ? [m('w20'), m('w21'), m('w22')] : x.ref === 3 && x.type === 'way' ? [] : [x],
      ),
    );
  it('suggests those on the kerb side of the new ways, and to leave out those only the old ways passed', () => {
    const d = town(ALL),
      was = base(d);
    north(d);
    const o = offerStops(d, d.relation(100)!, was, false)!;
    expect(o.add.map(x => x.member.ref)).toEqual([60]);
    expect(names(o.drop)).toEqual(['B']);
    change(d, () => withStops(d, d.relation(100)!, o.add, o.drop));
    expect(stops(d)).toEqual([50, 60, 52]);
  });
  it('takes the other side where traffic drives on the left', () => {
    const d = town(ALL),
      was = base(d);
    north(d);
    expect(offerStops(d, d.relation(100)!, was, true)!.add.map(x => x.member.ref)).toEqual([61]);
  });
  it('suggests nothing for stops along ways that were there before', () => {
    const d = town(ALL),
      was = base(d);
    expect(offerStops(d, d.relation(100)!, was, false)).toBeNull();
    north(d);
    expect(names(offerStops(d, d.relation(100)!, was, false)!.add)).not.toContain('M');
  });
  it('does not take a split road for a new one', () => {
    const d = town('n50@platform w20 w21 w22'),
      was = base(d);
    d.change('s', tx => splitWay(tx, 21, [1]));
    expect(ways(d, 100).length).toBe(4);
    expect(offerStops(d, d.relation(100)!, was, false)).toBeNull();
  });
  it('waits until a gap is closed again', () => {
    const d = town(ALL),
      was = base(d);
    change(d, ms => ms.filter(x => x.ref !== 3 || x.type !== 'way'));
    expect(countGaps(traceRoute(d, d.relation(100)!))).toBe(1);
    expect(offerStops(d, d.relation(100)!, was, false)).toBeNull();
  });
  it('suggests all stops along a new route, in order', () => {
    const d = town(''),
      was = base(d);
    change(d, () => ['w1', 'w2', 'w3', 'w4', 'w5'].map(m));
    const o = offerStops(d, d.relation(100)!, was, false)!;
    expect(names(o.add)).toEqual(['A', 'M', 'B', 'C']);
    change(d, () => withStops(d, d.relation(100)!, o.add, []));
    expect(stops(d)).toEqual([50, 62, 51, 52]);
  });
  it('suggests both sides of a road the route goes along and back, each in its turn', () => {
    const d = town('n50@platform n52@platform w1 w2 w3 w4 w5'),
      was = base(d);
    // The way up and back leaves at the point where it started.
    change(d, ms => [
      ...ms.filter(x => x.type === 'node'),
      ...['w1', 'w20', 'w21', 'w21', 'w20', 'w2', 'w3', 'w4', 'w5'].map(m),
    ]);
    const o = offerStops(d, d.relation(100)!, was, false)!;
    expect(o.add.map(x => x.member.ref)).toEqual([60, 61]);
    change(d, () => withStops(d, d.relation(100)!, o.add, []));
    expect(stops(d)).toEqual([50, 60, 61, 52]);
  });
  it('leaves out stops of other transport and of a nearer road', () => {
    const d = town(
        '',
        N(70, 4.5, -0.1, { public_transport: 'platform', tram: 'yes' }),
        N(71, 8.5, -0.25, BUS),
        N(80, 8, -0.3),
        N(81, 9, -0.3),
        W(30, [80, 81]),
      ),
      was = base(d);
    change(d, () => ['w1', 'w2', 'w3', 'w4', 'w5'].map(m));
    expect(offerStops(d, d.relation(100)!, was, false)!.add.map(x => x.member.ref)).toEqual([50, 62, 51, 52]);
  });
  it('gives stop positions only to a route that uses them', () => {
    const at = N(3, 6, 0, { public_transport: 'stop_position', bus: 'yes', name: 'P' }),
      pl = N(72, 6, -0.1, { ...BUS, name: 'P' });
    const d = town('n50@platform w1', at, pl),
      was = base(d);
    change(d, ms => [...ms, m('w2'), m('w3')]);
    expect(offerStops(d, d.relation(100)!, was, false)!.add.map(x => x.member.ref)).toEqual([62, 72, 51]);
    const e = town('n1@stop n50@platform w1', at, pl),
      w2 = base(e);
    change(e, ms => [...ms, m('w2'), m('w3')]);
    const o = offerStops(e, e.relation(100)!, w2, false)!;
    expect(o.add.map(x => x.member.ref)).toEqual([62, 3, 72, 51]);
    change(e, () => withStops(e, e.relation(100)!, o.add, []));
    expect(stops(e)).toEqual([1, 50, 62, 3, 72, 51]);
  });
});

describe('ways for changed stops', () => {
  it('goes round by an added stop and leaves the other ways alone', () => {
    const d = town(ALL.replace('w5', 'w5@hail')),
      was = base(d);
    change(d, ms => [ms[0], m('n60@platform'), ...ms.slice(2)]);
    const o = lay(d, was);
    expect(o.off).toEqual(['North']);
    expect(ways(d, 100).slice(-1)).toEqual([5]);
    expect(d.relation(100)!.members.at(-1)!.role).toBe('hail');
    expect(ways(d, 100)).toContain(21);
    expect(ways(d, 100)).not.toContain(3);
    expect(countGaps(traceRoute(d, d.relation(100)!))).toBe(0);
    expect(offerPath(d, d.relation(100)!, was, false)).toBeNull();
  });
  it('goes on to a stop added after the end', () => {
    const d = town('n50@platform n51@platform w1 w2 w3'),
      was = base(d);
    change(d, ms => [ms[0], ms[1], m('n52@platform'), ...ms.slice(2)]);
    expect(lay(d, was).cuts.size).toBe(0);
    expect(ways(d, 100)).toEqual([1, 2, 3, 4, 5]);
  });
  it('starts from a stop added before the first one', () => {
    const d = town('n51@platform n52@platform w3 w4 w5'),
      was = base(d);
    change(d, ms => [m('n50@platform'), ...ms]);
    lay(d, was);
    expect(ways(d, 100)).toEqual([1, 2, 3, 4, 5]);
  });
  it('says nothing about a stop that is already on the way', () => {
    const d = town(ALL),
      was = base(d);
    change(d, ms => [ms[0], m('n62@platform'), ...ms.slice(1)]);
    expect(offerPath(d, d.relation(100)!, was, false)).toBeNull();
  });
  it('suggests to end where the last stop is now', () => {
    const d = town(ALL),
      was = base(d);
    change(d, ms => ms.filter(x => x.ref !== 52));
    const o = lay(d, was);
    expect(o.longer).toBeLessThan(-300);
    expect(ways(d, 100)).toEqual([1, 2, 3]);
  });
  it('suggests the direct way when the stop that caused a detour is gone', () => {
    const d = town('n50@platform n60@platform n52@platform w1 w20 w21 w22 w4 w5'),
      was = base(d);
    change(d, ms => ms.filter(x => x.ref !== 60));
    lay(d, was);
    expect(ways(d, 100)).toEqual([1, 2, 3, 4, 5]);
  });
  it('keeps a detour that no stop explains', () => {
    const d = town('n50@platform n51@platform n52@platform w1 w20 w21 w22 w4 w5'),
      was = base(d);
    change(d, ms => ms.filter(x => x.ref !== 51));
    expect(offerPath(d, d.relation(100)!, was, false)).toBeNull();
  });
  it('splits a road it turns off partway, for all routes on it', () => {
    const d = world(
        ...[1, 2, 3, 4].map(i => N(i, i * 2, 0)),
        N(12, 4, 2),
        N(13, 6, 2),
        W(1, [1, 2, 3, 4]),
        W(20, [2, 12]),
        W(21, [12, 13]),
        W(22, [13, 3]),
        N(50, 3, -0.1, BUS),
        N(52, 7, -0.1, BUS),
        N(60, 5, 1.9, BUS),
        Rel(100, 'n50@platform n52@platform w1'),
        Rel(101, 'w1'),
      ),
      was = base(d);
    change(d, ms => [ms[0], m('n60@platform'), ...ms.slice(1)]);
    const o = lay(d, was);
    expect([...o.cuts.keys()]).toEqual([1]);
    expect(countGaps(traceRoute(d, d.relation(100)!))).toBe(0);
    expect(ways(d, 100).length).toBe(5);
    expect(ways(d, 101).length).toBe(3);
    expect(countGaps(traceRoute(d, d.relation(101)!))).toBe(0);
  });
  it('is left to the button when there was no path', () => {
    const d = town('n50@platform'),
      was = base(d);
    change(d, ms => [...ms, m('n52@platform')]);
    expect(offerPath(d, d.relation(100)!, was, false)).toBeNull();
  });
});

describe('a roundabout on a suggested path', () => {
  /** A road 1-2, a roundabout 2-5-4-3 driven in this order, and roads to the east (4-6) and the south (5-7). */
  const ring = (members: string, first = 2) => {
    const o = [2, 5, 4, 3],
      k = o.indexOf(first),
      n = [...o.slice(k), ...o.slice(0, k), first];
    return world(
      N(1, 0, 0),
      N(2, 4, 0),
      N(3, 5, 1),
      N(4, 6, 0),
      N(5, 5, -1),
      N(6, 10, 0),
      N(7, 5, -6),
      W(1, [1, 2]),
      W(2, n, { highway: 'primary', junction: 'roundabout' }),
      W(3, [4, 6]),
      W(4, [5, 7]),
      N(50, 1, -0.1, { ...BUS, name: 'A' }),
      N(51, 9, -0.1, { ...BUS, name: 'B' }),
      N(52, 4.9, -5, { ...BUS, name: 'C' }),
      Rel(100, members),
      Rel(2, 'w1 w2 w3'),
    );
  };
  const driven = (d: Dataset, id: number) => traceRoute(d, d.relation(id)!).flatMap((l, i) => l.nodes.slice(i ? 1 : 0));
  it.each([2, 5, 4, 3])('is split so that the route gets only what it drives, drawn from point %i', first => {
    const d = ring('n50@platform w1', first),
      was = base(d);
    change(d, ms => [ms[0], m('n51@platform'), ms[1]]);
    expect([...lay(d, was).cuts.keys()]).toEqual([2]);
    expect(driven(d, 100)).toEqual([1, 2, 5, 4, 6]);
    expect(
      ways(d, 100)
        .slice(1, -1)
        .flatMap(w => d.way(w)!.nodes)
        .includes(3),
    ).toBe(false);
    expect(driven(d, 2)).toEqual([1, 2, 5, 4, 6]);
  });
  it.each([2, 5, 4, 3])('is cut only where it is left now when the exit changes, drawn from point %i', first => {
    const d = ring('n50@platform n51@platform w1 w2 w3', first);
    d.change('x', tx => tx.members(2, () => [m('w1')]));
    const was = base(d);
    change(d, ms => [ms[0], m('n52@platform'), ...ms.slice(2)]);
    const o = lay(d, was);
    expect(o.cuts.get(2)).toHaveLength(2);
    expect(driven(d, 100)).toEqual([1, 2, 5, 7]);
    expect(countGaps(traceRoute(d, d.relation(100)!))).toBe(0);
  });
  it.each([2, 5, 4, 3])('is left alone when the path over it stays as it is, drawn from point %i', first => {
    const d = ring('n50@platform w1 w2 w3', first),
      was = base(d);
    d.change('x', tx => {
      tx.put(N(8, 12, 0));
      tx.put(W(9, [6, 8]));
      tx.put(N(53, 11, -0.1, { ...BUS, name: 'D' }));
    });
    change(d, ms => [ms[0], m('n53@platform'), ...ms.slice(1)]);
    expect(lay(d, was).cuts.size).toBe(0);
    expect(ways(d, 100)).toEqual([1, 2, 3, 9]);
  });
});
