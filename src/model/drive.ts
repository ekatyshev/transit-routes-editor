import type { Dataset } from '../osm/dataset';
import type { LonLat, OsmRelation } from '../osm/types';
import { bearing, turn } from './geo';
import { isRoute, type Mode, modeOf } from './modes';
import { type Edge, type Path, type Router, toPath } from './router';
import { traceRoute } from './trace';

/**
 * Laying a route road by road. At every step the driver sees the directions open to them, and for each one
 * the nearest intersection, the smaller roads passed on the way, and the place where many existing routes turn.
 */

/** Which routes pass each junction, and between which neighbouring nodes. 0 stands for a terminus. */
export type Flow = Map<number, { route: number; from: number; to: number }[]>;
export function buildFlow(ds: Dataset, mode: Mode, except?: number): Flow {
  const flow: Flow = new Map(),
    ends = new Map<number, number>();
  for (const w of ds.all('way'))
    if (w.type === 'way') {
      for (const n of w.nodes) ends.set(n, (ends.get(n) ?? 0) + 1);
    }
  const add = (node: number, route: number, from: number, to: number) => {
    if ((ends.get(node) ?? 0) < 2 && from && to) return; // only junctions matter
    const l = flow.get(node),
      x = { route, from, to };
    if (l) l.push(x);
    else flow.set(node, [x]);
  };
  for (const r of ds.all('relation') as Generator<OsmRelation>) {
    if (r.id === except || !isRoute(r.tags) || modeOf(r.tags).rail !== mode.rail) continue;
    const legs = traceRoute(ds, r);
    legs.forEach((l, k) => {
      if (l.missing || l.nodes.length < 2) return;
      for (let i = 1; i < l.nodes.length - 1; i++) add(l.nodes[i], r.id, l.nodes[i - 1], l.nodes[i + 1]);
      const n = legs[k + 1],
        last = l.nodes.length - 1;
      if (!k) add(l.nodes[0], r.id, 0, l.nodes[1]);
      if (!n) add(l.nodes[last], r.id, l.nodes[last - 1], 0);
      else if (!n.missing && !n.gapBefore && n.nodes.length > 1)
        add(l.nodes[last], r.id, l.nodes[last - 1], n.nodes[1]);
    });
  }
  return flow;
}

export interface Point {
  node: number;
  at: LonLat;
  /** near: the closest intersection. minor: a yard or service road before it. pass: an intersection further on. busy: where many routes turn. */
  kind: 'near' | 'minor' | 'pass' | 'busy';
  edges: number; // how many pieces of the choice lead here
  turning: number; // existing routes that turn, start or end here
  total: number; // existing routes that pass here along this road
  cross: number[]; // roads that open here
}
export interface Choice {
  key: string;
  edges: Edge[];
  points: Point[];
  near: number;
  busy: number; // pieces up to the nearest intersection, and up to the busy turn (0 when there is none)
  straight: boolean;
  uturn: boolean;
  first: Edge; // the first piece after any roundabout
  routes: number; // existing routes that go this way
  open: boolean; // stops only because no roads are loaded further on
}
interface Exit {
  edges: Edge[];
  last: Edge;
  angle: number;
  main: boolean;
}
const LIMIT = 8000,
  MANY = 0.25;

export class Driver {
  constructor(
    private ds: Dataset,
    private router: Router,
    private flow: Flow,
    private inside: (p: LonLat) => boolean = () => true,
  ) {}

  /** The node next to the junction on each piece, which is what tells two roads apart there. */
  private before(e: Edge) {
    return this.ds.way(e.way)!.nodes[e.j - e.dir];
  }
  private after(e: Edge) {
    return this.ds.way(e.way)!.nodes[e.i + e.dir];
  }
  private ring(e: Edge) {
    return /^(roundabout|circular)$/.test(this.ds.way(e.way)?.tags?.junction ?? '');
  }
  private back(a: Edge, b: Edge) {
    return a.way === b.way && a.i === b.j && a.j === b.i;
  }
  /** Yards, driveways and closed roads do not make an intersection, unless buses use them already. */
  private main(e: Edge) {
    return (
      e.cost / e.len < 1.95 ||
      (this.flow.get(e.from) ?? []).some(f => f.to === this.after(e) || f.from === this.after(e))
    );
  }
  private name(e: Edge) {
    return this.ds.way(e.way)?.tags?.name;
  }

