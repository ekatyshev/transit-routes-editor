import { describe, expect, it } from 'vitest';
import { applyGap, cutsFor, planTurn } from '../src/model/paths';
import { splitWay } from '../src/model/split';
import { linksOf, traceRoute } from '../src/model/trace';
import type { Dataset } from '../src/osm/dataset';
import { describeChanges } from '../src/osm/describe';
import type { OsmElement } from '../src/osm/types';
import { ends, label, languages, setLang, shown } from '../src/ui/lang';
import { N, Rel, W, ways, world } from './helpers';

/** Main street 1-2-3-4-5 with a side street leaving at 3, up to 7. */
const cross = (...more: OsmElement[]) =>
  world(
    ...[1, 2, 3, 4, 5].map(i => N(i, i * 2, 0)),
    N(6, 6, 2),
    N(7, 6, 4),
    N(8, 0, 0),
    N(9, 12, 0),
    N(10, 6, -2),
    W(1, [1, 2, 3, 4, 5]),
    W(2, [3, 6, 7]),
    W(3, [8, 1]),
    W(4, [5, 9]),
    W(5, [10, 3]),
    ...more,
  );
const nodes = (d: Dataset, id: number) => {
  const o: number[] = [];
  for (const l of traceRoute(d, d.relation(id)!)) for (const n of l.nodes) if (o.at(-1) !== n) o.push(n);
  return o;
};
const gaps = (d: Dataset, id: number) => traceRoute(d, d.relation(id)!).filter(l => l.gapBefore).length;
const turn = (d: Dataset, id: number, leg: number) => {
  const p = planTurn(d, d.relation(id)!, leg)!;
  expect([...cutsFor(d, p.path, false).keys()].length).toBeGreaterThan(0);
  d.change('t', tx => applyGap(tx, id, p));
  return p;
};

describe('a route that turns off partway along a road', () => {
  it('leaves, joins, or both, and keeps only what it drives', () => {
    for (const [members, leg, want] of [
      ['w3 w1 w2', 2, [8, 1, 2, 3, 6, 7]],
      ['w2 w1 w4', 1, [7, 6, 3, 4, 5, 9]],
    ] as const) {
      const d = cross(Rel(9, members));
      expect(gaps(d, 9)).toBe(1);
      expect(turn(d, 9, leg)).toMatchObject({ node: 3, legal: true });
      expect(nodes(d, 9)).toEqual(want);
      expect(gaps(d, 9)).toBe(0);
    }
    const x = world(
      ...[1, 2, 3, 4, 5].map(i => N(i, i, 0)),
      ...[11, 12, 14, 15].map(i => N(i, 3, i - 13)),
      N(20, 0, 0),
      N(21, 3, 9),
      W(1, [1, 2, 3, 4, 5]),
      W(2, [11, 12, 3, 14, 15]),
      W(3, [20, 1]),
      W(4, [15, 21]),
      Rel(9, 'w3 w1 w2 w4'),
    );
    turn(x, 9, 2);
    expect(nodes(x, 9)).toEqual([20, 1, 2, 3, 14, 15, 21]);
  });
  it('leaves every other kind of relation on the road whole', () => {
    const d = cross(
      Rel(9, 'w3 w1 w2'),
      Rel(10, 'w3 w1 w4'),
      Rel(11, 'w4 w1 w3'),
      Rel(12, 'w1@outer w4@outer', { type: 'multipolygon' }),
      Rel(13, 'w1@from n5@via w4@to', { type: 'restriction', restriction: 'no_straight_on' }),
      Rel(14, 'w3@from n1@via w1@to', { type: 'restriction', restriction: 'no_straight_on' }),
      Rel(15, 'w5@from n3@via w1@to', { type: 'restriction', restriction: 'no_left_turn' }),
      Rel(16, 'w5@from n3@via w1@to', { type: 'restriction', restriction: 'no_right_turn' }),
      Rel(17, 'w1@street', { type: 'associatedStreet' }),
    );
    turn(d, 9, 2);
    const [a, b] = [ways(d, 10)[1], ways(d, 10)[2]];
    expect([d.way(a)!.nodes, d.way(b)!.nodes]).toEqual([
      [1, 2, 3],
      [3, 4, 5],
    ]);
    expect(ways(d, 9)).toEqual([3, a, 2]);
    expect(ways(d, 10)).toEqual([3, a, b, 4]);
    expect(ways(d, 11)).toEqual([4, b, a, 3]);
    expect(ways(d, 12).sort()).toEqual([a, b, 4].sort());
    expect(ways(d, 17)).toEqual([a, b]);
    expect(ways(d, 13)).toEqual([b, 4]);
    expect(ways(d, 14)).toEqual([3, a]);
    expect(ways(d, 15)).toEqual([5, a]);
    expect(ways(d, 16)).toEqual([5, b]);
  });
  it('keeps the half with the first stop when the route starts on the road', () => {
    for (const [stop, want] of [
      [2, [1, 2, 3, 6, 7]],
      [4, [5, 4, 3, 6, 7]],
    ] as const) {
      const d = cross(N(50, stop * 2, 0.1, { highway: 'bus_stop' }), Rel(9, 'n50@platform w1 w2'));
      turn(d, 9, 1);
      expect(nodes(d, 9)).toEqual(want);
      expect(d.relation(9)!.members[0].ref).toBe(50);
    }
  });
  it('says when the turn would go against one-way, and offers nothing where roads do not meet', () => {
    const d = world(
      ...[1, 2, 3].map(i => N(i, i, 0)),
      N(4, 2, 2),
      N(5, 9, 9),
      N(6, 9, 8),
      N(8, 0, 0),
      W(1, [3, 2, 1], { highway: 'primary', oneway: 'yes' }),
      W(2, [2, 4]),
      W(3, [8, 1]),
      W(4, [5, 6]),
      Rel(9, 'w3 w1 w2 w4'),
    );
    expect(planTurn(d, d.relation(9)!, 2)).toMatchObject({ legal: false });
    expect(planTurn(d, d.relation(9)!, 3)).toBeNull();
  });
});

