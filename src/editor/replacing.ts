import type { App } from '../app';
import { boxOf } from '../model/geo';
import { isRoute, modeOf } from '../model/modes';
import { applySegment, planSegment } from '../model/paths';
import { applySwap, type Found, findAll, partOf, type Swap, swapBetween, trackOf, waysAlong } from '../model/swap';
import { type Leg, legCoords, traceRoute } from '../model/trace';
import type { Issue } from '../model/validate';
import { counted } from '../model/words';
import { loadParents } from '../osm/backend';
import type { LonLat } from '../osm/types';

export const rowKey = (f: Found) => `${f.route}|${f.back}`;
/** What the panel over the map is about. */
export interface Replace {
  /** `found`: the routes that have the old path, before the new one is drawn. `drawing`: it is being drawn. `preview`: what would change. */
  stage: 'found' | 'drawing' | 'preview';
  route: number;
  /** `draw`: started for ticked ways or a problem. `after`: a change that was made already. `segment`: ticked ways are right, and go to other routes. */
  how: 'draw' | 'after' | 'segment';
  old: number[];
  /** How many ways the old path has in the route it was found in. */
  ways: number;
  /** The last road of the route that stays. Null when the old path is the beginning of the route. */
  stays: number | null;
  swap?: Swap;
  segment?: Leg[];
  rows: Found[];
  on: Set<string>;
  /** OSM is asked for routes that are not loaded. */
  asking: boolean;
  failed?: boolean;
}

/** Finds a part of a route in other routes, and puts its new path there too. */
export class Replacing {
  constructor(private app: App) {}

  now: Replace | null = null;
  /** After a change of the open route: other routes that have the old path. */
  offer: { swap: Swap; rows: Found[] } | null = null;
  /** The path of the open route that changes are compared with, and the step the panel belongs to. */
  private was: { route: number; nodes: number[]; step: unknown } | null = null;
  private step: unknown;
  /** What was done before the new path was drawn, to go back to or to make one step of all. */
  private before: { steps: number; nodes: number[] } | null = null;
  private key = '';
  private thinking: ReturnType<typeof setTimeout> | undefined;
  /** The panel is kept while the last step of drawing is made. */
  hold = false;

