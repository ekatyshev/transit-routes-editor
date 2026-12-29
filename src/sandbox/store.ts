import type { ClearList, Pending, Store } from './copy';

const req = <T,>(r: IDBRequest<T>) => new Promise<T>((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
/** Progress in the browser's own database, so that a closed tab can carry on. `key` names the file and the account. */
export async function openStore(key: string): Promise<Store & { clear(): Promise<ClearList | undefined>; setClear(c: ClearList): Promise<void> }> {
  const o = indexedDB.open('sandbox-copy', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('kv');
  const db = await req(o);
  const put = (k: string, v: unknown) => new Promise<void>((yes, no) => {
    const t = db.transaction('kv', 'readwrite', { durability: 'strict' });
    if (v === undefined) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k);
    t.oncomplete = () => yes(); t.onerror = t.onabort = () => no(t.error);
  });
  const get = <T,>(k: string) => req(db.transaction('kv').objectStore('kv').get(k)) as Promise<T | undefined>;
  return {
    async done() { const out: number[][] = []; for (;;) { const v = await get<number[]>(`${key}:${out.length}`); if (!v) return out; out.push(v); } },
    finish: (part, ids) => put(`${key}:${part}`, ids),
    clear: () => get<ClearList>(`${key}:clear`),
    setClear: c => put(`${key}:clear`, c),
    pending: () => get<Pending>(`${key}:pending`),
    setPending: p => put(`${key}:pending`, p),
  };
}
