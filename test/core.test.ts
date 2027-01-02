import { describe, expect, it } from 'vitest';
import { applyTagOp } from '../src/model/bulk';
import {
  applyV2,
  autoName,
  createOpposite,
  isOneDirection,
  matchOpposite,
  normaliseV2,
  planV2,
  swapDirection,
} from '../src/model/create';
import { modeOf } from '../src/model/modes';
import {
  applyGap,
  applySegment,
  cutsFor,
  planGap,
  planSegment,
  realisePath,
  repairOrder,
  setPath,
  sortedWays,
  stopInsertIndex,
  wayInsertIndex,
} from '../src/model/paths';
import { Router } from '../src/model/router';
import { splitWay } from '../src/model/split';
import { traceRoute } from '../src/model/trace';
import { fixSafe, validateRoute } from '../src/model/validate';
import { rebase, resolve } from '../src/osm/merge';
import { commitUpload, parseDiff, toOsc } from '../src/osm/osc';
import { m, N, Rel, W, ways, world } from './helpers';

const bus = modeOf({ route: 'bus' });
// A straight street 1..5 along y=0, and a parallel one 11..15 along y=2, joined at 1-11, 3-13 and 5-15.
const grid = () => [
  ...[1, 2, 3, 4, 5].map(i => N(i, i * 2, 0)),
  ...[1, 2, 3, 4, 5].map(i => N(10 + i, i * 2, 2)),
  W(101, [1, 2, 3]),
  W(102, [3, 4, 5]),
  W(103, [11, 12, 13, 14, 15]),
  W(104, [1, 11]),
  W(105, [3, 13]),
  W(106, [5, 15]),
];
const codes = (d: ReturnType<typeof world>, id: number) => validateRoute(d, d.relation(id)!).map(i => i.code);

describe('trace', () => {
  it('finds direction, even for a reversed first way', () => {
    const d = world(...grid(), Rel(1, 'w102 w101'));
    expect(traceRoute(d, d.relation(1)!).map(l => [l.dir, l.gapBefore])).toEqual([
      [-1, false],
      [-1, false],
    ]);
  });
  it('reports gaps, mid-way joins and missing ways without failing', () => {
    const d = world(...grid(), Rel(1, 'w101 w106'), Rel(2, 'w105 w103'), Rel(3, 'w101 w999 w102'));
    expect(traceRoute(d, d.relation(1)!)[1].gapBefore).toBe(true);
    const l = traceRoute(d, d.relation(2)!)[1];
    expect([l.gapBefore, l.joinsMidway]).toEqual([true, true]);
    expect(traceRoute(d, d.relation(3)!).map(l => l.missing)).toEqual([false, true, false]);
  });
  it('handles the same way twice in a row and gives repeats their own lane', () => {
    const d = world(...grid(), Rel(1, 'w101 w102 w102 w101'), Rel(2, 'w101 w105 w105 w101 w101'));
    expect(traceRoute(d, d.relation(1)!).map(l => [l.dir, l.gapBefore, l.lane])).toEqual([
      [1, false, 0],
      [1, false, 0],
      [-1, false, 0],
      [-1, false, 0],
    ]);
    expect(traceRoute(d, d.relation(2)!).map(l => [l.dir, l.lane])).toEqual([
      [1, 0],
      [1, 0],
      [-1, 0],
      [-1, 0],
      [1, 1],
    ]);
  });
  it('goes the legal way round a roundabout', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 2, 0),
      N(3, 3, 1),
      N(4, 4, 0),
      N(5, 3, -1),
      N(6, 6, 0),
      W(1, [1, 2]),
      W(2, [2, 5, 4, 3, 2], { highway: 'primary', junction: 'roundabout' }),
      W(3, [4, 6]),
      Rel(1, 'w1 w2 w3'),
    );
    const l = traceRoute(d, d.relation(1)!);
    expect(l[1].nodes).toEqual([2, 5, 4]);
    expect(l.some(x => x.gapBefore)).toBe(false);
  });
});

