import { describe, expect, it } from 'vitest';
import { applyStep, type Stand } from '../src/model/lay';
import { countGaps } from '../src/model/paths';
import {
  cancelReroute,
  endReroute,
  findJoin,
  joinCuts,
  joinOld,
  newLegs,
  oldLegs,
  restOf,
  startReroute,
  stepOnto,
} from '../src/model/reroute';
import { traceRoute } from '../src/model/trace';
import type { Dataset } from '../src/osm/dataset';
import { summarise, toOsc } from '../src/osm/osc';
import type { OsmElement } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

/** The route runs 1..6 along y=0 by ways 1..5. A parallel street 11..14 lies above it, with links up at 2 and down at 4 and 5. */
const town = (route: string, ...more: OsmElement[]) =>
  world(
    ...[1, 2, 3, 4, 5, 6].map(i => N(i, i, 0)),
    ...[12, 13, 14, 15].map(i => N(i, i - 10, 1)),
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
    N(50, 1, 0.1, { highway: 'bus_stop' }),
    N(51, 3, 0.1, { highway: 'bus_stop' }),
    Rel(100, route),
    ...more,
  );
const start = (d: Dataset, index: number) => d.change('start', tx => startReroute(tx, 100, index));
const rest = (d: Dataset) => restOf(d, 100)!;
let stand: Stand | null = null;
const add = (d: Dataset, way: number, side: (n: number[]) => number = () => 0) => {
  const s = stepOnto(d, d.relation(100)!, stand, way, side)!;
  expect(s).not.toBeNull();
  d.change('add', tx => applyStep(tx, 100, s));
  stand = s.stand;
};
const meet = (d: Dataset) => findJoin(d, d.relation(100)!, rest(d), stand);
const join = (d: Dataset) => {
  const j = meet(d)!;
  d.change('join', tx => joinOld(tx, 100, j));
  return j;
};
const whole = (d: Dataset) => {
  const l = traceRoute(d, d.relation(100)!);
  return { gaps: countGaps(l), nodes: l.flatMap((x, i) => (i ? x.nodes.slice(1) : x.nodes)) };
};
const fresh = (route: string, index: number, ...more: OsmElement[]) => {
  stand = null;
  const d = town(route, ...more);
  start(d, index);
  return d;
};

