import type { Dataset } from '../osm/dataset';
import { keyOf, type LonLat, type Member, type OsmRelation, type OsmWay, type Tags } from '../osm/types';
import { dist, lineLength, project } from './geo';
import {
  canonicalRole,
  classify,
  groupAt,
  isPlatformTags,
  isStopTags,
  memberName,
  memberPoint,
  type ServedStop,
  servedStops,
  stopEntries,
} from './members';
import { type Mode, modeOf } from './modes';
import { cutsFor, type GapPlan, inCount, type Loose, ringCuts, stopPositions } from './paths';
import { type Path, Router, type Span, wayCost } from './router';
import { isDirectional, isRing, type Leg, legCoords, traceRoute } from './trace';

/**
 * Stops and ways of a route follow each other: after a change of its ways the stops along the new path are suggested,
 * and after a change of its stops a path through them. Nothing here changes the route.
 */

const BESIDE = 30,
  AWAY = 45;
const key = (m: Member) => keyOf(m.type, m.ref);

/** What a route was like when its stops and ways were last known to suit each other. Splitting a road does not change it. */
export interface Shape {
  stops: Set<string>;
  order: string;
  pairs: Set<string>;
  pieces: LonLat[][];
  gaps: number;
  whole: boolean;
}
const pairsOf = (l: Leg) => l.nodes.slice(1).map((n, i) => `${l.nodes[i]}>${n}`);
export function shapeOf(ds: Dataset, r: OsmRelation): Shape {
  const legs = traceRoute(ds, r),
    on = legs.filter(l => !l.missing),
    stops = stopEntries(ds, r);
  return {
    stops: new Set(stops.map(s => key(s.member))),
    order: stops.map(s => key(s.member)).join(),
    pairs: new Set(on.flatMap(pairsOf)),
    pieces: on.map(l => legCoords(ds, l)).filter(c => c.length > 1),
    gaps: legs.filter(l => l.gapBefore).length,
    whole: on.length === legs.length,
  };
}
const away = (p: LonLat, pieces: LonLat[][]) => pieces.reduce((d, c) => Math.min(d, project(p, c).d), Infinity);

export interface StopChange {
  member: Member;
  name: string;
  at: LonLat;
  along: number;
}
export interface StopOffer {
  kind: 'stops';
  add: StopChange[];
  drop: StopChange[] /** The ways that the route has left. */;
  gone: LonLat[][];
}
export interface PathOffer {
  kind: 'path';
  plan: GapPlan & { loose: Loose };
  /** The stops the path is about. They are `off` when they are not on the way yet, otherwise they have been taken out. */
  off: string[];
  add: LonLat[][];
  gone: LonLat[][];
  longer: number;
  cuts: Map<number, number[]>;
}
export type Offer = StopOffer | PathOffer;

/** The whole line and how far along it each leg starts. */
function measure(ds: Dataset, legs: Leg[]) {
  const line: LonLat[] = [],
    starts: number[] = [];
  let run = 0;
  for (const l of legs) {
    const c = legCoords(ds, l),
      p = line.at(-1);
    if (p && c[0]) run += dist(p, c[0]);
    starts.push(run);
    run += lineLength(c);
    line.push(...(p && c[0] && p[0] === c[0][0] && p[1] === c[0][1] ? c.slice(1) : c));
  }
  return { line, starts };
}
/** The new stretches of the path, each in the direction of travel. Where the route turns round, the way back is one of its own. */
function fresh(ds: Dataset, legs: Leg[], was: Shape) {
  const out: { c: LonLat[]; start: number }[] = [],
    { starts } = measure(ds, legs);
  let last = 0,
    before = 0;
  legs.forEach((l, k) => {
    let at = starts[k];
    for (let i = 1; i < l.nodes.length; i++) {
      const a = l.nodes[i - 1],
        b = l.nodes[i],
        p = ds.coord(a),
        q = ds.coord(b),
        from = at;
      if (p && q) at += dist(p, q);
      if (was.pairs.has(`${a}>${b}`) || !p || !q) {
        last = 0;
        continue;
      }
      if (last === a && before !== b) out[out.length - 1].c.push(q);
      else out.push({ c: [p, q], start: from });
      before = a;
      last = b;
    }
  });
  return out;
}
/** Around the new stretches, where stops have to be known. Null when the ways are the same as before. */
export function whereNew(ds: Dataset, r: OsmRelation, was: Shape): LonLat[] | null {
  const f = fresh(ds, traceRoute(ds, r), was).flatMap(f => f.c);
  return f.length ? f : null;
}