describe('split', () => {
  it('keeps order in every parent, whichever way each one travels', () => {
    const d = world(
      ...grid(),
      N(20, 0, 2),
      W(107, [20, 11]),
      Rel(1, 'w104 w103 w106'),
      Rel(2, 'w106 w103 w104'),
      Rel(3, 'w103@outer', { type: 'multipolygon' }),
    );
    let ids: number[] = [];
    d.change('split', tx => {
      ids = splitWay(tx, 103, [2]);
    });
    expect(ways(d, 1)).toEqual([104, ids[0], ids[1], 106]);
    expect(ways(d, 2)).toEqual([106, ids[1], ids[0], 104]);
    expect(ways(d, 3)).toEqual(ids);
    expect(ids).toContain(103);
    for (const r of [1, 2]) expect(traceRoute(d, d.relation(r)!).some(l => l.gapBefore)).toBe(false);
  });
  it('keeps a turn restriction on the piece at the junction', () => {
    const d = world(
      ...grid(),
      Rel(9, 'w103@from n15@via w106@to', { type: 'restriction', restriction: 'no_right_turn' }),
    );
    d.change('split', tx => {
      splitWay(tx, 103, [2]);
    });
    expect(d.way(ways(d, 9)[0])!.nodes).toContain(15);
    expect(ways(d, 9)).toHaveLength(2);
  });
  it('handles a way used twice in a row, there and back', () => {
    const d = world(...grid(), Rel(1, 'w104 w103 w103 w104'));
    let ids: number[] = [];
    d.change('split', tx => {
      ids = splitWay(tx, 103, [2]);
    });
    expect(ways(d, 1)).toEqual([104, ids[0], ids[1], ids[1], ids[0], 104]);
  });
  it('is one undo step', () => {
    const d = world(...grid(), Rel(1, 'w104 w103 w106'));
    d.change('split', tx => splitWay(tx, 103, [2]));
    d.undo();
    expect(d.edits.size).toBe(0);
    d.redo();
    expect(d.edits.size).toBe(3);
  });
});

describe('router', () => {
  it('respects one-way streets and turn bans', () => {
    const base = [...grid().filter(e => !(e.type === 'way' && e.id === 102))];
    const d = world(...base, W(102, [5, 4, 3], { highway: 'residential', oneway: 'yes' }));
    expect(new Router(d, bus).between(1, 5)!.spans.map(s => s.way)).not.toContain(102);
    const e = world(
      ...grid(),
      Rel(9, 'w101@from n3@via w102@to', { type: 'restriction', restriction: 'no_straight_on' }),
    );
    expect(new Router(e, bus).between(1, 5)!.spans.map(s => s.way)).not.toEqual([101, 102]);
  });
  it('builds a path from platforms on the correct side and splits only where the route turns off', () => {
    const d = world(
      ...grid(),
      N(50, 3, -0.1, { highway: 'bus_stop' }),
      N(51, 9, 1.9, { highway: 'bus_stop' }),
      Rel(1, 'n50@platform n51@platform'),
    );
    const res = new Router(d, bus).through([{ at: d.coord(50)! }, { at: d.coord(51)! }]);
    if (!('path' in res)) throw new Error('no path');
    d.change('path', tx => setPath(tx, 1, res.path));
    const legs = traceRoute(d, d.relation(1)!);
    expect(legs.some(l => l.gapBefore)).toBe(false);
    expect(codes(d, 1)).not.toContain('far');
    expect(
      d
        .relation(1)!
        .members.slice(0, 2)
        .map(x => x.ref),
    ).toEqual([50, 51]);
  });
  it('says which stop cannot be reached', () => {
    const d = world(...grid(), N(60, 80, 80));
    expect(new Router(d, bus).through([{ at: d.coord(1)! }, { at: d.coord(60)! }])).toEqual({ failedAt: 1 });
  });
});

