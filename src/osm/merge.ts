import { putBack } from '../model/move';
import { piecesOf } from '../model/split';
import { isClosed } from '../model/trace';
import { type Dataset, sameElement, sameMembers, sameTags } from './dataset';
import { elKey, type Key, keyOf, type Member, type OsmElement, type OsmWay, type Tags } from './types';

export interface Conflict {
  key: Key;
  mine: OsmElement | null;
  theirs: OsmElement | null;
  reasons: string[];
  /** For a road that was split here: its pieces, and what the new ones become when the split still fits the road as it is now. */
  split?: { ids: number[]; parts: OsmWay[] | null };
}
/** The split of a road no longer fits, so all that can be done is to undo it. */
export const mustUnsplit = (c: Conflict) => !!c.split && !c.split.parts;

function mergeTags(o: Tags = {}, m: Tags = {}, t: Tags = {}): { tags: Tags; clash: string[] } {
  const tags: Tags = {},
    clash: string[] = [];
  for (const k of new Set([...Object.keys(o), ...Object.keys(m), ...Object.keys(t)])) {
    const v = m[k] === o[k] ? t[k] : m[k];
    if (m[k] !== o[k] && t[k] !== o[k] && m[k] !== t[k]) clash.push(k);
    if (v !== undefined) tags[k] = v;
  }
  return { tags, clash };
}

/** The same split on the road as someone else has shaped it since. Null when it was reversed or no longer has the points of the split. */
function splitAgain(ds: Dataset, ids: number[], theirs: OsmWay): number[][] | null {
  const first = ds.way(ids[0])!.nodes[0];
  if (first === ds.way(ids.at(-1)!)!.nodes.at(-1)) {
    // a loop, whose pieces may begin anywhere on it
    const i = theirs.nodes.indexOf(first);
    if (i < 0 || !isClosed(theirs)) return null;
    theirs = { ...theirs, nodes: [...theirs.nodes.slice(i, -1), ...theirs.nodes.slice(0, i + 1)] };
  }
  const at = ids
    .slice(0, -1)
    .map(i => ds.way(i)!.nodes.at(-1)!)
    .map(n => (n !== first && theirs.nodes.indexOf(n) === theirs.nodes.lastIndexOf(n) ? theirs.nodes.indexOf(n) : -1));
  const bounds = [0, ...at, theirs.nodes.length - 1];
  if (!bounds.slice(1).every((b, i) => b > bounds[i])) return null;
  const shapes = ids.map((_, i) => theirs.nodes.slice(bounds[i], bounds[i + 1] + 1));
  // Every piece keeps its own points, or relations would list the pieces in the wrong order.
  return ids.every((id, i) => ds.way(id)!.nodes.every(n => shapes[i].includes(n) || !theirs.nodes.includes(n)))
    ? shapes
    : null;
}

/** Relations list the whole road again in place of its pieces, or nothing when it is gone from OSM. */
function whole(ms: Member[], way: number, ids: Set<number>, gone: boolean): Member[] {
  let pass: Set<number> | null = null,
    role = '';
  return ms.flatMap(m => {
    if (m.type !== 'way') return [m];
    if (!ids.has(m.ref)) {
      pass = null;
      return [m];
    }
    if (gone) return [];
    // The next piece belongs to the same pass. A piece that comes again is the way back.
    if (pass && role === m.role && !pass.has(m.ref)) {
      pass.add(m.ref);
      return [];
    }
    pass = new Set([m.ref]);
    role = m.role;
    return [{ ...m, ref: way }];
  });
}
function unsplit(ds: Dataset, way: number, pieces: number[], gone: boolean, rest: Conflict[]) {
  const ids = new Set(pieces),
    uses = (ms: Member[]) => ms.some(m => m.type === 'way' && ids.has(m.ref));
  for (const i of ids) {
    ds.edits.delete(keyOf('way', i));
    ds.origins.delete(keyOf('way', i));
  }
  ds.splitSeen.delete(way);
  for (const [k, e] of [...ds.edits]) {
    if (e?.type !== 'relation' || !uses(e.members)) continue;
    const now = { ...e, members: whole(e.members, way, ids, gone) },
      base = ds.base.get(k);
    // A relation that was only changed by the split is as it was in OSM.
    if (base && base.version === now.version && sameElement(now, base)) {
      ds.edits.delete(k);
      ds.origins.delete(k);
    } else ds.edits.set(k, now);
  }
  // Conflicts still to be decided hold their own copy of what was changed here.
  for (const c of rest)
    if (c.mine?.type === 'relation' && uses(c.mine.members))
      c.mine = { ...c.mine, members: whole(c.mine.members, way, ids, gone) };
}

/**
 * Bring pending edits up to date with newer versions already loaded into ds.base.
 * Changes that do not overlap are merged silently; the rest are returned for the user to decide.
 */
