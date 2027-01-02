import type { Dataset } from '../osm/dataset';
import type { LonLat, OsmRelation, OsmWay, Tags } from '../osm/types';
import { bearing, dist, lineLength, project, turn } from './geo';
import { type Mode, modeOf } from './modes';
import { onewayFor } from './trace';

const ROAD_COST: Record<string, number> = {
  motorway: 1.1,
  trunk: 1,
  primary: 1,
  secondary: 1,
  tertiary: 1.05,
  unclassified: 1.25,
  residential: 1.4,
  living_street: 1.9,
  busway: 0.8,
  bus_guideway: 0.8,
  service: 2,
  road: 1.6,
  track: 4,
  pedestrian: 6,
};
export const ROAD_CLASSES = Object.keys(ROAD_COST);
export const RAIL_FOR: Record<string, string[]> = {
  tram: ['tram', 'light_rail'],
  light_rail: ['light_rail', 'tram', 'subway', 'rail'],
  subway: ['subway', 'light_rail', 'rail'],
  train: ['rail', 'light_rail', 'narrow_gauge'],
  monorail: ['monorail'],
  funicular: ['funicular'],
};
const BLOCKED = 25; // tolerated, but only when nothing else gets there

/** Cost per metre, or 0 when the mode cannot use the way at all. */
export function wayCost(t: Tags = {}, mode: Mode): number {
  if (mode.id === 'ferry') return t.route === 'ferry' ? 1 : 0;
  if (mode.id === 'aerialway') return t.aerialway ? 1 : 0;
  if (mode.rail) {
    const kinds = RAIL_FOR[mode.id] ?? [],
      i = kinds.indexOf(t.railway ?? '');
    return i < 0 ? 0 : (1 + i * 0.3) * (t.service ? 1.6 : 1);
  }
  const base = ROAD_COST[(t.highway ?? '').replace(/_link$/, '')];
  if (!base) return 0;
  const psv = t.bus ?? t.psv ?? t['access:bus'];
  if (psv === 'yes' || psv === 'designated') return Math.min(base, 1.2) * (psv === 'designated' ? 0.9 : 1);
  if (psv === 'no') return base * BLOCKED;
  const access = t.motor_vehicle ?? t.vehicle ?? t.access;
  if (access === 'no' || access === 'private' || t.highway === 'pedestrian') return base * BLOCKED;
  if (t.highway === 'service' && ['driveway', 'parking_aisle', 'alley', 'emergency_access'].includes(t.service ?? ''))
    return base * 3;
  return base;
}

/** A piece of road between two junctions, in one direction. */
export interface Edge {
  id: number;
  way: number;
  dir: 1 | -1;
  i: number;
  j: number;
  from: number;
  to: number;
  len: number;
  cost: number;
  bIn: number;
  bOut: number;
  coords: LonLat[];
}
/** A stretch of one way, as indexes into way.nodes in travel order. */
export interface Span {
  way: number;
  from: number;
  to: number;
}
export interface Path {
  spans: Span[];
  length: number;
}
/** A road and the direction in which it is driven. */
interface Drive {
  way: number;
  dir: 1 | -1;
}
interface Seat {
  edge: Edge;
  along: number;
  penalty: number;
}

