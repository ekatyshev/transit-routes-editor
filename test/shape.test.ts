import { expect, it } from 'vitest';
import { connect, type Px, rounded } from '../src/model/curve';
import { loopCuts, piecesOf, splitWay, undoSplits } from '../src/model/split';
import { joinLines, legWhole, shiftOf, traceRoute } from '../src/model/trace';
import type { LonLat } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

const V2 = { type: 'route', route: 'bus', 'public_transport:version': '2' },
  ROUND = { highway: 'primary', junction: 'roundabout' };
/** A roundabout of points 1 to 8 with a road from 1, 3, 5 and 7. */
const round = (rel: string) =>
  world(
    ...Array.from({ length: 8 }, (_, i) => N(i + 1, Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4))),
    ...[1, 3, 5, 7].flatMap(i => [
      N(i + 20, 3 * Math.cos(((i - 1) * Math.PI) / 4), 3 * Math.sin(((i - 1) * Math.PI) / 4)),
      W(i, [i, i + 20]),
    ]),
    W(100, [4, 5, 6, 7, 8, 1, 2, 3, 4], ROUND),
    Rel(1, rel, V2),
  );

it('shows a closed way entirely, from where the route comes on to it', () => {
  const d = round('w1 w100 w5'),
    l = traceRoute(d, d.relation(1)!)[1];
  expect(l.nodes).toEqual([1, 2, 3, 4, 5]);
  expect(legWhole(d, l)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1].map(n => d.coord(n)));
});
it('draws both passes over a roundabout on one circle, and repeats of other roads beside each other', () => {
  const d = round('w1 w100 w5 w5 w100 w1 w1 w100 w5'),
    legs = traceRoute(d, d.relation(1)!);
  expect(legs.map(l => l.lane)).toEqual([0, 0, 0, 0, 1, 0, 1, 2, 1]);
  expect(legs.map(l => shiftOf(d, l))).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 1]);
});
it('joins roads to one line, which ends where it turns back', () => {
  const c = (...p: LonLat[]) => ({ c: p, off: 1 }),
    same = () => true;
  expect(joinLines([c([0, 0], [1, 0]), c([1, 0], [1, 1])], same)).toEqual([c([0, 0], [1, 0], [1, 1])]);
  expect(joinLines([c([0, 0], [1, 0]), c([1, 0], [0, 0])], same)).toEqual([c([0, 0], [1, 0]), c([1, 0], [0, 0])]);
  expect(joinLines([c([0, 0], [1, 0]), c([2, 0], [3, 0])], same)).toHaveLength(2);
  expect(joinLines([c([0, 0], [1, 0]), c([1, 0], [1, 1])], () => false)).toHaveLength(2);
});
/** The widest turn between two pieces of a curve, in degrees, and how far its points are from a place. */
const sharpest = (c: Px[]) =>
  Math.max(
    ...c.slice(2).map((p, i) => {
      const h = (a: Px, b: Px) => Math.atan2(b.y - a.y, b.x - a.x),
        d = (Math.abs(h(c[i], c[i + 1]) - h(c[i + 1], p)) * 180) / Math.PI;
      return Math.min(d, 360 - d);
    }),
  );
const P = (...c: [number, number][]) => c.map(([x, y]) => ({ x, y })),
  near = (p: Px, x: number, y: number) => expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(0.01);
it('rounds the corners of the line, with the same curve on both sides of the road', () => {
  const c = P([0, 0], [100, 0], [100, 100]); // east and then south, a turn to the right
  for (const off of [4, -4]) {
    const out = rounded({ c, off }, 8);
    expect(sharpest(out)).toBeLessThan(15);
    expect(out[0]).toEqual(c[0]);
    expect(out.at(-1)).toEqual(c[2]);
  }
  // On the inside the road itself turns with the radius of the line and its distance.
  near(rounded({ c, off: 4 }, 8)[1], 88, 0);
  near(rounded({ c, off: -4 }, 8)[1], 96, 0);
  // Smaller where a piece is short, and none on the inside where it would cross itself.
  near(rounded({ c: P([0, 0], [100, 0], [100, 6]), off: 4 }, 8)[1], 94, 0);
  expect(rounded({ c: P([0, 0], [100, 0], [100, 3]), off: 4 }, 8)).toHaveLength(3);
});
it('connects the line where the route turns back, around the end of the road', () => {
  const c = connect({ c: P([0, 0], [100, 0]), off: 5 }, { c: P([100, 0], [0, 0]), off: 5 }, 8)!;
  near(c[0], 100, 5);
  near(c.at(-1)!, 100, -5);
  expect(Math.max(...c.map(p => p.x))).toBeCloseTo(105, 0);
  expect(sharpest(c)).toBeLessThan(20);
  const l = connect({ c: P([0, 0], [100, 0]), off: -5 }, { c: P([100, 0], [0, 0]), off: -5 }, 8)!;
  near(l[0], 100, -5);
  near(l.at(-1)!, 100, 5);
  expect(Math.max(...l.map(p => p.x))).toBeCloseTo(105, 0);
});
it('leads from one distance to the other, at a corner and straight on', () => {
  for (const to of [
    [100, 100],
    [100, -100],
    [200, 5],
  ] as [number, number][]) {
    const a = { c: P([0, 0], [100, 0]), off: 3 },
      b = { c: P([100, 0], to), off: 8 },
      c = connect(a, b, 8)!;
    const u = { x: 1, y: 0 },
      d = Math.hypot(to[0] - 100, to[1]),
      v = { x: (to[0] - 100) / d, y: to[1] / d };
    // It begins and ends on the two lines beside the road.
    near(c[0], a.c[1].x - u.y * 3, a.c[1].y + u.x * 3);
    near(c.at(-1)!, b.c[0].x - v.y * 8, b.c[0].y + v.x * 8);
    expect(sharpest(c)).toBeLessThan(35);
  }
});
it('keeps a loop that was split by hand in two until a route has made use of it', () => {
  const d = round('w1 w100'),
    origin = d.way(100)!; // the route ends on the loop, so both parts stay in it
  let parts: number[] = [];
  const edit = (fn: Parameters<typeof d.change>[1]) => {
    const before = d.edits;
    d.change('x', tx => {
      fn(tx);
      undoSplits(tx, before);
    });
  };
  edit(tx => {
    parts = splitWay(tx, 100, loopCuts(d, 100, [1, 5]));
  });
  expect(parts).toHaveLength(2);
  expect(ways(d, 1)).toHaveLength(3);
  edit(tx => {
    tx.tags('relation', 1, t => ({ ...t, ref: '7' }));
  });
  expect(piecesOf(d, origin)).toHaveLength(2);
  edit(tx => {
    tx.members(1, ms => ms.slice(0, 2));
  });
  expect(traceRoute(d, d.relation(1)!).at(-1)!.nodes).toEqual([1, 2, 3, 4, 5]);
});
