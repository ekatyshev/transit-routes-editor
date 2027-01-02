import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';
import { DemoBackend } from '../src/demo/backend';
import { splitWay, unsureTurns } from '../src/model/split';
import { Dataset } from '../src/osm/dataset';
import type { Member, OsmElement, OsmRelation, Tags } from '../src/osm/types';
import { N, Rel, W, world } from './helpers';

const turnRole = (x: Member) => x.type === 'way' && (x.role === 'from' || x.role === 'to');
const show = (d: Dataset, id: number) =>
  d
    .relation(id)
    ?.members.map(x => `${x.type[0]}${x.ref}${x.role && '@' + x.role}`)
    .join(' ');

/** Real relations from eleven cities (test/data, © OpenStreetMap contributors, ODbL), long ones cut down to the surroundings of the split road. */
interface City {
  split: number[];
  nodes: [number, number, number][];
  ways: [number, number[], Tags][];
  relations: [number, ['n' | 'w' | 'r', number, string][], Tags][];
}
const cities = (
  JSON.parse(gunzipSync(readFileSync(new URL('./data/cities.json.gz', import.meta.url))).toString()) as {
    cities: Record<string, City>;
  }
).cities;
const LONG = { n: 'node', w: 'way', r: 'relation' } as const;
describe('splitting real roads keeps the relations on them', () => {
  for (const [name, c] of Object.entries(cities))
    it(name, () => {
      const d = new Dataset();
      d.load(
        [
          ...c.nodes.map(([id, lon, lat]) => ({ type: 'node', id, lon, lat, version: 1 })),
          ...c.ways.map(([id, nodes, tags]) => ({ type: 'way', id, nodes, tags, version: 1 })),
          ...c.relations.map(([id, ms, tags]) => ({
            type: 'relation',
            id,
            tags,
            version: 1,
            members: ms.map(([t, ref, role]) => ({ type: LONG[t], ref, role })),
          })),
        ] as OsmElement[],
        'api',
      );
      d.parentsComplete();
      const nodes = (x: Member) => (x.type === 'node' ? [x.ref] : (d.way(x.ref)?.nodes ?? []));
      const cover = (ms: Member[]) =>
        ms
          .flatMap(x => {
            const n = x.type === 'way' ? d.way(x.ref)?.nodes : undefined;
            return n
              ? n.slice(1).map((b, i) => `${x.role}|${Math.min(n[i], b)}-${Math.max(n[i], b)}`)
              : [`${x.role}|${x.type}${x.ref}`];
          })
          .sort();
      let turns = 0;
      for (const id of c.split) {
        const w = d.way(id)!,
          inner = w.nodes.slice(1, -1),
          rels = d.parents('way', id);
        const shared = inner.filter(n => rels.some(r => r.members.some(x => x.type === 'node' && x.ref === n)));
        for (const n of new Set([...shared, inner[0], inner[inner.length >> 1], inner.at(-1)!])) {
          const before = rels.map(r => ({ r, c: cover(r.members.filter(x => !turnRole(x))) }));
          d.change('s', tx => splitWay(tx, id, [w.nodes.indexOf(n)]));
          for (const { r, c } of before) {
            const now = d.relation(r.id)!.members,
              at = `r${r.id} w${id} n${n}`;
            expect(cover(now.filter(x => !turnRole(x))), at).toEqual(c);
            const was = r.members.filter(turnRole),
              is = now.filter(turnRole);
            if (r.members.length === 1) {
              expect(is.length).toBe(2);
              continue;
            } // a sign with nothing but "to": the junction is unknown, so both parts stay
            expect(
              is.map(x => x.role),
              at,
            ).toEqual(was.map(x => x.role)); // never one more "from" or "to"
            if (!was.length) continue;
            const via = r.members
              .filter(x => x.role === 'via' || x.role === 'intersection')
              .flatMap(x => (x.type === 'node' ? [x.ref] : (d.way(x.ref)?.nodes ?? [])));
            const others = (role: string, ms: Member[]) =>
              ms.filter(x => x.role === (role === 'from' ? 'to' : 'from')).flatMap(nodes);
            is.forEach((x, i) => {
              if (was[i].ref !== id) return;
              const meets = via.length
                ? via
                : others(
                    x.role,
                    is.filter(o => o.ref !== x.ref),
                  );
              // Only where the road reached the junction before.
              if (
                !(
                  via.length
                    ? via
                    : others(
                        x.role,
                        r.members.filter(o => o.ref !== id),
                      )
                ).some(q => w.nodes.includes(q))
              )
                return;
              expect(
                nodes(x).some(q => meets.includes(q)),
                at,
              ).toBe(true);
              turns++;
            });
          }
          d.undo();
        }
      }
      expect(d.edits.size).toBe(0);
      expect(turns).toBeGreaterThan(0);
    });
});

