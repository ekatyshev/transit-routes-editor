import type { App } from '../app';
import { project } from '../model/geo';
import { applyStep, type Step, stepCuts } from '../model/lay';
import { pathIndexes } from '../model/members';
import { wayInsertIndex } from '../model/paths';
import {
  cancelReroute,
  endReroute,
  findJoin,
  type Join,
  joinCuts,
  joinOld,
  oldLegs,
  restOf,
  standOf,
  startReroute,
  stepOnto,
} from '../model/reroute';
import { type Leg, traceRoute } from '../model/trace';
import { counted } from '../model/words';
import type { Dataset } from '../osm/dataset';
import type { LonLat, OsmRelation } from '../osm/types';
import { LEFT, REROUTE } from './common';

/** Gives a route a new shape from some road on, while its old one is kept until it is joined again or dropped. */
export class Rerouting {
  constructor(private app: App) {}

  /** The old shape of the open route while it gets a new one from some road on. */
  get rest(): OsmRelation | undefined {
    return this.app.editing ? restOf(this.app.ds, this.app.selected!) : undefined;
  }
  /** The old roads that are left out for now, in travel order. */
  oldRoads(): Leg[] {
    const r = this.rest;
    if (!r) return [];
    const of = [r, this.app.ds.geoRev];
    if (!this.known || this.known.of.some((x, i) => x !== of[i])) this.known = { of, list: oldLegs(this.app.ds, r) };
    return this.known.list;
  }
  private known: { of: unknown[]; list: Leg[] } | null = null;
  /** Where the new roads meet the old route, so that the rest of it can be taken over. */
  join(): Join | null {
    const r = this.rest;
    return r && this.app.route ? findJoin(this.app.ds, this.app.route, r, this.app.stand) : null;
  }
  /** Everything after this road, a position in the route, gets a new shape. */
  async start(index: number) {
    const id = this.app.selected,
      m = this.app.route?.members[index],
      n = this.app.route?.members.length;
    if (id === null || !m) return;
    this.app.leaveTool();
    if (!this.app.editing) {
      this.app.onLine = false;
      await this.app.setEditing(true);
    }
    if (!(await this.app.refresh([id])) || this.app.selected !== id || this.rest) return;
    const now = this.app.route!,
      l = traceRoute(this.app.ds, now).find(l => l.index === index && l.way === m.ref);
    if (!l || now.members.length !== n)
      return this.app.say('This route has just been changed in OSM. Choose the road again', 'error', 'path');
    if (l.missing) return this.app.say('This road is not available, so the route cannot go on from it');
    if (
      !(await this.app.change([id], REROUTE, tx => {
        startReroute(tx, id, index);
      }))
    )
      return;
    this.app.setTool('drive');
    const stand = standOf(l),
      at = this.app.ds.coord(stand.node);
    this.app.drive = {
      route: id,
      reroute: true,
      start: null,
      laid: [{ stand, len: 0, step: LEFT }],
      undone: [],
      choices: [],
      busy: false,
    };
    this.app.member = null;
    this.app.chosen = new Set();
    if (at) this.app.flyTo(at);
    this.app.replan();
    this.app.emit();
    this.app.loadForTool();
  }
  /** A clicked road is added after the end of the new part. Where it is met partway, it goes on to the clicked side. */
  async addRoad(way: number, at: LonLat) {
    const id = this.app.selected!,
      v = this.app.drive,
      busy = (on: boolean) => {
        if (v) v.busy = on;
      };
    if (v?.busy) return;
    const side = (nodes: number[]) => {
      const c = nodes.map(n => this.app.ds.coord(n)).filter(Boolean) as LonLat[];
      return c.length > 1 ? project(at, c).d : Infinity;
    };
    busy(true);
    this.app.retry('path');
    try {
      if (!(await this.app.refresh([id]))) return;
      const touches = () => stepOnto(this.app.ds, this.app.ds.relation(id)!, this.app.stand, way, side);
      const step = touches();
      let stand = step?.stand;
      if (step) {
        const s = await this.app.confirmSplits<Step>(() => {
          const p = touches();
          return p && { plan: p, cuts: stepCuts(this.app.ds, p) };
        });
        if (!s || this.app.selected !== id) return;
        stand = s.stand;
        if (
          !(await this.app.change([id], 'Add road', tx => {
            applyStep(tx, id, s);
          }))
        )
          return;
      } else {
        if (
          !(await this.app.change([id], 'Add road', tx => {
            const r = tx.ds.relation(id)!,
              i = this.afterKept(r, way);
            tx.members(id, ms => [...ms.slice(0, i), { type: 'way', ref: way, role: '' }, ...ms.slice(i)]);
          }))
        )
          return;
        const l = traceRoute(this.app.ds, this.app.ds.relation(id)!).at(-1);
        if (l && !l.missing) stand = standOf(l);
        if (l?.gapBefore)
          this.app.say('This road does not touch the end of the new part. The gap can be filled in the list of ways');
      }
      if (v && this.app.drive === v && stand) {
        v.laid.push({ stand, len: 0, step: this.app.ds.past.at(-1) });
        v.undone = [];
      } else if (stand) this.app.leftAt = { route: id, stand };
    } finally {
      busy(false);
      if (this.app.drive === v) this.app.replan();
      this.app.emit();
      if (v && this.app.drive === v) this.app.lookAhead();
    }
  }
  /** A road that closes a gap goes there, any other after all roads. */
  private afterKept(r: OsmRelation, way: number) {
    const i = wayInsertIndex(this.app.ds, r, way),
      kept = this.rest?.members.filter(m => m.role.startsWith('\0')).length ?? 0,
      path = pathIndexes(this.app.ds, r);
    return i > (path[Math.min(kept, path.length) - 1] ?? -1) ? i : (path.at(-1) ?? r.members.length - 1) + 1;
  }
  /** Take over the old route from where the new roads meet it. */
  async rejoin() {
    const id = this.app.selected!,
      first = this.join(),
      v = this.app.drive;
    if (!first || v?.busy) return;
    if (v) v.busy = true;
    try {
      if (!(await this.app.refresh([id]))) return;
      const plan = await this.app.confirmSplits<Join>(() => {
        const j = this.join();
        return j && { plan: j, cuts: joinCuts(this.app.ds, j) };
      });
      if (!plan || this.app.selected !== id) return;
      this.app.replacing.hold = true;
      if (
        !(await this.app.change([id], 'Join the old route', tx => {
          joinOld(tx, id, plan);
        }))
      )
        return;
      this.done();
      if (this.app.replacing.now) return;
      this.app.say(
        `Rerouted. ${plan.dropped ? `${counted(plan.dropped, 'old road was', 'old roads were')} taken out. ` : ''}`,
      );
    } finally {
      if (v) v.busy = false;
      this.app.replacing.hold = false;
      if (!this.rest) this.app.replacing.drawn();
      this.app.emit();
    }
  }
  async end() {
    const id = this.app.selected!;
    if (
      this.app.drive?.busy ||
      !(await this.app.change([id], 'End the route here', tx => {
        endReroute(tx, id);
      }))
    )
      return;
    this.done();
  }
  async cancel() {
    const id = this.app.selected!,
      { past } = this.app.ds;
    if (this.app.drive?.busy) return;
    const from = past.findLastIndex(
      s =>
        s.label === REROUTE && restOf({ edits: s.after } as Dataset, id) && !restOf({ edits: s.before } as Dataset, id),
    );
    // When nothing else was done meanwhile it is as if it had never started, roads split on the way included.
    if (from >= 0 && past.slice(from + 1).every(s => ['Add road', 'Add roads'].includes(s.label))) {
      for (let n = past.length - from; n > 0; n--) this.app.ds.undo();
      this.app.clampSelection();
      this.app.saving.keepDraft();
    } else if (
      !(await this.app.change([id], 'Cancel rerouting', tx => {
        cancelReroute(tx, id);
      }))
    )
      return;
    this.done();
  }
  private done() {
    this.app.leaveTool();
    this.app.leftAt = null;
    this.app.member = null;
    this.app.emit();
    this.app.loadForTool();
    this.app.fetchHere();
  }
}
