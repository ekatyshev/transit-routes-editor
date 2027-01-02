import { describe, expect, it } from 'vitest';
import { DemoBackend } from '../src/demo/backend';
import { buildTown } from '../src/demo/town';
import { piecesOf, planPlaces, repairLate, splitAtPlaces, splitWay, undoSplits } from '../src/model/split';
import { traceRoute } from '../src/model/trace';
import { loadParents, prepareSplit } from '../src/osm/backend';
import { Dataset, type Tx } from '../src/osm/dataset';
import { commitUpload, toOsc } from '../src/osm/osc';
import type { Member, OsmElement, OsmRelation, OsmWay } from '../src/osm/types';
import { m, N, Rel, W, ways, world } from './helpers';

/** Small repeatable random numbers, so a failure can be replayed from its seed. */
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const segs = (d: Dataset, id: number) => {
  const n = d.way(id)!.nodes;
  return n.slice(1).map((b, i) => [n[i], b].sort((x, y) => x - y).join('-'));
};
const coverage = (d: Dataset, r: OsmRelation) =>
  r.members
    .filter(x => x.type === 'way')
    .flatMap(x => segs(d, x.ref).map(s => x.role + '|' + s))
    .sort();

/** A grid of streets, each a way of several blocks with a bend between crossings. */
function city(rand: () => number, size = 6) {
  const els: OsmElement[] = [];
  let id = 1;
  const x: number[][] = [];
  for (let i = 0; i < size; i++) {
    x[i] = [];
    for (let j = 0; j < size; j++) {
      x[i][j] = id;
      els.push(N(id++, i * 2 + rand() * 0.4, j * 2 + rand() * 0.4));
    }
  }
  const mid = (a: number, b: number) => {
    const p = els[a - 1] as any,
      q = els[b - 1] as any;
    els.push({ ...N(id, 0, 0), lon: (p.lon + q.lon) / 2 + 1e-5, lat: (p.lat + q.lat) / 2 } as OsmElement);
    return id++;
  };
  let w = 1;
  const list: OsmWay[] = [];
  const street = (at: (k: number) => number) => {
    for (let k = 0; k < size - 1; ) {
      const len = Math.min(1 + Math.floor(rand() * 3), size - 1 - k),
        n = [at(k)];
      for (let s = 0; s < len; s++) n.push(mid(at(k + s), at(k + s + 1)), at(k + s + 1));
      if (rand() < 0.5) n.reverse();
      list.push(W(w++, n) as OsmWay);
      k += len;
    }
  };
  for (let j = 0; j < size; j++) {
    street(k => x[k][j]);
    street(k => x[j][k]);
  }
  return { els: [...els, ...list], list };
}
/** A walk over whole ways, as a real route takes. Returns each way with its direction. */
function walk(rand: () => number, list: OsmWay[], len: number) {
  const ends = new Map<number, OsmWay[]>();
  for (const w of list) for (const n of [w.nodes[0], w.nodes.at(-1)!]) ends.set(n, [...(ends.get(n) ?? []), w]);
  let w = list[Math.floor(rand() * list.length)],
    fwd = rand() < 0.5;
  const out = [{ w, fwd }];
  while (out.length < len) {
    const at = fwd ? w.nodes.at(-1)! : w.nodes[0],
      next = ends.get(at)!,
      turnBack = rand() < 0.08;
    const pool = next.filter(q => (q === w) === turnBack);
    if (!pool.length) {
      if (turnBack) continue;
      break;
    }
    w = pool[Math.floor(rand() * pool.length)];
    fwd = w.nodes[0] === at;
    out.push({ w, fwd });
  }
  return out;
}