describe('relations of kinds that are rare or missing in the cities', () => {
  // West-east road 1-2-3-4-5; roads from 3 to the north and south, and one from 5.
  const els = [
    N(1, 0, 0),
    N(2, 1, 0),
    N(3, 2, 0),
    N(4, 3, 0),
    N(5, 4, 0),
    N(6, 2, 1),
    N(7, 2, 2),
    N(8, 2, -1),
    N(9, 4, 1),
    W(1, [1, 2, 3, 4, 5]),
    W(2, [3, 6, 7]),
    W(4, [8, 3]),
    W(5, [5, 9]),
  ];
  const cut = (rel: string, tags: Tags, node: number) => {
    const d = world(...els, Rel(1, rel, tags));
    let p: number[] = [];
    d.change('s', tx => {
      p = splitWay(tx, 1, [node - 1]);
    });
    return { p, now: show(d, 1) };
  };
  const sign = { type: 'destination_sign' };
  it('a sign or restriction without the junction keeps the part where the roads meet', () => {
    for (const tags of [sign, { type: 'restriction', restriction: 'no_left_turn' }]) {
      const a = cut('w1@from w5@to', tags, 2),
        b = cut('w5@from w1@to', tags, 4);
      expect(a.now).toBe(`w${a.p[1]}@from w5@to`);
      expect(b.now).toBe(`w5@from w${b.p[1]}@to`);
    }
  });
  it('a point listed without a role tells where the junction is', () => {
    const a = cut('n5 w1@from w5@to', { type: 'restriction', restriction: 'no_left_turn' }, 3);
    expect(a.now).toBe(`n5 w${a.p[1]}@from w5@to`);
  });
  it('roads that do not touch: the nearer part', () => {
    const a = cut('w1@from w2@to', sign, 2);
    expect(a.now).toBe(`w${a.p[1]}@from w2@to`);
  });
  it('a speed camera keeps its points and both parts of a section', () => {
    const a = cut('n2@from n4@to n6@device w1@section', { type: 'enforcement', enforcement: 'average_speed' }, 3);
    expect(a.now).toBe(`n2@from n4@to n6@device w${a.p[0]}@section w${a.p[1]}@section`);
  });
  it('bridges and tunnels keep both parts', () => {
    for (const [type, role] of [
      ['bridge', 'across'],
      ['tunnel', 'through'],
    ]) {
      const a = cut(`w1@${role}`, { type }, 3);
      expect(a.now).toBe(`w${a.p[0]}@${role} w${a.p[1]}@${role}`);
    }
  });
  it('tells which turn rules it cannot place, and only those', () => {
    const d = world(
      ...els,
      Rel(1, 'w1@from n3@via w1@to', { type: 'restriction', restriction: 'no_u_turn' }),
      Rel(2, 'w1@from n3@via w2@to', { type: 'restriction', restriction: 'no_left_turn' }),
      Rel(3, 'w1@from n5@via w5@to', { type: 'restriction', restriction: 'no_left_turn' }),
    );
    expect(unsureTurns(d, new Map([[1, [2]]]))).toEqual([1]);
    expect(unsureTurns(d, new Map([[1, [1]]]))).toEqual([]);
    expect(d.edits.size).toBe(0);
    expect(d.splitSeen.size).toBe(0);
  });
});

