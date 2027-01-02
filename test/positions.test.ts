import { describe, expect, it } from 'vitest';
import { applyV2, planV2 } from '../src/model/create';
import { groupAt, platformsOf, servedStops } from '../src/model/members';
import { moveMembers, realisePath, stopInsertIndex } from '../src/model/paths';
import {
  besidePartner,
  hasPosition,
  joinPosition,
  makePosition,
  platformOf,
  positionFor,
  spotFor,
} from '../src/model/position';
import { offerStops, shapeOf, withStops } from '../src/model/suggest';
import { m, N, Rel, W, world } from './helpers';

const P = (id: number, x: number, y: number, name?: string) =>
    N(id, x, y, { public_transport: 'platform', highway: 'bus_stop', bus: 'yes', ...(name && { name }) }),
  S = (id: number, x: number, y: number, name?: string) =>
    N(id, x, y, { public_transport: 'stop_position', bus: 'yes', ...(name && { name }) });
/** A straight road with stop positions 11 to 13, platforms south of it (21 to 23) and north of it (31 to 33). */
const town = (members: string, tags?: Record<string, string>) =>
  world(
    N(1, 0, 0),
    S(11, 1, 0, 'A'),
    S(12, 5, 0, 'B'),
    S(13, 9, 0, 'C'),
    N(2, 10, 0),
    P(21, 1, -0.1, 'A'),
    P(22, 5, -0.1, 'B'),
    P(23, 9, -0.1, 'C'),
    P(31, 1, 0.1, 'A'),
    P(32, 5, 0.1, 'B'),
    P(33, 9, 0.1, 'C'),
    W(1, [1, 11, 12, 13, 2]),
    Rel(1, members, { type: 'route', route: 'bus', ref: '1', ...tags }),
  );
const list = (d: ReturnType<typeof town>, id = 1) =>
  d
    .relation(id)!
    .members.map(x => x.type[0] + x.ref)
    .join(' ');

describe('a platform and its stop position', () => {
  it('are one stop when they follow each other', () => {
    const d = town('n11@stop n21@platform n22@platform n12@stop n13@stop w1');
    expect(servedStops(d, d.relation(1)!).map(s => s.entries.map(e => e.member.ref))).toEqual([
      [11, 21],
      [22, 12],
      [13],
    ]);
    expect(groupAt(d, d.relation(1)!, 3)).toEqual([2, 3]);
  });
  it('without names the nearer platform is meant', () => {
    const d = world(P(1, 0, 0.1), S(2, 0.9, 0), P(3, 0.9, 0.1), Rel(1, 'n1@platform n2@stop n3@platform'));
    expect(servedStops(d, d.relation(1)!).map(s => s.entries.map(e => e.member.ref))).toEqual([[1], [2, 3]]);
  });
  it('are found when all stop positions are listed before all platforms', () => {
    const d = town('n11@stop n12@stop n13@stop n21@platform n22@platform n23@platform w1');
    expect([...platformsOf(d, d.relation(1)!)].map(([a, b]) => [a.ref, b.ref])).toEqual([
      [11, 21],
      [12, 22],
      [13, 23],
    ]);
  });
  it('move together or alone, and make one stop again when they meet', () => {
    const d = town('n11@stop n21@platform n12@stop n22@platform n23@platform w1');
    d.change('x', tx => moveMembers(tx, 1, [0, 1], 4));
    expect(list(d)).toBe('n12 n22 n11 n21 n23 w1');
    d.change('x', tx => moveMembers(tx, 1, [2], 5));
    expect(list(d)).toBe('n12 n22 n21 n23 n11 w1');
    expect(servedStops(d, d.relation(1)!).length).toBe(4);
    d.change('x', tx => moveMembers(tx, 1, [4], 2));
    expect(servedStops(d, d.relation(1)!).length).toBe(3);
  });
  it('are not parted by a stop that is added between them', () => {
    const d = town('n11@stop n21@platform n23@platform n13@stop w1');
    expect(stopInsertIndex(d, d.relation(1)!, [0.0089, -0.0001])).toBe(2);
    expect(
      besidePartner(d, { ...d.relation(1)!, members: [m('n22@platform'), m('n23@platform')] }, m('n12@stop')),
    ).toBe(0);
    expect(besidePartner(d, { ...d.relation(1)!, members: [m('n13@stop'), m('n12@stop')] }, m('n22@platform'))).toBe(2);
  });
});