describe('path edits', () => {
  it('fills a gap, splitting a road that is joined midway', () => {
    const d = world(...grid(), Rel(1, 'w101 w105 w103'));
    const r = d.relation(1)!,
      plan = planGap(d, r, 2, p => new Router(d, bus, p))!;
    expect([...cutsFor(d, plan.path, false).keys()]).toEqual([103]);
    d.change('gap', tx => applyGap(tx, 1, plan));
    expect(traceRoute(d, d.relation(1)!).some(l => l.gapBefore)).toBe(false);
    expect(ways(d, 1)).toHaveLength(3);
  });
  it('bridges a plain hole', () => {
    const d = world(...grid(), Rel(1, 'w104 w106'));
    const plan = planGap(d, d.relation(1)!, 1, p => new Router(d, bus, p))!;
    d.change('gap', tx => applyGap(tx, 1, plan));
    expect(traceRoute(d, d.relation(1)!).some(l => l.gapBefore)).toBe(false);
    expect(ways(d, 1)).toEqual(expect.arrayContaining([104, 106]));
  });
  it('sorts jumbled ways', () => {
    const d = world(...grid(), Rel(1, 'w102 w104 w101'));
    expect(sortedWays(d, d.relation(1)!)!.map(x => x.ref)).toHaveLength(3);
    expect(
      sortedWays(d, d.relation(1)!)!
        .map(x => x.ref)
        .join(),
    ).toMatch(/^(102,101,104|104,101,102)$/);
  });
  it('turns a reversed one-way stretch round and drops the road repeated beside it', () => {
    // Seen on real routes after a split by another editor.
    const one = { highway: 'primary', oneway: 'yes' };
    const d = world(
      ...[1, 2, 3, 4, 5, 6, 7].map(i => N(i, i * 2, 0)),
      ...[1, 2, 3, 4, 5, 6].map(i => W(i, [i, i + 1], one)),
      Rel(1, 'w1 w4 w3 w2 w4 w5 w6'),
    );
    const r = repairOrder(d, d.relation(1)!)!;
    expect(r.ways.map(x => x.ref)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.about).toBe('Turns reversed ways round and drops a repeated way');
  });
  it('puts a clicked road in the gap it touches and a clicked stop where it lies', () => {
    const d = world(
      ...grid(),
      N(50, 3, 0.1, { highway: 'bus_stop' }),
      N(51, 9, 0.1, { highway: 'bus_stop' }),
      N(52, 5, 0.1, { highway: 'bus_stop' }),
      Rel(1, 'n50@platform n51@platform w104 w102'),
    );
    expect(wayInsertIndex(d, d.relation(1)!, 101)).toBe(3);
    const e = world(
      ...grid(),
      N(50, 3, 0.1),
      N(51, 9, 0.1),
      N(52, 5, 0.1),
      Rel(1, 'n50@platform n51@platform w101 w102'),
    );
    expect(stopInsertIndex(e, e.relation(1)!, e.coord(52))).toBe(1);
  });
  it('applies a shared segment to another route and refuses one that runs the other way', () => {
    const d = world(
      ...grid(),
      N(30, 0, 0),
      W(110, [30, 1]),
      N(31, 12, 0),
      W(111, [5, 31]),
      W(112, [11, 12, 13], {}),
      Rel(1, 'w110 w104 w103 w106 w111'),
      Rel(2, 'n50@platform w110 w101 w102 w111'),
      Rel(3, 'w111 w102 w101 w110'),
    );
    const seg = traceRoute(d, d.relation(1)!).slice(1, 4);
    const p = planSegment(d, d.relation(2)!, seg);
    expect([p.ok, p.removed, p.added]).toEqual([true, 2, 3]);
    d.change('seg', tx => applySegment(tx, p, seg));
    expect(ways(d, 2)).toEqual([110, 104, 103, 106, 111]);
    expect(planSegment(d, d.relation(2)!, seg).ok).toBe(false);
    expect(planSegment(d, d.relation(3)!, seg)).toMatchObject({ ok: false, note: 'Runs the other way' });
    const e = world(...grid(), Rel(1, 'w101 w102'), Rel(2, 'w102 w101'));
    expect(planSegment(e, e.relation(2)!, traceRoute(e, e.relation(1)!))).toMatchObject({
      ok: false,
      note: 'Runs the other way',
    });
  });
});

