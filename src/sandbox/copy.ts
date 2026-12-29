import { changesetXml, parseDiff } from '../osm/osc';
import type { Tags } from '../osm/types';

/**
 * Copies a prepared extract to the practice server. A file can ask for its area to be emptied first; what that deletes
 * is listed beforehand, for the user to confirm, and nothing outside that list is ever deleted.
 * Negative ids are new in the file. Positive ids are elements that the practice server already has.
 */
export interface CopyFile {
  /** Version 2 may have `clear`, which the first version of the page would have ignored. */
  format: string; title: string; source: string; license: string;
  /** West, south, east, north of the area to empty. */
  clear?: [number, number, number, number];
  stages: { name: string; nodes: [number, number, number, Tags?][]; ways: [number, number[], Tags][]; relations: [number, ['n' | 'w' | 'r', number, string][], Tags][] }[];
}
export interface Item { id: number; xml: (real: (id: number) => number, changeset: number) => string; at?: [number, number] }
export type Ref = ['n' | 'w' | 'r', number];
/** `stage` is -1 for deletions. */
export interface Part { stage: number; items: Item[]; remove?: Ref[] }
export interface Found { type: 'node' | 'way' | 'relation'; id: number; user?: string; lat?: number; lon?: number; nodes?: number[]; members?: { type: string; ref: number }[]; tags?: Tags }
/** What to delete now, and the bare points, which disturb nobody and can go last so that the hourly limit is spent on the copy first. */
export interface ClearList { first: Ref[]; last: Ref[]; users: [string, number][] }

export async function listArea(bbox: [number, number, number, number], get: (path: string) => Promise<Reply>): Promise<ClearList> {
  const els = new Map<string, Found>();
  const load = async ([w, s, e, n]: number[], depth = 0): Promise<void> => {
    const r = await get(`/map.json?bbox=${[w, s, e, n].map(v => v.toFixed(7)).join()}`);
    // 400 means that there is too much in the box for one answer.
    if (r.status === 400 && depth < 8) {
      const x = (w + e) / 2, y = (s + n) / 2;
      for (const b of [[w, s, x, y], [x, s, e, y], [w, y, x, n], [x, y, e, n]]) await load(b, depth + 1);
      return;
    }
    for (const el of JSON.parse(ok(r, 'Listing the area')).elements as Found[]) els.set(el.type[0] + el.id, el);
  };
  await load(bbox);
  // Only what lies entirely in the area. The server itself keeps whatever something else still uses.
  const [w, s, e, n] = bbox, all = [...els.values()], gone = new Set<string>();
  for (const x of all) if (x.type === 'node' && x.lon! >= w && x.lon! <= e && x.lat! >= s && x.lat! <= n) gone.add('n' + x.id);
  for (const x of all) if (x.type === 'way' && x.nodes!.every(i => gone.has('n' + i))) gone.add('w' + x.id);
  const rels = all.filter(x => x.type === 'relation');
  for (const x of rels) gone.add('r' + x.id);
  for (let again = true; again;) {
    again = false;
    for (const x of rels) if (gone.has('r' + x.id) && !x.members!.every(m => gone.has(m.type[0] + m.ref))) { gone.delete('r' + x.id); again = true; }
  }
  // Relations that contain others go before them.
  const order: Ref[] = [], seen = new Set<number>(), byId = new Map(rels.map(x => [x.id, x]));
  const visit = (x: Found) => {
    if (seen.has(x.id)) return;
    seen.add(x.id);
    for (const m of x.members!) { const c = m.type === 'relation' && byId.get(m.ref); if (c) visit(c); }
    if (gone.has('r' + x.id)) order.unshift(['r', x.id]);
  };
  rels.forEach(visit);
  const pick = (type: string, f: (x: Found) => boolean = () => true) => all.filter(x => x.type === type && gone.has(type[0] + x.id) && f(x)).map((x): Ref => [type[0] as 'n' | 'w', x.id]);
  const tagged = (x: Found) => Object.keys(x.tags ?? {}).length > 0, users = new Map<string, number>();
  for (const k of gone) { const u = els.get(k)!.user ?? '?'; users.set(u, (users.get(u) ?? 0) + 1); }
  return { first: [...order, ...pick('way'), ...pick('node', tagged)], last: pick('node', x => !tagged(x)), users: [...users].sort((a, b) => b[1] - a[1]) };
}

