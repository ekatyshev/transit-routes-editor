import type { App } from '../app';
import { boxContains, boxOf } from '../model/geo';
import { roadMode } from '../model/modes';
import { applyGap } from '../model/paths';
import {
  afterPath,
  isSettled,
  type Offer,
  offerPath,
  offerStops,
  type PathOffer,
  type Shape,
  type StopChange,
  shapeOf,
  whereNew,
  whereRoads,
  withStops,
} from '../model/suggest';
import { type BBox, keyOf, type OsmElement, type OsmRelation } from '../osm/types';
import { ANY } from './common';

/** Suggests stops that suit a changed path, or a path that suits changed stops. */
export class Suggestions {
  constructor(private app: App) {}

  /** What would suit the last change of the route being edited: stops for its new ways, or a path for its new stops. */
  offer: Offer | null = null;
  /** Suggested stops that are not wanted. */
  skipped = new Set<string>();
  /** For the route being edited, what it was like when its stops and ways last suited each other, by the step of editing. */
  suited: {
    route: number;
    at: Map<unknown, { members: OsmRelation['members']; geo: number; shape: Shape }>;
    now: { members: OsmRelation['members']; geo: number; shape: Shape };
    key: string;
    rev: OsmRelation;
    asked: Set<string>;
  } | null = null;
  suitsNext = false;
  private thinking = 0;
  private lookup: AbortController | null = null;
  private asItIs() {
    const r = this.app.route!;
    return { members: r.members, geo: this.app.ds.geoRev, shape: shapeOf(this.app.ds, r) };
  }
  /** From here on the stops and ways are taken to suit each other. With `always` off, only when nothing is known about this step. */
  suits(always = true) {
    const f = this.suited,
      step = this.app.ds.past.at(-1);
    if (!f || f.route !== this.app.selected || !this.app.route || (!always && f.at.has(step))) return;
    f.at.set(step, this.asItIs());
    this.offer = null;
    f.key = '';
  }
  /** Called with every change on the screen, so it only looks whether there is something to think about. */
  follow() {
    const id = this.app.editing && this.app.route ? this.app.selected : null;
    if (id === null) {
      this.suitsNext = false;
      this.suited = null;
      this.offer = null;
      clearTimeout(this.thinking);
      this.lookup?.abort();
      return;
    }
    const step = this.app.ds.past.at(-1),
      r = this.app.route!;
    if (this.suited?.route !== id) {
      const now = this.asItIs();
      this.suited = { route: id, at: new Map([[step, now]]), now, key: '', rev: r, asked: new Set() };
      this.offer = null;
    }
    const f = this.suited;
    if (this.suitsNext) {
      this.suitsNext = false;
      this.suits();
    }
    f.now = f.at.get(step) ?? f.now;
    // Members may still be on their way when editing begins.
    if (
      f.now.geo !== this.app.ds.geoRev &&
      (f.now.members === r.members || JSON.stringify(f.now.members) === JSON.stringify(r.members))
    )
      f.now = this.asItIs();
    f.at.set(step, f.now);
    if (f.rev !== r) {
      f.rev = r;
      this.offer = null;
    } // positions in it may have moved
    const quiet = this.app.tool === 'none' && !this.app.rerouting.rest && !this.app.busy && !this.app.dialog,
      k = quiet ? `${this.app.ds.rev}|${this.app.ds.geoRev}|${this.app.leftHand}` : '';
    if (!quiet && !this.app.dialog && !this.app.busy) this.offer = null;
    if (k === f.key) return;
    f.key = k;
    clearTimeout(this.thinking);
    this.lookup?.abort();
    if (k && f.now.members !== r.members) this.thinking = window.setTimeout(() => this.think(), 150);
  }
  private async think() {
    const f = this.suited,
      r = this.app.route,
      ds = this.app.ds;
    if (!f || !r || f.route !== r.id) return;
    const was = f.now.shape,
      a = (this.lookup = new AbortController()),
      same = () => !a.signal.aborted && this.suited === f && this.app.route === r;
    const within = (l: BBox[], b: BBox) => l.some(h => boxContains(h, b));
    /** Read what is not known yet, once. Without it there is just less to suggest. */
    const read = async (what: string, b: BBox, ask: () => Promise<OsmElement[]>) => {
      const k = `${what}|${b}`;
      if (f.asked.has(k)) return;
      try {
        const got = await ask();
        if (a.signal.aborted || ds !== this.app.ds) return;
        f.asked.add(k);
        ds.load(got, 'overpass');
      } catch {
        if (!a.signal.aborted) f.asked.add(k);
      }
    };
    const roads = whereRoads(ds, r, was),
      mode = roadMode(r.tags);
    if (
      roads &&
      !within(
        this.app.roadsHave.filter(h => h.mode === mode || h.mode === ANY).map(h => h.bbox),
        boxOf(roads, 0.002),
      )
    )
      await read('roads', boxOf(roads, 0.002), () => this.app.backend.roadsAlong(roads, mode, a.signal));
    if (!same()) return;
    let o: Offer | null = offerPath(ds, r, was, this.app.leftHand);
    const fresh = o ? null : whereNew(ds, r, was),
      b = fresh && boxOf(fresh, 0.0006);
    if (b && b[2] - b[0] < 0.4 && b[3] - b[1] < 0.4 && !within(this.app.stopsHave, b)) {
      await read('stops', b, () => this.app.backend.stopsAlong(fresh!, a.signal));
      if (!same()) return;
    }
    o ??= offerStops(ds, r, was, this.app.leftHand);
    if (!o && isSettled(ds, r, was)) {
      f.at.set(ds.past.at(-1), this.asItIs());
      f.now = f.at.get(ds.past.at(-1))!;
    }
    const said = JSON.stringify(o);
    if (said !== JSON.stringify(this.offer)) {
      this.offer = o;
      this.skipped = new Set();
    }
    this.app.emit();
  }
  skip(k: string) {
    const s = new Set(this.skipped);
    s.has(k) ? s.delete(k) : s.add(k);
    this.skipped = s;
    this.app.emit();
  }
  dismiss() {
    this.suits();
    this.offer = null;
    this.app.emit();
  }
  async take() {
    const o = this.offer,
      id = this.app.selected,
      was = this.suited?.now.shape;
    if (!o || !was || id === null) return;
    this.app.retry('path');
    if (o.kind === 'stops') {
      const on = (l: StopChange[]) => l.filter(x => !this.skipped.has(keyOf(x.member.type, x.member.ref))),
        add = on(o.add),
        drop = on(o.drop);
      if (add.length + drop.length) {
        await this.app.edit([id], 'Change stops to suit the path', tx => {
          this.suitsNext = true;
          this.app.member = null;
          tx.members(id, () => withStops(tx.ds, tx.ds.relation(id)!, add, drop));
          // When the offer had stop positions, those that were not wanted stay out.
          if (!o.add.some(x => x.member.role === 'stop'))
            this.app.positions.wait(
              id,
              add.map(x => x.member),
            );
        });
        await this.app.positions.settle(true);
        return;
      }
      return this.dismiss();
    }
    const plan = await this.app.confirmSplits<PathOffer>(() => {
      const r = this.app.ds.relation(id),
        p = r && offerPath(this.app.ds, r, was, this.app.leftHand);
      return p ? { plan: p, cuts: p.cuts } : null;
    });
    if (!plan || this.app.selected !== id || !this.app.editing) return;
    await this.app.edit([id], 'Change path to suit the stops', tx => {
      this.app.member = null;
      applyGap(tx, id, plan.plan, plan.plan.loose);
    });
    const f = this.suited;
    if (f && this.app.route) {
      f.at.set(this.app.ds.past.at(-1), {
        ...this.asItIs(),
        members: [],
        shape: afterPath(this.app.ds, this.app.route, was),
      });
      f.key = '';
    }
    this.app.emit();
  }
}
