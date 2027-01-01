import { MODES } from '../model/modes';
import { setPath } from '../model/paths';
import { Router } from '../model/router';
import { Dataset, type Incoming } from '../osm/dataset';
import type { Member, OsmElement, Tags } from '../osm/types';

/** An invented town at 0°N 0°E, built so that every kind of flaw the editor handles occurs somewhere. */
export function buildTown(): Incoming[] {
  const els: OsmElement[] = [],
    ds = new Dataset();
  let nid = 1000,
    wid = 1000,
    rid = 100;
  const add = (e: OsmElement) => {
    e.version = 3;
    e.user = 'sample';
    e.timestamp = '2026-01-01T00:00:00Z';
    els.push(e);
    return e.id;
  };
  const node = (x: number, y: number, tags?: Tags) =>
    add({ type: 'node', id: nid++, lon: +x.toFixed(7), lat: +y.toFixed(7), tags });
  const way = (nodes: number[], tags: Tags) => add({ type: 'way', id: wid++, nodes, tags });
  const COLS = 11,
    ROWS = 8,
    DX = 0.0031,
    DY = 0.0025;
  const pt = (i: number, j: number): [number, number] => {
    const x = i - (COLS - 1) / 2,
      y = j - (ROWS - 1) / 2;
    return [(x + 0.14 * Math.sin(y * 1.1) + 0.05 * y) * DX, (y + 0.22 * Math.sin(x * 0.7) - 0.02 * x * y * 0.5) * DY];
  };
  const cross = Array.from({ length: COLS }, (_, i) => Array.from({ length: ROWS }, (_, j) => node(...pt(i, j))));
  const H = [
    'Harbour Road',
    'Mill Lane',
    'Station Street',
    'Orchard Row',
    'High Street',
    'Museum Street',
    'Park Avenue',
    'Northern Way',
  ];
  const V = [
    'West Gate',
    'Weaver Street',
    'Chapel Street',
    'Linden Street',
    'School Lane',
    'Central Avenue',
    'Market Street',
    'Bridge Street',
    'College Road',
    'Garden Street',
    'East Gate',
  ];
  const hw = (big: boolean): Tags => ({ highway: big ? 'secondary' : 'residential' });
  const curve = (a: [number, number], b: [number, number], k: number) =>
    node(a[0] * (1 - k) + b[0] * k, a[1] * (1 - k) + b[1] * k);
  // Long ways of three blocks, so that a route turning off has to split them.
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS - 1; i += 3) {
      const n: number[] = [cross[i][j]];
      for (let k = i; k < Math.min(i + 3, COLS - 1); k++) n.push(curve(pt(k, j), pt(k + 1, j), 0.5), cross[k + 1][j]);
      way(n, { ...hw([2, 4, 6].includes(j)), name: H[j], ...(j === 3 ? { oneway: 'yes' } : {}) });
    }
  for (let i = 0; i < COLS; i++)
    for (let j = 0; j < ROWS - 1; j += 2) {
      const n: number[] = [cross[i][j]];
      for (let k = j; k < Math.min(j + 2, ROWS - 1); k++) n.push(curve(pt(i, k), pt(i, k + 1), 0.5), cross[i][k + 1]);
      way(n, { ...hw([0, 5, 10].includes(i)), name: V[i], ...(i === 7 ? { oneway: 'yes' } : {}) });
    }
  // Tram line between the streets, with its own stops.
  const rail = Array.from({ length: 21 }, (_, k) => {
    const p = pt(k / 2, 5.45 + 0.35 * Math.sin(k / 3));
    return node(
      p[0],
      p[1],
      k % 4 === 2
        ? { railway: 'tram_stop', public_transport: 'stop_position', tram: 'yes', name: V[k / 2] }
        : undefined,
    );
  });
  const rails = [0, 5, 10, 15].map(k => way(rail.slice(k, k + 6), { railway: 'tram' }));
  // Bus stops on both kerbs.
  const stop = new Map<string, number>();
  const kerb = 0.00009;
  for (const j of [0, 2, 4, 6])
    for (let i = 0; i < COLS - 1; i++) {
      const a = pt(i, j),
        b = pt(i + 1, j),
        x = a[0] * 0.65 + b[0] * 0.35,
        y = a[1] * 0.65 + b[1] * 0.35,
        name = `${H[j].split(' ')[0]} / ${V[i].split(' ')[0]}`;
      for (const [s, d] of [
        ['E', -1],
        ['W', 1],
      ] as const)
        stop.set(
          `h${j}.${i}${s}`,
          node(x + (s === 'W' ? 0.0002 : 0), y + d * kerb, {
            highway: 'bus_stop',
            public_transport: 'platform',
            bus: 'yes',
            name,
          }),
        );
    }
  for (const i of [0, 5, 10, 2])
    for (let j = 0; j < ROWS - 1; j++) {
      const a = pt(i, j),
        b = pt(i, j + 1),
        x = a[0] * 0.6 + b[0] * 0.4,
        y = a[1] * 0.6 + b[1] * 0.4,
        name = `${V[i]} ${j + 1}`;
      for (const [s, d] of [
        ['N', 1],
        ['S', -1],
      ] as const)
        stop.set(
          `v${i}.${j}${s}`,
          node(x + d * kerb, y + (s === 'S' ? 0.0002 : 0), {
            highway: 'bus_stop',
            public_transport: 'platform',
            bus: 'yes',
            name,
          }),
        );
    }
  // East of the town a road leads over a roundabout to a village with a street that comes back to itself.
  const [ex, ey] = pt(COLS - 1, 4),
    round = Array.from({ length: 12 }, (_, i) =>
      node(ex + 0.0031 - 0.00035 * Math.cos((i * Math.PI) / 6), ey - 0.00035 * Math.sin((i * Math.PI) / 6)),
    );
  way([...round.slice(5), ...round.slice(0, 6)], { highway: 'secondary', junction: 'roundabout' });
  way([cross[COLS - 1][4], node(ex + 0.0014, ey + 0.00012), round[0]], { highway: 'secondary', name: 'Airport Road' });
  way([round[3], node(ex + 0.0031, ey - 0.0022)], { highway: 'residential', name: 'Quarry Lane' });
  way([round[9], node(ex + 0.0031, ey + 0.0022)], { highway: 'residential', name: 'Hill Road' });
  const green = Array.from({ length: 10 }, (_, i) =>
    node(ex + 0.0067 - 0.0011 * Math.cos((i * Math.PI) / 5), ey - 0.0009 * Math.sin((i * Math.PI) / 5)),
  );
  way([round[6], node(ex + 0.0045, ey - 0.0001), green[0]], { highway: 'secondary', name: 'Airport Road' });
  way([...green.slice(4), ...green.slice(0, 5)], { highway: 'residential', name: 'Village Green' });
  ds.load(els, 'api');
  ds.newId = () => wid++; // pieces of split roads are ordinary sample roads
  ds.parentsComplete();
  const spoilers: (() => void)[] = [];
  const seq = (s: string) =>
    s.split(' ').map(k => {
      const v = stop.get(k);
      if (!v) throw new Error('no stop ' + k);
      return v;
    });
  const nameOf = (id: number) => ds.node(id)?.tags?.name ?? '';
  const plat = (ids: number[]): Member[] => ids.map(ref => ({ type: 'node', ref, role: 'platform' }));
  const route = (ref: string, stops: string, extra: Tags = {}, spoil: (m: Member[]) => Member[] = m => m): number => {
    const ids = seq(stops),
      id = rid++,
      from = nameOf(ids[0]),
      to = nameOf(ids.at(-1)!),
      kind = extra.route ?? 'bus';
    const tags: Tags = {
      type: 'route',
      route: kind,
      ref,
      name: `${MODES.find(m => m.id === kind)!.label} ${ref}: ${from} => ${to}`,
      from,
      to,
      operator: 'Town Transit',
      network: 'Null Island',
      'public_transport:version': '2',
      ...extra,
    };
    const r = new Router(ds, MODES[0]).through(ids.map(i => ({ at: ds.coord(i)!, node: i })));
    if (!('path' in r)) throw new Error(`sample route ${ref} fails at ${r.failedAt}`);
    ds.change('sample', tx => {
      tx.put({ type: 'relation', id, tags, members: plat(ids) });
      setPath(tx, id, r.path);
    });
    spoilers.push(() => ds.change('spoil', tx => tx.members(id, spoil)));
    return id;
  };
  const master = (ref: string, ids: number[], extra: Tags = {}) =>
    add({
      type: 'relation',
      id: rid++,
      tags: {
        type: 'route_master',
        route_master: 'bus',
        ref,
        name: `Bus ${ref}`,
        'name:de': `Buslinie ${ref}`,
        operator: 'Town Transit',
        network: 'Null Island',
        ...extra,
      },
      members: ids.map(ref => ({ type: 'relation', ref, role: '' })),
    });
  const E = (j: number, a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, k) => `h${j}.${a + k}E`).join(' ');
  const Wst = (j: number, a: number, b: number) =>
    Array.from({ length: a - b + 1 }, (_, k) => `h${j}.${a - k}W`).join(' ');
  master('1', [route('1', E(4, 0, 9), { colour: '#d1495b' }), route('1', Wst(4, 9, 0), { colour: '#d1495b' })], {
    colour: '#d1495b',
  });
  master(
    '2',
    [
      route('2', `${E(2, 0, 4)} v5.2N v5.3N v5.4N v5.5N ${E(6, 5, 9)}`, { colour: '#1d7874' }),
      route('2', `${Wst(6, 9, 5)} v5.5S v5.4S v5.3S v5.2S ${Wst(2, 4, 0)}`, { colour: '#1d7874' }),
    ],
    { colour: '#1d7874' },
  );
  // 3: a piece of the path is missing and the operator is spelled differently.
  route('3', `v0.0N v0.1N v0.2N v0.3N ${E(4, 0, 4)}`, { operator: 'Town transit' }, m => {
    const w = m.filter(x => x.type === 'way');
    return m.filter(x => x !== w[1]);
  });
  // 4: stops at the bottom, old roles, no names, color instead of colour.
  route('4', `${E(0, 0, 9)} v10.0N v10.1N v10.2N`, { color: '#8a5a00', from: '', to: '' }, m => [
    ...m.filter(x => x.type === 'way').map(x => ({ ...x, role: 'route' })),
    ...m.filter(x => x.type === 'node').map((x, i) => ({ ...x, role: i % 2 ? 'stop' : '' })),
  ]);
  // 5: ways listed in a jumbled order.
  route('5', `v2.0N v2.1N v2.2N v2.3N ${E(4, 2, 7)}`, { colour: '#6a4c93' }, m => {
    const s = m.filter(x => x.type === 'node'),
      w = m.filter(x => x.type === 'way');
    return [...s, ...w.slice(2), ...w.slice(0, 2)];
  });
  route('10', `${E(4, 0, 3)} v5.4N v5.5N ${E(6, 5, 8)}`, { route: 'trolleybus', colour: '#00857a' });
  route('M8', `v10.0N v10.2N v10.4N v10.5N ${Wst(6, 9, 6)}`, { route: 'share_taxi', operator: 'Island Vans' }, m =>
    m.filter((x, i) => x.type !== 'node' || i !== 1),
  );
  // 7: both directions in one relation.
  const west = (w: OsmElement) => (w.type === 'way' ? Math.min(...w.nodes.map(n => ds.coord(n)![0])) : 0);
  const v1 = [...seq(E(6, 0, 6)), ...seq(Wst(6, 6, 0))];
  const park = [...ds.all('way')].filter(e => e.tags?.name === 'Park Avenue').sort((a, b) => west(a) - west(b));
  add({
    type: 'relation',
    id: rid++,
    tags: { type: 'route', route: 'bus', ref: '7', name: 'Bus 7', operator: 'Town Transit', network: 'Null Island' },
    members: [
      ...v1.map((ref, i): Member => ({ type: 'node', ref, role: i < 7 ? 'forward:stop' : 'backward:stop' })),
      ...park.map((e): Member => ({ type: 'way', ref: e.id, role: '' })),
    ],
  });
  add({
    type: 'relation',
    id: rid++,
    tags: {
      type: 'route',
      route: 'tram',
      ref: 'T1',
      name: 'Tram T1: Weaver Street => Garden Street',
      from: 'Weaver Street',
      to: 'Garden Street',
      operator: 'Town Transit',
      network: 'Null Island',
      colour: '#c8102e',
      'public_transport:version': '2',
    },
    members: [
      ...rail.filter(n => ds.node(n)?.tags).map((ref): Member => ({ type: 'node', ref, role: 'stop' })),
      ...rails.map((ref): Member => ({ type: 'way', ref, role: '' })),
    ],
  });
  spoilers.forEach(f => f());
  const out = [
    ...els.filter(e => e.type === 'relation'),
    ...ds.all('node'),
    ...ds.all('way'),
    ...ds.all('relation'),
  ].map(e => ({ ...e, version: 3, user: 'sample', timestamp: '2026-01-01T00:00:00Z' }));
  for (const e of out) for (const k of Object.keys(e.tags ?? {})) if (!e.tags![k]) delete e.tags![k];
  return out;
}