  private get rail() {
    return modeOf(this.app.route?.tags).rail;
  }
  // ---- Started by the user -------------------------------------------------
  /** Looks for the ticked ways in all routes. */
  findChosen() {
    const r = this.app.route;
    if (!r) return;
    const legs = traceRoute(this.app.ds, r).filter(l => !l.missing),
      on = legs.flatMap((l, i) => (this.app.chosen.has(l.index) ? [i] : []));
    if (on.length) this.find(on[0], on.at(-1)!, false);
  }
  /** `a` and `b` are places in the path without roads that are not loaded. With `gap` only what lies between them is meant. */
  private async find(a: number, b: number, gap: boolean) {
    const r = this.app.route;
    if (!r) return;
    const t = trackOf(this.app.ds, r),
      old = partOf(t, a, b, gap);
    this.app.leaveTool();
    this.offer = null;
    this.now = {
      stage: 'found',
      how: 'draw',
      route: r.id,
      old,
      ways: gap ? 0 : b - a + 1,
      stays: gap ? t.legs[a].index : (t.legs[a - 1]?.index ?? null),
      rows: [],
      on: new Set(),
      asking: true,
    };
    this.step = this.app.ds.past.at(-1);
    await this.search();
  }
  /** Other loaded routes with the same gap or wrong way, of which the first is taken that others have too. */
  private same = { rev: -1, route: 0, of: new Map<string, { at: [number, number, boolean]; n: number } | null>() };
  sameProblem(i: Issue): number {
    return this.problem(i)?.n ?? 0;
  }
  private problem(i: Issue) {
    const r = this.app.route,
      { ds } = this.app;
    if (!r || (i.code !== 'gaps' && i.code !== 'oneway')) return null;
    if (this.same.rev !== ds.rev || this.same.route !== r.id) this.same = { rev: ds.rev, route: r.id, of: new Map() };
    const known = this.same.of.get(i.code);
    if (known !== undefined) return known;
    const t = trackOf(ds, r);
    let out: { at: [number, number, boolean]; n: number } | null = null;
    for (const m of (i.members ?? []).slice(0, 8)) {
      const k = t.legs.findIndex(l => l.index === m),
        gap = i.code === 'gaps';
      if (k < 0 || (gap && !k)) continue;
      const at: [number, number, boolean] = gap ? [k - 1, k, true] : [k, k, false],
        n = findAll(ds, { old: partOf(t, ...at) }, r.id, this.rail).filter(f => f.ok && !f.back).length;
      if (n && !out) out = { at, n };
    }
    this.same.of.set(i.code, out);
    return out;
  }
  findProblem(i: Issue) {
    const p = this.problem(i);
    if (p) this.find(...p.at);
  }
  /** From the last road before the old path the route is drawn anew, as in rerouting. */
  async draw() {
    const s = this.now,
      r = this.app.route;
    if (!s || s.stays === null || !r) return;
    this.before = { steps: this.app.ds.past.length, nodes: trackOf(this.app.ds, r).nodes };
    s.stage = 'drawing';
    this.hold = true;
    await this.app.rerouting.start(s.stays);
    this.hold = false;
    if (!this.app.rerouting.rest) this.close();
    this.app.emit();
  }
  /** The new path has met the old route again. */
  drawn() {
    const s = this.now,
      r = this.app.route,
      swap =
        s?.stage === 'drawing' &&
        r &&
        this.before &&
        swapBetween(this.app.ds, this.before.nodes, trackOf(this.app.ds, r));
    if (s?.stage !== 'drawing') return;
    if (!swap) {
      this.close();
      return this.app.say('The path is the same as before, so there is nothing to replace');
    }
    this.preview(s, swap);
  }
  private preview(s: Omit<Replace, 'stage'>, swap: Swap) {
    this.now = { ...s, stage: 'preview', swap, old: swap.old, rows: [], on: new Set(), asking: true };
    this.offer = null;
    this.step = this.app.ds.past.at(-1);
    this.app.flyTo(boxOf([...swap.line, ...this.coords(swap.old)], 0.0005));
    this.search();
  }
  /** The ticked ways are right, and other routes are to have them too. */
  shareChosen() {
    const r = this.app.route,
      legs = r ? traceRoute(this.app.ds, r).filter(l => this.app.chosen.has(l.index)) : [];
    if (!r || !legs.length) return;
    if (legs.some(l => l.missing) || legs.slice(1).some(l => l.gapBefore))
      return this.app.say('This stretch has a gap. Fill it first, then apply it to other routes');
    this.app.leaveTool();
    this.offer = null;
    const rows = this.app.listed.flatMap((id): Found[] => {
      const o = this.app.ds.relation(id);
      if (!o || id === r.id || !isRoute(o.tags) || modeOf(o.tags).rail !== this.rail) return [];
      const p = planSegment(this.app.ds, o, legs);
      if (!p.ok && /Does not meet/.test(p.note)) return [];
      return [
        {
          ...p,
          back: false,
          gone: traceRoute(this.app.ds, o)
            .filter(l => l.index >= p.from && l.index < p.to && !l.missing)
            .map(l => legCoords(this.app.ds, l)),
        },
      ];
    });
    this.now = {
      stage: 'preview',
      how: 'segment',
      route: r.id,
      old: [],
      ways: legs.length,
      stays: null,
      segment: legs,
      rows,
      on: new Set(),
      asking: false,
    };
    this.step = this.app.ds.past.at(-1);
    this.app.emit();
  }

  // ---- The routes ------------------------------------------------------------
  /** First those that are loaded, then those that OSM knows on the same roads. */
  private async search() {
    const s = this.now,
      { ds, backend } = this.app,
      off = new Set<string>();
    if (!s) return;
    const look = () => {
      // What was unticked while OSM was asked stays so.
      for (const f of s.rows) if (!s.on.has(rowKey(f))) off.add(rowKey(f));
      s.rows = findAll(ds, { old: s.old, legs: s.swap?.legs }, s.route, this.rail, !s.old.includes(0));
      s.on = new Set([...s.on, ...s.rows.filter(f => f.ok && !f.back && !off.has(rowKey(f))).map(rowKey)]);
      this.app.emit();
    };
    look();
    try {
      const ways = waysAlong(ds, s.old).filter(w => w > 0);
      await loadParents(backend, ds, ways, true);
      const more = [...new Set(ways.flatMap(w => ds.parents('way', w)))]
        .filter(r => isRoute(r.tags) && modeOf(r.tags).rail === this.rail && this.app.missing(r.id).length)
        .map(r => r.id);
      for (let i = 0; i < more.length && this.now === s; i += 3)
        await Promise.all(more.slice(i, i + 3).map(id => this.app.readAll(id)));
    } catch {
      s.failed = true;
    }
    s.asking = false;
    if (this.now === s && ds === this.app.ds) look();
  }
  tick(f: Found) {
    const s = this.now,
      k = rowKey(f);
    if (!s) return;
    s.on = new Set(s.on);
    s.on.has(k) ? s.on.delete(k) : s.on.add(k);
    this.app.emit();
  }
  get picked(): Found[] {
    return this.now?.rows.filter(f => f.ok && this.now!.on.has(rowKey(f))) ?? [];
  }
  async apply() {
    const s = this.now,
      rows = this.picked,
      ids = [...new Set(rows.map(f => f.route))],
      { ds } = this.app;
    if (s?.stage !== 'preview' || !rows.length) return;
    const { before } = this;
    const n = await this.app.edit(ids, `Replace path in ${counted(ids.length, 'route')}`, tx => {
      let n = 0;
      for (const f of rows) {
        const r = tx.ds.relation(f.route);
        if (!r) continue;
        if (s.swap) n += Number(applySwap(tx, f.route, s.swap, f.back));
        else if (s.segment) {
          const p = planSegment(tx.ds, r, s.segment);
          if (!p.ok) continue;
          applySegment(tx, p, s.segment);
          n++;
        }
      }
      return n;
    });
    if (n === undefined) return;
    if (s.how === 'draw' && before) ds.squash(before.steps);
    this.done();
    this.app.list(ids);
    this.app.say(
      n < rows.length
        ? `Replaced in ${n} of ${rows.length} routes. The others have just been changed in OSM`
        : `Replaced in ${counted(ids.length, 'other route')}`,
    );
  }
  /** The change that was made stays, and is not asked about again. */
  private done() {
    this.now = null;
    this.before = null;
    this.forget();
    this.app.chosen = new Set();
    this.app.emit();
  }
  /** Back to how it was before the panel was opened. */
  cancel() {
    const { ds } = this.app,
      { before, now } = this;
    if (now?.stage === 'preview' && now.how === 'draw' && before) {
      while (ds.past.length > before.steps) ds.undo();
      this.app.clampSelection();
      this.app.saving.keepDraft();
    }
    this.done();
  }
  /** Only closes the panel. */
  close() {
    this.now = null;
    this.before = null;
    this.app.emit();
  }

