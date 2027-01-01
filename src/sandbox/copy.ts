import { changesetXml, parseDiff } from '../osm/osc';
import type { Tags } from '../osm/types';

/**
 * Copies a prepared extract to the practice server. Only ever creates elements: nothing there is changed or deleted.
 * Negative ids are new in the file. Positive ids are elements that the practice server already has.
 */
export interface CopyFile {
  format: string;
  title: string;
  source: string;
  license: string;
  stages: {
    name: string;
    nodes: [number, number, number, Tags?][];
    ways: [number, number[], Tags][];
    relations: [number, ['n' | 'w' | 'r', number, string][], Tags][];
  }[];
}
export interface Item {
  id: number;
  xml: (real: (id: number) => number, changeset: number) => string;
  at?: [number, number];
}
export interface Part {
  stage: number;
  items: Item[];
}

const x = (s: string | number) =>
  String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"'\n\r\t]/g, c => `&#${c.charCodeAt(0)};`);
const tagXml = (t: Tags = {}) =>
  Object.entries(t)
    .map(([k, v]) => `<tag k="${x(k)}" v="${x(v)}"/>`)
    .join('');
const LONG = { n: 'node', w: 'way', r: 'relation' } as const;

export function plan(f: CopyFile, size = 5000): Part[] {
  if (f?.format !== 'osm-sandbox-copy/1' || !Array.isArray(f.stages))
    throw new Error('This is not a file prepared for the practice server');
  const parts: Part[] = [],
    known = new Set<number>();
  const need = (id: number) => {
    if (id < 0 && !known.has(id)) throw new Error(`The file is damaged: element ${id} is used before it is created`);
  };
  f.stages.forEach((s, stage) => {
    const items: Item[] = [];
    for (const [id, lat, lon, tags] of s.nodes) {
      known.add(id);
      items.push({
        id,
        at: [lat, lon],
        xml: (_r, c) => `<node id="${id}" changeset="${c}" lat="${lat}" lon="${lon}">${tagXml(tags)}</node>`,
      });
    }
    for (const [id, refs, tags] of s.ways) {
      refs.forEach(need);
      known.add(id);
      items.push({
        id,
        xml: (r, c) =>
          `<way id="${id}" changeset="${c}">${refs.map(n => `<nd ref="${r(n)}"/>`).join('')}${tagXml(tags)}</way>`,
      });
    }
    for (const [id, ms, tags] of s.relations) {
      ms.forEach(m => need(m[1]));
      known.add(id);
      items.push({
        id,
        xml: (r, c) =>
          `<relation id="${id}" changeset="${c}">${ms.map(m => `<member type="${LONG[m[0]]}" ref="${r(m[1])}" role="${x(m[2])}"/>`).join('')}${tagXml(tags)}</relation>`,
      });
    }
    if (items.some(i => !(i.id < 0))) throw new Error('The file may only add new elements');
    for (let i = 0; i < items.length; i += size) parts.push({ stage, items: items.slice(i, i + size) });
  });
  return parts;
}

export interface Reply {
  status: number;
  text: string;
}
export interface Pending {
  part: number;
  changeset: number;
  at: number;
}
export interface Store {
  /** Ids the server gave to the items of each finished part, in the order of the items. */
  done(): Promise<number[][]>;
  finish(part: number, ids: number[]): Promise<void>;
  pending(): Promise<Pending | undefined>;
  setPending(p: Pending | undefined): Promise<void>;
}
export interface Env {
  /** Rejects when there was no answer at all. */
  send(path: string, method: string, body?: string): Promise<Reply>;
  store: Store;
  /** Must reject once the user has asked to stop. */
  wait(ms: number, why: 'limit' | 'server'): Promise<void>;
  progress(partsDone: number): void;
  now(): number;
  comment: string;
}
const MIN = 60000;
const ok = (r: Reply, what: string) => {
  if (r.status !== 200) throw new Error(`${what}: the practice server answered ${r.status} ${r.text.slice(0, 300)}`);
  return r.text;
};

