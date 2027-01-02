import type { Dataset, Tx } from '../osm/dataset';
import type { Member, OsmRelation, OsmWay } from '../osm/types';
import { pathIndexes, servedStops } from './members';
import { modeOf } from './modes';
import { countGaps, stopsFirst } from './paths';
import { Router, type Span } from './router';
import { isRing, traceRoute } from './trace';

/** The ways of a route in the order in which it passes its stops. */
export interface StopSort {
  /** A road that is driven twice is listed twice. */
  ways: Member[];
  /** Ways of the route that are not on the way between its stops. */
  unused: Member[];
  gaps: number;
}

/**
 * Find the path through the stops on the route's own ways and list them in that order. One-way roads are kept to.
 * Where they do not connect two stops, a gap stays. Null when that is no better than what is listed now.
 */
export function sortByStops(ds: Dataset, r: OsmRelation, leftHand = false): StopSort | null {
  const legs = traceRoute(ds, r),
    now = countGaps(legs);
  if (!now || legs.some(l => l.missing)) return null;
  const stops = servedStops(ds, r).filter(s => s.at);
  if (stops.length < 2) return null;
  const own = new Map<number, Member>();
  for (const i of pathIndexes(ds, r)) if (!own.has(r.members[i].ref)) own.set(r.members[i].ref, r.members[i]);
  const router = new Router(ds, modeOf(r.tags), undefined, new Set(own.keys())),
    points = stops.map(s => {
      const on = s.entries.find(e => e.cls === 'stop') ?? s.entries[0];
      return { at: on.at ?? s.at!, node: on.member.type === 'node' ? on.member.ref : undefined };
    });
  const parts: Span[][] = [];
  for (let from = 0, tries = 0; from < points.length && tries < 40; tries++) {
    const all = router.through(points.slice(from), leftHand);
    if ('path' in all) {
      parts.push(all.path.spans);
      break;
    }
    const to = from + all.failedAt,
      some = all.failedAt > 0 ? router.through(points.slice(from, to), leftHand) : null;
    if (some && 'path' in some) parts.push(some.path.spans);
    from = all.failedAt ? to : from + 1; // a stop that is beside none of the ways is passed over
    if (!all.failedAt) continue;
  }
  let ways = parts.flatMap(p => listed(ds, p)).map(w => own.get(w)!);
  ways = ways.filter((m, i) => !i || ways[i - 1] !== m || !isRing(ds.way(m.ref)!));
  if (!ways.length) return null;
  const gapsOf = (w: Member[]) => countGaps(traceRoute(ds, { ...r, members: w }));
  // What is driven before the first stop and after the last one stays there.
  const was = legs.map(l => r.members[l.index]),
    used = new Set(ways.map(m => m.ref)),
    first = was.findIndex(m => used.has(m.ref)),
    last = was.findLastIndex(m => used.has(m.ref));
  let gaps = gapsOf(ways);
  for (const more of [
    (w: Member[]) => [...was.slice(0, first), ...w],
    (w: Member[]) => [...w, ...was.slice(last + 1)],
  ]) {
    const longer = more(ways);
    if (gapsOf(longer) <= gaps) ways = longer;
  }
  gaps = gapsOf(ways);
  const on = new Set(ways.map(m => m.ref));
  if (gaps >= now) return null;
  return { ways, unused: [...own.values()].filter(m => !on.has(m.ref)), gaps };
}
/** The ways of a path, once for each time they are driven. */
function listed(ds: Dataset, spans: Span[]): number[] {
  const out: number[] = [];
  let was: (Span & { dir: number }) | undefined;
  for (const s of spans) {
    const w = ds.way(s.way) as OsmWay,
      dir = Math.sign(s.to - s.from);
    // On a closed road the path may go on over its first point, which is still the same pass.
    if (!(was && was.way === s.way && (isRing(w) || was.dir === dir))) out.push(s.way);
    was = { ...s, dir };
  }
  return out;
}
/** `keep`: the ways that are not used go to the end of the list, to be looked at one by one. */
export function applySort(tx: Tx, id: number, s: StopSort, keep: Set<number>) {
  const ways = [...s.ways, ...s.unused.filter(m => keep.has(m.ref))];
  tx.members(id, ms => stopsFirst(tx.ds, ms, ways));
}