describe('splitting keeps every relation whole', () => {
  it('routes: 400 random cities, compared with the walk each route was made from', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const rand = rng(seed),
        { els, list } = city(rand);
      const walks = Array.from({ length: 5 }, () => walk(rand, list, 3 + Math.floor(rand() * 12)));
      const rels = walks.map(
        (wk, i) =>
          ({
            ...Rel(i + 1, ''),
            members: [
              { type: 'node', ref: 1, role: 'platform' },
              ...wk.flatMap(({ w }, k): Member[] => [
                ...(k % 4 === 3 ? [{ type: 'node' as const, ref: 2, role: 'stop' }] : []),
                { type: 'way', ref: w.id, role: '' },
              ]),
            ],
          }) as OsmRelation,
      );
      const d = world(...els, ...rels),
        before = rels.map(r => coverage(d, r)),
        pieces = new Map<number, number[]>();
      d.change('split', tx => {
        for (const w of list)
          if (rand() < 0.4)
            pieces.set(
              w.id,
              splitWay(tx, w.id, [
                1 + Math.floor(rand() * (w.nodes.length - 2)),
                1 + Math.floor(rand() * (w.nodes.length - 2)),
              ]),
            );
      });
      walks.forEach((wk, i) => {
        const want = wk.flatMap(({ w, fwd }) => {
          const p = pieces.get(w.id) ?? [w.id];
          return fwd ? p : p.slice().reverse();
        });
        const r = d.relation(i + 1)!;
        expect(coverage(d, r), `seed ${seed} route ${i + 1} coverage`).toEqual(before[i]);
        // A route on one street only, there and back, reads the same from either end.
        if (new Set(wk.map(x => x.w.id)).size === 1) return;
        expect(ways(d, i + 1), `seed ${seed} route ${i + 1}`).toEqual(want);
        expect(traceRoute(d, r).some(l => l.gapBefore)).toBe(false);
        expect(r.members.filter(x => x.type === 'node').length).toBe(
          rels[i].members.filter(x => x.type === 'node').length,
        );
      });
      d.undo();
      expect(d.edits.size).toBe(0);
    }
  });

  it('areas: rings stay closed and roles stay with their pieces', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const rand = rng(seed);
      const ring = [
        N(1, 0, 0),
        N(2, 1, 0),
        N(3, 2, 0),
        N(4, 3, 1),
        N(5, 2, 2),
        N(6, 1, 2),
        N(7, 0, 1),
        N(8, 0.8, 0.8),
        N(9, 1.2, 0.8),
        N(10, 1, 1.2),
      ];
      const parts = [W(1, [1, 2, 3, 4]), W(2, [6, 5, 4]), W(3, [6, 7, 1]), W(4, [8, 9, 10, 8])].sort(
        () => rand() - 0.5,
      );
      const d = world(
        ...ring,
        ...parts,
        {
          ...Rel(1, ''),
          tags: { type: 'multipolygon' },
          members: parts.map(p => ({ type: 'way', ref: p.id, role: p.id === 4 ? 'inner' : 'outer' })),
        } as OsmElement,
        Rel(2, 'n1@admin_centre w3@outer w1@outer w2@outer', { type: 'boundary' }),
      );
      const before = [1, 2].map(i => coverage(d, d.relation(i)!));
      d.change('s', tx => {
        splitWay(tx, 1, [1, 2]);
        splitWay(tx, 2, [1]);
        if (rand() < 0.5) splitWay(tx, 3, [1]);
      });
      [1, 2].forEach((i, k) => {
        const r = d.relation(i)!;
        expect(coverage(d, r)).toEqual(before[k]);
        const deg = new Map<number, number>();
        for (const x of r.members)
          if (x.type === 'way' && x.role === 'outer')
            for (const n of [d.way(x.ref)!.nodes[0], d.way(x.ref)!.nodes.at(-1)!]) deg.set(n, (deg.get(n) ?? 0) + 1);
        expect([...deg.values()].every(v => v === 2)).toBe(true);
      });
      expect(d.relation(2)!.members[0]).toEqual(m('n1@admin_centre'));
    }
  });
  it('refuses to cut a closed ring instead of guessing', () => {
    const d = world(N(1, 0, 0), N(2, 1, 0), N(3, 1, 1), W(1, [1, 2, 3, 1]));
    expect(() => d.change('s', tx => splitWay(tx, 1, [1]))).toThrow(/closed loop/);
    expect(d.edits.size).toBe(0);
  });
  it('keeps direction-dependent roles of PTv1 routes', () => {
    const d = world(
      ...[1, 2, 3, 4, 5].map(i => N(i, i, 0)),
      W(1, [1, 2]),
      W(2, [4, 3, 2]),
      W(3, [4, 5]),
      Rel(1, 'w1 w2@backward w3@forward'),
    );
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 2, [1]);
    });
    expect(d.relation(1)!.members).toEqual([
      m('w1'),
      { type: 'way', ref: ids[1], role: 'backward' },
      { type: 'way', ref: ids[0], role: 'backward' },
      m('w3@forward'),
    ]);
  });
  it('keeps a road listed twice by mistake in travel order both times', () => {
    const d = world(
      ...[1, 2, 3, 4, 5].map(i => N(i, i, 0)),
      W(1, [1, 2]),
      W(2, [2, 3, 4]),
      W(3, [4, 5]),
      Rel(1, 'w1 w2 w2 w3'),
    );
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 2, [1]);
    });
    expect(ways(d, 1)).toEqual([1, ...ids, ...ids, 3]);
  });
  it('orders pieces of a loop of two roads that share both ends', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 1, 0),
      N(3, 2, 1),
      N(4, 2, -1),
      N(5, 4, 0),
      W(1, [1, 2]),
      W(2, [2, 3, 5]),
      W(3, [2, 4, 5]),
      Rel(1, 'w1 w2 w3 w1'),
    );
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 3, [1]);
    });
    expect(ways(d, 1)).toEqual([1, 2, ids[1], ids[0], 1]);
  });
});

