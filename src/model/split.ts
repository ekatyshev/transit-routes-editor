import type { Tx } from '../osm/dataset';
import type { Dataset } from '../osm/dataset';
import type { LonLat, Member, OsmRelation, OsmWay } from '../osm/types';
import { lineLength } from './geo';
import { isClosed } from './trace';

const endsOf = (w?: OsmWay): number[] => (!w ? [] : isClosed(w) ? w.nodes : [w.nodes[0], w.nodes[w.nodes.length - 1]]);

/**
 * Split a way at the given node positions and repair every loaded relation that uses it.
 * The longest piece keeps the id and history. Returns the piece ids in the way's own node order.
 * Callers must have downloaded all parent relations first (Backend.prepareSplit).
 */
export function splitWay(tx: Tx, wayId: number, at: number[]): number[] {
  const ds = tx.ds, w = ds.way(wayId);
  if (!w) throw new Error(`Way ${wayId} is not loaded`);
  if (isClosed(w)) throw new Error(`Way ${wayId} is a closed loop and cannot be split automatically`);
  const cuts = [...new Set(at)].filter(i => i > 0 && i < w.nodes.length - 1).sort((a, b) => a - b);
  if (!cuts.length) return [wayId];
  const parents = ds.parents('way', wayId);
  const bounds = [0, ...cuts, w.nodes.length - 1];
  const pieces = bounds.slice(1).map((b, i) => w.nodes.slice(bounds[i], b + 1));
  const len = pieces.map(p => lineLength(p.map(n => ds.coord(n)).filter(Boolean) as LonLat[]));
  const keep = len.indexOf(Math.max(...len));
  const ids = pieces.map((nodes, i) => {
    if (i === keep) { tx.put({ ...w, nodes }); return wayId; }
    return tx.create({ type: 'way', nodes, tags: { ...w.tags } });
  });
  for (const r of parents) repair(tx, r, w, ids);
  return ids;
}

function repair(tx: Tx, r: OsmRelation, old: OsmWay, ids: number[]) {
  const ds = tx.ds, type = r.tags?.type ?? '';
  if (/^restriction|^destination_sign|^enforcement|^manoeuvre/.test(type)) return tx.members(r.id, ms => turnMembers(ds, ms, old, ids));
  tx.members(r.id, ms => {
    const out: Member[] = [];
    ms.forEach((m, i) => {
      if (m.type !== 'way' || m.ref !== old.id) return void out.push(m);
      const seq = travelledBackwards(ds, ms, i, old) ? ids.slice().reverse() : ids;
      out.push(...seq.map(ref => ({ ...m, ref })));
    });
    return out;
  });
}

/** Look at the neighbours in the member list to see which end of the way comes first. */
function travelledBackwards(ds: Dataset, ms: Member[], i: number, old: OsmWay): boolean {
  const first = old.nodes[0], last = old.nodes[old.nodes.length - 1];
  const wayAt = (step: number) => {
    let k = i + step;
    while (ms[k] && ms[k].type !== 'way') k += step;
    const m = ms[k];
    return m && m.ref !== old.id ? endsOf(ds.way(m.ref)) : [];
  };
  const before = wayAt(-1), after = wayAt(1);
  let score = 0; // positive: forwards
  if (before.includes(first)) score++;
  if (before.includes(last)) score--;
  if (after.includes(last)) score++;
  if (after.includes(first)) score--;
  if (score === 0) return ms[i].role === 'backward' && !before.length && !after.length;
  return score < 0;
}

/** Turn restrictions keep only the piece that touches the junction; a split via way keeps all of it. */
function turnMembers(ds: Dataset, ms: Member[], old: OsmWay, ids: number[]): Member[] {
  const via = ms.filter(m => m.role === 'via' || m.role === 'intersection').flatMap(m => (m.type === 'node' ? [m.ref] : m.type === 'way' ? (m.ref === old.id ? endsOf(old) : endsOf(ds.way(m.ref))) : []));
  return ms.flatMap(m => {
    if (m.type !== 'way' || m.ref !== old.id) return [m];
    if (m.role === 'via') return ids.map(ref => ({ ...m, ref }));
    const touching = ids.find(id => endsOf(ds.way(id)).some(n => via.includes(n)));
    return [{ ...m, ref: touching ?? old.id }];
  });
}
