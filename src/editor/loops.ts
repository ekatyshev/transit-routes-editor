import type { App, Drive } from '../app';
import { boxCentre, boxOf, lineLength } from '../model/geo';
import { applyStep, planStep, type Step, seatOf, stepCuts } from '../model/lay';
import {
  type Arm,
  applyLoop,
  armsOf,
  around,
  coordsOf,
  isRoundabout,
  type LoopPlace,
  type LoopPlan,
  lengthOf,
  loopDirs,
  placeLoop,
  planExit,
  planPart,
} from '../model/loops';
import { standOf } from '../model/reroute';
import type { Edge } from '../model/router';
import { isClosed, traceRoute } from '../model/trace';
import type { LonLat } from '../osm/types';
import { label } from '../ui/lang';

/** One of the ways to go on over a loop, with its key. */
export interface LoopChoice {
  key: string;
  coords: LonLat[];
  arm?: Arm;
  dir?: 1 | -1;
  len: number;
}
/** A loop on its way into the route. `points` are those chosen so far, `pointing` that one is to be clicked. */
/** `resume`: the drawing it was asked from, to go back to. `stay`: that the route ends on it is settled, only the point is not. `arcs`: the way to each point of a roundabout that is drawn in several ways. */
export interface Loop {
  route: number;
  place: LoopPlace;
  points: number[];
  pointing: boolean;
  resume: Drive | null;
  stay: boolean;
  arcs?: Map<number, Edge[]>;
  busy: boolean;
}

/** Roundabouts and other closed roads: how the route runs over them, and which part of them it takes. */
export class Loops {
  constructor(private app: App) {}

