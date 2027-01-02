import type { Dataset, Tx } from '../osm/dataset';
import { keyOf, type OsmElement, type OsmRelation, type Tags } from '../osm/types';
import { autoName, createMaster, isEmptyLine, isLine, masterOf } from './create';
import { canonicalRole, classify, guessSchema, isCircular, servedStops } from './members';
import { FALLBACK, modeOf } from './modes';
import { countGaps, fromFirstStop, planTurn, repairOrder, stopPositions, stopsFirst } from './paths';
import { type Extra, extraStops } from './repeats';
import { onewayFor, traceLine, traceRoute } from './trace';
import { counted } from './words';

/**
 * `blocker` is only for things the OSM API itself refuses. Everything else is advice and never stops an upload.
 * `problem` is certainly wrong in the relation. `maybe` can be right as it is, or cannot be put right in a route
 * relation, such as a bus going against one-way where the road lacks the tag that allows it. Those are hidden until asked for.
 */
export type Severity = 'blocker' | 'problem' | 'maybe';
export interface Issue {
  code: string;
  severity: Severity;
  title: string;
  detail?: string;
  /** Positions in relation.members this is about. */
  members?: number[];
  /** `about` says what a short label leaves out. */
  fix?: { label: string; about?: string; run: (tx: Tx) => void };
  /** Safe to apply to many routes without looking at each. */
  bulk?: boolean;
}

export function apiBlockers(el: OsmElement): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(el.tags ?? {})) {
    if (!k.trim()) out.push('A tag has an empty key');
    else if (!v.trim()) out.push(`Tag “${k}” has no value`);
    if ([...k].length > 255 || [...v].length > 255) out.push(`Tag “${k.slice(0, 30)}” is longer than 255 characters`);
  }
  if (el.type === 'relation') {
    if (el.members.length > 32000) out.push('More than 32,000 members');
    if (el.members.some(m => [...m.role].length > 255)) out.push('A role is longer than 255 characters');
  }
  if (el.type === 'way' && (el.nodes.length < 2 || el.nodes.length > 2000))
    out.push('A way must have 2 to 2,000 nodes');
  return out;
}

const setTag = (r: OsmRelation, fn: (t: Tags) => void) => (tx: Tx) =>
  tx.tags('relation', r.id, t => {
    fn(t);
    return t;
  });

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const saidTwice = (x: Extra) => {
  const at = x.at.map(i => i + 1),
    list = `${at.slice(0, -1).join(', ')} and ${at[at.length - 1]}`;
  return `${x.name || 'Unnamed stop'} is in the list at ${list}${x.passed === null ? '' : `, but the route passes it ${times(x.passed)}`}`;
};