describe('tolerance', () => {
  it('never blocks a route for breaking the schema', () => {
    const d = world(
      ...grid(),
      N(50, 3, 0.1, { highway: 'bus_stop' }),
      Rel(1, 'w101@forward n50@stop:1 w999@weird n998 r5@x', { type: 'route', route: 'bus', color: 'red' }),
      Rel(2, ''),
    );
    expect(validateRoute(d, d.relation(1)!).filter(i => i.severity === 'blocker')).toEqual([]);
    expect(validateRoute(d, d.relation(2)!).filter(i => i.severity === 'blocker')).toEqual([]);
  });
  it('blocks only what the API refuses', () => {
    const d = world(Rel(1, '', { type: 'route', route: 'bus', ref: 'x'.repeat(256) }));
    expect(validateRoute(d, d.relation(1)!)[0].severity).toBe('blocker');
  });
  it('applies the safe fixes in one go', () => {
    const d = world(
      ...grid(),
      N(50, 3, -0.1, { highway: 'bus_stop', name: 'A' }),
      N(51, 9, -0.1, { highway: 'bus_stop', name: 'B' }),
      Rel(1, 'w101 w102 n50@stop n51', { type: 'route', route: 'bus', ref: '1', 'public_transport:version': '2' }),
    );
    d.change('fix', tx => fixSafe(tx, 1));
    expect(d.relation(1)!.members).toEqual([m('n50@platform'), m('n51@platform'), m('w101'), m('w102')]);
    expect(d.relation(1)!.tags).toMatchObject({ from: 'A', to: 'B' });
  });
});

