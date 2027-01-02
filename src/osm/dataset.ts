import {
  elKey,
  type Key,
  type Kind,
  keyOf,
  type LonLat,
  type OsmElement,
  type OsmNode,
  type OsmRelation,
  type OsmWay,
  type Tags,
} from './types';

export type Edits = Map<Key, OsmElement | null>;
interface Step {
  label: string;
  before: Edits;
  after: Edits;
}

/** Raw element as Overpass prints it: ways may carry inline geometry. */
export type Incoming = OsmElement & { geometry?: ({ lat: number; lon: number } | null)[] };

/**
 * Downloaded data plus the user's edits on top of it.
 * Downloaded elements are never mutated: an edit is a full replacement element (or null for "deleted").
 */
export class Dataset {
  base = new Map<Key, OsmElement>();
  edits: Edits = new Map();
  /** What an element looked like when the user first changed it. Needed to merge conflicts. */
  origins = new Map<Key, OsmElement>();
  /** Elements read from the main OSM API in this session. Overpass can lag, so only these are safe to edit. */
  fresh = new Set<Key>();
  /** Ways whose complete list of parent relations was read from the OSM API in this session. */
  parentsKnown = new Set<number>();
  /** For each split way, the relations known to use it at that time and their versions. */
  splitSeen = new Map<number, Record<number, number>>();
  /** Changes when earlier edits cannot be returned to any more, such as after saving. */
  epoch = 0;
  past: Step[] = [];
  future: Step[] = [];
  rev = 0;
  /** Changes only when nodes or ways do, so results that depend on shapes can be kept across tag edits. */
  geoRev = 0;
  private nextId = -1;
  private wayUse: Map<number, Set<number>> | null = null;
  private relUse: Map<number, Set<number>> | null = null;

  load(els: Incoming[], source: 'overpass' | 'api') {
    for (const raw of els) {
      const k = elKey(raw);
      const { geometry, ...el } = raw;
      if (raw.type === 'way' && geometry) {
        raw.nodes?.forEach((id, i) => {
          const g = geometry[i],
            nk = keyOf('node', id);
          if (g && !this.base.has(nk)) this.base.set(nk, { type: 'node', id, lat: g.lat, lon: g.lon });
        });
      }
      const old = this.base.get(k);
      if (source === 'overpass' && old) {
        const newer = (el.version ?? 0) > (old.version ?? 0);
        if (!newer) continue;
        this.fresh.delete(k);
      }
      if (source === 'api') {
        // A lagging replica must not roll an element back.
        if (old && (old.version ?? 0) > (el.version ?? 0)) continue;
        this.fresh.add(k);
      }
      this.base.set(k, el as OsmElement);
    }
    if (els.some(e => e.type !== 'relation')) this.geoRev++;
    this.touch();
  }
  private shapeChanged(a: Edits, b: Edits) {
    const differs = (x: Edits, y: Edits) => {
      for (const [k, v] of x) if (k[0] !== 'r' && y.get(k) !== v) return true;
      return false;
    };
    if (differs(a, b) || differs(b, a)) this.geoRev++;
  }

  touch() {
    this.rev++;
    this.wayUse = this.relUse = null;
  }

  get(k: Key): OsmElement | undefined {
    const e = this.edits.get(k);
    if (e === null) return undefined;
    const el = e ?? this.base.get(k);
    return el && el.visible === false ? undefined : el;
  }
  node(id: number) {
    return this.get('n' + id) as OsmNode | undefined;
  }
  way(id: number) {
    return this.get('w' + id) as OsmWay | undefined;
  }
  relation(id: number) {
    return this.get('r' + id) as OsmRelation | undefined;
  }
  /** True when OSM says the element is gone, as opposed to simply not downloaded. */
  isDeleted(k: Key) {
    return this.edits.get(k) === null || (!this.edits.has(k) && this.base.get(k)?.visible === false);
  }
  coord(id: number): LonLat | undefined {
    const n = this.node(id);
    return n && [n.lon, n.lat];
  }

  *all(kind: Kind): Generator<OsmElement> {
    const p = kind[0];
    for (const k of this.base.keys())
      if (k[0] === p && !this.edits.has(k)) {
        const e = this.get(k);
        if (e) yield e;
      }
    for (const [k, e] of this.edits) if (k[0] === p && e) yield e;
  }

  /** Relations, among those loaded, that contain the element. */
  parents(type: Kind, id: number): OsmRelation[] {
    if (type !== 'node') {
      const slot = type === 'way' ? 'wayUse' : 'relUse';
      let use = this[slot];
      if (!use) {
        use = this[slot] = new Map();
        for (const r of this.all('relation') as Generator<OsmRelation>)
          for (const m of r.members)
            if (m.type === type) {
              let s = use.get(m.ref);
              if (!s) use.set(m.ref, (s = new Set()));
              s.add(r.id);
            }
      }
      return [...(use.get(id) ?? [])].map(i => this.relation(i)!).filter(Boolean);
    }
    const out: OsmRelation[] = [];
    for (const r of this.all('relation') as Generator<OsmRelation>)
      if (r.members.some(m => m.type === type && m.ref === id)) out.push(r);
    return out;
  }