export function validateRoute(ds: Dataset, r: OsmRelation): Issue[] {
  const out: Issue[] = [],
    t = r.tags ?? {},
    schema = guessSchema(ds, r),
    mode = modeOf(t);
  const cls = r.members.map(m => classify(ds, m));
  const at = (f: (i: number) => boolean) => r.members.flatMap((_, i) => (f(i) ? [i] : []));
  for (const b of apiBlockers(r)) out.push({ code: 'api', severity: 'blocker', title: b });
  // What is checked below is about the stops and ways of a route. The line is deleted elsewhere, as what contains it has to be read first.
  if (isLine(r)) {
    if (isEmptyLine(r)) out.push({ code: 'empty', severity: 'problem', title: 'Line without routes' });
    return out;
  }

  // Members
  const gone = at(i => ds.isDeleted(keyOf(r.members[i].type, r.members[i].ref)));
  if (gone.length)
    out.push({
      code: 'deleted',
      severity: 'problem',
      title: `${counted(gone.length, 'member')} no longer in OSM`,
      members: gone,
      fix: { label: 'Remove them', run: tx => tx.members(r.id, ms => ms.filter((_, i) => !gone.includes(i))) },
    });

  const legs = traceRoute(ds, r),
    known = legs.filter(l => !l.missing);
  if (schema === 'v1') {
    out.push({
      code: 'v1',
      severity: 'maybe',
      title: 'Both directions in one relation (PTv1)',
      detail: 'You can edit it as it is, or press Convert to PTv2.',
    });
  } else {
    const gaps = legs.filter(l => l.gapBefore);
    if (gaps.length) {
      const repair = repairOrder(ds, r);
      out.push({
        code: 'gaps',
        severity: 'problem',
        title: counted(gaps.length, 'gap') + ' in the path',
        members: gaps.map(l => l.index),
        detail: legs.some((l, i) => l.gapBefore && planTurn(ds, r, i))
          ? 'The route turns off partway along a road, so the road has to be split there.'
          : undefined,
        ...(repair && {
          bulk: repair.complete,
          fix: {
            label: 'Fix order',
            about: repair.about,
            run: tx => tx.members(r.id, ms => stopsFirst(ds, ms, repair.ways)),
          },
        }),
      });
    }
    const wrong = known.filter(l => {
      const o = onewayFor(ds.way(l.way)?.tags, mode.rail);
      return o !== 0 && o !== l.dir;
    });
    if (wrong.length)
      out.push({
        code: 'oneway',
        severity: 'maybe',
        title: `${counted(wrong.length, 'way')} travelled against one-way`,
        members: wrong.map(l => l.index),
      });

    const firstPath = cls.indexOf('path'),
      late = at(i => firstPath >= 0 && i > firstPath && (cls[i] === 'stop' || cls[i] === 'platform'));
    if (late.length)
      out.push({
        code: 'order',
        severity: 'maybe',
        bulk: true,
        title: `${counted(late.length, 'stop')} listed after the ways`,
        members: late,
        fix: { label: 'Move stops to the top', run: tx => tx.members(r.id, ms => stopsFirst(ds, ms)) },
      });

    const roles = at(
      i =>
        cls[i] !== 'other' &&
        !!ds.get(keyOf(r.members[i].type, r.members[i].ref)) &&
        canonicalRole(ds, r.members[i]) !== r.members[i].role,
    );
    if (roles.length)
      out.push({
        code: 'roles',
        severity: 'maybe',
        bulk: schema === 'v2',
        title: `${counted(roles.length, 'member')} with an unusual role`,
        members: roles,
        fix: {
          label: 'Set standard roles',
          run: tx =>
            tx.members(r.id, ms => ms.map((m, i) => (roles.includes(i) ? { ...m, role: canonicalRole(ds, m) } : m))),
        },
      });

    const stops = servedStops(ds, r),
      whole = known.length > 0 && !countGaps(legs) && known.length === legs.length,
      line = whole ? traceLine(ds, legs) : null,
      extras = extraStops(ds, r, line);
    for (const clear of [true, false]) {
      const list = extras.filter(x => !!x.drop === clear);
      if (!list.length) continue;
      const drop = new Set(list.flatMap(x => x.drop ?? []).flatMap(i => stops[i].entries.map(e => e.index)));
      out.push({
        code: 'twice',
        severity: 'problem',
        title: list.length === 1 ? 'Stop listed twice' : `${list.length} stops listed twice`,
        detail: list.slice(0, 3).map(saidTwice).join('; '),
        members: list.flatMap(x => x.at.map(i => stops[i].entries[0].index)),
        fix: clear
          ? {
              ...(drop.size > 1 && list.flatMap(x => x.drop!).length > 1
                ? { label: 'Remove the extra ones' }
                : { label: 'Remove the extra one' }),
              about: `Takes out ${list
                .flatMap(x => x.drop!)
                .map(i => `number ${i + 1}`)
                .join(', ')}`,
              run: tx => tx.members(r.id, ms => ms.filter((_, i) => !drop.has(i))),
            }
          : undefined,
      });
    }
    if (line) {
      const pos = stopPositions(line, stops),
        extra = new Set(extras.flatMap(x => x.drop ?? [])),
        kept = stops.flatMap((_, i) => (extra.has(i) ? [] : [i])),
        right = stopPositions(
          line,
          kept.map(i => stops[i]),
        );
      const far = pos.flatMap((p, i) => (stops[i].at && p.along === null ? [i] : []));
      if (far.length)
        out.push({
          code: 'far',
          severity: 'maybe',
          title: `${counted(far.length, 'stop')} away from the path`,
          detail: far
            .slice(0, 3)
            .map(i => `${stops[i].name || 'Unnamed stop'}, ${Math.round(pos[i].d)} m`)
            .join('; '),
          members: far.map(i => stops[i].entries[0].index),
        });
      const jumbled = kept.filter((_, k) => !right[k].inOrder);
      if (jumbled.length) {
        const order = stops
          .map((s, i) => ({ s, along: pos[i].along ?? (i ? pos[i - 1].along : 0) ?? 0 }))
          .sort((a, b) => a.along - b.along);
        out.push({
          code: 'jumbled',
          severity: 'problem',
          title: `${counted(jumbled.length, 'stop')} out of order`,
          members: jumbled.map(i => stops[i].entries[0].index),
          detail: jumbled
            .slice(0, 3)
            .map(i => stops[i].name || 'Unnamed stop')
            .join('; '),
          fix: {
            label: 'Order along the path',
            run: tx =>
              tx.members(r.id, ms => {
                const o = order.flatMap(x => x.s.entries.map(e => ms[e.index])),
                  rest = ms.filter(m => !o.includes(m));
                return stopsFirst(ds, [...o, ...rest]);
              }),
          },
        });
      }
      const ways = jumbled.length ? null : fromFirstStop(ds, r);
      if (ways)
        out.push({
          code: 'start',
          severity: 'maybe',
          title: 'Ways do not start at the first stop',
          detail: 'This is a circular route, so it can stay as it is.',
          fix: {
            label: 'Start at the first stop',
            about: 'Lists the same ways from the road with the first stop',
            run: tx => tx.members(r.id, ms => stopsFirst(ds, ms, ways)),
          },
        });
    }
  }
  if (!cls.includes('path'))
    out.push({
      code: 'nopath',
      severity: 'maybe',
      title: 'No ways yet',
      detail: cls.some(c => c !== 'other') ? 'Build the path from the stops.' : undefined,
    });
  if (!cls.some(c => c === 'stop' || c === 'platform'))
    out.push({ code: 'nostops', severity: 'maybe', title: 'No stops yet' });

  // Tags
  if (mode === FALLBACK)
    out.push({ code: 'mode', severity: 'problem', title: `Unknown route type “${t.route ?? ''}”` });
  if (!t.ref) out.push({ code: 'ref', severity: 'maybe', title: 'No route number (ref)' });
  if (schema === 'v2' && t['public_transport:version'] !== '2')
    out.push({
      code: 'version',
      severity: 'maybe',
      bulk: true,
      title: 'Not marked as PTv2',
      fix: {
        label: 'Mark as PTv2',
        about: 'Adds the tag public_transport:version=2',
        run: setTag(r, x => {
          x['public_transport:version'] = '2';
        }),
      },
    });
  if (t.color && !t.colour)
    out.push({
      code: 'color',
      severity: 'maybe',
      bulk: true,
      title: 'Uses color instead of colour',
      fix: {
        label: 'Rename to colour',
        run: setTag(r, x => {
          x.colour = x.color;
          delete x.color;
        }),
      },
    });
  if (schema !== 'v1') {
    const stops = servedStops(ds, r),
      a = stops[0]?.name,
      b = stops.at(-1)?.name;
    if ((!t.from && a) || (!t.to && b))
      out.push({
        code: 'fromto',
        severity: 'maybe',
        bulk: true,
        title: 'From or to is missing',
        fix: {
          label: 'Use end stops',
          about: 'Takes them from the names of the first and the last stop',
          run: setTag(r, x => {
            x.from ||= a ?? '';
            x.to ||= b ?? '';
            if (!x.from) delete x.from;
            if (!x.to) delete x.to;
          }),
        },
      });
    if (!t.name && t.from && t.to) {
      const like = (masterOf(ds, r.id)?.members ?? [])
          .map(m => ds.relation(m.ref)?.tags)
          .find(x => x?.name && x.route === t.route),
        name = autoName(t, like, masterOf(ds, r.id)?.tags?.name);
      out.push({
        code: 'name',
        severity: 'maybe',
        title: 'No name',
        detail: name,
        fix: {
          label: 'Use this name',
          run: setTag(r, x => {
            x.name = name;
          }),
        },
      });
    }
    // A circular route has no other direction to be joined with.
    if (!masterOf(ds, r.id) && !isCircular(ds, r))
      out.push({
        code: 'master',
        severity: 'maybe',
        title: 'Not in a route_master',
        fix: {
          label: 'Create one',
          run: tx => {
            createMaster(tx, [r.id]);
          },
        },
      });
  }
  const rank = { blocker: 0, problem: 1, maybe: 2 };
  return out.sort((x, y) => rank[x.severity] - rank[y.severity]);
}
export type IssueLevel = Severity | 'none';
export const worst = (is: Issue[]): IssueLevel => is[0]?.severity ?? 'none';

/** Apply every safe fix to a route, one after another because each may change member positions. */
export function fixSafe(tx: Tx, id: number, codes?: Set<string>): number {
  let n = 0;
  for (let guard = 0; guard < 12; guard++) {
    const r = tx.ds.relation(id);
    const i = r && validateRoute(tx.ds, r).find(x => x.fix && x.bulk && (!codes || codes.has(x.code)));
    if (!i) break;
    const before = tx.ds.relation(id);
    i.fix!.run(tx);
    if (tx.ds.relation(id) === before) break;
    n++;
  }
  return n;
}