export class Router {
  private edges: Edge[] = [];
  private out = new Map<number, Edge[]>();
  private banned = new Set<string>(); // fromWay|via|toWay
  private only = new Map<string, Set<number>>(); // fromWay|via -> allowed ways
  constructor(
    ds: Dataset,
    private mode: Mode,
    prefer: Set<number> = new Set(),
    private restrictTo?: Set<number>,
  ) {
    const ways: OsmWay[] = [],
      use = new Map<number, number>();
    for (const w of ds.all('way') as Generator<OsmWay>) {
      if (restrictTo && !restrictTo.has(w.id)) continue;
      if (w.nodes.length < 2 || (!wayCost(w.tags, mode) && !restrictTo)) continue;
      ways.push(w);
      for (const n of w.nodes) use.set(n, (use.get(n) ?? 0) + 1);
      for (const n of [w.nodes[0], w.nodes[w.nodes.length - 1]]) use.set(n, (use.get(n) ?? 0) + 1);
    }
    for (const w of ways) {
      const c = w.nodes.map(n => ds.coord(n)),
        one = onewayFor(w.tags, mode.rail);
      const f = (wayCost(w.tags, mode) || 1.5) * (prefer.has(w.id) ? 0.35 : 1);
      let i = 0;
      for (let j = 1; j < w.nodes.length; j++) {
        if (j < w.nodes.length - 1 && use.get(w.nodes[j])! < 2) continue;
        const co = c.slice(i, j + 1).filter(Boolean) as LonLat[];
        if (co.length >= 2) {
          const len = lineLength(co);
          if (one !== -1) this.add(w.id, 1, i, j, w.nodes[i], w.nodes[j], len, f, co);
          if (one !== 1) this.add(w.id, -1, j, i, w.nodes[j], w.nodes[i], len, f, co.slice().reverse());
        }
        i = j;
      }
    }
    if (!mode.rail) for (const r of ds.all('relation') as Generator<OsmRelation>) this.addRestriction(r);
  }
  get size() {
    return this.edges.length;
  }
  private add(
    way: number,
    dir: 1 | -1,
    i: number,
    j: number,
    from: number,
    to: number,
    len: number,
    f: number,
    coords: LonLat[],
  ) {
    const e: Edge = {
      id: this.edges.length,
      way,
      dir,
      i,
      j,
      from,
      to,
      len,
      cost: len * f,
      coords,
      bIn: bearing(coords[0], coords[1]),
      bOut: bearing(coords[coords.length - 2], coords[coords.length - 1]),
    };
    this.edges.push(e);
    const l = this.out.get(from);
    if (l) l.push(e);
    else this.out.set(from, [e]);
  }
  private addRestriction(r: OsmRelation) {
    const t = r.tags ?? {},
      rule = t['restriction:bus'] ?? t.restriction;
    if (t.type !== 'restriction' || !rule || /\b(psv|bus)\b/.test(t.except ?? '')) return;
    const via = r.members.filter(m => m.role === 'via');
    if (via.length !== 1 || via[0].type !== 'node') return;
    for (const f of r.members)
      if (f.role === 'from')
        for (const to of r.members)
          if (to.role === 'to') {
            const k = f.ref + '|' + via[0].ref;
            if (rule.startsWith('no_')) this.banned.add(k + '|' + to.ref);
            else if (rule.startsWith('only_')) {
              const s = this.only.get(k) ?? new Set();
              s.add(to.ref);
              this.only.set(k, s);
            }
          }
  }
  leaving(node: number): Edge[] {
    return this.out.get(node) ?? [];
  }
  /** The piece of `way` that ends at position j when travelled in direction dir. */
  arriving(way: number, dir: 1 | -1, j: number): Edge | undefined {
    return this.edges.find(e => e.way === way && e.dir === dir && e.j === j);
  }
  /** Both directions of the piece nearest to a point: on a given road, or on the road a stop belongs to with its own side first. */
  startAt(p: LonLat, on: { way?: number; node?: number }, leftHand: boolean): Edge[] {
    let best: Edge | undefined;
    if (on.way !== undefined) {
      let d = Infinity;
      for (const e of this.edges)
        if (e.way === on.way) {
          const x = project(p, e.coords).d;
          if (x < d) {
            d = x;
            best = e;
          }
        }
    } else best = this.seats(p, on.node, leftHand)[0]?.edge;
    if (!best) return [];
    const b = best,
      back = this.leaving(b.to).find(e => e.way === b.way && e.i === b.j && e.j === b.i);
    return back ? [b, back] : [b];
  }
  /** Extra metres charged for a turn, or Infinity when it is not possible. */
  turnCost(a: Edge, b: Edge): number {
    const k = a.way + '|' + a.to,
      angle = turn(a.bOut, b.bIn);
    if (this.banned.has(k + '|' + b.way)) return Infinity;
    const only = this.only.get(k);
    if (only && !only.has(b.way) && b.way !== a.way) return Infinity;
    if (this.mode.rail) return angle > 80 ? Infinity : 0;
    if (a.way === b.way && a.i === b.j && a.j === b.i) return 500; // U-turn on the spot
    return angle > 150 ? 300 : angle > 60 ? 15 : 0;
  }