const RAIL = ['train', 'subway', 'light_rail', 'monorail', 'tram', 'ferry', 'aerialway', 'funicular'],
  ROAD = ['bus', 'trolleybus', 'share_taxi', 'minibus', 'coach'];
/** Whether a stop is for this type of transport, as far as its tags tell. */
export function servesMode(t: Tags = {}, mode: Mode): boolean {
  if (t[mode.id] === 'yes') return true;
  if (t[mode.id] === 'no') return false;
  const road = ROAD.includes(mode.id),
    said = [...RAIL, ...ROAD].filter(k => t[k] === 'yes');
  if (road)
    return (
      t.highway === 'bus_stop' ||
      said.some(k => ROAD.includes(k)) ||
      (!said.length && !t.railway && t.amenity !== 'ferry_terminal' && t.aerialway === undefined)
    );
  if (mode.id === 'ferry') return t.amenity === 'ferry_terminal' || !!t.ferry;
  if (mode.id === 'tram') return t.railway === 'tram_stop' || (t.railway === 'platform' && !said.length);
  return t.highway !== 'bus_stop' && t.railway !== 'tram_stop' && !said.length && !!t.railway;
}

/** The stops along new ways, and those that only the old ways passed. */
export function offerStops(ds: Dataset, r: OsmRelation, was: Shape, leftHand: boolean): StopOffer | null {
  if (!isDirectional(ds, r)) return null;
  const legs = traceRoute(ds, r),
    mode = modeOf(r.tags);
  // While a gap is open, the road that closes it is still to come.
  if (!legs.length || legs.some(l => l.missing) || !was.whole || legs.filter(l => l.gapBefore).length > was.gaps)
    return null;
  const now = shapeOf(ds, r),
    runs = fresh(ds, legs, was),
    left = [...was.pairs].some(p => !now.pairs.has(p));
  if (!runs.length && !left) return null;
  const mine = new Set(legs.map(l => l.way));
  const kept = legs.flatMap(l =>
    l.nodes
      .slice(1)
      .flatMap((n, i) => (was.pairs.has(`${l.nodes[i]}>${n}`) ? [[ds.coord(l.nodes[i])!, ds.coord(n)!]] : []))
      .filter(c => c[0] && c[1]),
  );
  const entries = stopEntries(ds, r),
    listed = new Set(entries.map(e => key(e.member)));
  const positions = entries.some(e => e.cls === 'stop') && entries.some(e => e.cls === 'platform'),
    onlyPositions = entries.length > 0 && entries.every(e => e.cls === 'stop');
  const roads = runs.length
    ? ([...ds.all('way')] as OsmWay[]).filter(w => !mine.has(w.id) && wayCost(w.tags, mode) > 0)
    : [];
  const found: (StopChange & { platform: boolean; uses: number })[] = [];
  const consider = (type: 'node' | 'way', id: number, tags?: Tags) => {
    const platform = isPlatformTags(tags),
      m: Member = { type, ref: id, role: platform ? 'platform' : 'stop' };
    if (!platform && !isStopTags(tags)) return;
    if (
      (platform ? onlyPositions : !positions && !onlyPositions) ||
      listed.has(key(m)) ||
      was.stops.has(key(m)) ||
      !servesMode(tags, mode)
    )
      return;
    const at = memberPoint(ds, m);
    if (!at) return;
    for (const run of runs) {
      if (!near(at, run.c, BESIDE)) continue;
      const p = project(at, run.c);
      if (p.d > (platform ? BESIDE : 2)) continue;
      // Passengers board at the kerb. A platform on the far side is for the other direction.
      if (!mode.rail && platform && p.d > 1.5 && (leftHand ? -p.side : p.side) < 0) continue;
      if (away(at, kept) < p.d) continue;
      if (
        platform &&
        roads.some(w => {
          const c = w.nodes.map(n => ds.coord(n)).filter(Boolean) as LonLat[];
          return c.length > 1 && near(at, c, p.d) && project(at, c).d < p.d - 1;
        })
      )
        continue;
      found.push({
        member: m,
        name: memberName(ds, m),
        at,
        along: run.start + p.along,
        platform,
        uses: ds.parents(type, id).filter(x => x.tags?.type === 'route').length,
      });
      return;
    }
  };
  if (runs.length) {
    for (const n of ds.all('node')) if (n.tags && n.type === 'node') consider('node', n.id, n.tags);
    for (const w of ds.all('way')) if (isPlatformTags(w.tags)) consider('way', w.id, w.tags);
  }
  // One stop is often mapped both as a point and as a shape. The one that other routes list is meant, or else the point.
  const add = found
    .filter(
      (s, i) =>
        !found.some(
          (o, k) =>
            k !== i &&
            o.platform === s.platform &&
            dist(o.at, s.at) < 40 &&
            (o.name === s.name || !o.name || !s.name) &&
            o.member.type !== s.member.type &&
            (o.uses > s.uses || (o.uses === s.uses && o.member.type === 'node')),
        ),
    )
    // At one stop the stop position comes before its platform.
    .sort((a, b) => a.along - b.along)
    .reduce<typeof found>((out, x) => {
      const p = out.at(-1);
      if (p?.platform && !x.platform && x.along - p.along < 30 && (!p.name || !x.name || p.name === x.name))
        out.splice(-1, 0, x);
      else out.push(x);
      return out;
    }, [])
    .map(({ member, name, at, along }) => ({ member, name, at, along }));
  const drop = !left
    ? []
    : servedStops(ds, r).flatMap(s =>
        // A stop position goes where its platform goes.
        s.at && away(s.at, was.pieces) <= AWAY && away(s.at, now.pieces) > AWAY
          ? s.entries.flatMap(e =>
              e.at && was.stops.has(key(e.member)) ? [{ member: e.member, name: e.name, at: e.at, along: 0 }] : [],
            )
          : [],
      );
  return add.length || drop.length ? { kind: 'stops', add, drop, gone: leftBehind(ds, was, now) } : null;
}
/** The stretches of the old path where the route does not go any more, in neither direction. */
function leftBehind(ds: Dataset, was: Shape, now: Shape): LonLat[][] {
  const out: LonLat[][] = [],
    drawn = new Set<string>();
  let end = '';
  for (const p of was.pairs) {
    const [a, b] = p.split('>'),
      back = `${b}>${a}`,
      x = ds.coord(Number(a)),
      y = ds.coord(Number(b));
    if (!x || !y || now.pairs.has(p) || now.pairs.has(back) || drawn.has(back)) {
      end = '';
      continue;
    }
    drawn.add(p);
    if (end === a) out.at(-1)!.push(y);
    else out.push([x, y]);
    end = b;
  }
  return out;
}
function near(p: LonLat, c: LonLat[], d: number) {
  const y = d / 111320,
    x = y / Math.cos((p[1] * Math.PI) / 180);
  return c.some((q, i) => {
    const o = c[Math.max(0, i - 1)];
    return (
      Math.min(q[0], o[0]) - x <= p[0] &&
      Math.max(q[0], o[0]) + x >= p[0] &&
      Math.min(q[1], o[1]) - y <= p[1] &&
      Math.max(q[1], o[1]) + y >= p[1]
    );
  });
}
/** The members of a route with the chosen stops taken out and put in where the path passes them. */
export function withStops(ds: Dataset, r: OsmRelation, add: StopChange[], drop: StopChange[]): Member[] {
  const out = new Set(drop.map(d => key(d.member)));
  let ms = r.members.filter(m => !(out.has(key(m)) && classify(ds, m) !== 'path')),
    least = 0;
  const { line } = measure(ds, traceRoute(ds, r)),
    count = inCount(line, stopPositions(line, stopEntries(ds, r)));
  const first = add.filter(a => count(a.along) === a.along),
    past = add.filter(a => count(a.along) !== a.along).map(a => ({ ...a, along: count(a.along) }));
  for (const a of [...first, ...past]) {
    const m = { ...a.member, role: canonicalRole(ds, a.member) || a.member.role },
      stops = stopEntries(ds, { ...r, members: ms }),
      at = stopPositions(line, stops);
    const after = stops[at.findIndex(p => p.along !== null && p.inOrder && p.along > a.along)];
    // They come in the order of travel, so none goes before the last one put in, such as on the way back over the same road.
    const i = Math.max(
      least,
      after
        ? Math.min(...groupAt(ds, { ...r, members: ms }, after.index))
        : stops.length
          ? stops[stops.length - 1].index + 1
          : 0,
    );
    ms = [...ms.slice(0, i), m, ...ms.slice(i)];
    least = i + 1;
  }
  return ms;
}

