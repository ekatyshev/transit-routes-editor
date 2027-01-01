import { describe, expect, it } from 'vitest';
import { buildTown } from '../src/demo/town';
import { buildFlow, type Choice, Driver, drivenPath } from '../src/model/drive';
import { applyStep, planStep, type Stand, type Step, seatOf } from '../src/model/lay';
import { MODES } from '../src/model/modes';
import { appendPath, countGaps, cutsFor } from '../src/model/paths';
import { Router } from '../src/model/router';
import { traceRoute } from '../src/model/trace';
import type { Dataset } from '../src/osm/dataset';
import type { OsmElement, OsmRelation, OsmWay } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

const bus = MODES[0];
const drive = (d: Dataset, inside?: (p: [number, number]) => boolean) => {
  const router = new Router(d, bus);
  return { router, dr: new Driver(d, router, buildFlow(d, bus), inside) };
};
const end = (c: Choice, n = c.near) => c.edges[n - 1].to;
const kinds = (c: Choice) => c.points.map(p => `${p.kind}${p.node}`);

/** Main street 1..6 along y=0 as one way; side streets at 2, 3, 5; a driveway at 4. */
const street = (...more: OsmElement[]) =>
  world(
    ...[1, 2, 3, 4, 5, 6].map(i => N(i, i * 2, 0)),
    N(12, 4, 2),
    N(13, 6, 2),
    N(14, 8, 1),
    N(15, 10, 2),
    N(16, 10, -2),
    W(1, [1, 2, 3, 4, 5, 6], { highway: 'primary', name: 'Main' }),
    W(2, [2, 12]),
    W(3, [3, 13]),
    W(4, [4, 14], { highway: 'service', service: 'driveway' }),
    W(5, [16, 5, 15]),
    ...more,
  );
const begin = (d: Dataset, at: [number, number], way: number, inside?: (p: [number, number]) => boolean) => {
  const { router, dr } = drive(d, inside);
  return { dr, router, cs: dr.begin(router.startAt([at[0] / 1000, at[1] / 1000], { way }, false)) };
};