  /** Where each piece leads and at what cost, worked out once: a city is searched hundreds of times for one route. */
  private onward: { to: Edge[]; cost: number[] }[] = [];
  private nextOf(e: Edge) {
    return (this.onward[e.id] ??= (() => {
      const to = (this.out.get(e.to) ?? []).filter(n => this.turnCost(e, n) < Infinity);
      return { to, cost: to.map(n => this.turnCost(e, n) + n.cost) };
    })());
  }
  private costs = new Float64Array(0);
  private came: (Edge | null)[] = [];
  /** Dijkstra over directed road pieces, so that turns can be priced and banned. The answer holds until the next search. */
  private search(starts: { edge: Edge; cost: number }[], done: (e: Edge, cost: number) => boolean, limit = Infinity) {
    if (this.costs.length !== this.edges.length) this.costs = new Float64Array(this.edges.length);
    const best = this.costs.fill(Infinity),
      prev = this.came,
      closed = new Uint8Array(best.length),
      heap = new Heap<Edge>();
    for (const s of starts)
      if (s.cost < best[s.edge.id]) {
        best[s.edge.id] = s.cost;
        prev[s.edge.id] = null;
        heap.push(s.cost, s.edge);
      }
    for (let top: [number, Edge] | undefined; (top = heap.pop()); ) {
      const [c, e] = top;
      if (closed[e.id]) continue;
      closed[e.id] = 1;
      if (c > limit || done(e, c)) break;
      const { to, cost } = this.nextOf(e);
      for (let i = 0; i < to.length; i++) {
        const n = to[i],
          nc = c + cost[i];
        if (nc < best[n.id]) {
          best[n.id] = nc;
          prev[n.id] = e;
          heap.push(nc, n);
        }
      }
    }
    return { best, prev };
  }

  /** Cheapest path between two nodes. Cost counted at the end of each edge. */
  between(from: number, to: number, notBackOver?: number): Path | null {
    const starts = (this.out.get(from) ?? [])
      .filter(e => e.way !== notBackOver)
      .map(edge => ({ edge, cost: edge.cost }));
    let end: Edge | null = null;
    const { prev } = this.search(starts, e => {
      if (e.to !== to) return false;
      end = e;
      return true;
    });
    if (!end) return null;
    const list: Edge[] = [];
    for (let e: Edge | null | undefined = end; e; e = prev[(e as Edge).id]) list.unshift(e);
    return toPath(list);
  }

  private seats(p: LonLat, nodeId: number | undefined, leftHand: boolean, on?: Drive): Seat[] {
    let found: Seat[] = [];
    for (const reach of [45, 120]) {
      const dLat = reach / 111320,
        dLon = dLat / Math.cos((p[1] * Math.PI) / 180);
      for (const edge of this.edges) {
        if (on && (edge.way !== on.way || edge.dir !== on.dir)) continue;
        if (
          !edge.coords.some((c, i) => {
            const q = edge.coords[Math.max(0, i - 1)];
            return (
              Math.min(c[0], q[0]) - dLon <= p[0] &&
              Math.max(c[0], q[0]) + dLon >= p[0] &&
              Math.min(c[1], q[1]) - dLat <= p[1] &&
              Math.max(c[1], q[1]) + dLat >= p[1]
            );
          })
        )
          continue;
        const pr = project(p, edge.coords);
        if (pr.d > reach) continue;
        // Passengers board on the kerb side. A platform on the far side usually serves the other direction.
        const side = pr.d < 1.5 || this.mode.rail ? 0 : leftHand ? -pr.side : pr.side;
        found.push({ edge, along: pr.along, penalty: pr.d * 4 + (side < 0 ? 250 : 0) });
      }
      if (found.length) break;
    }
    if (nodeId !== undefined) {
      const on = found.filter(s => project(p, s.edge.coords).d < 1);
      if (on.length) found = on;
    }
    return found.sort((a, b) => a.penalty - b.penalty).slice(0, 8);
  }