// ---- A path for changed stops ------------------------------------------------
interface Seen {
  stop: ServedStop;
  ok: boolean;
  leg: number;
  along: number;
}
/** Where each stop is on the way, and whether the route really passes it. */
function seen(ds: Dataset, r: OsmRelation, legs: Leg[]): Seen[] {
  const { line, starts } = measure(ds, legs),
    round = lineLength(line),
    mode = modeOf(r.tags),
    mine = new Set(legs.map(l => l.way));
  const stops = servedStops(ds, r),
    at = stopPositions(line, stops),
    roads = ([...ds.all('way')] as OsmWay[]).filter(w => !mine.has(w.id) && wayCost(w.tags, mode) > 0);
  return stops.map((stop, i) => {
    const p = at[i],
      on = p.along !== null && p.inOrder && p.d <= 60;
    // Beside another road it belongs to that one, although the route may pass close by.
    const other =
      on &&
      p.d > 8 &&
      roads.some(w => {
        const c = w.nodes.map(n => ds.coord(n)).filter(Boolean) as LonLat[];
        return c.length > 1 && near(stop.at!, c, p.d) && project(stop.at!, c).d < p.d - 4;
      });
    return {
      stop,
      ok: on && !other,
      along: p.along ?? 0,
      leg:
        p.along === null
          ? -1
          : Math.max(
              0,
              starts.findLastIndex(s => s <= (p.along! > round + 0.01 ? p.along! - round : p.along!) + 0.01),
            ),
    };
  });
}
/** Stops that have been added or moved since, but are not on the way. Roads around them have to be known to find a path. */
export function offPath(ds: Dataset, r: OsmRelation, was: Shape): LonLat[] | null {
  const f = findOff(ds, r, was);
  return f && ([f.prev?.stop.at, ...f.group.map(s => s.stop.at), f.next?.stop.at].filter(Boolean) as LonLat[]);
}
function findOff(ds: Dataset, r: OsmRelation, was: Shape) {
  const legs = traceRoute(ds, r);
  if (!was.pairs.size || !legs.length || legs.some(l => l.missing)) return null;
  const now = seen(ds, r, legs),
    order = stopEntries(ds, r).map(e => key(e.member)),
    kept = order.filter(k => was.stops.has(k)).join(),
    moved =
      was.order
        .split(',')
        .filter(k => order.includes(k))
        .join() !== kept;
  const bad = (s: Seen) =>
    !s.ok && !!s.stop.at && (s.stop.entries.some(e => !was.stops.has(key(e.member))) || (moved && s.leg >= 0));
  const a = now.findIndex(bad);
  if (a < 0) return null;
  let b = a;
  while (b + 1 < now.length && bad(now[b + 1])) b++;
  const prev = now.slice(0, a).findLast(s => s.ok),
    next = now.slice(b + 1).find(s => s.ok);
  return prev || next ? { legs, group: now.slice(a, b + 1), prev, next } : null;
}
const asPoint = (s: ServedStop) => ({
  at: s.at!,
  node: s.entries[0].member.type === 'node' ? s.entries[0].member.ref : undefined,
});
/** Where the roads have to be known: around stops that are off the way, or around the place of those taken out. */
export function whereRoads(ds: Dataset, r: OsmRelation, was: Shape): LonLat[] | null {
  const off = offPath(ds, r, was);
  if (off) return off;
  const here = new Set(stopEntries(ds, r).map(e => key(e.member))),
    order = was.order.split(','),
    a = order.findIndex(k => !here.has(k)),
    b = order.findLastIndex(k => !here.has(k));
  if (!was.order || a < 1 || b === order.length - 1) return null; // at either end only roads of the route are left out
  const at = order
    .slice(a - 1, b + 2)
    .map(point(ds))
    .filter(Boolean) as LonLat[];
  return at.length > 1 ? at : null;
}
/** After a suggested path was taken: stops that are still off the way go on counting as new, and the ways as changed. */
export function afterPath(ds: Dataset, r: OsmRelation, was: Shape): Shape {
  const now = shapeOf(ds, r),
    off = findOff(ds, r, was);
  for (const s of off ? seen(ds, r, off.legs) : [])
    if (!s.ok) for (const e of s.stop.entries) if (!was.stops.has(key(e.member))) now.stops.delete(key(e.member));
  return { ...now, pairs: was.pairs, pieces: was.pieces };
}
/** Nothing is open: the path has no new gap and all changed stops are on it. */
export function isSettled(ds: Dataset, r: OsmRelation, was: Shape): boolean {
  const legs = traceRoute(ds, r);
  return !legs.some(l => l.missing) && legs.filter(l => l.gapBefore).length <= was.gaps && !findOff(ds, r, was);
}
const memberOf = (k: string): Member => ({
  type: k[0] === 'n' ? 'node' : k[0] === 'w' ? 'way' : 'relation',
  ref: Number(k.slice(1)),
  role: '',
});
const point = (ds: Dataset) => (k: string) => memberPoint(ds, memberOf(k));
/** A stop that stays, passed on the same road and in the same direction as now. */
const onLeg = (legs: Leg[], s: Seen) => ({ ...asPoint(s.stop), on: { way: legs[s.leg].way, dir: legs[s.leg].dir } });
const nodesOf = (ds: Dataset, s: Span) => {
  const n = ds.way(s.way)!.nodes.slice(Math.min(s.from, s.to), Math.max(s.from, s.to) + 1);
  return s.from > s.to ? n.reverse() : n;
};

