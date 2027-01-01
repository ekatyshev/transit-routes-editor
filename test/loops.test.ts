import { describe, expect, it } from 'vitest';
import { Driver } from '../src/model/drive';
import { applyStep, planStep, type Stand, type Step, seatOf, stepCuts } from '../src/model/lay';
import { applyLoop, armsOf, around, placeLoop, planExit, planPart } from '../src/model/loops';
import { modeOf } from '../src/model/modes';
import { cancelReroute, restOf, startReroute } from '../src/model/reroute';
import { Router } from '../src/model/router';
import { loopCuts, piecesOf, repairLate, splitWay, undoSplits } from '../src/model/split';
import { traceRoute } from '../src/model/trace';
import type { Dataset } from '../src/osm/dataset';
import type { OsmElement, Tags } from '../src/osm/types';
import { N, Rel, W, ways, world } from './helpers';

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const RING = 100,
  SIZE = 12,
  ROUND: Tags = { highway: 'primary', junction: 'roundabout' };
const at = (i: number, r: number) =>
  [r * Math.cos((i / SIZE) * 2 * Math.PI), r * Math.sin((i / SIZE) * 2 * Math.PI)] as const;
/** A loop of points 1 to 12, counter-clockwise, and a road from every third of them: road 1 from point 1 to point 21, road 4 from 4 to 24, and so on. */
function star(tags: Tags, start = 0, rels: OsmElement[] = [], more: OsmElement[] = []): Dataset {
  const ring = Array.from({ length: SIZE }, (_, i) => ((i + start) % SIZE) + 1);
  return world(
    ...Array.from({ length: SIZE }, (_, i) => N(i + 1, ...at(i, 1))),
    ...[0, 3, 6, 9].flatMap(i => [N(i + 21, ...at(i, 3)), W(i + 1, [i + 1, i + 21])]),
    W(RING, [...ring, ring[0]], tags),
    ...more,
    ...rels,
  );
}
const V2 = { type: 'route', route: 'bus', ref: '1', 'public_transport:version': '2' };
const nodesOf = (d: Dataset, id: number) => traceRoute(d, d.relation(id)!).flatMap((l, i) => l.nodes.slice(i ? 1 : 0));
const gaps = (d: Dataset, id: number) => traceRoute(d, d.relation(id)!).filter(l => l.gapBefore || l.missing).length;
const finish = (d: Dataset, id: number, to: number, dir: 1 | -1 = 1, way = RING) => {
  const p = placeLoop(d, d.relation(id)!, way)!;
  d.change('x', tx => applyLoop(tx, id, planPart(d, p, p.at!, to, dir)!));
  return p;
};