  /** Everywhere one can go from the end of `e`. A roundabout counts as one intersection with all its exits. */
  exits(e: Edge): Exit[] {
    const out: Exit[] = [],
      seen = new Set<number>([e.id]);
    const walk = (at: Edge, path: Edge[]) => {
      for (const n of this.router.leaving(at.to)) {
        if (seen.has(n.id) || this.back(at, n) || this.router.turnCost(at, n) === Infinity) continue;
        if (this.ring(n)) {
          seen.add(n.id);
          walk(n, [...path, n]);
          continue;
        }
        const d = ((n.bIn - e.bOut + 540) % 360) - 180;
        out.push({ edges: [...path, n], last: n, angle: d, main: this.main(n) });
      }
    };
    walk(e, []);
    // Over a roundabout in the order they are passed, otherwise from left to right.
    return out.some(x => x.edges.length > 1)
      ? out.sort((a, b) => a.edges.length - b.edges.length || a.angle - b.angle)
      : out.sort((a, b) => a.angle - b.angle);
  }
  /** Every point of a roundabout drawn in several ways that can be reached from here, with the pieces that lead to it. */
  ringPoints(from: number): Map<number, Edge[]> {
    const out = new Map<number, Edge[]>(),
      seen = new Set<number>();
    const walk = (node: number, path: Edge[]) => {
      for (const e of this.router.leaving(node)) {
        if (seen.has(e.id) || !this.ring(e) || (path.length && this.back(path[path.length - 1], e))) continue;
        seen.add(e.id);
        const nodes = this.ds.way(e.way)!.nodes;
        // A piece may end at any of its points, not only at an intersection.
        for (let j = e.i + e.dir; ; j += e.dir) {
          if (nodes[j] !== from && !out.has(nodes[j]))
            out.set(nodes[j], [...path, j === e.j ? e : { ...e, j, to: nodes[j] }]);
          if (j === e.j) break;
        }
        walk(e.to, [...path, e]);
      }
    };
    walk(from, []);
    return out;
  }
  /** The exit that carries on along the same road. */
  private ahead(e: Edge, ex: Exit[]): Exit | undefined {
    const score = (x: Exit) =>
      Math.abs(x.angle) -
      (x.last.way === e.way ? 25 : 0) -
      (this.name(e) && this.name(x.last) === this.name(e) ? 25 : 0) +
      (x.main ? 0 : 40);
    return ex.filter(x => Math.abs(x.angle) < 75).sort((a, b) => score(a) - score(b))[0];
  }
  private bend(a: number, b: number, c: number) {
    const [x, y, z] = [a, b, c].map(n => this.ds.coord(n));
    return x && y && z ? turn(bearing(x, y), bearing(y, z)) : 0;
  }
  /** Existing routes on this road at the junction, whichever way they run, and those of them that do not carry on. */
  private turns(e: Edge, on?: Exit) {
    const f = this.flow.get(e.to) ?? [],
      p = this.before(e),
      all = new Set<number>(),
      off = new Set<number>();
    if (on && on.edges.length > 1) {
      // over a roundabout only our own direction can be followed
      const x = on.last,
        stay = new Set((this.flow.get(x.from) ?? []).filter(t => t.to === this.after(x)).map(t => t.route));
      for (const t of f)
        if (t.from === p) {
          all.add(t.route);
          if (!stay.has(t.route)) off.add(t.route);
        }
    } else {
      const q = on ? this.after(on.last) : -1;
      for (const t of f) {
        if (![t.from, t.to].some(n => n === p || n === q)) continue;
        all.add(t.route);
        if ((t.from === p && t.to === q) || (t.from === q && t.to === p)) continue;
        // Where the two sides of a wide street part or meet, the other side goes its own way without turning.
        if (t.from === p || !t.from || !t.to || this.bend(t.from, e.to, t.to) > 40) off.add(t.route);
      }
    }
    return { total: all.size, turning: off.size };
  }

