import type { Dataset, Tx } from '../osm/dataset';
import type { OsmRelation, Tags } from '../osm/types';
import { isMaster } from './modes';

/** Tags that describe the line as a whole. Names, ends and tags of one direction are not among them. */
const SHARED = /^(ref|colour|tourism|school|by_night)$|^(operator|network)(:|$)/;
const typeKey = (t: Tags = {}) => (isMaster(t) ? 'route_master' : 'route');

export interface SharedTag {
  /** The tag, or 'route' for the type of vehicle, which a route_master has under its own key. */
  key: string;
  /** The values found and the relations that have them, the most common first. */
  values: { value: string; ids: number[] }[];
  missing: number[];
  /** Two different values, which cannot both be right for one line. */
  clash: boolean;
  /** Worth a word without being asked: a clash, or variants of which only some have the tag. */
  notable: boolean;
  /** The value of more than two thirds of the variants, unless the route_master says something else. */
  common?: string;
}
export const variantsOf = (ds: Dataset, master: OsmRelation) =>
  master.members.flatMap(m => {
    const r = m.type === 'relation' ? ds.relation(m.ref) : undefined;
    return r?.tags?.type === 'route' ? [r] : [];
  });

/** Tags that should be the same on a route_master and its variants but are not. Only relations that have been read count. */
export function unevenTags(ds: Dataset, master: OsmRelation): SharedTag[] {
  const variants = variantsOf(ds, master),
    all = [master, ...variants];
  if (!variants.length) return [];
  const get = (r: OsmRelation, k: string) => r.tags?.[k === 'route' ? typeKey(r.tags) : k];
  const keys = ['route', ...new Set(all.flatMap(r => Object.keys(r.tags ?? {}).filter(k => SHARED.test(k))).sort())];
  return keys.flatMap((key): SharedTag[] => {
    const by = new Map<string, number[]>(),
      missing: number[] = [];
    // The route_master comes first, so its value wins a tie.
    for (const r of all) {
      const v = get(r, key);
      if (v) by.set(v, [...(by.get(v) ?? []), r.id]);
      else missing.push(r.id);
    }
    if (!by.size || (by.size === 1 && !missing.length)) return [];
    const most = [...by]
        .map(([v, ids]) => ({ v, n: ids.filter(i => i !== master.id).length }))
        .sort((a, b) => b.n - a.n)[0],
      own = get(master, key);
    const having = variants.filter(r => get(r, key)).length,
      clash = by.size > 1;
    return [
      {
        key,
        values: [...by].map(([value, ids]) => ({ value, ids })).sort((a, b) => b.ids.length - a.ids.length),
        missing,
        clash,
        notable: clash || (having > 0 && having < variants.length),
        ...(most.n / variants.length > 0.66 && (!own || own === most.v) && { common: most.v }),
      },
    ];
  });
}
/** Set the chosen values on the route_master and every variant that has been read. */
export function syncTags(tx: Tx, master: number, chosen: Record<string, string>) {
  const m = tx.ds.relation(master);
  if (!m) return;
  for (const r of [m, ...variantsOf(tx.ds, m)]) {
    const next: Tags = { ...r.tags };
    for (const [k, v] of Object.entries(chosen)) next[k === 'route' ? typeKey(r.tags) : k] = v;
    if (Object.keys(next).some(k => next[k] !== r.tags?.[k])) tx.tags('relation', r.id, () => next);
  }
}
