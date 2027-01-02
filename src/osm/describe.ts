import { classify } from '../model/members';
import { isMaster, modeOf } from '../model/modes';
import { partTags } from '../model/move';
import { piecesOf } from '../model/split';
import { isStop } from '../model/stops';
import { counted } from '../model/words';
import { type Dataset, sameTags } from './dataset';
import { summarise } from './osc';
import { keyOf, type Member, type OsmElement, type OsmRelation, type OsmWay } from './types';

const MAX = 255; // what OSM allows for a changeset comment
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const isRouteRel = (e: { type: string; tags?: Record<string, string> }): e is OsmRelation =>
  e.type === 'relation' && e.tags?.type === 'route';

/**
 * A changeset comment drawn from the edits themselves. Relations that changed only because a road in them
 * was split are not claimed as edited routes. `room` shortens the lists of route numbers until the text fits.
 */
export function describeChanges(ds: Dataset): string {
  for (const room of [12, 8, 5, 3, 0]) {
    const t = write(ds, room);
    if ([...t].length <= MAX) return t;
  }
  return [...write(ds, 0)].slice(0, MAX - 1).join('') + '…';
}

function write(ds: Dataset, room: number): string {
  const s = summarise(ds),
    out: string[] = [];
  const origins = [...ds.origins.values()].filter((o): o is OsmWay => o.type === 'way'),
    home = new Map<number, number>(),
    parts = new Map<number, number>();
  for (const o of origins) {
    const p = piecesOf(ds, o);
    if (p && p.length > 1) {
      parts.set(o.id, p.length);
      p.forEach(id => home.set(id, o.id));
    }
  }

  /** "bus routes 21, 22 and 5 more", grouped by type. */
  const name = (rs: OsmRelation[]) => {
    const by = new Map<string, OsmRelation[]>();
    for (const r of rs) {
      const k = modeOf(r.tags).label.toLowerCase();
      by.set(k, [...(by.get(k) ?? []), r]);
    }
    return and(
      [...by].map(([k, l]) => {
        const kind = k === 'other' ? '' : k + ' ',
          refs = [...new Set(l.map(r => r.tags?.ref).filter((x): x is string => !!x))].sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true }),
          );
        if (!refs.length || !room) return counted(l.length, `${kind}route`);
        const t = l[0].tags ?? {},
          ends = l.length === 1 && t.from && t.to && room > 3 ? ` (${t.from} – ${t.to})` : '';
        return `${kind}route${refs.length === 1 ? '' : 's'} ${refs.length > room ? `${refs.slice(0, room).join(', ')} and ${refs.length - room} more` : and(refs)}${ends}`;
      }),
    );
  };

  const was = (e: OsmElement) => ds.base.get(keyOf(e.type, e.id))?.tags;
  const made = s.created.filter(isRouteRel),
    gone = s.deleted.filter(isRouteRel);
  if (made.length) out.push(`add ${name(made)}`);
  const groups = new Map<string, OsmRelation[]>();
  let masters = 0;
  // A route that keeps only the piece with the old id is not itself changed, but its path is shorter now.
  const trimmed = [...new Set([...parts.keys()].flatMap(w => ds.parents('way', w)))].filter(
    r => isRouteRel(r) && !ds.edits.has(keyOf('relation', r.id)),
  );
  for (const e of [...s.modified, ...trimmed]) {
    const b = ds.base.get(keyOf(e.type, e.id));
    if (e.type !== 'relation' || b?.type !== 'relation') continue;
    if (isMaster(e.tags)) {
      masters++;
      continue;
    }
    if (!isRouteRel(e)) continue;
    const what: string[] = [];
    if (!sameApartFromSplits(pathOf(ds, b), pathOf(ds, e), home, parts)) what.push('path');
    const st = (r: OsmRelation) => r.members.filter(m => !['path', 'other'].includes(classify(ds, m))),
      k = (m: Member) => m.type + m.ref;
    const x = st(b),
      y = st(e);
    if (x.map(k).join() !== y.map(k).join()) what.push('stops');
    else if (x.some((m, i) => m.role !== y[i].role)) what.push('roles');
    const keys = [...new Set([...Object.keys(b.tags ?? {}), ...Object.keys(e.tags ?? {})])]
      .filter(q => b.tags?.[q] !== e.tags?.[q])
      .sort();
    if (keys.length) what.push(keys.length > 3 ? 'tags' : and(keys));
    // Stops moved to the top or similar.
    if (!what.length) {
      if (b.members.map(k).join() === e.members.map(k).join() || b.members.some(m => home.has(m.ref))) continue;
      what.push('member order');
    }
    const w = and(what);
    groups.set(w, [...(groups.get(w) ?? []), e]);
  }
  for (const [w, rs] of [...groups].sort(
    (a, b) => b[1].length - a[1].length || Number(b[0].startsWith('path')) - Number(a[0].startsWith('path')),
  ))
    out.push(`update ${w} of ${name(rs)}`);
  if (gone.length) out.push(`delete ${name(gone)}`);
  const newMasters = s.created.filter(e => isMaster(e.tags)).length,
    isNew = (e: OsmElement) => e.type === 'node' && isStop(e.tags) && (e.id < 0 || !isStop(was(e))),
    stops = [...s.created, ...s.modified].filter(isNew).length;
  const goneMasters = s.deleted.filter(e => isMaster(e.tags)).length;
  if (goneMasters) out.push(`delete ${counted(goneMasters, 'route_master')}`);
  if (newMasters) out.push(`add ${counted(newMasters, 'route_master')}`);
  if (masters && !out.length) out.push(`update ${counted(masters, 'route_master')}`);
  if (stops) out.push(`add ${counted(stops, 'stop')}`);
  // A stop on a road is deleted by taking its tags off.
  const touched = s.modified.filter(
    e => e.type !== 'relation' && isStop(was(e)) && JSON.stringify(was(e)) !== JSON.stringify(e.tags),
  );
  // A crossing and the like stay in the road when a stop is moved, which says nothing about the stop.
  const kept = touched.filter(e => isStop(e.tags) && !sameTags(partTags(was(e)).stop, partTags(e.tags).stop)),
    lost = touched.filter(e => !isStop(e.tags)).length + s.deleted.filter(e => isStop(e.tags)).length;
  const named = kept.every(e => {
    const a = was(e)!,
      b = e.tags ?? {};
    return Object.keys({ ...a, ...b }).every(k => a[k] === b[k] || /^name(:|$)/.test(k));
  });
  if (kept.length) out.push(`update ${named ? 'name' : 'tags'} of ${counted(kept.length, 'stop')}`);
  const moved = s.modified.filter(e => {
    const b = ds.base.get(keyOf(e.type, e.id));
    return e.type === 'node' && b?.type === 'node' && isStop(e.tags) && (e.lat !== b.lat || e.lon !== b.lon);
  }).length;
  if (moved) out.push(`move ${counted(moved, 'stop')}`);
  if (lost) out.push(`delete ${counted(lost, 'stop')}`);
  if (parts.size) out.push(`split ${counted(parts.size, 'road')}${out.length ? ' to fit' : ''}`);
  if (!out.length) return ds.edits.size ? 'Update public transport routes' : '';
  const t = out.join('; ');
  return t[0].toUpperCase() + t.slice(1);
}
const pathOf = (ds: Dataset, r: OsmRelation) =>
  r.members.filter(m => m.type === 'way' && !/platform|stop/.test(m.role) && classify(ds, m) === 'path');
/** The same roads in the same order, once every split road is counted as the one it was. */
function sameApartFromSplits(a: Member[], b: Member[], home: Map<number, number>, parts: Map<number, number>) {
  const fold = (ms: Member[]) =>
    ms.map(m => home.get(m.ref) ?? m.ref).filter((id, i, l) => id !== l[i - 1] || !parts.has(id));
  return fold(a).join() === fold(b).join() && a.reduce((n, m) => n + (parts.get(m.ref) ?? 1), 0) === b.length;
}