describe('rerouting', () => {
  it('takes the rest of the route aside and keeps stops', () => {
    const d = fresh('n50 n51 w1 w2 w3 w4 w5', 2);
    expect(d.relation(100)!.members.map(m => m.ref)).toEqual([50, 51, 1]);
    expect(oldLegs(d, rest(d)).map(l => l.way)).toEqual([2, 3, 4, 5]);
    expect(newLegs(d, d.relation(100)!, rest(d))).toEqual([]);
    expect(meet(d)).toBeNull();
    d.undo();
    expect(ways(d, 100)).toEqual([1, 2, 3, 4, 5]);
    expect(restOf(d, 100)).toBeUndefined();
  });
  it('offers to join each time the old route is met, and removes only what lies between', () => {
    const d = fresh('n50 n51 w1 w2 w3 w4 w5', 2);
    add(d, 20);
    expect(meet(d)).toBeNull();
    add(d, 21);
    expect(meet(d)).toBeNull();
    add(d, 22);
    expect(meet(d)).toMatchObject({ node: 4, dropped: 2 });
    join(d);
    expect(d.relation(100)!.members.map(m => m.ref)).toEqual([50, 51, 1, 20, 21, 22, 4, 5]);
    expect(whole(d)).toEqual({ gaps: 0, nodes: [1, 2, 12, 13, 14, 4, 5, 6] });
    expect(restOf(d, 100)).toBeUndefined();
    d.undo();
    expect(meet(d)).toMatchObject({ node: 4 }); // the offer is back
  });
  it('goes on past a meeting point to a later one, also along old roads', () => {
    const d = fresh('w1 w2 w3 w4 w5', 0);
    add(d, 2);
    expect(meet(d)).toMatchObject({ node: 3, dropped: 1 });
    stand = null;
    const e = fresh('w1 w2 w3 w4 w5', 0);
    for (const w of [20, 21, 23, 24]) add(e, w);
    expect(meet(e)).toMatchObject({ node: 5, dropped: 3 });
    join(e);
    expect(ways(e, 100)).toEqual([1, 20, 21, 23, 24, 5]);
  });
  it('cuts both roads where they meet partway, and keeps every other relation whole', () => {
    // The old road 3 runs 3-4-5 in one piece, and the new road 22 goes on beyond the meeting point.
    const d = world(
      ...[1, 2, 3, 4, 5, 6].map(i => N(i, i, 0)),
      N(12, 2, 1),
      N(14, 4, 1),
      N(24, 4, -1),
      W(1, [1, 2]),
      W(2, [2, 3]),
      W(3, [3, 4, 5]),
      W(5, [5, 6]),
      W(20, [2, 12, 14]),
      W(22, [14, 4, 24]),
      Rel(100, 'w1 w2 w3@hail_and_ride w5'),
      Rel(200, 'w5 w3 w2'),
      Rel(300, 'w20 w22'),
    );
    stand = null;
    start(d, 0);
    add(d, 20);
    add(d, 22);
    const j = meet(d)!;
    expect(j).toMatchObject({ node: 4, dropped: 1 });
    expect([...joinCuts(d, j)]).toEqual([
      [22, [1]],
      [3, [1]],
    ]);
    join(d);
    expect(whole(d)).toEqual({ gaps: 0, nodes: [1, 2, 12, 14, 4, 5, 6] });
    expect(d.relation(100)!.members.map(m => m.role)).toEqual(['', '', '', 'hail_and_ride', '']);
    for (const [id, nodes] of [
      [200, [6, 5, 4, 3, 2]],
      [300, [2, 12, 14, 4, 24]],
    ] as const) {
      const l = traceRoute(d, d.relation(id)!);
      expect(countGaps(l)).toBe(0);
      expect(l.flatMap((x, i) => (i ? x.nodes.slice(1) : x.nodes))).toEqual(nodes);
    }
  });
  it('goes along a clicked road to the clicked side when it is met partway', () => {
    const d = fresh('w1 w2 w3', 0, N(40, 2, -1), W(30, [12, 2, 40]));
    add(d, 30, n => (n.includes(40) ? 0 : 1));
    expect(whole(d).nodes).toEqual([1, 2, 40]);
    expect(stepOnto(d, d.relation(100)!, stand, 22, () => 0)).toBeNull();
  });
  it('joins an old road driven the same way without cutting it', () => {
    const d = fresh('w1 w2 w3 w4 w5', 0);
    add(d, 2);
    add(d, 3);
    const j = meet(d)!;
    expect(j).toMatchObject({ node: 4, spans: [] });
    join(d);
    expect(ways(d, 100)).toEqual([1, 2, 3, 4, 5]);
  });
  it('passes over a roundabout on the old route', () => {
    const d = world(
      ...[1, 2, 3, 6].map(i => N(i, i, 0)),
      N(4, 4, 0.5),
      N(5, 4, -0.5),
      N(7, 4, 3),
      N(8, 2, 3),
      W(1, [1, 2]),
      W(2, [2, 3]),
      W(9, [3, 5, 6, 4, 3], { highway: 'primary', junction: 'roundabout' }),
      W(5, [6, 26]),
      N(26, 9, 0),
      W(20, [2, 8, 7, 4]),
      Rel(100, 'w1 w2 w9 w5'),
    );
    stand = null;
    start(d, 0);
    add(d, 20);
    expect(meet(d)).toBeNull(); // the old route does not pass the clicked side of the roundabout
    d.undo();
    const e = world(
      ...[1, 2, 3, 6].map(i => N(i, i, 0)),
      N(4, 4, 0.5),
      N(5, 4, -0.5),
      N(8, 2, -3),
      W(1, [1, 2]),
      W(2, [2, 3]),
      W(9, [3, 5, 6, 4, 3], { highway: 'primary', junction: 'roundabout' }),
      W(5, [6, 26]),
      N(26, 9, 0),
      W(20, [2, 8, 5]),
      Rel(100, 'w1 w2 w9 w5'),
    );
    stand = null;
    start(e, 0);
    add(e, 20);
    join(e);
    expect(ways(e, 100)).toEqual([1, 20, 9, 5]);
    expect(whole(e)).toEqual({ gaps: 0, nodes: [1, 2, 8, 5, 6, 26] });
  });
  it('repairs the old rest when a road in it is split on the way', () => {
    // The new part uses the first half of the old road 3, then leaves it.
    const d = world(
      ...[1, 2, 3, 4, 5, 6].map(i => N(i, i, 0)),
      N(14, 4, 1),
      N(15, 5, 1),
      W(1, [1, 2]),
      W(3, [2, 3, 4, 5]),
      W(5, [5, 6]),
      W(20, [3, 13]),
      N(13, 3, 1),
      W(21, [13, 14, 15, 5]),
      Rel(100, 'w1 w3 w5'),
    );
    start(d, 0);
    const w3 = d.way(3)!;
    expect(w3.nodes).toHaveLength(4);
    stand = { from: 2, before: 2, node: 3 }; // as after a step to the crossing at 3
    d.change('add', tx => tx.members(100, ms => [...ms, { type: 'way', ref: 3, role: '' }]));
    add(d, 20);
    expect(oldLegs(d, rest(d)).flatMap(l => l.nodes)).toEqual([2, 3, 3, 4, 5, 5, 6]);
    add(d, 21);
    expect(meet(d)).toMatchObject({ node: 5 });
    join(d);
    expect(whole(d)).toEqual({ gaps: 0, nodes: [1, 2, 3, 13, 14, 15, 5, 6] });
  });
  it('finds the join on a road clicked where it only crosses the end', () => {
    const d = world(
      ...[1, 2, 3, 4].map(i => N(i, i, 0)),
      N(10, 2, 1),
      N(11, 2, -1),
      N(12, 4, -1),
      W(1, [1, 2]),
      W(2, [2, 3]),
      W(3, [3, 4]),
      W(20, [10, 2, 11, 12, 3]),
      Rel(100, 'w1 w2 w3'),
    );
    stand = null;
    start(d, 0);
    d.change('add', tx => tx.members(100, ms => [...ms, { type: 'way', ref: 20, role: '' }]));
    expect(meet(d)).toMatchObject({ node: 3 });
  });
  it('ends where the old route ends', () => {
    const d = fresh('w1 w2 w3', 0);
    for (const w of [20, 21, 22]) add(d, w);
    expect(meet(d)).toMatchObject({ node: 4, next: null });
    join(d);
    expect(ways(d, 100)).toEqual([1, 20, 21, 22]);
  });
  it('can be ended without the old rest, or cancelled', () => {
    const d = fresh('w1 n50 w2 w3', 0);
    add(d, 20);
    d.change('end', tx => endReroute(tx, 100));
    expect(ways(d, 100)).toEqual([1, 20]);
    d.undo();
    d.change('cancel', tx => cancelReroute(tx, 100));
    expect(d.edits.size).toBe(0);
    const e = fresh('n50 w1 w2 w3', 1);
    e.change('stop', tx => tx.members(100, ms => [...ms, { type: 'node', ref: 51, role: 'platform' }]));
    e.change('cancel', tx => cancelReroute(tx, 100));
    expect(e.relation(100)!.members.map(m => m.ref)).toEqual([50, 1, 2, 3, 51]);
  });
  it('never sends the old shape to OSM', () => {
    const d = fresh('w1 w2 w3', 0);
    expect(summarise(d).created).toEqual([]);
    expect(toOsc(d)).not.toContain('x-reroute');
  });
});
