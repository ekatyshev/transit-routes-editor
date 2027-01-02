import type { App } from '../app';
import { masterOf, removeRelation } from '../model/create';
import { isRoute } from '../model/modes';
import { isRest } from '../model/reroute';
import { type Dataset, type Edits, sameElement } from '../osm/dataset';
import { BLANK } from './common';

/** Where a new route came from: the route that was open, and the line that was made only for it. */
interface Origin {
  beside: number | null;
  variant?: boolean;
  line?: number;
}
/** From Edit to Done: what it can be taken back to, and new routes that come to nothing. */
export class Session {
  constructor(private app: App) {}

  /** How things were when editing began. */
  private from: { ds: Dataset; epoch: number; edits: Edits; route: number | null } | null = null;
  private held = false;
  private made = new Map<number, Origin>();

  /** Keeps what was there when edit mode came on. After saving, what is saved stays, so it counts from there. */
  follow() {
    const { app } = this;
    if (!app.editMode && !this.held) this.from = null;
    else if (!this.from || this.from.ds !== app.ds || this.from.epoch !== app.ds.epoch) this.begin();
  }
  private begin() {
    const { ds, selected } = this.app;
    this.from = { ds, epoch: ds.epoch, edits: ds.edits, route: selected };
  }
  /** Something is made that is then opened for editing, which counts as made while editing. */
  async making<T>(fn: () => Promise<T>): Promise<T> {
    if (!this.app.editMode) this.begin();
    this.held = true;
    try {
      return await fn();
    } finally {
      this.held = false;
      this.follow();
    }
  }

  /** What Cancel would take back. Things that were changed and changed back again do not count. */
  changes(): { all: number; routes: number } {
    const was = this.from?.edits ?? this.app.ds.edits,
      { ds } = this.app,
      now = ds.edits;
    if (was === now) return { all: 0, routes: 0 };
    let all = 0,
      routes = 0;
    for (const k of new Set([...was.keys(), ...now.keys()])) {
      const a = was.has(k) ? was.get(k) : ds.base.get(k),
        b = now.has(k) ? now.get(k) : ds.base.get(k);
      if (a === b || (!a && !b) || (a && b && sameElement(a, b)) || isRest(a ?? b)) continue;
      all++;
      if (isRoute((b ?? a)!.tags)) routes++;
    }
    return { all, routes };
  }
  /** Leave edit mode without the changes made in it. Asks first if there are any. */
  async cancel(sure = false) {
    const { app } = this;
    await app.pending; // a field that has just been left
    if (!app.editMode || app.rerouting.rest) return;
    if (!sure && this.changes().all) return app.set({ dialog: { kind: 'discard', ...this.changes() } });
    const from = this.from,
      lost = this.changes().all > 0;
    app.dialog = null;
    app.leaveTool();
    app.member = null;
    app.chosen = new Set();
    app.stopEdit = null;
    app.editId = null;
    if (from && lost) {
      app.ds.change('Discard changes', tx => {
        tx.ds.edits = new Map(from.edits);
      });
      app.clampSelection();
      app.suggestions.suits();
      app.saving.keepDraft();
      app.say('Changes discarded. Undo brings them back');
    }
    app.emit();
    if (!app.route && from?.route != null && app.ds.relation(from.route)) await app.open(from.route);
    else app.loadForTool();
  }

  note(id: number, from: Origin) {
    this.made.set(id, from);
  }
  /**
   * A new route without stops and ways is not kept when it is left. If nothing else was done to it, it goes without a trace.
   * Returns the route to show in its place, or undefined when nothing was dropped.
   */
  leave(): number | null | undefined {
    const { app } = this,
      { ds } = app,
      id = app.selected,
      r = id === null ? undefined : ds.relation(id),
      last = ds.past.at(-1);
    if (id === null || id > 0 || !r || !isRoute(r.tags)) return undefined;
    const was = this.made.get(id),
      untouched = last?.label === BLANK && last.after === ds.edits && !last.before.has('r' + id);
    if (untouched) {
      ds.undo();
      ds.future.pop();
    } else if (!r.members.length) {
      const line = masterOf(ds, id);
      ds.change('Leave out the empty route', tx => {
        removeRelation(tx, id);
        // The line was only needed for two routes.
        if (line && line.id === was?.line && (tx.ds.relation(line.id)?.members.length ?? 0) < 2)
          removeRelation(tx, line.id);
      });
      app.say(
        `The new ${was?.variant ? 'variant' : 'route'} had no stops or ways, so it was not created`,
        'info',
        EMPTY,
      );
    } else return undefined;
    app.listed = app.listed.filter(i => i !== id);
    app.selected = null;
    app.editId = null;
    app.leaveTool();
    app.saving.keepDraft();
    return was?.beside != null && ds.relation(was.beside) ? was.beside : null;
  }
  /** Brings the empty route back that was left out just now. */
  async bringBack() {
    const { app } = this,
      step = app.ds.past.at(-1);
    app.retry(EMPTY);
    if (!app.mayEdit || step?.label !== 'Leave out the empty route') return;
    const id = [...step.before].find(([k, e]) => e?.type === 'relation' && isRoute(e.tags) && !step.after.has(k))?.[1]
      ?.id;
    app.undo();
    if (id === undefined) return;
    app.list([id]);
    await app.open(id, false, true);
  }
  canBringBack = (t: { about?: string }) =>
    t.about === EMPTY && this.app.ds.past.at(-1)?.label === 'Leave out the empty route';
}
const EMPTY = 'empty route';