describe('splitting a loop', () => {
  it('leaves every route on it running over the same points, in 600 random cases', () => {
    const rand = rng(7),
      pick = <T>(l: T[]) => l[Math.floor(rand() * l.length)],
      arms = [1, 4, 7, 10];
    for (let n = 0; n < 600; n++) {
      const rels = Array.from({ length: 5 }, (_, i) => {
        const a = pick(arms),
          b = pick(arms),
          k = rand();
        return Rel(i + 1, k < 0.15 ? `w${a} w100` : k < 0.3 ? `w100 w${b}` : `w${a} w100 w${b}`, V2);
      });
      const d = star(rand() < 0.7 ? ROUND : { highway: 'residential' }, Math.floor(rand() * SIZE), rels),
        before = rels.map(r => nodesOf(d, r.id));
      const cut = loopCuts(d, RING, [1 + Math.floor(rand() * SIZE), 1 + Math.floor(rand() * SIZE)]);
      if (cut.length < 2) continue;
      const origin = d.way(RING)!;
      d.change('s', tx => splitWay(tx, RING, cut));
      rels.forEach((r, i) => {
        expect(gaps(d, r.id)).toBe(0);
        expect(nodesOf(d, r.id)).toEqual(before[i]);
      });
      expect(piecesOf(d, origin)).toHaveLength(cut.length);
    }
  });
  it('keeps all of it in streets, areas and routes with both directions', () => {
    const d = star(ROUND, 5, [
      Rel(1, 'w100@outer', { type: 'multipolygon' }),
      Rel(2, 'w100', { type: 'associatedStreet' }),
      Rel(3, 'w1 w100 w7', { type: 'route', route: 'bus', 'public_transport:version': '1' }),
    ]);
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, RING, loopCuts(d, RING, [4, 9]));
    });
    expect(ids).toHaveLength(4); // at the two points, and where the old route comes and goes
    for (const r of [1, 2]) expect(ways(d, r).sort()).toEqual([...ids].sort());
    expect(d.relation(1)!.members.every(m => m.role === 'outer')).toBe(true);
    expect(ways(d, 3)).toHaveLength(6);
  });
  it('leaves a turn rule with the part that leads to its junction', () => {
    const rule = (id: number, from: string, to: string) =>
      Rel(id, `${from}@from n7@via ${to}@to`, { type: 'restriction', restriction: 'no_right_turn' });
    const d = star(ROUND, 0, [rule(1, 'w100', 'w7'), rule(2, 'w7', 'w100')]);
    d.change('s', tx => splitWay(tx, RING, [0, 6]));
    expect(d.way(ways(d, 1)[0])!.nodes.at(-1)).toBe(7);
    expect(d.way(ways(d, 2)[1])!.nodes[0]).toBe(7);
  });
  it('is undone when the route no longer needs it', () => {
    const d = star(ROUND, 5, [Rel(1, 'w1 w100', V2), Rel(2, 'w100', { type: 'associatedStreet' })]),
      origin = d.way(RING)!;
    finish(d, 1, 7);
    expect(piecesOf(d, origin)).toHaveLength(2);
    const before = d.edits;
    d.change('undo', tx => {
      tx.members(1, ms => ms.slice(0, 1));
      undoSplits(tx, before);
    });
    expect(d.way(RING)!.nodes).toEqual(origin.nodes);
    expect(ways(d, 2)).toEqual([RING]);
    expect([...d.edits.keys()]).toEqual(['r1']);
  });
});