describe('splitting keeps turn restrictions at their junction', () => {
  // West-east road 1-2-3-4-5, side road 3-6-7 going north.
  const cross = (tags = {}) => [
    N(1, 0, 0),
    N(2, 1, 0),
    N(3, 2, 0),
    N(4, 3, 0),
    N(5, 4, 0),
    N(6, 2, 1),
    N(7, 2, 2),
    W(2, [3, 6, 7]),
    W(1, [1, 2, 3, 4, 5], { highway: 'primary', ...tags }),
  ];
  const role = (d: Dataset, id: number, r: string) =>
    d
      .relation(id)!
      .members.filter(x => x.role === r)
      .map(x => d.way(x.ref)!.nodes);
  it('from and to, whichever piece keeps the id', () => {
    const d = world(
      ...cross(),
      Rel(1, 'w2@from n3@via w1@to', { type: 'restriction', restriction: 'no_left_turn' }),
      Rel(2, 'w2@from n3@via w1@to', { type: 'restriction', restriction: 'no_right_turn' }),
    );
    d.change('s', tx => {
      splitWay(tx, 1, [2]);
      splitWay(tx, 2, [1]);
    });
    // Coming south to the junction, left is east and right is west.
    expect(role(d, 1, 'to')).toEqual([[3, 4, 5]]);
    expect(role(d, 2, 'to')).toEqual([[1, 2, 3]]);
    expect(role(d, 1, 'from')).toEqual([[3, 6]]);
  });
  it('a road that runs through the junction as "from": the turn decides', () => {
    const d = world(
      ...cross(),
      Rel(1, 'w1@from n3@via w2@to', { type: 'restriction', restriction: 'no_left_turn' }),
      Rel(2, 'w1@from n3@via w2@to', { type: 'restriction', restriction: 'no_right_turn' }),
      Rel(3, 'w1@from n3@via w2@to', { type: 'restriction', 'restriction:hgv': 'no_left_turn' }),
    );
    d.change('s', tx => splitWay(tx, 1, [2]));
    expect(role(d, 1, 'from')).toEqual([[1, 2, 3]]);
    expect(role(d, 2, 'from')).toEqual([[3, 4, 5]]);
    expect(role(d, 3, 'from')).toEqual([[1, 2, 3]]);
  });
  it('one-way direction decides when the road is one-way', () => {
    const d = world(
      ...cross({ oneway: 'yes' }),
      Rel(1, 'w1@from n3@via w2@to', { type: 'restriction', restriction: 'no_entry' }),
      Rel(2, 'w2@from n3@via w1@to', { type: 'restriction', restriction: 'no_exit' }),
    );
    d.change('s', tx => splitWay(tx, 1, [2]));
    expect(role(d, 1, 'from')).toEqual([[1, 2, 3]]);
    expect(role(d, 2, 'to')).toEqual([[3, 4, 5]]);
  });
  it('a via road keeps all its pieces, from "from" to "to"', () => {
    const els = [
      N(1, 0, 1),
      N(2, 0, 0),
      N(3, 1, 0),
      N(4, 2, 0),
      N(5, 2, 1),
      W(1, [1, 2]),
      W(2, [4, 3, 2]),
      W(3, [4, 5]),
    ];
    const d = world(...els, Rel(1, 'w1@from w2@via w3@to', { type: 'restriction', restriction: 'no_u_turn' }));
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 2, [1]);
    });
    expect(d.relation(1)!.members).toEqual([
      m('w1@from'),
      { type: 'way', ref: ids[1], role: 'via' },
      { type: 'way', ref: ids[0], role: 'via' },
      m('w3@to'),
    ]);
  });
  it('a U-turn ban with the same road as from and to', () => {
    const d = world(...cross(), Rel(1, 'w1@from n5@via w1@to', { type: 'restriction', restriction: 'no_u_turn' }));
    d.change('s', tx => splitWay(tx, 1, [2]));
    expect([role(d, 1, 'from'), role(d, 1, 'to')]).toEqual([[[3, 4, 5]], [[3, 4, 5]]]);
  });
  it('a road split at several places, and again later', () => {
    const d = world(...cross(), Rel(1, 'w1@from n5@via w2@to', { type: 'restriction', restriction: 'no_left_turn' }));
    d.change('s', tx => splitWay(tx, 1, [1, 2]));
    const last = d.relation(1)!.members[0].ref;
    expect(d.way(last)!.nodes).toEqual([3, 4, 5]);
    d.change('s', tx => splitWay(tx, last, [1]));
    expect(role(d, 1, 'from')).toEqual([[4, 5]]);
  });
});