const x = (s: string | number) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"'\n\r\t]/g, c => `&#${c.charCodeAt(0)};`);
const tagXml = (t: Tags = {}) => Object.entries(t).map(([k, v]) => `<tag k="${x(k)}" v="${x(v)}"/>`).join('');
const LONG = { n: 'node', w: 'way', r: 'relation' } as const;

export function plan(f: CopyFile, clear?: Pick<ClearList, 'first' | 'last'>, size = 5000): Part[] {
  if (!/^osm-sandbox-copy\/[12]$/.test(f?.format) || !Array.isArray(f.stages)) throw new Error('This is not a file prepared for the practice server');
  const parts: Part[] = [], known = new Set<number>();
  const need = (id: number) => { if (id < 0 && !known.has(id)) throw new Error(`The file is damaged: element ${id} is used before it is created`); };
  const remove = (l: Ref[] = []) => { for (let i = 0; i < l.length; i += size) parts.push({ stage: -1, items: [], remove: l.slice(i, i + size) }); };
  remove(clear?.first);
  f.stages.forEach((s, stage) => {
    const items: Item[] = [];
    for (const [id, lat, lon, tags] of s.nodes) { known.add(id); items.push({ id, at: [lat, lon], xml: (_r, c) => `<node id="${id}" changeset="${c}" lat="${lat}" lon="${lon}">${tagXml(tags)}</node>` }); }
    for (const [id, refs, tags] of s.ways) { refs.forEach(need); known.add(id); items.push({ id, xml: (r, c) => `<way id="${id}" changeset="${c}">${refs.map(n => `<nd ref="${r(n)}"/>`).join('')}${tagXml(tags)}</way>` }); }
    for (const [id, ms, tags] of s.relations) { ms.forEach(m => need(m[1])); known.add(id); items.push({ id, xml: (r, c) => `<relation id="${id}" changeset="${c}">${ms.map(m => `<member type="${LONG[m[0]]}" ref="${r(m[1])}" role="${x(m[2])}"/>`).join('')}${tagXml(tags)}</relation>` }); }
    if (items.some(i => !(i.id < 0))) throw new Error('The file may only add new elements');
    for (let i = 0; i < items.length; i += size) parts.push({ stage, items: items.slice(i, i + size) });
  });
  remove(clear?.last);
  return parts;
}

export interface Reply { status: number; text: string }
export interface Pending { part: number; changeset: number; at: number }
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
const ok = (r: Reply, what: string) => { if (r.status !== 200) throw new Error(`${what}: the practice server answered ${r.status} ${r.text.slice(0, 300)}`); return r.text; };

