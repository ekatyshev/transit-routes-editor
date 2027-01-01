import { describe, expect, it } from 'vitest';
import { type CopyFile, type Env, type Pending, plan, run } from '../src/sandbox/copy';

const file = (): CopyFile => ({
  format: 'osm-sandbox-copy/1',
  title: 'Test',
  source: '',
  license: '',
  stages: [
    {
      name: 'a',
      nodes: [
        [-1, 41.7, 44.8],
        [-2, 41.71, 44.81, { name: 'A & "B"' }],
        [-3, 41.72, 44.82],
      ],
      ways: [[-4, [-1, 7, -2], { highway: 'service' }]],
      relations: [
        [
          -5,
          [
            ['w', -4, ''],
            ['n', -2, 'stop'],
          ],
          { type: 'route' },
        ],
      ],
    },
    { name: 'b', nodes: [], ways: [[-6, [-3, -1], { highway: 'path' }]], relations: [] },
  ],
});
/** A small OSM server: uploads are all or nothing, ids count up. `fault` can disturb one request. */
function server(
  fault: (path: string, n: number) => 'lose-request' | 'lose-answer' | number | undefined = () => undefined,
) {
  const els = new Map<string, { attrs: string; body: string }>(),
    cs = new Map<number, { open: boolean; made: string[] }>();
  let id = 1000,
    uploads = 0,
    pending: Pending | undefined;
  const ids: number[][] = [],
    waits: string[] = [];
  let now = 0;
  const env: Env = {
    comment: 'x',
    now: () => now,
    progress: () => {},
    wait: async (ms, why) => {
      if (ms) {
        waits.push(why);
        now += ms;
      }
    },
    store: {
      done: async () => structuredClone(ids),
      finish: async (p, v) => {
        ids[p] = v;
      },
      pending: async () => pending,
      setPending: async p => {
        pending = p;
      },
    },
    async send(path, method, body) {
      const f = path.endsWith('/upload') ? fault(path, uploads++) : undefined;
      if (f === 'lose-request') throw new TypeError('network');
      if (typeof f === 'number') return { status: f, text: '' };
      if (path === '/changeset/create') {
        cs.set(++id, { open: true, made: [] });
        return { status: 200, text: String(id) };
      }
      const c = cs.get(Number(path.split('/')[2]))!;
      if (path.endsWith('/close')) {
        const was = c.open;
        c.open = false;
        return { status: was ? 200 : 409, text: '' };
      }
      if (path.endsWith('/download'))
        return {
          status: 200,
          text: `<osmChange>${[...c.made]
            .reverse()
            .map(k => `<create><${k.split(' ')[0]} id="${k.split(' ')[1]}" ${els.get(k)!.attrs}></create>`)
            .join('')}</osmChange>`,
        };
      if (method === 'GET')
        return {
          status: 200,
          text: `<osm><changeset id="1" open="${c.open}" changes_count="${c.made.length}"/></osm>`,
        };
      if (!c.open) return { status: 409, text: 'closed' };
      const map = new Map<string, number>(),
        rows: string[] = [];
      for (const [, type, attrs, inner] of body!.matchAll(/<(node|way|relation) ([^>]*)>(.*?)<\/\1>/g)) {
        const old = attrs.match(/id="(-\d+)"/)![1],
          nid = ++id;
        const fixed = inner.replace(/ref="(-?\d+)"/g, (_m, r) => {
          const v = Number(r) < 0 ? map.get(r) : Number(r);
          if (!v) throw new Error('bad ref ' + r);
          return `ref="${v}"`;
        });
        map.set(old, nid);
        els.set(`${type} ${nid}`, { attrs: attrs.replace(/ ?\bid="[^"]*"/, ''), body: fixed });
        c.made.push(`${type} ${nid}`);
        rows.push(`<${type} old_id="${old}" new_id="${nid}" new_version="1"/>`);
      }
      if (f === 'lose-answer') throw new TypeError('network');
      return { status: 200, text: `<diffResult>${rows.join('')}</diffResult>` };
    },
  };
  return { env, els, waits, ids };
}
const check = (s: ReturnType<typeof server>) => {
  const of = (t: string) => [...s.els].filter(([k]) => k.startsWith(t));
  expect([of('node').length, of('way').length, of('relation').length]).toEqual([3, 2, 1]);
  const node = (lat: string) =>
    of('node')
      .find(([, e]) => e.attrs.includes(`lat="${lat}"`))![0]
      .split(' ')[1];
  const w = of('way').find(([, e]) => e.body.includes('service'))!,
    p = of('way').find(([, e]) => e.body.includes('path'))!;
  expect(w[1].body).toContain(`<nd ref="${node('41.7')}"/><nd ref="7"/><nd ref="${node('41.71')}"/>`);
  expect(p[1].body).toContain(`<nd ref="${node('41.72')}"/><nd ref="${node('41.7')}"/>`);
  expect(of('relation')[0][1].body).toContain(`<member type="way" ref="${w[0].split(' ')[1]}" role=""/>`);
};

describe('copying to the practice server', () => {
  it('uploads in parts and keeps references', async () => {
    const s = server();
    await run(plan(file(), 2), s.env);
    check(s);
    expect([...s.els.values()].some(e => e.body.includes('A &#38; &#34;B&#34;'))).toBe(true);
  });
  for (const f of ['lose-request', 'lose-answer', 429, 502] as const)
    for (const at of [0, 1, 2])
      it(`survives ${f} on upload ${at + 1} without doubling anything`, async () => {
        const s = server((_p, n) => (n === at ? f : undefined));
        await run(plan(file(), 2), s.env);
        check(s);
        expect(s.waits[0]).toBe(f === 429 ? 'limit' : 'server');
      });
  it('waits out a long limit with a new changeset', async () => {
    const s = server((_p, n) => (n < 25 ? 429 : undefined));
    await run(plan(file(), 2), s.env);
    check(s);
  });
  it('continues after the tab was closed, also in the middle of an upload', async () => {
    for (const lost of ['lose-request', 'lose-answer'] as const) {
      const s = server((_p, n) => (n === 1 ? lost : undefined)),
        wait = s.env.wait;
      s.env.wait = async ms => {
        if (ms) throw new Error('closed');
      };
      await expect(run(plan(file(), 2), s.env)).rejects.toThrow('closed');
      s.env.wait = wait;
      await run(plan(file(), 2), s.env);
      check(s);
    }
  });
  it('stops on a refusal', async () => {
    const s = server((_p, n) => (n === 1 ? 412 : undefined));
    await expect(run(plan(file(), 2), s.env)).rejects.toThrow('412');
    await run(plan(file(), 2), s.env);
    check(s);
  });
  it('refuses other or damaged files', () => {
    expect(() => plan({} as CopyFile)).toThrow('not a file');
    const f = file();
    f.stages[0].ways[0][1] = [-99, -1];
    expect(() => plan(f)).toThrow('damaged');
    const g = file();
    g.stages[0].nodes[0][0] = 5;
    expect(() => plan(g)).toThrow();
  });
});
