import type { Dataset } from '../osm/dataset';
import { keyOf, type LonLat, type OsmRelation } from '../osm/types';
import { dist } from './geo';
import { type ServedStop, servedStops } from './members';
import { passes, stopPositions } from './paths';

/** For every member that is in the relation more than once, which of them it is and of how many: an OpenStreetMap element, not a name. */
export function repeatsOf(r: OsmRelation): Map<number, { nth: number; all: number[] }> {
  const by = new Map<string, number[]>(),
    out = new Map<number, { nth: number; all: number[] }>();
  r.members.forEach((m, i) => {
    const k = keyOf(m.type, m.ref),
      l = by.get(k);
    l ? l.push(i) : by.set(k, [i]);
  });
  for (const all of by.values()) if (all.length > 1) all.forEach((i, nth) => out.set(i, { nth: nth + 1, all }));
  return out;
}

/** A stop that is in the list more often than the route gets there. Places in the list are counted in served stops. */
export interface Extra {
  name: string;
  /** Where it is listed, from 0. */
  at: number[];
  /** How often the route passes it. Null when its path is not known. */
  passed: number | null;
  /** Which of `at` do not fit the path. Null when that cannot be told. */
  drop: number[] | null;
}
const sameStop = (a: ServedStop, b: ServedStop) =>
  a.entries.some(x => b.entries.some(y => x.member.type === y.member.type && x.member.ref === y.member.ref));

/** How often the line comes by. A bus that turns round just after the stop comes by twice, which only a closer look tells. */
const timesBy = (at: LonLat, line: LonLat[]) => Math.max(...[80, 40, 20, 8].map(d => passes(at, line, d).length));

/** `line` is the whole path, or null where it has gaps: then only the same stop twice in a row is certain to be a mistake. */
export function extraStops(ds: Dataset, r: OsmRelation, line: LonLat[] | null): Extra[] {
  const stops = servedStops(ds, r),
    out: Extra[] = [],
    done = new Set<number>();
  const wrong = (without: Set<number>) =>
    line
      ? stopPositions(
          line,
          stops.filter((_, i) => !without.has(i)),
        ).filter(p => !p.inOrder).length
      : 0;
  stops.forEach((s, i) => {
    if (done.has(i)) return;
    const at = stops.flatMap((o, k) => (k === i || (k > i && sameStop(s, o)) ? [k] : []));
    for (const k of at) done.add(k);
    if (at.length < 2) return;
    if (!line || !s.at) {
      const drop = at.filter((k, n) => n && at[n - 1] === k - 1);
      if (drop.length) out.push({ name: s.name, at, passed: null, drop });
      return;
    }
    const by = timesBy(s.at, line);
    if (!by) return;
    // A circular route begins and ends at this stop. Where its ways are listed from elsewhere, that is one pass on the line.
    const both = at[0] === 0 && at[at.length - 1] === stops.length - 1,
      closed = dist(line[0], line[line.length - 1]) < 1,
      passed = both && closed && dist(s.at, line[0]) > 80 ? by + 1 : Math.max(by, both ? 2 : 1);
    if (at.length <= passed) return;
    const drop: number[] = [];
    let clear = true;
    while (at.length - drop.length > passed && clear) {
      const left = at.filter(k => !drop.includes(k)),
        bad = left.map(k => wrong(new Set([...drop, k]))),
        least = Math.min(...bad),
        best = left.filter((_, n) => bad[n] === least),
        row = best.every((k, n) => !n || best[n - 1] === k - 1);
      // Where more than one could go, it is clear only for one right after the other: the list is the same then.
      if (best.length === 1 || row) drop.push(best[best.length - 1]);
      else clear = false;
    }
    out.push({ name: s.name, at, passed, drop: clear ? drop.sort((a, b) => a - b) : null });
  });
  return out;
}
