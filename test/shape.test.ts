import { expect, it } from 'vitest';
import { loopCuts, piecesOf, splitWay, undoSplits } from '../src/model/split';
import { cornerOf, joinLines, legWhole, shiftOf, traceRoute } from '../src/model/trace';
import type { LonLat } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

const V2 = { type: 'route', route: 'bus', 'public_transport:version': '2' }, ROUND = { highway: 'primary', junction: 'roundabout' };
/** A roundabout of points 1 to 8 with a road from 1, 3, 5 and 7. */
const round = (rel: string) => world(...Array.from({ length: 8 }, (_, i) => N(i + 1, Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4))), ...[1, 3, 5, 7].flatMap(i => [N(i + 20, 3 * Math.cos((i - 1) * Math.PI / 4), 3 * Math.sin((i - 1) * Math.PI / 4)), W(i, [i, i + 20])]), W(100, [4, 5, 6, 7, 8, 1, 2, 3, 4], ROUND), Rel(1, rel, V2));

it('shows a closed way entirely, from where the route comes on to it', () => {
  const d = round('w1 w100 w5'), l = traceRoute(d, d.relation(1)!)[1];
  expect(l.nodes).toEqual([1, 2, 3, 4, 5]);
  expect(legWhole(d, l)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1].map(n => d.coord(n)));
});
it('draws both passes over a roundabout on one circle, and repeats of other roads beside each other', () => {
  const d = round('w1 w100 w5 w5 w100 w1 w1 w100 w5'), legs = traceRoute(d, d.relation(1)!);
  expect(legs.map(l => l.lane)).toEqual([0, 0, 0, 0, 1, 0, 1, 2, 1]);
  expect(legs.map(l => shiftOf(d, l))).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 1]);
});
it('joins roads to one line, which ends where it turns back', () => {
  const c = (...p: LonLat[]) => ({ c: p, off: 1 }), same = () => true;
  expect(joinLines([c([0, 0], [1, 0]), c([1, 0], [1, 1])], same)).toEqual([c([0, 0], [1, 0], [1, 1])]);
  expect(joinLines([c([0, 0], [1, 0]), c([1, 0], [0, 0])], same)).toEqual([c([0, 0], [1, 0]), c([1, 0], [0, 0])]);
  expect(joinLines([c([0, 0], [1, 0]), c([2, 0], [3, 0])], same)).toHaveLength(2);
  expect(joinLines([c([0, 0], [1, 0]), c([1, 0], [1, 1])], () => false)).toHaveLength(2);
});
it('finds where two lines beside the road meet at a corner', () => {
  // East and then south, which is a turn to the right: 3 and 8 pixels to the right of it.
  expect(cornerOf({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, 3, 8)!.map(Math.round)).toEqual([-8, 3]);
  expect(cornerOf({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: -100 }, 3, 8)!.map(Math.round)).toEqual([8, -3]);
  expect(cornerOf({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 5 }, 3, 8)).toBeNull();
});
it('keeps a loop that was split by hand in two until a route has made use of it', () => {
  const d = round('w1 w100'), origin = d.way(100)!; // the route ends on the loop, so both parts stay in it
  let parts: number[] = [];
  const edit = (fn: Parameters<typeof d.change>[1]) => { const before = d.edits; d.change('x', tx => { fn(tx); undoSplits(tx, before); }); };
  edit(tx => { parts = splitWay(tx, 100, loopCuts(d, 100, [1, 5])); });
  expect(parts).toHaveLength(2); expect(ways(d, 1)).toHaveLength(3);
  edit(tx => { tx.tags('relation', 1, t => ({ ...t, ref: '7' })); });
  expect(piecesOf(d, origin)).toHaveLength(2);
  edit(tx => { tx.members(1, ms => ms.slice(0, 2)); });
  expect(traceRoute(d, d.relation(1)!).at(-1)!.nodes).toEqual([1, 2, 3, 4, 5]);
});