  /** For data that is complete in itself, such as the sample town: nothing outside it uses its roads. */
  parentsComplete() {
    for (const w of this.all('way')) this.parentsKnown.add(w.id);
  }

  newId() {
    return this.nextId--;
  }
  reserveIds() {
    for (const k of this.edits.keys()) this.nextId = Math.min(this.nextId, Number(k.slice(1)) - 1);
  }

  /** Run a group of changes as one undo step, or with `join` as part of the last one. Throwing inside leaves everything as it was. */
  change<T>(label: string, fn: (tx: Tx) => T, join = false): T {
    const before = this.edits;
    this.edits = new Map(before);
    let out: T;
    try {
      out = fn(new Tx(this));
    } catch (e) {
      this.edits = before;
      this.touch();
      throw e;
    }
    for (const k of this.edits.keys()) {
      const b = this.base.get(k);
      if (!before.has(k) && b && !this.origins.has(k)) this.origins.set(k, b);
      const e = this.edits.get(k);
      if (e && b && sameElement(e, b)) this.edits.delete(k); // edited back to the original
    }
    const changed = this.edits.size !== before.size || [...this.edits].some(([k, v]) => before.get(k) !== v);
    if (changed) {
      this.shapeChanged(before, this.edits);
      const last = join ? this.past.pop() : undefined;
      this.past.push({ label, before: last?.before ?? before, after: this.edits });
      this.future = [];
    }
    this.touch();
    return out;
  }
  undo() {
    const s = this.past.pop();
    if (s) {
      this.edits = s.before;
      this.shapeChanged(s.before, s.after);
      this.future.push(s);
      this.touch();
    }
    return s?.label;
  }
  redo() {
    const s = this.future.pop();
    if (s) {
      this.edits = s.after;
      this.shapeChanged(s.before, s.after);
      this.past.push(s);
      this.touch();
    }
    return s?.label;
  }
  /** Makes one step of all after the first `n`. */
  squash(n: number) {
    const all = this.past.splice(n);
    if (all.length) this.past.push({ label: all.at(-1)!.label, before: all[0].before, after: all.at(-1)!.after });
  }
  /** Everything was saved, but the ids and versions it got are not known. What was changed has to be read again. */
  forgetEdits() {
    for (const k of this.edits.keys()) {
      this.base.delete(k);
      this.fresh.delete(k);
    }
    this.edits = new Map();
    this.origins.clear();
    this.splitSeen.clear();
    this.parentsKnown.clear();
    this.clearHistory();
    this.geoRev++;
    this.touch();
  }
  clearHistory() {
    this.epoch++;
    this.past = [];
    this.future = [];
  }
}

export class Tx {
  /** Collects turn rules that a split could not place for certain. */
  unsure?: Set<number>;
  constructor(public ds: Dataset) {}
  put(el: OsmElement) {
    this.ds.edits.set(elKey(el), el);
    this.ds.touch();
  }
  create(
    el:
      | { type: 'node'; lat: number; lon: number; tags: Tags }
      | { type: 'way'; nodes: number[]; tags: Tags }
      | { type: 'relation'; members: OsmRelation['members']; tags: Tags },
  ): number {
    const id = this.ds.newId();
    this.put({ ...el, id } as OsmElement);
    return id;
  }
  remove(type: Kind, id: number) {
    const k = keyOf(type, id);
    if (id < 0) this.ds.edits.delete(k);
    else this.ds.edits.set(k, null);
    this.ds.touch();
  }
  tags(type: Kind, id: number, fn: (t: Tags) => Tags) {
    const el = this.ds.get(keyOf(type, id));
    if (el) this.put({ ...el, tags: fn({ ...el.tags }) });
  }
  members(id: number, fn: (m: OsmRelation['members']) => OsmRelation['members']) {
    const r = this.ds.relation(id);
    if (r) this.put({ ...r, members: fn(r.members.slice()) });
  }
}

export function sameTags(a: Tags = {}, b: Tags = {}) {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k]);
}
export function sameMembers(a: OsmRelation['members'], b: OsmRelation['members']) {
  return a.length === b.length && a.every((m, i) => m.ref === b[i].ref && m.type === b[i].type && m.role === b[i].role);
}
export function sameElement(a: OsmElement, b: OsmElement): boolean {
  if (!sameTags(a.tags, b.tags)) return false;
  if (a.type === 'node' && b.type === 'node') return a.lat === b.lat && a.lon === b.lon;
  if (a.type === 'way' && b.type === 'way')
    return a.nodes.length === b.nodes.length && a.nodes.every((n, i) => n === b.nodes[i]);
  if (a.type === 'relation' && b.type === 'relation') return sameMembers(a.members, b.members);
  return false;
}