describe('deleting and copying a route', () => {
  const line = { type: 'route_master', route_master: 'bus' };
  const start = async (...rels: OsmElement[]) => {
    const a = new App(
      new DemoBackend(
        [N(1, 0, 0), N(2, 1, 0), N(3, 2, 0), W(1, [1, 2]), W(2, [2, 3]), Rel(1, 'w1 w2'), Rel(2, 'w2 w1'), ...rels],
        { name: 'x', id: 1 },
      ),
    );
    a.view = () => ({ bbox: [-1, -1, 1, 1], zoom: 10 });
    await a.loadView();
    return a;
  };
  const bulk = async (a: App) => {
    a.checked = new Set([1, 2]);
    await a.bulkTags({ kind: 'set', key: 'operator', value: 'X', onlyMissing: false });
    await a.open(1, false, true);
  };
  const left = (a: App) =>
    [...a.ds.all('relation')].flatMap(r =>
      (r as OsmRelation).members.filter(x => x.type === 'relation' && !a.ds.relation(x.ref)),
    );
  it('takes it out of every relation that contains it, also after a bulk edit', async () => {
    const a = await start(
      Rel(3, 'r1 r2', line),
      Rel(4, 'r1 r2', { type: 'network' }),
      Rel(5, 'r1', { type: 'superroute' }),
      Rel(6, 'r2 r1', line),
    );
    await bulk(a);
    await a.deleteRoute();
    expect([3, 4, 5, 6].map(i => show(a.ds, i))).toEqual(['r2', 'r2', '', 'r2']);
    expect(a.ds.relation(1)).toBeUndefined();
    expect(left(a)).toEqual([]);
  });
  it('a line left without routes stays with its problem, and is deleted only on request', async () => {
    const a = await start(Rel(3, 'r1', line), Rel(4, 'r3 r1 r2', { type: 'network' }));
    await bulk(a);
    await a.deleteRoute();
    expect(show(a.ds, 3)).toBe('');
    expect(show(a.ds, 4)).toBe('r3 r2');
    expect(left(a)).toEqual([]);
    expect(a.selected).toBe(3);
    expect(a.onLine).toBe(true);
    expect(a.line?.id).toBe(3);
    expect(a.editing).toBe(false);
    expect(a.emptyRows().map(r => r.id)).toEqual([3]);
    expect(a.listed).not.toContain(3);
    expect(a.issuesOf(3).map(i => i.code)).toEqual(['empty']);
    a.undo();
    expect(a.emptyRows()).toEqual([]);
    expect(a.selected).toBe(1);
    expect(a.onLine).toBe(true);
    a.redo();
    expect(a.emptyRows().map(r => r.id)).toEqual([3]);
    await a.open(3, false, true);
    await a.deleteLine(3);
    expect(a.ds.relation(3)).toBeUndefined();
    expect(show(a.ds, 4)).toBe('r2');
    expect(a.selected).toBeNull();
    expect(a.emptyRows()).toEqual([]);
    expect(left(a)).toEqual([]);
  });
  it('an empty line is found after saving, and takes a new route with its number and type', async () => {
    const a = await start(Rel(3, 'r1', { ...line, route_master: 'tram', ref: '7', operator: 'O' }));
    await a.open(1, false, true);
    await a.deleteRoute();
    await a.saving.save('c', '');
    expect(a.ds.edits.size).toBe(0);
    expect(a.emptyRows().map(r => r.id)).toEqual([3]);
    await a.newVariant();
    const id = a.selected!;
    expect(a.route!.tags).toMatchObject({ type: 'route', route: 'tram', ref: '7', operator: 'O' });
    expect(show(a.ds, 3)).toBe(`r${id}`);
    expect(a.emptyRows()).toEqual([]);
    await a.open(null);
    expect(a.ds.edits.size).toBe(0);
    expect(a.emptyRows().map(r => r.id)).toEqual([3]); // left blank, so it was never made
  });
  it('a line that was never saved goes with its last route, and one with routes cannot be deleted', async () => {
    const a = await start(Rel(3, 'r2', line));
    await a.open(1, false, true);
    const m = (await a.newMaster([1]))!;
    await a.deleteRoute();
    expect(a.ds.relation(m)).toBeUndefined();
    expect(a.emptyRows()).toEqual([]);
    await a.deleteLine(3);
    expect(show(a.ds, 3)).toBe('r2');
  });
  it('deleting a variant leaves the panel at its line, still in editing', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await a.open(1, false, true);
    await a.deleteRoute();
    expect(a.ds.relation(1)).toBeUndefined();
    expect(a.selected).toBe(2);
    expect(a.onLine).toBe(true);
    expect(a.line?.id).toBe(3);
    expect(a.editMode).toBe(true);
    const b = await start(Rel(3, 'r2', line));
    await b.open(1, false, true);
    await b.deleteRoute();
    expect(b.selected).toBeNull(); // no line, nothing left to show
  });
  it('a new variant takes the tags of its line, and both come and go in one step', async () => {
    const a = await start(Rel(3, 'r1 r2', { ...line, route_master: 'tram', ref: '7', name: 'Line 7' }));
    a.ds.load(
      [
        Rel(1, 'w1', {
          type: 'route',
          route: 'tram',
          ref: '7a',
          colour: 'red',
          from: 'A',
          to: 'B',
          name: 'Tram 7: A => B',
          note: 'x',
        }),
      ].map(r => ({ ...r, version: 9 })),
      'api',
    );
    await a.open(1);
    await a.newVariant();
    const id = a.selected!;
    expect(id).toBeLessThan(0);
    expect(a.editing).toBe(true);
    expect(show(a.ds, 3)).toBe(`r1 r2 r${id}`);
    expect(a.route!.tags).toEqual({
      type: 'route',
      route: 'tram',
      'public_transport:version': '2',
      ref: '7',
      colour: 'red',
    });
    await a.open(2);
    expect(a.ds.edits.size).toBe(0);
    expect(a.ds.relation(id)).toBeUndefined(); // left blank
  });
  it('a route without a line gets one together with its new variant', async () => {
    const a = await start(
      Rel(7, 'w1', { type: 'route', route: 'bus', ref: '5', operator: 'O', from: 'A', to: 'B', name: 'Bus 5: A => B' }),
    );
    await a.open(7);
    await a.newVariant();
    const id = a.selected!,
      m = a.line!;
    expect(m.tags).toEqual({ type: 'route_master', route_master: 'bus', ref: '5', operator: 'O', name: 'Bus 5' });
    expect(show(a.ds, m.id)).toBe(`r7 r${id}`);
    expect(a.ds.edits.size).toBe(2);
    a.undo();
    expect(a.ds.edits.size).toBe(0);
    expect(a.ds.relation(m.id)).toBeUndefined();
    await a.open(7);
    await a.newVariant();
    await a.changeTags(a.selected!, { from: 'B' });
    await a.open(7);
    expect(a.ds.edits.size).toBe(0); // it has tags, but nothing that it runs over, and its line was made only for it
    expect(a.toasts.at(-1)?.text).toBe('The new variant had no stops or ways, so it was not created');
    await a.session.bringBack();
    expect(a.editing).toBe(true);
    expect(a.route!.tags).toMatchObject({ ref: '5', from: 'B' });
    expect(a.ds.edits.size).toBe(2);
  });
  it('shows the variant that was open before when an empty one is left, and keeps one that has a stop', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await a.open(1, false, true);
    await a.newVariant();
    await a.setEditing(false);
    await new Promise(f => setTimeout(f));
    expect([a.selected, a.editMode, a.ds.edits.size]).toEqual([1, false, 0]);
    expect(a.toasts).toEqual([]);
    await a.newVariant();
    await a.open(null);
    expect(a.selected).toBe(1);
    await a.newVariant();
    const id = a.selected!;
    await a.change([id], 'x', tx => tx.members(id, () => [{ type: 'way', ref: 1, role: '' }]));
    await a.setEditing(false);
    expect(a.ds.relation(id)).toBeDefined();
  });
  it('a new route without anything is not kept either', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await a.open(2);
    await a.newRoute();
    await a.changeTags(a.selected!, { ref: '9' });
    await a.open(null);
    expect([a.selected, a.ds.edits.size]).toEqual([2, 0]);
    expect(a.toasts.at(-1)?.text).toBe('The new route had no stops or ways, so it was not created');
  });
  it('Cancel drops what was changed since Edit, and nothing from before', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await a.open(1, false, true);
    await a.changeTags(1, { note: 'kept' });
    a.setEditing(false);
    a.setEditing(true);
    await a.session.cancel();
    expect([a.editMode, a.dialog]).toEqual([false, null]); // nothing to ask about
    a.setEditing(true);
    await a.changeTags(1, { note: 'lost', from: 'X' });
    await a.open(2, false, true);
    await a.changeTags(2, { from: 'Y' });
    await a.newVariant();
    await a.session.cancel();
    expect(a.editMode).toBe(true);
    expect(a.dialog).toEqual({ kind: 'discard', all: 4, routes: 3 });
    await a.session.cancel(true);
    expect([a.editMode, a.dialog, a.selected]).toEqual([false, null, 1]);
    expect(a.ds.relation(1)!.tags!.note).toBe('kept');
    expect(a.ds.relation(1)!.tags!.from).toBeUndefined();
    expect(a.ds.edits.size).toBe(1);
    a.undo();
    expect(a.ds.relation(1)!.tags!.note).toBe('lost');
    // Changed and undone again counts as nothing.
    a.redo();
    a.setEditing(true);
    await a.changeTags(1, { note: 'again' });
    a.undo();
    await a.session.cancel();
    expect([a.editMode, a.dialog]).toEqual([false, null]);
  });
  it('Cancel also drops a new route that was made before edit mode came on', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await a.open(2);
    await a.newVariant();
    await a.session.cancel(true);
    expect([a.editMode, a.selected, a.ds.edits.size]).toEqual([false, 2, 0]);
  });
  it('counts ticked lines, not variants', async () => {
    const a = await start(Rel(3, 'r1 r2', line), Rel(7, 'w1'));
    a.checkAll([1, 2]);
    expect(a.checkedLines).toBe(1);
    a.checkAll([1, 2, 7]);
    expect(a.checkedLines).toBe(2);
    a.checkAll([7]);
    expect(a.checkedLines).toBe(1);
  });
  it('does nothing when the relations around it cannot be read', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await bulk(a);
    const n = a.ds.edits.size;
    a.backend.parents = async () => {
      throw new Error('offline');
    };
    await a.deleteRoute();
    expect(a.ds.relation(1)).toBeDefined();
    expect(a.ds.edits.size).toBe(n);
  });
  it('a copy joins the line it belongs to instead of getting a second one', async () => {
    const a = await start(Rel(3, 'r1 r2', line));
    await bulk(a);
    a.ds.base.delete('r3');
    a.ds.touch();
    await a.duplicate();
    expect([...a.ds.all('relation')].filter(r => r.tags?.type === 'route_master').map(r => r.id)).toEqual([3]);
    expect(a.ds.relation(3)!.members.length).toBe(3);
  });
});
