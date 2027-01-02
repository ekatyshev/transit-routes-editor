import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { planDirections } from '../src/model/directions';
import { servedStops } from '../src/model/members';
import { countGaps, fromFirstStop, stopInsertIndex, stopPositions } from '../src/model/paths';
import { applySort, sortByStops } from '../src/model/sort';
import { traceLine, traceRoute } from '../src/model/trace';
import { validateRoute } from '../src/model/validate';
import type { Dataset } from '../src/osm/dataset';
import type { Member, OsmElement } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

/** Two routes of Tbilisi and Rustavi as they are in OpenStreetMap. © OpenStreetMap contributors, ODbL. */
const real = JSON.parse(
  gunzipSync(readFileSync(new URL('./data/routes.json.gz', import.meta.url))).toString(),
) as Record<string, OsmElement[]>;
const load = (id: number) => {
  const d = world(...real[id]);
  return { d, r: () => d.relation(id)! };
};
const issue = (d: Dataset, id: number, code: string) => validateRoute(d, d.relation(id)!).find(i => i.code === code);
const fix = (d: Dataset, id: number, code: string) => d.change('x', tx => issue(tx.ds, id, code)!.fix!.run(tx));
const codes = (d: Dataset, id: number) => validateRoute(d, d.relation(id)!).map(i => i.code);

it('takes the stops of a circular route as right wherever its ways start', () => {
  const { d, r } = load(20314302);
  expect(codes(d, r().id)).toEqual(['start']);
  const pos = stopPositions(traceLine(d, traceRoute(d, r())), servedStops(d, r()));
  expect(pos.every((p, i) => p.inOrder && (!i || p.along! >= pos[i - 1].along! - 30))).toBe(true);
  // Listed from the first stop on, the loop stays whole and nothing is left to say.
  const before = ways(d, r().id).length;
  fix(d, r().id, 'start');
  expect(codes(d, r().id)).toEqual([]);
  expect(ways(d, r().id)).toHaveLength(before);
  expect(fromFirstStop(d, r())).toBeNull();
});

it('still reports a stop that is out of order on a loop, and puts it where it belongs', () => {
  const { d, r } = load(20314302),
    right = r().members.map(m => m.ref);
  d.change('x', tx => tx.members(r().id, ([a, b, c, e, ...ms]) => [a, b, e, c, ...ms]));
  expect(issue(d, r().id, 'jumbled')?.title).toBe('1 stop out of order');
  fix(d, r().id, 'jumbled');
  expect(r().members.map(m => m.ref)).toEqual(right);
});

/** A square of 1 km, driven round from its north side. The stops begin in the south. */
const square = (members: string) =>
  world(
    ...[N(1, 0, 10), N(2, 10, 10), N(3, 10, 0), N(4, 0, 0)],
    ...[W(10, [1, 2]), W(11, [2, 3]), W(12, [3, 4]), W(13, [4, 1])],
    N(20, 5, 0, { public_transport: 'stop_position', name: 'South' }),
    N(21, 0, 5, { public_transport: 'stop_position', name: 'West' }),
    N(22, 5, 10, { public_transport: 'stop_position', name: 'North' }),
    N(23, 10, 5, { public_transport: 'stop_position', name: 'East' }),
    Rel(1, members, {
      type: 'route',
      route: 'bus',
      ref: '1',
      name: 'Bus 1',
      from: 'South',
      to: 'South',
      'public_transport:version': '2',
    }),
  );
const LOOP = 'w10 w11 w12 w13';

it('counts on past the end of a loop when a stop is put in', () => {
  const d = square(`n20@stop n21@stop n23@stop n20@stop ${LOOP}`);
  expect(issue(d, 1, 'jumbled')).toBeUndefined();
  expect(stopInsertIndex(d, d.relation(1)!, [0.005, 0.01])).toBe(2);
  const e = square(`n20@stop n22@stop n23@stop n20@stop ${LOOP}`);
  expect(stopInsertIndex(e, e.relation(1)!, [0, 0.005])).toBe(1);
});

it('does not say that the first and last stop of a circular route is listed twice', () => {
  const d = square(`n20@stop n21@stop n22@stop n23@stop n20@stop ${LOOP}`);
  expect(codes(d, 1)).toEqual(['start']);
  fix(d, 1, 'start');
  expect(ways(d, 1)).toEqual([12, 13, 10, 11]);
  expect(codes(d, 1)).toEqual([]);
});