describe('creating', () => {
  const stops = () => [
    N(50, 3, -0.1, { highway: 'bus_stop', name: 'Park' }),
    N(51, 9, -0.1, { highway: 'bus_stop', name: 'Zoo' }),
    N(52, 3.2, 0.1, { highway: 'bus_stop', name: 'Park' }),
    N(53, 6, -0.1, { highway: 'bus_stop', name: 'Bridge' }),
  ];
  it('makes the opposite direction and a master', () => {
    const d = world(
      ...grid(),
      ...stops(),
      Rel(1, 'n50@platform n53@platform n51@platform w101 w102', {
        type: 'route',
        route: 'bus',
        ref: '1',
        from: 'Park',
        to: 'Zoo',
        name: 'Bus 1: Park => Zoo',
      }),
    );
    const r = d.relation(1)!,
      mt = matchOpposite(d, r);
    expect(mt.map(x => x.platform?.ref ?? null)).toEqual([51, null, 52]);
    const id = d.change('opp', tx => createOpposite(tx, r, mt));
    expect(d.relation(id)!.tags).toMatchObject({ from: 'Zoo', to: 'Park', name: 'Bus 1: Zoo => Park' });
    expect(d.parents('relation', 1)[0].members.map(x => x.ref)).toEqual([1, id]);
  });
  it('derives two routes from a PTv1 relation, following one-way branches', () => {
    // Two-way 101, then a one-way pair: out along 3-4-5, back along 5-15-13-3.
    const d = world(
      ...[1, 2, 3, 4, 5].map(i => N(i, i * 2, 0)),
      N(13, 6, 2),
      N(15, 10, 2),
      N(6, 12, 0),
      W(101, [1, 2, 3]),
      W(102, [3, 4, 5], { highway: 'primary', oneway: 'yes' }),
      W(103, [5, 15, 13, 3], { highway: 'primary', oneway: 'yes' }),
      W(104, [5, 6]),
      N(50, 3, -0.1, { highway: 'bus_stop', name: 'Park' }),
      N(52, 3, 0.1, { highway: 'bus_stop', name: 'Park' }),
      N(51, 11.9, -0.1, { highway: 'bus_stop', name: 'Zoo' }),
      Rel(1, 'n50@stop n52@stop n51@stop w101 w102@forward w103@forward w104', {
        type: 'route',
        route: 'bus',
        ref: '1',
      }),
    );
    const p = planV2(d, d.relation(1)!, false);
    if ('error' in p) throw new Error(p.error);
    const [a, b] = d.change('v2', tx => applyV2(tx, 1, p, x => realisePath(tx, x, false)));
    expect(a).toBe(1);
    expect(ways(d, a)).toEqual([101, 102, 104]);
    expect(ways(d, b!)).toEqual([104, 103, 101]);
    expect(
      d
        .relation(a)!
        .members.filter(x => x.type === 'node')
        .map(x => x.ref),
    ).toEqual([50, 51]);
    expect(
      d
        .relation(b!)!
        .members.filter(x => x.type === 'node')
        .map(x => x.ref),
    ).toEqual([51, 52]);
  });
  it('knows a PTv1 relation that already is one direction or a round trip', () => {
    const one = (members: string, tags = {}, ...more: any[]) => {
      const d = world(
        ...grid(),
        ...stops(),
        Rel(1, members, { type: 'route', route: 'bus', ref: '1', ...tags }),
        ...more,
      );
      return isOneDirection(d, d.relation(1)!, false);
    };
    const v1 = { 'public_transport:version': '1' };
    expect(one('w101 w102')).toBe(true);
    expect(one('w101 w102', v1)).toBe(false);
    expect(one('w101@forward w102')).toBe(false);
    // The return trip is a relation of its own.
    expect(
      one(
        'w101 w102',
        { ...v1, from: 'Park', to: 'Zoo' },
        Rel(2, 'w102 w101', { type: 'route', route: 'bus', from: 'Zoo', to: 'Park' }),
        Rel(3, 'r1 r2', { type: 'route_master' }),
      ),
    ).toBe(true);
    // Round the block, and there and back along the same roads.
    expect(one('w104 w101 w102 w106 w103', v1)).toBe(true);
    expect(one('w101 w102 w102 w101', v1)).toBe(false);
    // Stops on both sides of the street.
    const both = [N(60, 5, 0.1, { highway: 'bus_stop' }), N(61, 7, 0.1, { highway: 'bus_stop' })];
    expect(one('n53 n60 n61 w101 w102', {}, ...both)).toBe(false);
  });
  it('puts one direction in the PTv2 form without losing anything', () => {
    const d = world(
      ...grid(),
      ...stops(),
      Rel(1, 'w101@route n50@stop n53 w102@hail_and_ride n51@platform_exit_only', {
        type: 'route',
        route: 'bus',
        ref: '1',
        'public_transport:version': '1',
        from: 'P',
      }),
    );
    d.change('v2', tx => normaliseV2(tx, 1));
    const r = d.relation(1)!;
    expect(r.members.map(x => `${x.ref}@${x.role}`)).toEqual([
      '50@platform',
      '53@platform',
      '51@platform_exit_only',
      '101@',
      '102@hail_and_ride',
    ]);
    expect(r.tags).toMatchObject({ 'public_transport:version': '2', from: 'P', to: 'Zoo' });
  });
  it('lists a stop position before its platform and names the ways it leaves out', () => {
    const d = world(
      ...grid(),
      N(70, 6, 0, { public_transport: 'stop_position', name: 'Bridge' }),
      N(53, 5.99, -0.1, { highway: 'bus_stop', name: 'Bridge' }),
      N(17, 4, -0.5, {}),
      W(120, [2, 17]),
      Rel(1, 'n53@forward:stop n70@forward:stop w101 w102 w120@forward', { type: 'route', route: 'bus' }),
    );
    const p = planV2(d, d.relation(1)!, false);
    if ('error' in p) throw new Error(p.error);
    expect(p.there.stops.map(x => [x.ref, x.role])).toEqual([
      [70, 'stop'],
      [53, 'platform'],
    ]);
    expect(p.back.stops).toEqual([]);
    expect(p.leftWays).toBe(1);
  });
  it('takes a change into the last undo step when asked', () => {
    const d = world(...grid());
    const id = d.change('New stop', tx => tx.create({ type: 'node', lon: 1, lat: 1, tags: {} }));
    d.change('New stop', tx => tx.tags('node', id, t => ({ ...t, name: 'A' })), true);
    expect(d.past.length).toBe(1);
    d.undo();
    expect(d.node(id)).toBeUndefined();
    d.redo();
    expect(d.node(id)!.tags).toEqual({ name: 'A' });
  });
});