it('converting to PTv2 gives each direction the stop positions of its own platforms', () => {
  // Two stop positions at each stop, as they are mapped where the two platforms are not opposite each other.
  const d = town('n11@stop n12@stop n21 n22 n23 n33 n32 n31 w1', { 'public_transport:version': '1' }),
    p = planV2(d, d.relation(1)!, false);
  if ('error' in p) throw new Error(p.error);
  const both = d.change('x', tx => applyV2(tx, 1, p, path => realisePath(tx, path, false)));
  const listed = both.map(i => list(d, i!));
  expect(listed.join(' ').match(/n11/g)!.length).toBe(1);
  for (const id of both)
    for (const s of servedStops(d, d.relation(id!)!)) expect(s.entries.some(e => e.cls === 'platform')).toBe(true);
  expect(p.unused).toEqual([]);
});

it('a stop that the path has left goes with its stop position', () => {
  const els = [N(3, 10, 5), N(4, 5, 5), W(2, [2, 3])],
    d = town('n11@stop n21@platform n13@stop n23@platform w1 w2');
  d.load(els, 'api');
  const was = shapeOf(d, d.relation(1)!);
  d.change('x', tx => tx.members(1, ms => ms.filter(x => x.ref !== 1)));
  const o = offerStops(d, d.relation(1)!, was, false)!;
  expect(o.drop.map(x => x.member.ref)).toEqual([11, 21, 13, 23]);
  expect(withStops(d, d.relation(1)!, [], o.drop).map(x => x.ref)).toEqual([2]);
});

describe('stop positions for platforms', () => {
  it('are found on the road of the route', () => {
    const d = town('n21@platform w1'),
      r = d.relation(1)!,
      p = platformOf(d, m('n21@platform'))!;
    expect(positionFor(d, r, p)!.id).toBe(11);
    d.change('x', tx => joinPosition(tx, 1, m('n21@platform'), 11));
    expect(list(d)).toBe('n11 n21 w1');
    expect(d.relation(1)!.members[0].role).toBe('stop');
    expect(hasPosition(d, d.relation(1)!, m('n21@platform'))).toBe(true);
    // One on another road is not the one of this route.
    d.load([N(8, 0, -0.2), N(9, 9, -0.2), W(5, [8, 9]), Rel(2, 'n21@platform w5')], 'api');
    expect(positionFor(d, d.relation(2)!, p)).toBeNull();
  });
  it('are made at the nearest point of the road', () => {
    const d = world(
        N(1, 0, 0),
        N(2, 10, 0),
        P(3, 4, 0.1, 'Mill'),
        P(4, 4, 0.5, 'Far'),
        N(5, 7, 0, { highway: 'crossing' }),
        P(6, 7.01, 0.1, 'Crossing'),
        W(1, [1, 5, 2]),
        Rel(1, 'n3@platform n4@platform n6@platform w1'),
        Rel(2, 'n3@platform'),
      ),
      r = d.relation(1)!,
      p = platformOf(d, m('n3@platform'))!,
      spot = spotFor(d, r, p);
    if (!spot || spot === 'far') throw new Error('no place');
    const id = d.change('x', tx => makePosition(tx, r, p, spot));
    expect(d.way(1)!.nodes).toEqual([1, id, 5, 2]);
    expect(d.coord(id)).toEqual([0.004, 0]);
    expect(d.node(id)!.tags).toEqual({ public_transport: 'stop_position', bus: 'yes', name: 'Mill' });
    expect(spotFor(d, r, platformOf(d, m('n4@platform'))!)).toBe('far');
    expect(spotFor(d, d.relation(2)!, p)).toBe('far');
    expect(spotFor(d, r, platformOf(d, m('n6@platform'))!)).toMatchObject({ onto: 5 });
  });
});
