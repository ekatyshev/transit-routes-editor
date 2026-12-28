import { sameMembers, sameTags, type Dataset } from './dataset';
import { elKey, type Key, type OsmElement, type Tags } from './types';

export interface Conflict { key: Key; mine: OsmElement | null; theirs: OsmElement | null; reasons: string[] }

function mergeTags(o: Tags = {}, m: Tags = {}, t: Tags = {}): { tags: Tags; clash: string[] } {
  const tags: Tags = {}, clash: string[] = [];
  for (const k of new Set([...Object.keys(o), ...Object.keys(m), ...Object.keys(t)])) {
    const v = m[k] === o[k] ? t[k] : m[k];
    if (m[k] !== o[k] && t[k] !== o[k] && m[k] !== t[k]) clash.push(k);
    if (v !== undefined) tags[k] = v;
  }
  return { tags, clash };
}

/**
 * Bring pending edits up to date with newer versions already loaded into ds.base.
 * Changes that do not overlap are merged silently; the rest are returned for the user to decide.
 */
export function rebase(ds: Dataset): Conflict[] {
  const conflicts: Conflict[] = [], merged: OsmElement[] = [];
  for (const [k, mine] of ds.edits) {
    const theirs = ds.base.get(k), origin = ds.origins.get(k);
    if (!theirs || !origin || theirs.version === origin.version) continue;
    if (theirs.visible === false) { if (mine) conflicts.push({ key: k, mine, theirs: null, reasons: ['Deleted in OSM by someone else'] }); continue; }
    if (!mine) { conflicts.push({ key: k, mine, theirs, reasons: ['Changed by someone else while you deleted it'] }); continue; }
    const { tags, clash } = mergeTags(origin.tags, mine.tags, theirs.tags);
    const reasons = clash.map(c => `Tag ${c}`);
    let el = { ...mine, tags, version: theirs.version } as OsmElement;
    if (el.type === 'relation' && theirs.type === 'relation' && origin.type === 'relation' && mine.type === 'relation') {
      if (sameMembers(mine.members, origin.members)) el = { ...el, members: theirs.members };
      else if (!sameMembers(theirs.members, origin.members) && !sameMembers(theirs.members, mine.members)) reasons.push('Member list');
    } else if (el.type === 'way' && theirs.type === 'way' && origin.type === 'way' && mine.type === 'way') {
      const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
      if (same(mine.nodes, origin.nodes)) el = { ...el, nodes: theirs.nodes };
      else if (!same(theirs.nodes, origin.nodes)) reasons.push('Shape of the way');
    } else if (el.type === 'node' && theirs.type === 'node' && origin.type === 'node' && mine.type === 'node') {
      if (mine.lat === origin.lat && mine.lon === origin.lon) el = { ...el, lat: theirs.lat, lon: theirs.lon };
    }
    if (reasons.length) conflicts.push({ key: k, mine: el, theirs, reasons }); else merged.push(el);
  }
  if (merged.length) {
    ds.edits = new Map(ds.edits);
    for (const el of merged) { ds.edits.set(elKey(el), el); ds.origins.set(elKey(el), ds.base.get(elKey(el))!); }
    ds.clearHistory(); // older steps refer to superseded versions
    ds.geoRev++; ds.touch();
  }
  return conflicts;
}
export function resolve(ds: Dataset, c: Conflict, side: 'mine' | 'theirs') {
  ds.edits = new Map(ds.edits);
  const base = ds.base.get(c.key)!;
  if (side === 'theirs' || !c.theirs) { ds.edits.delete(c.key); ds.origins.delete(c.key); }
  else { ds.edits.set(c.key, c.mine && ({ ...c.mine, version: base.version } as OsmElement)); ds.origins.set(c.key, base); }
  ds.clearHistory();
  ds.geoRev++; ds.touch();
}
export { sameTags };