/** Let the first span begin, or the last one end, at this node. On a closed way that may be beyond its first node, which takes a span more. */
function reach(ds: Dataset, spans: Span[], node: number, first: boolean) {
  const s = spans.at(first ? 0 : -1)!,
    w = ds.way(s.way)!,
    end = first ? 'from' : 'to';
  if (!isRing(w)) {
    s[end] = first ? w.nodes.indexOf(node) : w.nodes.lastIndexOf(node);
    return;
  }
  const up = s.to > s.from === first, // whether the numbers fall towards the node
    at = w.nodes.flatMap((n, i) => (n === node ? [i] : [])),
    on = at.filter(i => (up ? i <= s[end] : i >= s[end])),
    last = w.nodes.length - 1;
  if (!at.length || on.length) {
    s[end] = !at.length ? -1 : up ? Math.max(...on) : Math.min(...on);
    return;
  }
  s[end] = up ? 0 : last;
  const more = { way: s.way, from: up ? last : 0, to: up ? last : 0 };
  more[end] = at[0];
  first ? spans.unshift(more) : spans.push(more);
}
/** Fit a path that begins and ends on the present way into it. Legs that stay as they are are left alone. */
function splice(ds: Dataset, r: OsmRelation, legs: Leg[], path: Path, prev?: Seen, next?: Seen): PathOffer | null {
  const spans = path.spans.map(s => ({ ...s }));
  const on = (s: Span, about: number, first: boolean) => {
    const n = nodesOf(ds, s),
      a = first ? n[0] : n.at(-2)!,
      b = first ? n[1] : n.at(-1)!;
    return (
      legs
        .map((l, i) => ({ l, i }))
        .filter(
          x =>
            Math.abs(x.i - about) < 3 &&
            x.l.way === s.way &&
            x.l.nodes.some((v, k) => v === a && x.l.nodes[k + 1] === b),
        )
        .sort((x, y) => Math.abs(x.i - about) - Math.abs(y.i - about))[0]?.i ?? -1
    );
  };
  let from = 0,
    to = legs.length - 1;
  if (prev) {
    from = on(spans[0], prev.leg, true);
    if (from < 0) return null;
    reach(ds, spans, legs[from].nodes[0], true);
  }
  if (next) {
    to = on(spans.at(-1)!, next.leg, false);
    if (to < 0) return null;
    reach(ds, spans, legs[to].nodes.at(-1)!, false);
  }
  if (from > to || spans.some(s => s.from < 0 || s.to < 0 || s.from === s.to)) return null;
  /** How many spans at this end run just as the leg does. Over the first node of a closed way it takes two of them. */
  const same = (l: Leg, first: boolean) => {
    const s = spans.at(first ? 0 : -1),
      w = s && ds.way(s.way);
    if (!w || s.way !== l.way) return 0;
    const two = spans.at(first ? 1 : -2),
      size = isRing(w) && spans.length > 1 && two!.way === s.way ? 2 : 1,
      n = (first ? spans.slice(0, size) : spans.slice(-size)).flatMap((x, i) => nodesOf(ds, x).slice(i ? 1 : 0));
    return n.length === l.nodes.length && n[0] === l.nodes[0] && n[1] === l.nodes[1] ? size : 0;
  };
  // A closed way with nothing before or after it does not tell where the route comes on to it or leaves it.
  const open = {
    start: !prev || from === 0 || !!legs[from].gapBefore,
    end: !next || to === legs.length - 1 || !!legs[to + 1].gapBefore,
  };
  for (; prev && spans.length && from <= to; from++) {
    const n = same(legs[from], true);
    if (!n) break;
    spans.splice(0, n);
    open.start = false;
  }
  for (; next && spans.length && from <= to; to--) {
    const n = same(legs[to], false);
    if (!n) break;
    spans.splice(-n);
    open.end = false;
  }
  if (!spans.length && from > to) return null;
  const old = legs.slice(from, to + 1),
    had = new Set(old.flatMap(pairsOf)),
    has = new Set(
      spans.flatMap(s => {
        const n = nodesOf(ds, s);
        return n.slice(1).map((x, i) => `${n[i]}>${x}`);
      }),
    );
  const parts = (lists: number[][], not: Set<string>) =>
    lists.flatMap(n => {
      const out: LonLat[][] = [];
      let open = false;
      for (let i = 1; i < n.length; i++) {
        const p = ds.coord(n[i - 1]),
          q = ds.coord(n[i]);
        if (!p || !q || not.has(`${n[i - 1]}>${n[i]}`)) open = false;
        else if (open) out.at(-1)!.push(q);
        else {
          out.push([p, q]);
          open = true;
        }
      }
      return out;
    });
  const add = parts(
      spans.map(s => nodesOf(ds, s)),
      had,
    ),
    gone = parts(
      old.map(l => l.nodes),
      has,
    ),
    len = (l: LonLat[][]) => l.reduce((s, c) => s + lineLength(c), 0);
  if (!add.length && !gone.length) return null;
  const loose: Loose = prev && next ? false : prev ? 'end' : 'start',
    plain = {
      spans,
      length: len(
        spans.map(
          s =>
            nodesOf(ds, s)
              .map(n => ds.coord(n))
              .filter(Boolean) as LonLat[],
        ),
      ),
    };
  // Members are counted in the relation, where stops may stand between the ways.
  const first = from < legs.length ? legs[from].index : legs.at(-1)!.index + 1,
    last = from <= to ? legs[to].index : first - 1;
  // Drawn once where it goes there and back over the same road.
  const drawn = new Set<string>(),
    once = add.flatMap(c => {
      const out: LonLat[][] = [];
      let open = false;
      for (let i = 1; i < c.length; i++) {
        const k = [String(c[i - 1]), String(c[i])].sort().join('|');
        if (drawn.has(k)) open = false;
        else {
          drawn.add(k);
          if (open) out.at(-1)!.push(c[i]);
          else out.push([c[i - 1], c[i]]);
          open = true;
        }
      }
      return out;
    });
  const rings = ringCuts(ds, plain, open, {
    ...r,
    members: [...r.members.slice(0, first), { type: 'relation', ref: 0, role: '' }, ...r.members.slice(last + 1)],
  });
  return {
    kind: 'path',
    plan: { path: plain, first, last, loose, rings },
    off: [],
    add: once,
    gone,
    longer: len(add) - len(gone),
    cuts: new Map([...cutsFor(ds, plain, loose), ...rings]),
  };
}