describe('splitting against the server', () => {
  const setup = () => {
    const els = [
      ...[1, 2, 3, 4, 5].map(i => N(i, i, 0)),
      W(1, [1, 2, 3]),
      W(2, [3, 4, 5]),
      Rel(1, 'w1 w2'),
      Rel(2, 'w2 w1'),
      Rel(3, 'w1@outer w2@outer', { type: 'boundary' }),
    ];
    return { server: new DemoBackend(els, { name: 'x', id: 1 }), els };
  };
  it('downloads relations the editor had not seen before cutting', async () => {
    const { server } = setup(),
      d = new Dataset();
    d.load(await server.full(1), 'api');
    expect(d.relation(2)).toBeUndefined();
    expect(await prepareSplit(server, d, [2])).toEqual([]);
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 2, [1]);
    });
    expect([ways(d, 1), ways(d, 2), ways(d, 3)]).toEqual([
      [1, ...ids],
      [...ids.slice().reverse(), 1],
      [1, ...ids],
    ]);
  });
  it('refuses to cut a road whose relations were not read', async () => {
    const { server } = setup(),
      d = new Dataset();
    d.load(await server.full(1), 'api');
    const cut = () => d.change('s', tx => splitWay(tx, 2, [1]));
    expect(cut).toThrow('not all routes on it are loaded');
    expect(d.edits.size).toBe(0);
    await prepareSplit(server, d, [2]);
    expect(cut).not.toThrow();
  });
  it('does nothing when the relations cannot be read', async () => {
    const { server } = setup(),
      d = new Dataset();
    d.load(await server.full(1), 'api');
    server.parents = async () => {
      throw new Error('offline');
    };
    await expect(prepareSplit(server, d, [2])).rejects.toThrow('offline');
  });
  it('repairs a relation that took up the road after the split, but not what the user trimmed', async () => {
    const { server } = setup(),
      d = new Dataset();
    d.load(await server.full(1), 'api');
    await prepareSplit(server, d, [2]);
    let ids: number[] = [];
    d.change('s', tx => {
      ids = splitWay(tx, 2, [1]);
      tx.members(1, ms => ms.filter(x => x.ref > 0));
    }); // the route needs only the piece with the old id
    expect(d.edits.has('r1')).toBe(false);
    server.accept(
      new Map([
        [
          'r-9',
          {
            type: 'relation',
            id: -9,
            tags: { type: 'route', route: 'bus' },
            members: [m('w1'), m('w2')],
          } as OsmElement,
        ],
      ]),
    );
    await loadParents(server, d, [2], true);
    d.change('late', tx => {
      expect(repairLate(tx)).toBe(1);
    });
    const added = [...d.all('relation')].find(r => r.id >= 900000)!;
    expect(ways(d, added.id)).toEqual([1, ...ids]);
    expect(ways(d, 1)).toEqual([1, 2]);
  });
  it('uploads a state in which nothing points at a missing piece', () => {
    const d = world(...buildTown());
    const list = ([...d.all('way')] as OsmWay[]).filter(w => w.nodes.length > 2 && w.nodes[0] !== w.nodes.at(-1));
    const before = ([...d.all('relation')] as OsmRelation[]).map(r => [r.id, coverage(d, r)] as const);
    d.change('s', tx => {
      for (const w of list) splitWay(tx, w.id, [Math.floor(w.nodes.length / 2)]);
    });
    const osc = toOsc(d),
      fresh = [...d.edits].filter(([, e]) => e && e.id < 0).map(([, e]) => e!.id);
    for (const id of fresh) expect(osc.indexOf(`<way id="${id}"`)).toBeGreaterThan(0);
    commitUpload(
      d,
      [...d.edits].map(([, e]) => ({ type: e!.type, old: e!.id, id: e!.id < 0 ? 500000 - e!.id : e!.id, version: 9 })),
    );
    for (const [id, c] of before) {
      const r = d.relation(id)!;
      expect(r.members.every(x => d.get(x.type[0] + x.ref))).toBe(true);
      expect(coverage(d, r)).toEqual(c);
    }
  });
});