  private follow(start: Edge[], key: string, extra: Partial<Choice>): Choice {
    const edges = [...start],
      first = start[start.length - 1],
      points: Point[] = [],
      seen = new Set(edges.map(e => e.id));
    let near = 0,
      busy = 0,
      open = false,
      len = edges.reduce((s, e) => s + e.len, 0);
    for (;;) {
      const cur = edges[edges.length - 1],
        at = this.ds.coord(cur.to)!,
        ex = this.exits(cur),
        mains = ex.filter(x => x.main);
      const stop = !ex.length || mains.length > 1 || (!mains.length && ex.length > 1),
        out = !this.inside(at);
      const on = stop || out ? this.ahead(cur, ex) : (mains[0] ?? ex[0]),
        t = this.turns(cur, on);
      const mark = (kind: Point['kind']) =>
        points.push({
          node: cur.to,
          at,
          kind,
          edges: edges.length,
          ...t,
          cross: [...new Set(ex.map(x => x.last.way))],
        });
      const many = t.turning >= Math.max(1, Math.ceil(t.total * MANY));
      if (stop || out) {
        const isNear = !near;
        if (isNear) near = edges.length;
        if (out) {
          open = true;
          mark(isNear ? 'near' : 'pass');
          if (!isNear) busy = edges.length;
          break;
        }
        if (many) {
          busy = edges.length;
          mark('busy');
          break;
        }
        mark(isNear ? 'near' : 'pass');
        // With no routes to follow there is nothing to look for further on.
        if (!t.total) break;
      } else if (ex.length > 1) mark('minor');
      if (!on || on.edges.some(e => seen.has(e.id)) || len > LIMIT) {
        busy = near === edges.length ? 0 : near ? edges.length : 0;
        near ||= edges.length;
        break;
      }
      for (const e of on.edges) {
        edges.push(e);
        seen.add(e.id);
        len += e.len;
      }
    }
    if (busy < near) busy = 0;
    const cut = Math.max(near, busy),
      n = this.after(first);
    return {
      key,
      first,
      near,
      busy,
      open,
      straight: false,
      uturn: false,
      edges: edges.slice(0, cut),
      points: points.filter(p => p.edges <= cut),
      routes: new Set((this.flow.get(first.from) ?? []).filter(f => f.to === n).map(f => f.route)).size,
      ...extra,
    };
  }

  /** What can be done next. `heads` is where the route stands: normally one place, or both ends of a single two-way road. */
  next(heads: Edge[]): Choice[] {
    const found = heads.flatMap(h => this.exits(h).map(x => ({ h, x })));
    const order = heads.length === 1 ? found : found.sort((a, b) => b.x.last.len - a.x.last.len);
    const ahead =
      heads.length !== 1
        ? undefined
        : found.length === 1
          ? found[0].x
          : this.ahead(
              heads[0],
              found.map(f => f.x),
            );
    // Real roads get the first keys even when there are more exits than digits.
    const keyed = new Set([...order.filter(o => o.x.main), ...order.filter(o => !o.x.main)].slice(0, 9));
    const out = order
      .filter(o => keyed.has(o))
      .map((o, i) => this.follow(o.x.edges, String(i + 1), { straight: o.x === ahead }));
    const h = heads[0],
      back =
        heads.length === 1 &&
        this.router.leaving(h.to).find(n => this.back(h, n) && this.router.turnCost(h, n) < Infinity);
    if (back) out.push(this.follow([back], '0', { uturn: true }));
    return out;
  }
  /** The first step: the chosen road in each direction it can be driven. */
  begin(starts: Edge[]): Choice[] {
    return starts.map((e, i) => this.follow([e], String(i + 1), { straight: starts.length === 1 }));
  }

  /** Where an existing route ends, as pieces to continue from. */
  headsOf(r: OsmRelation): Edge[] {
    const legs = traceRoute(this.ds, r),
      l = legs.at(-1);
    if (!l || l.missing) return [];
    const w = this.ds.way(l.way)!,
      end = l.nodes[l.nodes.length - 1],
      prev = l.nodes[l.nodes.length - 2];
    const find = (node: number, before: number, dir: 1 | -1) => {
      const j = w.nodes.findIndex((n, i) => n === node && w.nodes[i - dir] === before);
      return j < 0 ? undefined : this.router.arriving(w.id, dir, j);
    };
    const e = find(end, prev, l.dir),
      alone = legs.length === 1 || l.gapBefore;
    const o = alone ? find(l.nodes[0], l.nodes[1], -l.dir as 1 | -1) : undefined;
    return [e, o].filter((x): x is Edge => !!x);
  }
}

/** The laid pieces as a path, or null when one of the roads has changed shape since. */
export function drivenPath(ds: Dataset, edges: Edge[]): Path | null {
  return edges.every(e => {
    const w = ds.way(e.way);
    return w && w.nodes[e.i] === e.from && w.nodes[e.j] === e.to;
  })
    ? toPath(edges)
    : null;
}