  current: Loop | null = null;
  /** Asks how the route runs over a closed way. False when nothing has to be asked. */
  ask(way: number, stay = false): boolean {
    const r = this.app.route,
      p = r && placeLoop(this.app.ds, r, way, this.app.stand, !!this.app.rerouting.rest);
    // A roundabout away from the ends of the route is only the first road of what comes next.
    if (!p || (p.round && p.side === 'none' && !p.replace)) return false;
    const resume = this.app.drive;
    this.app.leaveTool();
    this.app.tool = 'loop';
    this.app.splitting = way;
    this.app.member = null;
    this.app.chosen = new Set();
    this.current = {
      route: r.id,
      place: p,
      points: [],
      pointing: stay || !p.round || p.side === 'none',
      resume,
      stay,
      busy: false,
    };
    const b = boxOf(coordsOf(this.app.ds, this.app.ds.way(way)!.nodes)),
      v = this.app.view();
    if (v.zoom < 17 && !(v.zoom >= 15.5 && b[2] - b[0] > (v.bbox[2] - v.bbox[0]) / 6)) {
      const m = Math.max(b[2] - b[0], b[3] - b[1], 0.0004) * 0.8;
      this.app.flyTo(
        boxOf(
          [
            [b[0], b[1]],
            [b[2], b[3]],
          ],
          m,
        ),
        18,
      );
    }
    this.app.emit();
    this.app.loadForTool();
    return true;
  }
  /** The exits of a roundabout, or both ways round once two points are known. */
  choices(): LoopChoice[] {
    const l = this.current,
      r = l && this.app.ds.relation(l.route),
      w = l && this.app.ds.way(l.place.way);
    if (!l || !r || !w || l.pointing || !isClosed(w)) return []; // right after the split it is a loop no more
    const of = `${this.app.ds.rev}|${l.points}|${l.place.way}`;
    if (this.known.of !== of) {
      const ends = this.ends(l);
      const all: Omit<LoopChoice, 'key'>[] = ends
        ? loopDirs(this.app.ds, r, w.id)
            .map(dir => ({
              dir,
              coords: coordsOf(this.app.ds, around(w, ...ends, dir)),
              len: lengthOf(this.app.ds, w, ...ends, dir),
            }))
            .sort((a, b) => a.len - b.len)
        : armsOf(this.app.ds, r, l.place).map(arm => ({ arm, coords: arm.coords, len: lineLength(arm.coords) }));
      this.known = { of, list: all.map((c, i) => ({ ...c, key: String(i + 1) })) };
    }
    return this.known.list;
  }
  private known = { of: '', list: [] as LoopChoice[] };
  /** Where the route comes on to the loop and leaves it, once both are known. */
  private ends(l: Loop): [number, number] | null {
    const { side, at } = l.place,
      [a, b] = l.points;
    return side === 'none'
      ? b === undefined
        ? null
        : [a, b]
      : a === undefined
        ? null
        : side === 'end'
          ? [at!, a]
          : [a, at!];
  }
  /** Whether ending on the roundabout is one of the choices. */
  get canStay() {
    const l = this.current;
    return !!l && l.place.round && l.place.side !== 'none' && !l.pointing && !l.points.length;
  }
  /** The key after those of the roads, for ending on the loop itself, and its middle, where the map shows it. */
  stayTip(): { key: string; at: LonLat } | null {
    const v = this.app.drive,
      to = v && this.ahead(),
      w = this.canStay ? this.current!.place.way : to?.way;
    if (w === undefined) return null;
    const n = (v ? v.choices.filter(c => !c.uturn) : this.choices()).length + 1,
      nodes =
        to && !to.whole ? [to.from, ...this.app.driving().d.ringPoints(to.from).keys()] : this.app.ds.way(w)!.nodes;
    return n < 10 ? { key: String(n), at: boxCentre(boxOf(coordsOf(this.app.ds, nodes))) } : null;
  }
  /** The route starts or ends on the roundabout itself. */
  stay() {
    if (this.current && !this.current.busy) {
      this.current.pointing = true;
      this.app.emit();
    }
  }
  back() {
    const l = this.current;
    if (!l || l.busy) return;
    if (l.points.length) {
      l.points.pop();
      l.pointing = true;
    } else if (!l.stay && l.pointing && l.place.round && l.place.side !== 'none') l.pointing = false;
    else return this.leave();
    this.app.emit();
  }
  leave() {
    const v = this.current?.resume;
    if (!v || v.route !== this.app.selected) return this.app.setTool('none');
    this.app.setTool('drive');
    this.app.drive = v;
    this.app.replan();
    this.app.emit();
    this.app.lookAhead();
  }
  /** The loop that the route has reached while it is being laid, if it can end on it. */
  ahead(): { way: number; round: boolean; from: number; whole: boolean } | null {
    const v = this.app.drive,
      r = v && this.app.ds.relation(v.route);
    if (!v || !r) return null;
    for (const c of v.choices) {
      const e = c.edges[0],
        w = c.uturn ? undefined : this.app.ds.way(e.way);
      if (!w || (!isClosed(w) && !isRoundabout(w))) continue;
      if (!isClosed(w)) return this.app.unlaid ? null : { way: w.id, round: true, from: e.from, whole: false };
      if (placeLoop(this.app.ds, r, w.id, this.app.stand, true)?.side === 'end')
        return { way: w.id, round: isRoundabout(w), from: e.from, whole: true };
    }
    return null;
  }
  /** The route ends on that loop. The point is clicked next. */
  endAhead() {
    const v = this.app.drive,
      to = this.ahead();
    if (!v || !to || v.busy) return;
    if (to.whole) return void this.ask(to.way, true);
    const arcs = this.app.driving().d.ringPoints(to.from);
    this.app.leaveTool();
    this.app.tool = 'loop';
    this.app.splitting = to.way;
    this.app.member = null;
    this.app.chosen = new Set();
    this.current = {
      route: v.route,
      place: { way: to.way, round: true, side: 'end', at: to.from, index: 0, replace: 0, trim: null },
      points: [],
      pointing: true,
      resume: v,
      stay: true,
      arcs,
      busy: false,
    };
    this.app.emit();
    this.app.loadForTool();
  }
  /** Up to a point of a roundabout that is drawn in several ways, the last of which is split there. */
  private async endOnArc(l: Loop, edges: Edge[]) {
    const id = l.route,
      now = l.resume?.laid.at(-1)?.stand,
      stand = now && seatOf(this.app.ds, this.app.ds.relation(id)!, now) ? now : null;
    this.app.retry('path');
    l.busy = true;
    try {
      if (!(await this.app.refresh([id])) || this.current !== l) return;
      let moved = false;
      const s = await this.app.confirmSplits<Step>(() => {
        const p = planStep(this.app.ds, this.app.ds.relation(id)!, stand, edges, false, true);
        moved = !p;
        return p && { plan: p, cuts: stepCuts(this.app.ds, p) };
      });
      if (this.current !== l) return;
      if (!s) {
        if (moved) {
          this.app.say('This road or the route has just been changed. Click the road again', 'error', 'path');
          this.app.setTool('none');
        }
        return;
      }
      if (
        !s.same &&
        !(await this.app.change([id], 'Add road', tx => {
          applyStep(tx, id, s);
        }))
      )
        return;
      this.laid(l, null);
    } finally {
      l.busy = false;
      this.app.emit();
    }
  }
  async point(node: number) {
    const l = this.current,
      w = l && this.app.ds.way(l.place.way);
    if (!l || !w || !l.pointing || l.busy) return;
    if (l.arcs) {
      const to = l.arcs.get(node);
      return to && this.endOnArc(l, to);
    }
    l.points.push(node);
    const ends = this.ends(l),
      dirs = loopDirs(this.app.ds, this.app.ds.relation(l.route)!, w.id);
    if (!ends) return this.app.emit();
    l.pointing = false;
    if (dirs.length > 1 && ends[0] !== ends[1]) return this.app.emit();
    if (!(await this.lay(p => planPart(this.app.ds, p, ...ends, dirs[0]))) && this.current === l) {
      l.points.pop();
      l.pointing = true;
      this.app.emit();
    }
  }
  async take(key: string) {
    const l = this.current,
      c = this.choices().find(c => c.key === key),
      ends = l && this.ends(l);
    if (!l || !c || l.busy) return;
    await this.lay(p => {
      if (c.dir) return planPart(this.app.ds, p, ...ends!, c.dir);
      const arm = armsOf(this.app.ds, this.app.ds.relation(l.route)!, p).find(
        a => a.way === c.arm!.way && a.node === c.arm!.node && a.to > a.from === c.arm!.to > c.arm!.from,
      );
      return arm ? planExit(this.app.ds, p, arm) : null;
    });
  }
  private async lay(make: (p: LoopPlace) => LoopPlan | null): Promise<boolean> {
    const l = this.current!,
      id = l.route,
      at = l.place;
    this.app.retry('path');
    l.busy = true;
    try {
      if (!(await this.app.refresh([id])) || this.current !== l) return false;
      let moved = false;
      const plan = await this.app.confirmSplits<LoopPlan>(() => {
        // Where the drawing was left is told by the place itself, which must still be the same.
        const now = placeLoop(
            this.app.ds,
            this.app.ds.relation(id)!,
            at.way,
            this.app.stand,
            !!this.app.rerouting.rest,
          ),
          p = now && now.side === at.side && now.at === at.at && now.index === at.index ? make(now) : null;
        moved = !p;
        return p && { plan: p, cuts: p.cuts };
      });
      if (this.current !== l) return false;
      if (!plan) {
        if (moved) {
          this.app.say('This road or the route has just been changed. Click the road again', 'error', 'path');
          this.app.setTool('none');
        }
        return false;
      }
      const road = label(this.app.ds.way(plan.arm?.way ?? at.way)?.tags);
      if (
        !(await this.app.change([id], 'Add road', tx => {
          applyLoop(tx, id, plan);
        }))
      )
        return false;
      await this.laid(l, road);
      return true;
    } finally {
      l.busy = false;
      this.app.emit();
    }
  }
  private async laid(l: Loop, road: string | null | undefined) {
    this.app.leaveTool();
    this.app.leftAt = null;
    const last = traceRoute(this.app.ds, this.app.ds.relation(l.route)!).at(-1);
    if (this.app.rerouting.rest && last && !last.missing) this.app.leftAt = { route: l.route, stand: standOf(last) };
    this.app.emit();
    if (l.resume && !l.stay) return this.app.continueRoute();
    this.app.say(
      l.stay ? `The route ends on the ${l.place.round ? 'roundabout' : 'loop'}` : `Added ${road ?? 'the road'}`,
    );
    this.app.loadForTool();
    this.app.fetchHere();
  }
}