/** Ids of an upload whose answer was lost. Uploads are all or nothing, and ids are given out in the order of the items. */
export function idsFromChange(xml: string, items: Item[]): number[] {
  const out: number[] = [], at = new Map<number, [number, number]>();
  for (const type of ['node', 'way', 'relation']) {
    const ids = [...xml.matchAll(new RegExp(`<${type}\\s([^>]*)>`, 'g'))].map(m => {
      const n = (k: string) => Number(m[1].match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`))?.[1]), id = n('id');
      if (type === 'node') at.set(id, [n('lat'), n('lon')]);
      return id;
    });
    out.push(...ids.sort((a, b) => a - b));
  }
  const same = out.length === items.length && items.every((it, i) => !it.at || (at.has(out[i]) && it.at.every((v, k) => Math.abs(v - at.get(out[i])![k]) < 2e-7)));
  if (!same) throw new Error('An interrupted upload could not be matched with the file');
  return out;
}

export async function run(parts: Part[], env: Env): Promise<void> {
  const real = new Map<number, number>(), done = await env.store.done();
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
    if (/\sopen="true"/.test(info)) throw new Error(`Changeset ${p.changeset} could not be closed. Continue in a few minutes`);
    const n = Number(info.match(/\schanges_count="(\d+)"/)?.[1]);
    if (Number.isNaN(n)) throw new Error('The practice server gave an unexpected answer about an interrupted upload');
    if (n && parts[p.part].remove) return [];
    return n ? idsFromChange(ok(await patient(`/changeset/${p.changeset}/download`, 'GET'), 'Checking an interrupted upload'), parts[p.part].items) : null;
  };
  /** The elements that still exist, with their current versions. */
  const current = async (refs: Ref[]) => {
    const out: string[] = [];
    for (const t of ['r', 'w', 'n'] as const) {
      const ids = refs.filter(r => r[0] === t).map(r => r[1]), v = new Map<number, number>();
      for (let i = 0; i < ids.length; i += 500) {
        const r = ok(await patient(`/${LONG[t]}s.json?${LONG[t]}s=${ids.slice(i, i + 500).join()}`, 'GET'), 'Reading what is to be deleted');
        for (const e of JSON.parse(r).elements) if (e.visible !== false) v.set(e.id, e.version);
      }
      for (const id of ids) if (v.has(id)) out.push(`<${LONG[t]} id="${id}" version="${v.get(id)}" changeset="CS"/>`);
    }
    return out;
  };
  const finish = async (i: number, ids: number[]) => { await env.store.finish(i, ids); await env.store.setPending(undefined); learn(i, ids); env.progress(i + 1); };

  let next = done.length;
  const left = await env.store.pending();
  if (left && left.part < next) await env.store.setPending(undefined);
  else if (left) { const ids = await settle(left); if (ids) await finish(next++, ids); else await env.store.setPending(undefined); }
  env.progress(next);

  while (next < parts.length) {
    await env.wait(0, 'server');
    const part = parts[next], old = part.remove && (await current(part.remove));
    if (old && !old.length) { await finish(next++, []); continue; }
    const made = ok(await patient('/changeset/create', 'PUT', changesetXml({ comment: `${old ? 'Clearing the area before: ' : ''}${env.comment} (${next + 1}/${parts.length})`, created_by: 'Transit Routes Editor', source: 'openstreetmap.org' })), 'Opening a changeset');
    const p: Pending = { part: next, changeset: Number(made), at: env.now() };
    if (!p.changeset) throw new Error('The practice server did not give a changeset number');
    await env.store.setPending(p);
    const body = `<osmChange version="0.6" generator="Transit Routes Editor">${old
      ? `<delete if-unused="true">${old.join('').replaceAll('changeset="CS"', `changeset="${p.changeset}"`)}</delete>`
      : `<create>${part.items.map(i => i.xml(resolve, p.changeset)).join('')}</create>`}</osmChange>`;
    // A changeset closes by itself after an hour without uploads.
    while (env.now() - p.at < 50 * MIN) {
      const r = await env.send(`/changeset/${p.changeset}/upload`, 'POST', body).catch(() => null);
      if (r?.status === 429) { await env.wait(5 * MIN, 'limit'); continue; }
      if (r?.status === 200) {
        const rows = new Map(parseDiff(r.text).map(d => [d.old, d.id]));
        const ids = part.items.map(i => rows.get(i.id));
        if (old ? /<\/diffResult>|<diffResult[^>]*\/>/.test(r.text) : ids.every(i => i !== undefined)) {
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
      if (ids) await finish(next++, ids); else await env.store.setPending(undefined);
      break;
    }
  }
}