describe('names', () => {
  const ka = {
    type: 'route',
    route: 'bus',
    ref: '337',
    from: 'სადგური',
    to: 'აეროპორტი',
    name: 'ავტობუსი #337: სადგური → აეროპორტი',
    'name:en': 'Bus #337: Station → Airport',
  };
  it('follow the local style and language', () => {
    expect(swapDirection(ka)).toMatchObject({
      from: 'აეროპორტი',
      to: 'სადგური',
      name: 'ავტობუსი #337: აეროპორტი → სადგური',
      'name:en': 'Bus #337: Airport → Station',
    });
    expect(autoName({ route: 'bus', ref: '5', from: 'ა', to: 'ბ' }, ka)).toBe('ავტობუსი #5: ა → ბ');
    expect(autoName({ route: 'bus', ref: '5', from: 'A', to: 'B' })).toBe('Bus 5: A => B');
    expect(swapDirection({ route: 'bus', name: 'Night bus' }).name).toBe('Night bus');
  });
  it('are not criticised for not being English', () => {
    const d = world(Rel(1, '', ka));
    expect(codes(d, 1)).not.toContain('name');
  });
});

describe('saving', () => {
  it('escapes, orders and remaps', () => {
    const d = world(...grid(), Rel(1, 'w104 w103 w106', { type: 'route', name: 'A & "B" <c>' }));
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 103, [2]);
      tx.tags('relation', 1, t => ({ ...t, note: 'x' }));
    });
    const neu = ids.find(i => i < 0)!,
      osc = toOsc(d, 7);
    expect(osc).toContain('A &#38; &#34;B&#34; &#60;c&#62;');
    expect(osc.indexOf('<create>')).toBeLessThan(osc.indexOf('<modify>'));
    commitUpload(
      d,
      parseDiff(
        `<diffResult><way old_id="${neu}" new_id="900" new_version="1"/><way old_id="103" new_id="103" new_version="2"/><relation old_id="1" new_id="1" new_version="2"/></diffResult>`,
      ),
    );
    expect(d.edits.size).toBe(0);
    expect(ways(d, 1)).toContain(900);
    expect(d.relation(1)!.version).toBe(2);
  });
  it('merges changes that do not overlap and reports those that do', () => {
    const d = world(Rel(1, 'w1', { type: 'route', ref: '1' }));
    d.change('e', tx => tx.tags('relation', 1, t => ({ ...t, ref: '2' })));
    d.load([{ ...(Rel(1, 'w1 w2', { type: 'route', ref: '1', operator: 'X' }) as any), version: 2 }], 'api');
    expect(rebase(d)).toEqual([]);
    expect(d.relation(1)).toMatchObject({ version: 2, tags: { ref: '2', operator: 'X' } });
    expect(ways(d, 1)).toEqual([1, 2]);
    d.load([{ ...(Rel(1, 'w1 w2', { type: 'route', ref: '3' }) as any), version: 3 }], 'api');
    const c = rebase(d);
    expect(c[0].reasons).toEqual(['Tag ref']);
    resolve(d, c[0], 'mine');
    expect(d.relation(1)).toMatchObject({ version: 3, tags: { ref: '2' } });
  });
  it('drops an edit that returns to the original', () => {
    const d = world(Rel(1, ''));
    d.change('a', tx => tx.tags('relation', 1, t => ({ ...t, x: 'y' })));
    d.change('b', tx => tx.tags('relation', 1, ({ x: _, ...t }) => t));
    expect(d.edits.size).toBe(0);
  });
});

describe('bulk tags', () => {
  it('changes only what applies', () => {
    expect(applyTagOp({ operator: 'A' }, { kind: 'set', key: 'operator', value: 'B', onlyMissing: true })).toBeNull();
    expect(applyTagOp({ a: '1', b: '2' }, { kind: 'rename', key: 'a', to: 'b' })).toBeNull();
    expect(
      applyTagOp({ name: 'Bus 1: A → B' }, { kind: 'replace', key: 'name', find: '→', value: '=>', regex: false }),
    ).toEqual({ name: 'Bus 1: A => B' });
  });
});