describe('the line beside the ways', () => {
  it('marks gaps, direction and one-way', () => {
    const d = cross(Rel(9, 'w3 w1 w2 w4')),
      l = linksOf(d, d.relation(9)!);
    expect(l.map(x => x.map(k => [k.dir, k.gap, k.first, k.last]))).toEqual([
      [[1, false, true, false]],
      [[1, false, false, false]],
      [[1, true, false, false]],
      [[1, true, false, true]],
    ]);
  });
  it('follows forward and backward roads separately', () => {
    const d = world(
      N(1, 0, 0),
      N(2, 1, 0),
      N(3, 2, 1),
      N(4, 2, -1),
      N(5, 3, 0),
      N(6, 4, 0),
      W(1, [1, 2]),
      W(2, [2, 3, 5]),
      W(3, [2, 4, 5]),
      W(4, [5, 6]),
      Rel(9, 'w1 w2@forward w3@backward w4'),
    );
    const l = linksOf(d, d.relation(9)!);
    expect(l.map(x => x.map(k => k.rail))).toEqual([[0, 1], [0], [1], [0, 1]]);
    expect(l.flat().some(k => k.gap)).toBe(false);
  });
});

describe('automatic description', () => {
  const v2 = (id: number, ms: string, ref: string, t = {}) =>
    Rel(id, ms, { type: 'route', route: 'bus', ref, 'public_transport:version': '2', ...t });
  it('names what was edited and not what a split merely touched', () => {
    const d = cross(v2(9, 'w3 w1 w2', '21'), v2(10, 'w3 w1 w4', '22'));
    turn(d, 9, 2);
    expect(describeChanges(d)).toBe('Update path of bus route 21; split 1 road to fit');
    d.change('t', tx => tx.tags('relation', 10, t => ({ ...t, operator: 'X' })));
    expect(describeChanges(d)).toBe(
      'Update path of bus route 21; update operator of bus route 22; split 1 road to fit',
    );
  });
  it('covers new, deleted, reordered and split only', () => {
    const d = cross(v2(9, 'n1@platform n2@platform w1', '3'), v2(10, 'w3 w1', '4', { from: 'A', to: 'B' }));
    d.change('x', tx => {
      tx.create({
        type: 'relation',
        tags: { type: 'route', route: 'tram', ref: '5', from: 'C', to: 'D' },
        members: [],
      });
      tx.remove('relation', 10);
      tx.members(9, m => [m[1], m[0], m[2]]);
    });
    expect(describeChanges(d)).toBe(
      'Add tram route 5 (C – D); update stops of bus route 3; delete bus route 4 (A – B)',
    );
    const e = cross(v2(9, 'w3 w1 w4', '3'));
    e.change('s', tx => splitWay(tx, 1, [2]));
    expect(describeChanges(e)).toBe('Split 1 road');
    expect(describeChanges(cross())).toBe('');
  });
  it('always fits the limit of 255 characters', () => {
    const d = world(...Array.from({ length: 300 }, (_, i) => v2(i + 1, '', 'ავტობუსი-' + i)));
    d.change('x', tx => {
      for (let i = 1; i <= 300; i++) tx.tags('relation', i, t => ({ ...t, ['k' + (i % 30)]: 'x' }));
    });
    const t = describeChanges(d);
    expect([...t].length).toBeLessThanOrEqual(255);
    expect(t.length).toBeGreaterThan(50);
  });
});

it('shows names in the chosen language and falls back to the local one', () => {
  const t = { name: 'რუსთაველი', 'name:en': 'Rustaveli', ref: '5' };
  expect(label(t)).toBe('რუსთაველი');
  setLang('en');
  expect(label(t)).toBe('Rustaveli');
  expect(shown({ name: 'x' }, 'name')).toBe('x');
  expect(label({ ref: '7' })).toBe('7');
  setLang('');
  setLang('en');
  expect(ends({ from: 'ა', to: 'ბ', 'name:en': 'Bus #344: Zemo Ponichala → Station Square' })).toBe(
    'Zemo Ponichala – Station Square',
  );
  expect(ends({ from: 'ა', to: 'ბ' })).toBe('ა – ბ');
  setLang('');
  expect(languages([t, { 'from:ru': 'a', 'to:ru': 'b', 'name:etymology:wikidata': 'Q1' }, undefined])).toEqual([
    'ru',
    'en',
  ]);
});