describe('laying a route road by road', () => {
  it('offers both directions of a two-way road and one of a one-way road', () => {
    expect(
      begin(street(), [3, 0], 1)
        .cs.map(c => end(c))
        .sort(),
    ).toEqual([1, 2]);
    const one = world(N(1, 0, 0), N(2, 1, 0), W(1, [1, 2], { highway: 'primary', oneway: 'yes' }));
    const { cs } = begin(one, [0.5, 0], 1);
    expect(cs.map(c => end(c))).toEqual([2]);
    expect(cs[0].straight).toBe(true);
  });
  it('starts a stop on its own side of the road first', () => {
    const d = street(N(50, 5, -0.1, { highway: 'bus_stop' })),
      { router } = drive(d);
    expect(router.startAt([0.005, -0.0001], { node: 50 }, false).map(e => e.to)).toEqual([3, 2]);
    expect(router.startAt([0.005, -0.0001], { node: 50 }, true).map(e => e.to)).toEqual([2, 3]);
  });
  it('goes to the closest intersection, passing driveways but showing them', () => {
    const { dr, cs } = begin(street(), [3, 0], 1),
      head = cs.find(c => end(c) === 2)!.edges[0],
      next = dr.next([head]);
    expect(next.map(c => [c.key, end(c), c.straight, c.uturn])).toEqual([
      ['1', 12, false, false],
      ['2', 3, true, false],
      ['0', 1, false, true],
    ]);
    const on = dr.next([next[1].edges[0]]).find(c => c.straight)!;
    expect(end(on)).toBe(5);
    expect(kinds(on)).toEqual(['minor4', 'near5']);
  });
  it('numbers directions from left to right', () => {
    const { dr, router } = begin(street(), [3, 0], 1),
      e = router.arriving(1, 1, 4)!;
    expect(
      dr
        .next([e])
        .filter(c => !c.uturn)
        .map(c => c.edges[0].to),
    ).toEqual([15, 6, 16]);
  });
  it('goes on to where many existing routes turn, whichever way they run', () => {
    for (const members of ['w1 w5', 'w5 w1']) {
      // Eight routes: at 3 one of them turns, which is not many; at 5 most do.
      const rs = [
        Rel(100, 'w10 w3'),
        ...[1, 2, 3, 4, 5, 6].map(i => Rel(100 + i, members === 'w1 w5' ? 'w10 w11 w5' : 'w5 w11 w10')),
      ];
      const d = world(
        ...[1, 2, 3, 4, 5, 6].map(i => N(i, i * 2, 0)),
        N(12, 4, 2),
        N(13, 6, 2),
        N(15, 10, 2),
        W(10, [1, 2, 3], { highway: 'primary' }),
        W(11, [3, 4, 5], { highway: 'primary' }),
        W(12, [5, 6], { highway: 'primary' }),
        W(2, [2, 12]),
        W(3, [3, 13]),
        W(5, [5, 15]),
        ...rs,
      );
      const { cs } = begin(d, [3, 0], 10),
        c = cs.find(c => end(c) === 2)!;
      expect(end(c, c.busy)).toBe(5);
      expect(kinds(c)).toEqual(['near2', 'pass3', 'busy5']);
      expect(c.points.at(-1)).toMatchObject({ turning: 6, total: 6 });
      expect(c.points[1]).toMatchObject({ turning: 1, total: 7 });
    }
  });
  it('does not take the start of a divided road for a turn', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 4, 0),
      N(3, 5, 0.2),
      N(4, 5, -0.2),
      N(5, 9, 0.2),
      N(6, 9, -0.2),
      N(7, 4, 3),
      W(1, [1, 2], { highway: 'primary' }),
      W(2, [2, 4, 6], { highway: 'primary', oneway: 'yes' }),
      W(3, [5, 3, 2], { highway: 'primary', oneway: 'yes' }),
      W(4, [2, 7]),
      Rel(100, 'w1 w2'),
      Rel(101, 'w3 w1'),
      Rel(102, 'w3 w1'),
    );
    const c = begin(d, [2, 0], 1).cs.find(c => end(c) === 2)!;
    expect(c.points[0]).toMatchObject({ turning: 0, total: 3 });
  });
  it('has no busy turn where no routes run', () => {
    for (const c of begin(street(), [3, 0], 1).cs) {
      expect(c.busy).toBe(0);
      expect(c.points.at(-1)!.kind).toBe('near');
    }
  });
  it('counts routes that go each way', () => {
    const c = begin(street(Rel(100, 'w1')), [3, 0], 1).cs;
    expect(c.map(c => [end(c), c.routes]).sort()).toEqual([
      [1, 0],
      [2, 1],
    ]);
  });
  it('treats a roundabout as one intersection with all its exits', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 4, 0),
      N(3, 5, -1),
      N(4, 6, 0),
      N(5, 5, 1),
      N(6, 10, 0),
      N(7, 5, 6),
      N(8, 5, -6),
      W(1, [1, 2], { highway: 'primary' }),
      W(2, [2, 3, 4, 5, 2], { highway: 'primary', junction: 'roundabout' }),
      W(3, [4, 6], { highway: 'primary' }),
      W(4, [5, 7]),
      W(5, [3, 8]),
      Rel(9, ''),
    );
    const { dr, cs } = begin(d, [1, 0], 1),
      into = cs.find(c => end(c) === 2)!,
      next = dr.next([into.edges[0]]);
    expect(kinds(into)).toEqual(['near2']);
    // Left, straight on, right, and all the way round.
    expect(next.map(c => end(c)).sort()).toEqual([1, 1, 6, 7, 8].sort());
    const on = next.find(c => c.straight)!;
    expect(end(on)).toBe(6);
    const path = drivenPath(d, [...into.edges, ...on.edges])!;
    d.change('x', tx => appendPath(tx, 9, path));
    expect(ways(d, 9)).toEqual([1, 2, 3]);
    expect(countGaps(traceRoute(d, d.relation(9)!))).toBe(0);
    const after = drive(d).dr.headsOf(d.relation(9)!);
    expect(after.map(e => e.to)).toEqual([6]);
  });
  it('does not offer turns that signs forbid', () => {
    const d = street({
      type: 'relation',
      id: 200,
      version: 1,
      tags: { type: 'restriction', restriction: 'no_left_turn' },
      members: [
        { type: 'way', ref: 1, role: 'from' },
        { type: 'node', ref: 2, role: 'via' },
        { type: 'way', ref: 2, role: 'to' },
      ],
    });
    const { dr, router } = begin(d, [3, 0], 1);
    expect(dr.next([router.arriving(1, 1, 1)!]).map(c => c.edges[0].to)).toEqual([3, 1]);
  });
  it('stops where the loaded roads end', () => {
    const { cs } = begin(street(), [9, 0], 1, p => p[0] < 0.0095),
      c = cs.find(c => c.edges[0].to === 5)!;
    expect(c.open).toBe(true);
    expect(end(c)).toBe(5);
  });
  it('continues an existing route from its end, or from both ends of a single road', () => {
    const d = street(Rel(9, 'w2 w1'), Rel(10, 'w5')),
      { dr } = drive(d);
    expect(dr.headsOf(d.relation(9)!).map(e => e.to)).toEqual([6, 1]); // joins Main in the middle, so either end may be meant
    expect(dr.headsOf(d.relation(10)!).map(e => e.to)).toEqual([15, 16]);
  });
  it('keeps the first keys for real roads', () => {
    const d = street(),
      { dr, router } = begin(d, [3, 0], 1);
    const yard = dr.next([router.arriving(1, 1, 3)!]);
    expect(yard.filter(c => !c.uturn).map(c => [c.key, c.edges[0].to])).toEqual([
      ['1', 14],
      ['2', 5],
    ]);
  });
});