describe('undoes splits that no route needs any more', () => {
  // Road 1 runs west to east; a side road leaves it at 3 and another at 4.
  const town = (...rels: OsmElement[]) =>
    world(
      ...[1, 2, 3, 4, 5, 6].map(i => N(i, i, 0)),
      N(7, 3, 1),
      N(8, 4, 1),
      W(1, [2, 3, 4, 5], { highway: 'primary', name: 'Main' }),
      W(2, [3, 7]),
      W(3, [4, 8]),
      W(4, [1, 2]),
      W(5, [5, 6]),
      ...rels,
    );
  const edit = (d: Dataset, fn: (tx: Tx) => void) => {
    const before = d.edits;
    let out: number[] = [];
    d.change('x', tx => {
      fn(tx);
      out = undoSplits(tx, before).map(w => w.id);
    });
    return out;
  };
  const set = (tx: Tx, id: number, ms: string) => tx.members(id, () => ms.split(' ').map(m));
  const other = () => [
    Rel(2, 'w4 w1 w5'),
    Rel(3, 'w5 w1 w4'),
    Rel(4, 'w1 w1'),
    Rel(5, 'w1@outer w2@outer', { type: 'multipolygon' }),
    Rel(6, 'w2@from n3@via w1@to', { type: 'restriction', restriction: 'no_left_turn' }),
  ];

  it('gives back the original road and every relation on it', () => {
    const d = town(Rel(1, 'w4 w2'), ...other());
    let ids: number[] = [];
    expect(
      edit(d, tx => {
        ids = splitWay(tx, 1, [1]);
        set(tx, 1, `w4 w${ids[0]} w2`);
      }),
    ).toEqual([]);
    expect(d.edits.size).toBeGreaterThan(5);
    expect(edit(d, tx => set(tx, 1, 'w4 w2'))).toEqual([1]);
    expect([...d.edits.keys()]).toEqual([]);
    d.undo();
    expect(d.way(ids[0])!.nodes).toEqual([2, 3]);
    expect(ways(d, 1)).toEqual([4, ids[0], 2]);
    d.redo();
    expect(d.way(1)!.nodes).toEqual([2, 3, 4, 5]);
  });
  it('also when the route comes to use the whole road', () => {
    const d = town(Rel(1, 'w4 w2'), ...other());
    let ids: number[] = [];
    edit(d, tx => {
      ids = splitWay(tx, 1, [1]);
      set(tx, 1, `w4 w${ids[0]} w2`);
    });
    expect(edit(d, tx => set(tx, 1, `w5 w${ids[1]} w${ids[0]} w4`))).toEqual([1]);
    expect(ways(d, 1)).toEqual([5, 1, 4]);
    expect([...d.edits.keys()]).toEqual(['r1']);
  });
  it('puts only those parts together that are always used together', () => {
    const d = town(Rel(1, 'w4 w2'), Rel(2, 'w4 w3'), ...other().slice(1));
    let ids: number[] = [];
    edit(d, tx => {
      ids = splitWay(tx, 1, [1, 2]);
      set(tx, 1, `w4 w${ids[0]} w2`);
      set(tx, 2, `w4 w${ids[0]} w${ids[1]} w3`);
    });
    edit(d, tx => set(tx, 1, 'w4'));
    expect(ways(d, 2).length).toBe(3);
    expect(d.way(ways(d, 2)[1])!.nodes).toEqual([2, 3, 4]);
    expect(piecesOf(d, d.origins.get('w1') as OsmWay)!.length).toBe(2);
    edit(d, tx => set(tx, 2, 'w4'));
    expect([...d.edits.keys()].sort()).toEqual(['r1', 'r2']);
  });
  it('keeps a split while another route uses one part, or when the parts have different tags', () => {
    for (const how of ['route', 'tags']) {
      const d = town(Rel(1, 'w4 w2'), Rel(2, 'w4 w1 w5'));
      let ids: number[] = [];
      edit(d, tx => {
        ids = splitWay(tx, 1, [1]);
        set(tx, 1, `w4 w${ids[0]} w2`);
        if (how === 'route') set(tx, 2, `w4 w${ids[0]}`);
        else tx.tags('way', ids[0], t => ({ ...t, surface: 'asphalt' }));
      });
      expect(edit(d, tx => set(tx, 1, 'w4'))).toEqual([]);
      expect(d.way(ids[0])!.nodes).toEqual([2, 3]);
    }
  });
  it('sees a route that uses only the part with the old number, though it reads the same as in OSM', () => {
    const d = town(Rel(1, 'w4 w2'), Rel(2, 'w1 w5'));
    let ids: number[] = [];
    edit(d, tx => {
      ids = splitWay(tx, 1, [1]);
      set(tx, 1, `w4 w${ids[0]} w2`);
      set(tx, 2, 'w1 w5');
    });
    expect(ids[1]).toBe(1);
    expect(d.edits.has('r2')).toBe(false);
    expect(edit(d, tx => set(tx, 1, 'w4 w2'))).toEqual([]);
    expect(d.way(1)!.nodes).toEqual([3, 4, 5]);
  });
  it('leaves a split made by hand until a route has used it', () => {
    const d = town(Rel(1, 'w4 w1 w5'));
    let ids: number[] = [];
    edit(d, tx => {
      ids = splitWay(tx, 1, [1]);
    });
    expect(edit(d, tx => tx.tags('relation', 1, t => ({ ...t, ref: '9' })))).toEqual([]);
    edit(d, tx => set(tx, 1, `w4 w${ids[0]}`));
    expect(edit(d, tx => set(tx, 1, 'w4'))).toEqual([1]);
  });
  it('on random roads and routes ends where it began', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed),
        d = town(Rel(1, 'w4'), ...other()),
        at = [1, 2].filter(() => rand() < 0.7);
      if (!at.length) continue;
      let ids: number[] = [];
      edit(d, tx => {
        ids = splitWay(tx, 1, at);
        const from = Math.floor(rand() * ids.length);
        set(tx, 1, `w4 w${ids[from]}`);
      });
      edit(d, tx => set(tx, 1, 'w4'));
      const left = piecesOf(d, d.origins.get('w1') as OsmWay)!.length;
      // The only route that used a part is gone, so what is left was never needed.
      if (left === 1) expect([...d.edits.keys()], `seed ${seed}`).toEqual([]);
      else expect(at.length).toBe(2);
      for (const i of [2, 3, 4, 5])
        expect(coverage(d, d.relation(i)!)).toEqual(coverage(town(...other()), town(...other()).relation(i)!));
    }
  });
});