export function rebase(ds: Dataset): Conflict[] {
  const conflicts: Conflict[] = [],
    merged: OsmElement[] = [],
    done: Key[] = [];
  for (const [k, mine] of ds.edits) {
    const theirs = ds.base.get(k),
      origin = ds.origins.get(k);
    if (!theirs || !origin || theirs.version === origin.version) continue;
    const ids = mine?.type === 'way' && origin.type === 'way' ? piecesOf(ds, origin) : null,
      isSplit = !!ids && ids.length > 1;
    if (theirs.visible === false) {
      // Deleted on both sides: nothing is left to do, and OSM refuses to delete it again.
      if (mine)
        conflicts.push({
          key: k,
          mine,
          theirs: null,
          reasons: ['Deleted in OSM by someone else'],
          ...(isSplit && { split: { ids, parts: null } }),
        });
      else done.push(k);
      continue;
    }
    if (!mine) {
      conflicts.push({ key: k, mine, theirs, reasons: ['Changed by someone else while you deleted it'] });
      continue;
    }
    const { tags, clash } = mergeTags(origin.tags, mine.tags, theirs.tags);
    const reasons = clash.map(c => `Tag ${c}`);
    let el = { ...mine, tags, version: theirs.version } as OsmElement,
      split: Conflict['split'];
    if (
      el.type === 'relation' &&
      theirs.type === 'relation' &&
      origin.type === 'relation' &&
      mine.type === 'relation'
    ) {
      if (sameMembers(mine.members, origin.members)) el = { ...el, members: theirs.members };
      else if (!sameMembers(theirs.members, origin.members) && !sameMembers(theirs.members, mine.members))
        reasons.push('Member list');
    } else if (isSplit && el.type === 'way' && theirs.type === 'way') {
      // The pieces made here follow what was done to the road, or together they would no longer be that road.
      const shapes = piecesOf(ds, origin as OsmWay, true) ? splitAgain(ds, ids, theirs) : null;
      if (shapes) el = { ...el, nodes: shapes[ids.indexOf(el.id)] };
      else reasons.push('You split this road, and it was changed at that place');
      split = {
        ids,
        parts:
          shapes &&
          ids.flatMap((id, i) => {
            const w = ds.way(id)!;
            return id === theirs.id
              ? []
              : [{ ...w, nodes: shapes[i], tags: mergeTags(origin.tags, w.tags, theirs.tags).tags }];
          }),
      };
    } else if (el.type === 'way' && theirs.type === 'way' && origin.type === 'way' && mine.type === 'way') {
      const same = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
      if (same(mine.nodes, origin.nodes)) el = { ...el, nodes: theirs.nodes };
      else if (!same(theirs.nodes, origin.nodes)) reasons.push('Shape of the way');
    } else if (el.type === 'node' && theirs.type === 'node' && origin.type === 'node' && mine.type === 'node') {
      if (mine.lat === origin.lat && mine.lon === origin.lon) el = { ...el, lat: theirs.lat, lon: theirs.lon };
    }
    if (reasons.length) conflicts.push({ key: k, mine: el, theirs, reasons, ...(split && { split }) });
    else merged.push(el, ...(split?.parts ?? []));
  }
  if (merged.length || done.length) {
    ds.edits = new Map(ds.edits);
    for (const k of done) {
      ds.edits.delete(k);
      ds.origins.delete(k);
    }
    for (const el of merged) {
      const k = elKey(el),
        base = ds.base.get(k);
      ds.edits.set(k, el);
      if (base) ds.origins.set(k, base);
    }
    ds.clearHistory(); // older steps refer to superseded versions
    ds.geoRev++;
    ds.touch();
  }
  return conflicts;
}
/** `rest`: the conflicts that are still open. */
export function resolve(ds: Dataset, c: Conflict, side: 'mine' | 'theirs', rest: Conflict[] = []) {
  ds.edits = new Map(ds.edits);
  const base = ds.base.get(c.key)!;
  if (mustUnsplit(c)) unsplit(ds, base.id, c.split!.ids, !c.theirs, rest);
  else if (c.split) {
    // The road stays split either way; the choice is only about its tags.
    for (const w of [c.mine as OsmWay, ...c.split.parts!])
      ds.edits.set(elKey(w), side === 'mine' ? w : { ...w, tags: { ...c.theirs!.tags } });
    ds.origins.set(c.key, base);
  } else if (side === 'theirs' || !c.theirs) {
    ds.edits.delete(c.key);
    ds.origins.delete(c.key);
  } else {
    ds.edits.set(c.key, c.mine && ({ ...c.mine, version: base.version } as OsmElement));
    ds.origins.set(c.key, base);
  }
  if (c.key[0] === 'w' && (side === 'theirs' || mustUnsplit(c))) putBack(ds, base.id);
  ds.clearHistory();
  ds.geoRev++;
  ds.touch();
}
export { sameTags };