/** Ids of an upload whose answer was lost. Uploads are all or nothing, and ids are given out in the order of the items. */
export function idsFromChange(xml: string, items: Item[]): number[] {
  const out: number[] = [],
    at = new Map<number, [number, number]>();
  for (const type of ['node', 'way', 'relation']) {
    const ids = [...xml.matchAll(new RegExp(`<${type}\\s([^>]*)>`, 'g'))].map(m => {
      const n = (k: string) => Number(m[1].match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`))?.[1]),
        id = n('id');
      if (type === 'node') at.set(id, [n('lat'), n('lon')]);
      return id;
    });
    out.push(...ids.sort((a, b) => a - b));
  }
  const same =
    out.length === items.length &&
    items.every(
      (it, i) => !it.at || (at.has(out[i]) && it.at.every((v, k) => Math.abs(v - at.get(out[i])![k]) < 2e-7)),
    );
  if (!same) throw new Error('An interrupted upload could not be matched with the file');
  return out;
}

export async function run(parts: Part[], env: Env): Promise<void> {
  const real = new Map<number, number>(),
    done = await env.store.done();
  const learn = (i: number, ids: number[]) => parts[i].items.forEach((it, k) => real.set(it.id, ids[k]));
  done.forEach((ids, i) => learn(i, ids));
  const resolve = (id: number) => real.get(id) ?? id;
  /** An answer, or a retry for as long as the server is unreachable. Only for requests that can safely be repeated. */
  const patient = async (path: string, method: string, body?: string): Promise<Reply> => {
    for (let n = 0; ; n++) {
      const r = await env.send(path, method, body).catch(() => null);
      if (r && r.status < 500 && r.status !== 429) return r;
      await env.wait(Math.min(5, 2 ** n / 2) * MIN, 'server');
    }
  };
  /** Settle an upload that may or may not have arrived. */
  const settle = async (p: Pending): Promise<number[] | null> => {
    await patient(`/changeset/${p.changeset}/close`, 'PUT'); // from here on a late upload is refused
    const info = ok(await patient(`/changeset/${p.changeset}`, 'GET'), 'Checking an interrupted upload');
    if (/\sopen="true"/.test(info))
      throw new Error(`Changeset ${p.changeset} could not be closed. Continue in a few minutes`);
    const n = Number(info.match(/\schanges_count="(\d+)"/)?.[1]);
    if (Number.isNaN(n)) throw new Error('The practice server gave an unexpected answer about an interrupted upload');
    return n
      ? idsFromChange(
          ok(await patient(`/changeset/${p.changeset}/download`, 'GET'), 'Checking an interrupted upload'),
          parts[p.part].items,
        )
      : null;
  };
  const finish = async (i: number, ids: number[]) => {
    await env.store.finish(i, ids);
    await env.store.setPending(undefined);
    learn(i, ids);
    env.progress(i + 1);
  };

  let next = done.length;
  const left = await env.store.pending();
  if (left && left.part < next) await env.store.setPending(undefined);
  else if (left) {
    const ids = await settle(left);
    if (ids) await finish(next++, ids);
    else await env.store.setPending(undefined);
  }
  env.progress(next);

  while (next < parts.length) {
    await env.wait(0, 'server');
    const made = ok(
      await patient(
        '/changeset/create',
        'PUT',
        changesetXml({
          comment: `${env.comment} (${next + 1}/${parts.length})`,
          created_by: 'TREdi',
          source: 'openstreetmap.org',
        }),
      ),
      'Opening a changeset',
    );
    const p: Pending = { part: next, changeset: Number(made), at: env.now() };
    if (!p.changeset) throw new Error('The practice server did not give a changeset number');
    await env.store.setPending(p);
    const body = `<osmChange version="0.6" generator="TREdi"><create>${parts[next].items.map(i => i.xml(resolve, p.changeset)).join('')}</create></osmChange>`;
    // A changeset closes by itself after an hour without uploads.
    while (env.now() - p.at < 50 * MIN) {
      const r = await env.send(`/changeset/${p.changeset}/upload`, 'POST', body).catch(() => null);
      if (r?.status === 429) {
        await env.wait(5 * MIN, 'limit');
        continue;
      }
      if (r?.status === 200) {
        const rows = new Map(parseDiff(r.text).map(d => [d.old, d.id]));
        const ids = parts[next].items.map(i => rows.get(i.id));
        if (ids.every(i => i !== undefined)) {
          await finish(next++, ids as number[]);
          await env.send(`/changeset/${p.changeset}/close`, 'PUT').catch(() => null);
          break;
        }
      } else if (r && r.status < 500) {
        await env.send(`/changeset/${p.changeset}/close`, 'PUT').catch(() => null);
        await env.store.setPending(undefined);
        ok(r, 'Uploading');
      }
      // No answer, a server error, or an answer cut short.
      await env.wait(MIN / 2, 'server');
      const ids = await settle(p);
      if (ids) await finish(next++, ids);
      else await env.store.setPending(undefined);
      break;
    }
  }
}
