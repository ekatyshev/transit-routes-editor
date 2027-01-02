import type { Key, OsmElement } from './osm/types';
import { store } from './store';

/** Changes that are not saved to OSM yet, as they are kept in the browser. */
export interface Draft {
  /** Differs each time something is kept, so that a tab knows whether another one went on meanwhile. */
  stamp: string;
  at?: number;
  edits: [Key, OsmElement | null][];
  origins: [Key, OsmElement][];
  splits?: [number, Record<number, number>][];
}

const DB = 'tredi',
  TABLE = 'drafts';
let db: Promise<IDBDatabase> | null = null;
const ended = <T>(r: IDBRequest<T>) =>
  new Promise<T>((yes, no) => {
    r.onsuccess = () => yes(r.result);
    r.onerror = () => no(r.error);
  });
function open(): Promise<IDBDatabase> {
  if (!db) {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
    db = ended(r);
    db.then(d => {
      // The browser may close it, for example when it clears its storage.
      d.onclose = () => {
        db = null;
      };
    }).catch(() => {
      db = null;
    });
  }
  return db;
}
async function put(server: string, d: Draft) {
  const t = (await open()).transaction(TABLE, 'readwrite');
  t.objectStore(TABLE).put(d, server);
  await new Promise<void>((yes, no) => {
    t.oncomplete = () => yes();
    t.onabort = t.onerror = () => no(t.error);
  });
}
/** Where drafts were kept at first. It has room for a few hundred routes only, and is still used where there is no database. */
const old = (server: string) => 'draft:' + server;

export const drafts = {
  /** The changes kept last. Those from the old place are moved over. */
  async read(server: string): Promise<Draft | null> {
    const was = store.get<Draft>(old(server));
    let now: Draft | undefined;
    try {
      now = await ended<Draft | undefined>((await open()).transaction(TABLE).objectStore(TABLE).get(server));
      if (!was) return now ?? null;
      if (!now?.edits.length || (was.at ?? 0) > (now.at ?? 0)) {
        now = { ...was, stamp: was.stamp ?? 'old' };
        await put(server, now);
      }
      store.set(old(server), null);
      return now;
    } catch {
      return was ? { ...was, stamp: was.stamp ?? 'old' } : (now ?? null);
    }
  },
  /** False when they could not be kept. */
  async keep(server: string, d: Draft): Promise<boolean> {
    try {
      await put(server, d);
      store.set(old(server), null);
      return true;
    } catch {
      return store.set(old(server), d);
    }
  },
};