describe('a roundabout', () => {
  const names = (d: Dataset, r = 1) => {
    const p = placeLoop(d, d.relation(r)!, RING)!;
    return armsOf(d, d.relation(r)!, p).map(a => a.way);
  };
  it('offers its exits in the order they are passed, the way back last', () => {
    expect(names(star(ROUND, 5, [Rel(1, 'w4', V2)]))).toEqual([7, 10, 1, 4]);
  });
  it('leaves out roads that only lead on to it, and footways', () => {
    const d = star(
      ROUND,
      0,
      [Rel(1, 'w4', V2)],
      [
        W(7, [27, 7], { highway: 'primary', oneway: 'yes' }),
        W(10, [10, 30], { highway: 'footway' }),
        W(4, [24, 4], { highway: 'primary', oneway: 'yes' }),
      ],
    );
    expect(names(d)).toEqual([1]);
  });
  it('is split where the route comes on to it and leaves it along an exit', () => {
    const d = star(ROUND, 0, [Rel(1, 'w4', V2)]),
      p = placeLoop(d, d.relation(1)!, RING)!,
      arm = armsOf(d, d.relation(1)!, p)[1];
    const plan = planExit(d, p, arm);
    expect([...plan.cuts]).toEqual([[RING, [3, 9]]]);
    d.change('x', tx => applyLoop(tx, 1, plan));
    expect(ways(d, 1)).toHaveLength(3);
    expect(d.way(ways(d, 1)[1])).toMatchObject({ nodes: [4, 5, 6, 7, 8, 9, 10], tags: ROUND });
    expect(nodesOf(d, 1)).toEqual([24, 4, 5, 6, 7, 8, 9, 10, 30]);
    // At the start of a route, and all the way round, where nothing is split.
    const e = star(ROUND, 5, [Rel(1, 'w7 w8', V2)], [N(40, 9, 0), W(8, [27, 40])]),
      q = placeLoop(e, e.relation(1)!, RING)!;
    e.change('x', tx => applyLoop(tx, 1, planExit(e, q, armsOf(e, e.relation(1)!, q)[0])));
    expect(nodesOf(e, 1)).toEqual([24, 4, 5, 6, 7, 27, 40]);
    expect(gaps(e, 1)).toBe(0);
    const f = star(ROUND, 0, [Rel(1, 'w4', V2)]),
      s = placeLoop(f, f.relation(1)!, RING)!;
    f.change('x', tx => applyLoop(tx, 1, planExit(f, s, armsOf(f, f.relation(1)!, s).at(-1)!)));
    expect(ways(f, 1)).toEqual([4, RING, 4]);
    expect([...f.edits.keys()]).toEqual(['r1']);
  });
  it('is split while a route is laid step by step, in 300 random cases', () => {
    const rand = rng(3),
      pick = <T>(l: T[]) => l[Math.floor(rand() * l.length)],
      arms = [1, 4, 7, 10];
    let split = 0,
      whole = 0,
      again = 0;
    for (let n = 0; n < 300; n++) {
      const others = Array.from({ length: 3 }, (_, i) => Rel(i + 2, `w${pick(arms)} w100 w${pick(arms)}`, V2)),
        a = pick(arms),
        listed = rand() < 0.3;
      const d = star(ROUND, Math.floor(rand() * SIZE), [Rel(1, listed ? `w${a} w100` : `w${a}`, V2), ...others]),
        before = others.map(r => nodesOf(d, r.id));
      let stand: Stand | null = null,
        want = [a + 20, a];
      for (let k = 0; k < 4; k++) {
        const router = new Router(d, modeOf({ route: 'bus' })),
          dr = new Driver(d, router, new Map()),
          r = d.relation(1)!,
          seat = seatOf(d, r, stand);
        const heads = seat ? [router.arriving(seat.way, seat.dir, seat.to)!] : dr.headsOf(r).filter(h => h.to === a),
          c = pick(
            dr
              .next(heads)
              .filter(c => (k > 0 || c.edges[0].way !== a) && d.way(c.edges.at(-1)!.way)!.tags?.junction === undefined),
          );
        if (!c) break;
        const p: Step = planStep(d, r, stand, c.edges, false)!,
          cuts = stepCuts(d, p),
          had = d.way(RING)!.nodes,
          was = d.edits;
        for (const e of c.edges) {
          const ns = d.way(e.way)!.nodes,
            x = e.dir === 1 ? ns.slice(e.i, e.j + 1) : ns.slice(e.j, e.i + 1).reverse();
          want = [...want, ...x.slice(1)];
        }
        d.change('step', tx => {
          applyStep(tx, 1, p);
          undoSplits(tx, was);
        });
        if (cuts.has(RING) && had[0] === had.at(-1)) split++;
        else if (had[0] === had.at(-1)) whole++;
        else again++;
        const why = `case ${n} step ${k}: ${ways(d, 1)}`;
        expect(nodesOf(d, 1), why).toEqual(want);
        expect(gaps(d, 1), why).toBe(0);
        others.forEach((o, i) => {
          expect(nodesOf(d, o.id), why).toEqual(before[i]);
          expect(gaps(d, o.id), why).toBe(0);
        });
        for (const w of ways(d, 1))
          expect(
            d.way(w)!.nodes.every(x => want.includes(x)),
            why,
          ).toBe(true);
        stand = p.stand;
      }
    }
    expect(split).toBeGreaterThan(100);
    expect(whole).toBeGreaterThan(10);
    expect(again).toBeGreaterThan(100);
  });
  it('is split in the old shape of a route that is being rerouted as well', () => {
    const d = star(ROUND, 2, [Rel(1, 'w4 w100 w10', V2)]),
      was = nodesOf(d, 1);
    d.change('x', tx => startReroute(tx, 1, 0));
    const p = placeLoop(d, d.relation(1)!, RING)!;
    d.change('x', tx => applyLoop(tx, 1, planExit(d, p, armsOf(d, d.relation(1)!, p)[0])));
    expect(nodesOf(d, 1)).toEqual([24, 4, 5, 6, 7, 27]);
    expect(nodesOf(d, restOf(d, 1)!.id)).toEqual(was);
    expect(gaps(d, restOf(d, 1)!.id)).toBe(0);
    d.change('x', tx => cancelReroute(tx, 1));
    expect(nodesOf(d, 1)).toEqual(was);
    expect(gaps(d, 1)).toBe(0);
  });
  it('can be where the route ends, at any point, or starts', () => {
    const d = star(ROUND, 5, [Rel(1, 'w4', V2), Rel(2, 'w1 w100 w10', V2), Rel(3, 'w7', V2)]),
      was = nodesOf(d, 2);
    finish(d, 1, 8);
    expect(nodesOf(d, 1)).toEqual([24, 4, 5, 6, 7, 8]);
    expect(nodesOf(d, 2)).toEqual(was);
    expect(gaps(d, 2)).toBe(0);
    const e = star(ROUND, 5, [Rel(1, 'w7 w8', V2)], [N(40, 9, 0), W(8, [27, 40])]),
      p = placeLoop(e, e.relation(1)!, RING)!;
    expect(p).toMatchObject({ side: 'start', at: 7 });
    expect(armsOf(e, e.relation(1)!, p).map(a => a.way)).toEqual([4, 1, 10, 7]);
    e.change('x', tx => applyLoop(tx, 1, planPart(e, p, 5, 7, 1)!));
    expect(nodesOf(e, 1)).toEqual([5, 6, 7, 27, 40]);
  });
  it('is not split for a route that goes all the way round', () => {
    const d = star(ROUND, 5, [Rel(1, 'w4', V2)]);
    finish(d, 1, 4);
    expect(ways(d, 1)).toEqual([4, RING]);
    expect(d.edits.size).toBe(1);
  });
  it('is not put back as a whole when the part of the route keeps its id', () => {
    const d = star(ROUND, 5, [Rel(1, 'w4 w100', V2)]);
    finish(d, 1, 12);
    expect(ways(d, 1)).toEqual([4, RING]);
    expect(d.edits.has('r1')).toBe(false);
    d.change('late', tx => expect(repairLate(tx)).toBe(0));
    expect(nodesOf(d, 1)).toEqual([24, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
  it('can be asked about again when it is the last road already', () => {
    const d = star(ROUND, 5, [Rel(1, 'w4 w100', V2)]);
    finish(d, 1, 6);
    expect(nodesOf(d, 1)).toEqual([24, 4, 5, 6]);
  });
  it('asks nothing where it fills a gap', () => {
    const d = star(ROUND, 5, [Rel(1, 'w4 w10', V2)]);
    expect(placeLoop(d, d.relation(1)!, RING)).toBeNull();
  });
});

describe('any other loop', () => {
  const plain = { highway: 'residential' };
  it('is used between two points, in either direction', () => {
    for (const [dir, want] of [
      [1, [24, 4, 5, 6, 7]],
      [-1, [24, 4, 3, 2, 1, 12, 11, 10, 9, 8, 7]],
    ] as const) {
      const d = star(plain, 3, [Rel(1, 'w4', V2)]);
      finish(d, 1, 7, dir);
      expect(nodesOf(d, 1)).toEqual(want);
      expect(gaps(d, 1)).toBe(0);
    }
  });
  it('cuts the last road where the route turns off on to the loop', () => {
    const through = [N(41, 0, 9), W(4, [24, 4, 41])],
      d = star(plain, 3, [Rel(1, 'w5 w4', V2), Rel(2, 'w5 w4', V2)], [...through, N(42, 9, 9), W(5, [42, 24])]);
    const p = finish(d, 1, 6);
    expect(p.trim).toMatchObject({ way: 4, from: 0, to: 1 });
    expect(nodesOf(d, 1)).toEqual([42, 24, 4, 5, 6]);
    expect(nodesOf(d, 2)).toEqual([42, 24, 4, 41]);
  });
  it('starts a route that has no roads yet', () => {
    const d = star(plain, 3, [Rel(1, '', V2)]),
      p = placeLoop(d, d.relation(1)!, RING)!;
    expect(p).toMatchObject({ side: 'none', at: null });
    d.change('x', tx => applyLoop(tx, 1, planPart(d, p, 2, 5, 1)!));
    expect(ways(d, 1)).toHaveLength(1);
    expect([...d.way(ways(d, 1)[0])!.nodes]).toEqual([2, 3, 4, 5]);
  });
  it('walks round from any point', () => {
    const w = star(plain).way(RING)!;
    expect(around(w, 11, 2, 1)).toEqual([11, 12, 1, 2]);
    expect(around(w, 2, 11, -1)).toEqual([2, 1, 12, 11]);
    expect(around(w, 3, 3, 1)).toHaveLength(13);
  });
});