/** A road along which a bus goes from west to east, with a stop at each of 2, 4, 6 and 8. */
const street = (members: string) =>
  world(
    ...[N(1, 0, 0), N(2, 5, 0), N(3, 10, 0)],
    ...[W(10, [1, 2]), W(11, [2, 3])],
    ...[2, 4, 6, 8].map(x => N(20 + x, x, 0.1, { public_transport: 'platform', name: `Stop ${x}` })),
    Rel(1, members, { type: 'route', route: 'bus', ref: '1', 'public_transport:version': '2' }),
  );
it('finds the entry of a stop that is in the list once too often', () => {
  const d = street('n22@platform n28@platform n24@platform n26@platform n28@platform w10 w11'),
    i = issue(d, 1, 'twice')!;
  expect([i.title, i.detail, i.members, i.fix?.label]).toEqual([
    'Stop listed twice',
    'Stop 8 is in the list at 2 and 5, but the route passes it once',
    [1, 4],
    'Remove the extra one',
  ]);
  expect(codes(d, 1)).not.toContain('jumbled'); // without the extra one the order is right
  fix(d, 1, 'twice');
  expect(d.relation(1)!.members.map(m => m.ref)).toEqual([22, 24, 26, 28, 10, 11]);
});
it('offers nothing where either entry could be the extra one', () => {
  const d = street('n28@platform n24@platform n28@platform n26@platform w10 w11');
  const i = issue(d, 1, 'twice')!;
  expect(i.title).toBe('Stop listed twice');
  expect(i.fix).toBeUndefined();
});
it('takes one out of two in a row, also where the path is not known', () => {
  const d = street('n22@platform n24@platform n24@platform n28@platform');
  expect(issue(d, 1, 'twice')!.detail).toBe('Stop 4 is in the list at 2 and 3');
  fix(d, 1, 'twice');
  expect(d.relation(1)!.members.map(m => m.ref)).toEqual([22, 24, 28]);
  const e = street('n22@platform n24@platform n28@platform n24@platform');
  expect(codes(e, 1)).not.toContain('twice');
  const both = street('n22@platform n22@platform n24@platform n24@platform w10 w11');
  expect(issue(both, 1, 'twice')).toMatchObject({
    title: '2 stops listed twice',
    fix: { label: 'Remove the extra ones' },
  });
});
it('lets a stop be that the route really passes twice', () => {
  const d = street('n22@platform n24@platform n28@platform n24@platform n22@platform w10 w11 w11 w10');
  expect(codes(d, 1)).not.toContain('twice');
});

it('puts the ways of a long route in the order of its stops', () => {
  const { d, r } = load(19235323);
  expect(countGaps(traceRoute(d, r()))).toBe(3);
  const plan = sortByStops(d, r())!,
    had = new Set(ways(d, r().id));
  expect([plan.gaps, plan.unused.length, plan.ways.length]).toEqual([0, 0, 470]);
  d.change('x', tx => applySort(tx, r().id, plan, new Set()));
  expect(new Set(ways(d, r().id))).toEqual(had);
  expect(codes(d, r().id)).toEqual(['fromto']);
  expect(sortByStops(d, r())).toBeNull(); // nothing left to sort
});

const grid = (members: string) =>
  world(
    ...[N(1, 0, 0), N(2, 5, 0), N(3, 10, 0), N(4, 15, 0), N(5, 5, 9), N(6, 5, 14)],
    ...[W(10, [1, 2]), W(11, [2, 3]), W(12, [3, 4]), W(13, [5, 6])],
    ...[1, 7, 14].map(x => N(20 + x, x, 0.1, { public_transport: 'platform', name: `Stop ${x}` })),
    Rel(1, members),
  );
it('names the ways that are not between the stops instead of dropping them', () => {
  const d = grid('n21@platform n27@platform n34@platform w12 w13 w10 w11'),
    plan = sortByStops(d, d.relation(1)!)!;
  expect(plan.ways.map(m => m.ref)).toEqual([10, 11, 12]);
  expect(plan.unused.map(m => m.ref)).toEqual([13]);
  d.change('x', tx => applySort(tx, 1, plan, new Set([13])));
  expect(ways(d, 1)).toEqual([10, 11, 12, 13]);
  expect(
    d
      .relation(1)!
      .members.map((m: Member) => m.ref)
      .slice(0, 3),
  ).toEqual([21, 27, 34]);
});
it('leaves a gap where the ways do not connect two stops', () => {
  const d = grid('n21@platform n27@platform n34@platform w12 w10'),
    plan = sortByStops(d, d.relation(1)!);
  expect(plan).toBeNull(); // the gap is there either way, so there is nothing to offer
});
it('splits a loop that is listed from elsewhere at its stops', () => {
  const d = square(`n20@stop n21@stop n22@stop n23@stop n20@stop ${LOOP}`);
  expect('there' in planDirections(d, d.relation(1)!, false)).toBe(true);
});