export function offerPath(ds: Dataset, r: OsmRelation, was: Shape, leftHand: boolean): PathOffer | null {
  if (!isDirectional(ds, r)) return null;
  const f = findOff(ds, r, was),
    names = (l: ServedStop[]) => l.map(s => s.name);
  if (f) {
    const points = [
      ...(f.prev ? [onLeg(f.legs, f.prev)] : []),
      ...f.group.map(g => asPoint(g.stop)),
      ...(f.next ? [onLeg(f.legs, f.next)] : []),
    ];
    const res = new Router(ds, modeOf(r.tags), new Set(f.legs.map(l => l.way))).through(points, leftHand);
    const o = 'path' in res ? splice(ds, r, f.legs, res.path, f.prev, f.next) : null;
    return o?.add.length ? { ...o, off: names(f.group.map(g => g.stop)) } : null;
  }
  return offerShorter(ds, r, was, leftHand);
}
/** Stops have been taken out: without them the route may end sooner, or not need a detour. */
function offerShorter(ds: Dataset, r: OsmRelation, was: Shape, leftHand: boolean): PathOffer | null {
  const legs = traceRoute(ds, r),
    order = stopEntries(ds, r).map(e => key(e.member)),
    here = new Set(order),
    wasOrder = was.order ? was.order.split(',') : [],
    out = wasOrder.filter(k => !here.has(k));
  if (!out.length || !legs.length || legs.some(l => l.missing || l.gapBefore) || order.some(k => !was.stops.has(k)))
    return null;
  // Only when the ways are as they were; otherwise the way is being changed by hand.
  if (legs.flatMap(pairsOf).some(p => !was.pairs.has(p)) || new Set(legs.flatMap(pairsOf)).size !== was.pairs.size)
    return null;
  const now = seen(ds, r, legs),
    len = (l: Leg[]) => l.reduce((s, x) => s + lineLength(legCoords(ds, x)), 0);
  if (now.length < 2) return null;
  const say = (o: PathOffer | null, ks: string[]) =>
    o && { ...o, off: [...new Set(ks.map(k => memberName(ds, memberOf(k))))] };
  for (let i = 0; i < out.length; ) {
    // Stops taken out one after another are one place.
    const at = wasOrder.indexOf(out[i]);
    let n = 1;
    while (i + n < out.length && wasOrder[at + n] === out[i + n]) n++;
    const ks = out.slice(i, i + n),
      before = wasOrder[at - 1],
      after = wasOrder[at + n],
      of = (k?: string) => (k ? now.find(s => s.ok && s.stop.entries.some(e => key(e.member) === k)) : undefined),
      a = of(before),
      b = of(after);
    i += n;
    const cut = (from: number, to: number): PathOffer | null =>
      from > to || len(legs.slice(from, to + 1)) < 150
        ? null
        : {
            kind: 'path',
            plan: { path: { spans: [], length: 0 }, first: legs[from].index, last: legs[to].index, loose: false },
            off: [],
            add: [],
            gone: legs.slice(from, to + 1).map(l => legCoords(ds, l)),
            longer: -len(legs.slice(from, to + 1)),
            cuts: new Map(),
          };
    if (!after && a) {
      const o = cut(a.leg + 1, legs.length - 1);
      if (o) return say(o, ks);
      continue;
    }
    if (!before && b) {
      const o = cut(0, b.leg - 1);
      if (o) return say(o, ks);
      continue;
    }
    if (!a || !b || b.leg < a.leg) continue;
    const gone = ks.map(point(ds)).filter(Boolean) as LonLat[],
      router = new Router(ds, modeOf(r.tags)),
      old = len(legs.slice(a.leg, b.leg + 1));
    const direct = router.through([onLeg(legs, a), onLeg(legs, b)], leftHand),
      round = router.through([onLeg(legs, a), ...gone.map(at => ({ at })), onLeg(legs, b)], leftHand);
    if (!('path' in direct) || !('path' in round)) continue;
    const o = splice(ds, r, legs, direct.path, a, b);
    // The way there has to be about as long as the one through those stops. Otherwise something else was the reason for it.
    if (!o || o.longer > -150 || old < 1.25 * (old + o.longer) || round.path.length < 0.9 * old) continue;
    return say(o, ks);
  }
  return null;
}