describe('splitting a road where it has no point', () => {
  const straight = (...rel: Parameters<typeof Rel>[]) =>
    world(N(1, 0, 0), N(2, 10, 0), N(3, 20, 0), W(10, [1, 2]), W(11, [2, 3]), ...rel.map(r => Rel(...r)));
  it('adds the point on the line and updates every relation, in one change', () => {
    const d = straight([1, 'w10 w11'], [2, 'w11 w10'], [3, 'w10@outer', { type: 'multipolygon' }]);
    expect(planPlaces(d, 10, [[0.004, 0.0002]])).toEqual({ at: [], fresh: [[0.004, 0]] });
    expect(d.edits.size).toBe(0); // only asked so far
    const ids = d.change('x', tx => splitAtPlaces(tx, 10, [[0.004, 0.0002]]));
    expect(ids).toHaveLength(2);
    const node = d.way(ids[0])!.nodes.at(-1)!;
    expect(d.coord(node)).toEqual([0.004, 0]);
    expect(d.node(node)!.tags).toEqual({});
    expect(d.way(ids[1])!.nodes[0]).toBe(node);
    expect([ways(d, 1), ways(d, 2), ways(d, 3)]).toEqual([[...ids, 11], [11, ...ids.slice().reverse()], ids]);
    expect(d.past).toHaveLength(1);
    d.undo();
    expect(d.edits.size).toBe(0);
  });
  it('takes a point that is there already, and refuses the end of a road', () => {
    const d = world(N(1, 0, 0), N(2, 10, 0), N(3, 20, 0), W(10, [1, 2, 3]));
    expect(planPlaces(d, 10, [[0.01, 0.0000001]])).toEqual({ at: [1], fresh: [] });
    expect(planPlaces(d, 10, [[-0.001, 0]])).toBeNull();
  });
  it('cuts a loop at two places without points', () => {
    const d = world(
      ...[N(1, 0, 0), N(2, 10, 0), N(3, 10, 10), N(4, 0, 10), N(5, -5, 0)],
      W(10, [1, 2, 3, 4, 1]),
      W(11, [5, 1]),
      Rel(1, 'w11 w10'),
    );
    expect(planPlaces(d, 10, [[0.005, 0]])).toBeNull();
    const ids = d.change('x', tx =>
      splitAtPlaces(tx, 10, [
        [0.005, 0],
        [0.005, 0.01],
      ]),
    );
    expect(ids).toHaveLength(3); // also where the route comes on to it
    expect(ids.flatMap(i => d.way(i)!.nodes.slice(1))).toHaveLength(6);
    expect(new Set(ways(d, 1))).toEqual(new Set([11, ...ids]));
  });
});