  /** Best single path through all points in order. `failedAt` tells which stop could not be reached. */
  through(
    points: { at: LonLat; node?: number; on?: Drive }[],
    leftHand = false,
  ): { path: Path } | { failedAt: number } {
    type State = { seat: Seat; cost: number; back: { state: State; edges: Edge[] } | null };
    let layer: State[] = [];
    for (let p = 0; p < points.length; p++) {
      const seats = this.seats(points[p].at, points[p].node, leftHand, points[p].on);
      if (!seats.length) return { failedAt: p };
      if (p === 0) {
        layer = seats.map(seat => ({ seat, cost: seat.penalty, back: null }));
        continue;
      }
      const nextLayer = new Map<Seat, State>();
      const straight = dist(points[p - 1].at, points[p].at);
      // All ways of having come this far go into one search, each with its cost so far: only the cheapest arrival at each place counts.
      const starts = new Map<number, { edge: Edge; cost: number; state: State }>();
      for (const st of layer) {
        const e = st.seat.edge,
          rate = e.cost / e.len;
        for (const s of seats)
          if (s.edge.id === e.id && s.along >= st.seat.along - 1)
            keep(s, st, st.cost + (s.along - st.seat.along) * rate + s.penalty, []);
        // Leaving the current piece: seed with its successors so that coming back to it counts as a real loop.
        const { to, cost } = this.nextOf(e),
          head = st.cost + (e.len - st.seat.along) * rate;
        to.forEach((n, i) => {
          const c = head + cost[i],
            o = starts.get(n.id);
          if (!o || c < o.cost) starts.set(n.id, { edge: n, cost: c, state: st });
        });
      }
      const want = new Set(seats.map(s => s.edge.id)),
        dearest = Math.max(...layer.map(s => s.cost));
      let left = want.size;
      const { best, prev } = this.search(
        [...starts.values()],
        e => want.has(e.id) && --left === 0,
        // On a whole city a path that is far too long is as good as none. Among the ways of one route any will do.
        this.restrictTo ? Infinity : dearest + straight * 12 + 6000,
      );
      for (const s of seats) {
        const b = best[s.edge.id];
        if (b === Infinity) continue;
        const list: Edge[] = [];
        for (let e: Edge | null = s.edge; e; e = prev[e.id]) list.unshift(e);
        keep(
          s,
          starts.get(list[0].id)!.state,
          b - (s.edge.len - s.along) * (s.edge.cost / s.edge.len) + s.penalty,
          list,
        );
      }
      if (!nextLayer.size) return { failedAt: p };
      layer = [...nextLayer.values()];
      function keep(seat: Seat, state: State, cost: number, edges: Edge[]) {
        const o = nextLayer.get(seat);
        if (!o || cost < o.cost) nextLayer.set(seat, { seat, cost, back: { state, edges } });
      }
    }
    const end = layer.reduce((a, b) => (b.cost < a.cost ? b : a));
    const parts: Edge[][] = [];
    for (let s: State | undefined = end; s; s = s.back?.state) parts.unshift(s.back ? s.back.edges : [s.seat.edge]);
    return { path: toPath(parts.flat()) };
  }
}

export function toPath(list: Edge[]): Path {
  const spans: (Span & { dir: number })[] = [];
  let length = 0;
  for (const e of list) {
    length += e.len;
    const l = spans[spans.length - 1];
    if (l && l.way === e.way && l.dir === e.dir && l.to === e.i) l.to = e.j;
    else spans.push({ way: e.way, from: e.i, to: e.j, dir: e.dir });
  }
  return { spans: spans.map(({ way, from, to }) => ({ way, from, to })), length };
}

class Heap<T> {
  private a: [number, T][] = [];
  push(c: number, v: T) {
    const a = this.a;
    let i = a.push([c, v]) - 1;
    for (; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, T] | undefined {
    const a = this.a,
      top = a[0],
      last = a.pop();
    if (a.length && last) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}
export const routerFor = (ds: Dataset, r: OsmRelation, prefer?: Set<number>) => new Router(ds, modeOf(r.tags), prefer);