/** Random drives through the sample town: what is laid is exactly what the route gets, and nothing else changes. */
it('random drives give an unbroken route and leave every other route as it was', () => {
  let seed = 7;
  const rnd = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const town = buildTown();
  const walk = (d: Dataset, r: OsmRelation) =>
    traceRoute(d, r)
      .map(l => (l.gapBefore ? '/' : '') + l.nodes.join())
      .join(' ');
  const nodes = (d: Dataset, r: OsmRelation) => {
    const out: number[] = [];
    for (const l of traceRoute(d, r)) for (const n of l.nodes) if (out.at(-1) !== n) out.push(n);
    return out;
  };
  let splits = 0;
  for (let round = 0; round < 150; round++) {
    const d = world(...structuredClone(town));
    const others = ([...d.all('relation')] as OsmRelation[]).filter(r => r.tags?.type === 'route');
    const before = others.map(r => [r.id, nodes(d, r).join(), countGaps(traceRoute(d, r))] as const);
    const { dr, router } = drive(d),
      roads = ([...d.all('way')] as OsmWay[]).filter(w => w.tags?.highway && w.nodes[0] !== w.nodes.at(-1)),
      w = roads[rnd(roads.length)];
    let laid = [] as ReturnType<Driver['begin']>[0]['edges'],
      cs = dr.begin(router.startAt(d.coord(w.nodes[1])!, { way: w.id }, false));
    for (let s = 0; s < 2 + rnd(6) && cs.length; s++) {
      const c = cs[rnd(cs.length)],
        n = rnd(2) && c.busy ? c.busy : c.near;
      laid = [...laid, ...c.edges.slice(0, n)];
      cs = dr.next([laid.at(-1)!]);
    }
    const want = laid.reduce<number[]>((o, e) => {
      const ns = d.way(e.way)!.nodes,
        s = e.dir === 1 ? ns.slice(e.i, e.j + 1) : ns.slice(e.j, e.i + 1).reverse();
      return [...o, ...(o.length ? s.slice(1) : s)];
    }, []);
    const n = d.edits.size;
    const id = d.change('drive', tx => {
      const id = tx.create({ type: 'relation', tags: { type: 'route', route: 'bus' }, members: [] });
      appendPath(tx, id, drivenPath(d, laid)!);
      return id;
    });
    if (d.edits.size > n + 1) splits++;
    const got = nodes(d, d.relation(id)!);
    // A route up and down one single road reads the same from either end, and once around a two-way loop the same either way round.
    const loop = laid.some(e => d.way(e.way)?.tags?.name === 'Village Green');
    if (loop) expect(countGaps(traceRoute(d, d.relation(id)!))).toBe(0);
    else if (new Set(ways(d, id)).size > 1) expect(got, `round ${round} ${walk(d, d.relation(id)!)}`).toEqual(want);
    else expect(got.length).toBe(want.length);
    for (const [i, ns, g] of before) {
      expect(countGaps(traceRoute(d, d.relation(i)!))).toBeLessThanOrEqual(g);
      if (!g) expect(nodes(d, d.relation(i)!).join()).toBe(ns);
    }
  }
  expect(splits).toBeGreaterThan(80);
});