  // ---- After a change of the open route ------------------------------------
  private forget() {
    const r = this.app.route;
    this.was =
      r && this.app.editing
        ? { route: r.id, nodes: trackOf(this.app.ds, r).nodes, step: this.app.ds.past.at(-1) }
        : null;
    this.offer = null;
    this.key = '';
  }
  dismiss() {
    this.forget();
    this.app.emit();
  }
  takeOffer() {
    const o = this.offer,
      r = this.app.route;
    if (!o || !r) return;
    this.before = null;
    this.preview(
      { how: 'after', route: r.id, old: o.swap.old, ways: 0, stays: null, rows: [], on: new Set(), asking: true },
      o.swap,
    );
    this.forget();
  }
  /** Called with every change on the screen. */
  follow() {
    const { app } = this,
      r = app.editing ? app.route : undefined;
    if (this.now) {
      const gone = !r || r.id !== this.now.route;
      if (
        gone ||
        (this.now.stage === 'drawing'
          ? !this.hold && !app.rerouting.rest && !app.busy
          : this.step !== app.ds.past.at(-1))
      ) {
        // Something else was changed meanwhile, or undone.
        this.now = null;
        this.before = null;
      } else return;
    }
    if (!r) {
      this.was = this.offer = null;
      this.key = '';
      clearTimeout(this.thinking);
      return;
    }
    const quiet = app.tool === 'none' && !app.rerouting.rest && !app.busy && !app.dialog;
    if (this.was?.route !== r.id) this.forget();
    const k = quiet ? `${app.ds.rev}|${r.id}` : '';
    if (k === this.key) return;
    this.key = k;
    clearTimeout(this.thinking);
    if (!quiet) return;
    this.thinking = setTimeout(() => this.think(), 200);
  }
  private think() {
    const { app, was } = this,
      r = app.route;
    if (!r || !was || was.route !== r.id || this.now) return;
    const t = trackOf(app.ds, r),
      had = this.offer;
    // Members may still be on their way when editing begins.
    if (was.step === app.ds.past.at(-1)) {
      was.nodes = t.nodes;
      this.offer = null;
    } else {
      const swap = swapBetween(app.ds, was.nodes, t),
        rows = swap ? findAll(app.ds, swap, r.id, this.rail).filter(f => f.ok && !f.back) : [];
      this.offer = swap && rows.length ? { swap, rows } : null;
    }
    if (had || this.offer) app.emit();
  }

  // ---- On the map ----------------------------------------------------------
  private coords(nodes: number[]): LonLat[] {
    return nodes.map(n => this.app.ds.coord(n)).filter(Boolean) as LonLat[];
  }
  /** The old path in red and the new one in green. */
  lines(): { gone: LonLat[][]; add: LonLat[][] } | null {
    const s = this.now;
    if (s?.stage !== 'preview') return null;
    const own = this.coords(s.old);
    return {
      gone: [...(s.swap && !s.old.includes(0) ? [own] : []), ...(s.segment ? this.picked.flatMap(f => f.gone) : [])],
      add: s.swap ? [s.swap.line] : (s.segment ?? []).map(l => legCoords(this.app.ds, l)),
    };
  }
}
