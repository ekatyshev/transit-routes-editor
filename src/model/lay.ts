import type { Dataset, Tx } from '../osm/dataset';
import type { OsmRelation } from '../osm/types';
import { drivenPath } from './drive';
import { pathIndexes } from './members';
import { appendPath, cutsFor, type Loose, pathEnd, realisePath, ringCuts } from './paths';
import type { Edge, Path, Span } from './router';
import { piecesAlong } from './split';
import { isClosed, traceRoute } from './trace';

/**
 * Adding roads to a route step by step. The last road is always added whole, although the step may end at a crossing
 * partway along it. Only a next step that leaves it there makes it necessary to split it.
 */

/** Where the last step ended: the point where the last road was entered, the end of the step, and the point before that. */
export interface Stand {
  from: number;
  before: number;
  node: number;
}
interface Seat extends Span {
  dir: 1 | -1;
}

/** The stand on the last road of the route, or null when the route has been changed since. */
export function seatOf(ds: Dataset, r: OsmRelation, s: Stand | null | undefined): Seat | null {
  const last = s && r.members[pathEnd(ds, r) - 1],
    n = last?.type === 'way' ? ds.way(last.ref)?.nodes : undefined;
  if (!n || !s) return null;
  for (const dir of [1, -1] as const)
    for (let to = 0; to < n.length; to++)
      if (n[to] === s.node && n[to - dir] === s.before)
        for (let from = to - dir; from >= 0 && from < n.length; from -= dir)
          if (n[from] === s.from) return { way: last!.ref, dir, from, to };
  return null;
}

export interface Step {
  path: Path;
  loose: Loose;
  replace: boolean;
  same: boolean;
  stand: Stand;
  rings?: Map<number, number[]>;
}
/** Every road that the step splits, and where. */
export const stepCuts = (ds: Dataset, s: Step) => new Map([...cutsFor(ds, s.path, s.loose), ...(s.rings ?? [])]);
/** Go on along these pieces of road. Null when one of them has changed shape since they were offered. `open`: the route has no roads yet. `exact`: it ends just there, so the last road is split. */
export function planStep(
  ds: Dataset,
  r: OsmRelation,
  stand: Stand | null,
  edges: Edge[],
  open: boolean,
  exact = false,
): Step | null {
  const on = drivenPath(ds, edges),
    seat = seatOf(ds, r, stand);
  if (!on || (stand && !seat)) return null;
  const spans = [...on.spans],
    n = spans[0];
  if (seat) {
    if (n.way === seat.way && n.from === seat.to && Math.sign(n.to - n.from) === seat.dir)
      spans[0] = { ...n, from: seat.from };
    else spans.unshift({ way: seat.way, from: seat.from, to: seat.to });
  }
  // Where the route begins on a loop it is not known from which point.
  const legs = traceRoute(ds, r),
    end = legs.at(-1),
    known = !!end && !end.missing && (end.way !== spans[0].way || (legs.length > 1 && !end.gapBefore));
  const rings = ringCuts(ds, { spans, length: 0 }, { start: !known, end: !exact });
  const l = spans[spans.length - 1],
    nodes = ds.way(l.way)!.nodes;
  return {
    rings,
    path: { spans, length: on.length },
    loose: exact ? (seat || open ? 'start' : false) : seat || open ? true : 'end',
    replace: !!seat,
    same: !exact && !!seat && spans.length === 1,
    stand: { from: nodes[l.from], node: nodes[l.to], before: nodes[l.to - Math.sign(l.to - l.from)] },
  };
}
export function applyStep(tx: Tx, id: number, s: Step) {
  if (s.same) return;
  if (!s.replace) return appendPath(tx, id, s.path, s.loose, s.rings);
  // The route is taken out of the way while roads are split, because here it is known which way each of its roads is
  // driven, which cannot always be read from the relation. A road it passes more than once may be among those split.
  const r = tx.ds.relation(id)!,
    path = pathIndexes(tx.ds, r),
    last = path.pop()!,
    dir = new Map<number, 1 | -1>(),
    legs = new Map(traceRoute(tx.ds, r).map(l => [l.index, l]));
  let entry = tx.ds.way(s.path.spans[0].way)!.nodes[s.path.spans[0].from];
  for (const i of path.reverse()) {
    const w = tx.ds.way(r.members[i].ref),
      l = legs.get(i),
      n = w?.nodes ?? [],
      d = !w || isClosed(w) ? undefined : n[n.length - 1] === entry ? 1 : n[0] === entry ? -1 : undefined;
    dir.set(i, d ?? l?.dir ?? 1);
    entry = d ? n[d === 1 ? 0 : n.length - 1] : (l?.nodes[0] ?? 0);
  }
  const pieces = new Map<number, { id: number; a: number; b: number }[]>(),
    parts = new Map<number, number[]>();
  tx.put({ ...r, members: [] });
  // The last road keeps its role.
  const made = realisePath(tx, s.path, s.loose, pieces, s.rings, parts),
    role = r.members[last].role,
    own = [
      r.members[last].ref,
      ...(pieces.get(r.members[last].ref) ?? []).map(p => p.id),
      ...(parts.get(r.members[last].ref) ?? []),
    ];
  const ms = made.map((m, i, all) =>
    role && own.includes(m.ref) && all.slice(0, i).every(x => own.includes(x.ref)) ? { ...m, role } : m,
  );
  tx.members(id, () =>
    r.members.flatMap((m, i) => {
      if (i === last) return ms;
      const on = m.type === 'way' ? parts.get(m.ref) : undefined,
        along = on && piecesAlong(tx.ds, on, legs.get(i)?.nodes ?? []);
      if (on) return (along!.length ? along! : on).map(ref => ({ ...m, ref }));
      const ps = m.type === 'way' ? pieces.get(m.ref) : undefined;
      return ps ? (dir.get(i) === -1 ? [...ps].reverse() : ps).map(p => ({ ...m, ref: p.id })) : [m];
    }),
  );
}