it('ending partway along a road does not split it, turning off partway does', () => {
  const lay = (...picks: number[]) => {
    const d = street(Rel(9, 'w1')),
      { dr, cs } = begin(d, [3, 0], 1); // from between 1 and 2, partway along Main
    let c = cs.find(c => end(c) === 2)!,
      laid = c.edges.slice(0, c.near);
    for (const to of picks) {
      c = dr.next([laid.at(-1)!]).find(c => end(c) === to)!;
      laid = [...laid, ...c.edges.slice(0, c.near)];
    }
    const path = drivenPath(d, laid)!,
      cuts = [...cutsFor(d, path, true)].map(([w, at]) => [w, at.map(i => d.way(w)!.nodes[i])]);
    const id = d.change('x', tx => {
      const id = tx.create({ type: 'relation', tags: { type: 'route', route: 'bus' }, members: [] });
      appendPath(tx, id, path, true);
      return id;
    });
    expect(countGaps(traceRoute(d, d.relation(id)!))).toBe(0);
    return { cuts, ways: ways(d, id).length, edits: d.edits.size };
  };
  expect(lay(3)).toEqual({ cuts: [], ways: 1, edits: 1 }); // stops at the crossing at 3, though Main goes on
  expect(lay(3, 13)).toMatchObject({ cuts: [[1, [3]]], ways: 2 });
});

/** The same by single steps, as with the keys: every step goes into the route at once. */
it('random steps give an unbroken route at every step, and can be taken back one by one', () => {
  let seed = 11;
  const rnd = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const town = buildTown(),
    nodes = (d: Dataset, r: OsmRelation) => {
      const out: number[] = [];
      for (const l of traceRoute(d, r)) for (const n of l.nodes) if (out.at(-1) !== n) out.push(n);
      return out;
    };
  const has = (all: number[], part: number[]) => `,${all.join()},`.includes(`,${part.join()},`);
  let splits = 0,
    whole = 0;
  for (let round = 0; round < 150; round++) {
    const d = world(...structuredClone(town));
    const before = ([...d.all('relation')] as OsmRelation[])
      .filter(r => r.tags?.type === 'route')
      .map(r => [r.id, nodes(d, r).join(), countGaps(traceRoute(d, r))] as const);
    const roads = ([...d.all('way')] as OsmWay[]).filter(w => w.tags?.highway),
      w = roads[rnd(roads.length)],
      id = d.change('new', tx => tx.create({ type: 'relation', tags: { type: 'route', route: 'bus' }, members: [] }));
    let stand: Stand | null = null,
      want: number[] = [],
      states = [d.edits];
    for (let s = 0; s < 2 + rnd(7); s++) {
      const router = new Router(d, bus),
        dr = new Driver(d, router, buildFlow(d, bus, id)),
        seat = seatOf(d, d.relation(id)!, stand);
      if (stand) expect(seat, `round ${round} step ${s}`).not.toBeNull();
      const cs = seat
        ? dr.next([router.arriving(seat.way, seat.dir, seat.to)!])
        : dr.begin(router.startAt(d.coord(w.nodes[1])!, { way: w.id }, false));
      if (!cs.length) break;
      const c = cs[rnd(cs.length)],
        edges = c.edges.slice(0, rnd(2) && c.busy ? c.busy : c.near),
        p: Step = planStep(d, d.relation(id)!, stand, edges, !stand)!;
      for (const e of edges) {
        const ns = d.way(e.way)!.nodes,
          x = e.dir === 1 ? ns.slice(e.i, e.j + 1) : ns.slice(e.j, e.i + 1).reverse();
        want = [...want, ...(want.length ? x.slice(1) : x)];
      }
      if (cutsFor(d, p.path, p.loose).size) splits++;
      if (p.same) whole++;
      else d.change('step', tx => applyStep(tx, id, p));
      stand = p.stand;
      states.push(d.edits);
      const got = nodes(d, d.relation(id)!),
        why = `round ${round} step ${s}: ${got} | ${want}`;
      expect(countGaps(traceRoute(d, d.relation(id)!)), why).toBe(0);
      expect(has(got, want) || (new Set(ways(d, id)).size === 1 && got.length > 1), why).toBe(true);
      for (const [i, ns, g] of before) {
        expect(countGaps(traceRoute(d, d.relation(i)!))).toBeLessThanOrEqual(g);
        if (!g) expect(nodes(d, d.relation(i)!).join()).toBe(ns);
      }
    }
    for (states.pop(); states.length; ) {
      const s = states.pop()!;
      if (s !== d.edits) d.undo();
      expect(d.edits).toBe(s);
    }
  }
  expect(splits).toBeGreaterThan(80);
  expect(whole).toBeGreaterThan(20);
});
