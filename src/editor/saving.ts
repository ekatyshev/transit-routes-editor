import type { App } from '../app';
import { DemoBackend } from '../demo/backend';
import { type Draft, drafts } from '../drafts';
import { isRoute } from '../model/modes';
import { isRest, rerouted } from '../model/reroute';
import { piecesOf, repairLate } from '../model/split';
import { apiBlockers } from '../model/validate';
import { signedFetch } from '../osm/auth';
import { HttpError, LostAnswer, loadNeighbours, loadParents } from '../osm/backend';
import { type Conflict, rebase, resolve } from '../osm/merge';
import { commitUpload, toOsc } from '../osm/osc';
import { keyOf, type OsmRelation, type OsmWay } from '../osm/types';
import { store } from '../store';

/** Keeps unsaved changes in the browser, compares them with what others did meanwhile, and sends them to OSM. */
export class Saving {
  constructor(private app: App) {}

  private lastChangeset: string | null = null;
  /** Number of changes to be saved. */
  get changes() {
    let n = 0;
    for (const e of this.app.ds.edits.values()) if (!isRest(e)) n++;
    return n;
  }
  /** Asks to review the changes. A route that is being rerouted has to be finished first, or its old end would be lost. */
  review() {
    const id = rerouted(this.app.ds)[0];
    if (id === undefined) return this.app.set({ dialog: { kind: 'save' } });
    if (this.app.selected !== id || !this.app.editing) this.app.open(id, true, true);
    this.app.say('This route is still being rerouted. Join the old route, end it, or cancel first');
  }
  /** The changes could not be kept in the browser. This is shown until they can. */
  failed = false;
  /** Changes are being sent to OSM. */
  sending = false;
  /** Of the draft this tab has read or written last. */
  private stamp = '';
  private changed = false;
  private writing: Promise<void> | null = null;
  private retrying = 0;
  /** Keeps the changes as they are now. Of several calls in a row only the last state is written. */
  keepDraft(): Promise<void> {
    if (!this.app.tabs.holding) return this.writing ?? Promise.resolve();
    this.changed = true;
    this.writing ??= this.write().finally(() => {
      this.writing = null;
    });
    return this.writing;
  }
  private async write() {
    while (this.changed) {
      this.changed = false;
      const { ds, backend } = this.app,
        draft: Draft = {
          stamp: (this.stamp = `${Date.now()}-${Math.random()}`),
          at: Date.now(),
          edits: [...ds.edits],
          origins: ds.edits.size ? [...ds.origins] : [],
          splits: ds.edits.size ? [...ds.splitSeen] : [],
        },
        failed = !(await drafts.keep(backend.name, draft));
      if (failed !== this.failed) {
        this.failed = failed;
        this.app.emit();
      }
    }
    clearTimeout(this.retrying);
    if (this.failed) this.retrying = +setTimeout(() => this.failed && this.keepDraft(), 30000);
  }
  /** Everything kept, or being kept, so that the page can be left. */
  async kept(): Promise<boolean> {
    await this.writing;
    return !this.failed;
  }
  /** Unsaved changes of the last visit are being read. */
  restoring: Promise<unknown> | null = null;
  restoreDraft() {
    this.stamp = '';
    this.failed = this.changed = false;
    this.restoring = this.readDraft();
  }
  /** Takes over the changes as they were kept last, here or in another tab. */
  async readDraft() {
    await this.writing;
    const { app } = this,
      { ds } = app,
      d = await drafts.read(app.backend.name);
    if (ds !== app.ds || !d || d.stamp === this.stamp) return;
    const again = this.stamp !== '' || ds.edits.size > 0;
    this.stamp = d.stamp;
    if (!again && !d.edits.length) return;
    const was = ds.edits;
    for (const [k, e] of d.origins) if (!ds.base.has(k)) ds.base.set(k, e);
    ds.origins = new Map(d.origins);
    ds.splitSeen = new Map(d.splits ?? []);
    ds.edits = new Map(d.edits);
    ds.reserveIds();
    ds.clearHistory();
    if (again) {
      // The other tab may have saved, so nothing read here before is sure to be the latest version.
      ds.fresh.clear();
      ds.parentsKnown.clear();
      app.askedUses.clear();
      app.suggestions.suited = null;
      app.leaveTool();
    }
    ds.geoRev++;
    ds.touch();
    const rel = d.edits.flatMap(([, e]) => (e?.type === 'relation' && (isRoute(e.tags) || isRest(e)) ? [e] : []));
    app.listed = [...new Set([...app.listed, ...rel.filter(r => !isRest(r)).map(r => r.id)])];
    if (again) app.clampSelection();
    const gone = [...was.keys()].filter(k => !ds.edits.has(k) && !k.includes('-')),
      ids = (t: string) => gone.filter(k => k[0] === t).map(k => Number(k.slice(1)));
    if (!rel.length && !gone.length) return app.emit();
    await new Promise(f => setTimeout(f));
    await app.job('Restoring your unsaved changes', async () => {
      const members = (t: string) =>
          rel.flatMap((r: OsmRelation) => r.members.filter(m => m.type === t && m.ref > 0).map(m => m.ref)),
        ways = [...new Set([...members('way'), ...ids('w')])];
      ds.load(await app.backend.current({ ways, relations: ids('r') }), 'api');
      ds.load(
        await app.backend.current({
          nodes: [...members('node'), ...ids('n'), ...ways.flatMap(w => ds.way(w)?.nodes ?? [])],
        }),
        'api',
      );
      if (!again) app.say(`Restored ${this.changes} unsaved changes`);
    });
  }
  discard() {
    this.app.ds.change('Discard all changes', tx => {
      tx.ds.edits = new Map();
    });
    this.app.clampSelection();
    this.app.suggestions.suits();
    this.keepDraft();
    this.app.dialog = null;
    this.app.say('All changes discarded. Undo brings them back');
  }
  blockers() {
    return [...this.app.ds.edits].flatMap(([k, e]) =>
      e ? apiBlockers(e).map(text => ({ key: k, text, name: e.tags?.name ?? e.tags?.ref ?? k })) : [],
    );
  }
  osc() {
    return toOsc(this.app.ds);
  }
  get lastSaved() {
    return this.lastChangeset;
  }

  /** An upload whose answer got lost, and a mark of what was in it. Kept in the browser like the changes themselves. */
  private get unsure() {
    return store.get<{ changeset: number; mark: number }>('sent:' + this.app.backend.name);
  }
  private set unsure(u: { changeset: number; mark: number } | null) {
    if (this.app.backend.name !== 'demo') store.set('sent:' + this.app.backend.name, u);
  }
  private mark() {
    let h = 0;
    for (const c of toOsc(this.app.ds)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
    return h;
  }
  /** Looks whether an upload without an answer has arrived after all. True when there is nothing left to save. */
  private async arrivedBefore(): Promise<boolean> {
    const u = this.unsure;
    if (!u) return false;
    const there = await this.app.backend.arrived?.(u.changeset),
      same = u.mark === this.mark();
    this.unsure = null;
    if (!there) return false;
    if (!same)
      throw new Error(
        `Your last save did arrive in OSM, as changeset ${u.changeset}, but you have changed more since. Look through the changes before you save again, or things may be added twice`,
      );
    const keys = [...this.app.ds.edits.keys()],
      old = (t: string) =>
        keys
          .filter(k => k[0] === t)
          .map(k => Number(k.slice(1)))
          .filter(i => i > 0);
    this.app.ds.forgetEdits();
    this.app.askedUses.clear();
    this.app.suggestions.suited = null;
    this.app.leaveTool();
    this.keepDraft();
    this.app.dialog = null;
    this.lastChangeset = String(u.changeset);
    try {
      this.app.ds.load(await this.app.backend.current({ nodes: old('n'), ways: old('w'), relations: old('r') }), 'api');
      this.app.keepEmptied(old('r'));
    } catch {
      /* read again when they are opened or fetched */
    }
    this.app.listed = this.app.listed.filter(i => this.app.ds.relation(i));
    this.app.checked = new Set([...this.app.checked].filter(i => this.app.ds.relation(i)));
    this.app.clampSelection();
    if (this.app.selected === null) this.app.editId = null;
    this.app.views = [];
    this.app.loadedView = null;
    this.app.say(
      `Saved as changeset ${u.changeset}. New routes show up in the list once the area is fetched again, which can take a few minutes`,
    );
    return true;
  }

  async save(comment: string, source: string) {
    if (this.blockers().length || !this.app.canSave || rerouted(this.app.ds).length) return;
    const result = await this.app.job('Checking for changes by others', async () => {
      if (await this.arrivedBefore()) return null;
      const ids = { nodes: [] as number[], ways: [] as number[], relations: [] as number[] };
      for (const k of this.app.ds.edits.keys()) {
        const id = Number(k.slice(1));
        if (id > 0) (k[0] === 'n' ? ids.nodes : k[0] === 'w' ? ids.ways : ids.relations).push(id);
      }
      this.app.ds.load(await this.app.backend.current(ids), 'api');
      // Points that others have added to these roads.
      const points = [
        ...new Set(
          ids.ways.flatMap(i => {
            const w = this.app.ds.base.get(keyOf('way', i));
            return w?.type === 'way' ? (w.nodes ?? []) : [];
          }),
        ),
      ].filter(n => !this.app.ds.base.has(keyOf('node', n)));
      if (points.length) this.app.ds.load(await this.app.backend.current({ nodes: points }), 'api');
      // Has anyone put a road we split into another relation meanwhile? Then that relation needs the pieces too.
      const split = [...this.app.ds.origins.values()]
        .filter((o): o is OsmWay => o.type === 'way' && (piecesOf(this.app.ds, o)?.length ?? 0) > 1)
        .map(o => o.id);
      if (split.length) {
        await loadParents(this.app.backend, this.app.ds, split, true);
        await loadNeighbours(this.app.backend, this.app.ds, split);
      }
      const list = rebase(this.app.ds);
      if (!list.length && split.length) this.app.ds.change('Repair relations changed meanwhile', tx => repairLate(tx));
      this.keepDraft();
      if (list.length) {
        this.app.dialog = { kind: 'conflicts', list };
        return null;
      }
      if (!this.changes) {
        this.app.dialog = null;
        this.app.clampSelection();
        this.app.say('Nothing is left to save: someone else has already made the same changes');
        return null;
      }
      this.app.busy = 'Saving to OSM';
      this.sending = true;
      this.app.emit();
      if (this.app.backend instanceof DemoBackend) return this.app.backend.accept(this.app.ds.edits);
      return this.app.backend
        .upload(
          c => toOsc(this.app.ds, c),
          {
            created_by: 'TREdi 0.1',
            comment,
            source,
            imagery_used: this.app.layersUsed.join(';'),
            locale: navigator.language,
          },
          signedFetch(this.app.settings),
        )
        .catch(e => {
          if (e instanceof LostAnswer) this.unsure = { changeset: e.changeset, mark: this.mark() };
          throw e instanceof HttpError && e.status === 401
            ? new Error('Your sign-in has expired. Sign in again; your changes are kept')
            : e instanceof HttpError && e.status === 409
              ? new Error('Someone changed the same data just now. Press Save again to merge')
              : e;
        });
    });
    this.sending = false;
    if (!result) return;
    for (const [k, e] of this.app.ds.edits) {
      this.app.askedUses.delete(k);
      for (const x of [e, this.app.ds.base.get(k)])
        if (x?.type === 'relation') for (const m of x.members) this.app.askedUses.delete(keyOf(m.type, m.ref));
    }
    const mine = [...this.app.ds.edits.keys()].filter(k => k[0] === 'r').map(k => Number(k.slice(1)));
    const ids = commitUpload(this.app.ds, result.rows),
      real = (i: number) => ids.get('r' + i) ?? i;
    this.app.keepEmptied(mine.map(real));
    this.app.viewIds = [...new Set([...this.app.viewIds, ...this.app.listed.filter(i => i < 0).map(real)])];
    this.app.listed = this.app.listed.map(real).filter(i => this.app.ds.relation(i));
    this.app.checked = new Set([...this.app.checked].map(real));
    if (this.app.editId !== null) this.app.editId = real(this.app.editId);
    if (this.app.selected !== null) this.app.selected = real(this.app.selected);
    this.app.clampSelection();
    this.app.suggestions.suited = null;
    this.app.dialog = null;
    this.lastChangeset = String(result.changeset);
    store.set('imagery-used', null);
    this.keepDraft();
    this.app.say(
      this.app.backend.name === 'demo'
        ? 'Saved in this sample only. Nothing was sent to OSM'
        : `Saved as changeset ${result.changeset}`,
    );
  }
  settle(c: Conflict, side: 'mine' | 'theirs') {
    resolve(
      this.app.ds,
      c,
      side,
      this.app.dialog?.kind === 'conflicts' ? this.app.dialog.list.filter(x => x !== c) : [],
    );
    if (this.app.dialog?.kind === 'conflicts') {
      const list = this.app.dialog.list.filter(x => x !== c);
      this.app.dialog = list.length ? { kind: 'conflicts', list } : { kind: 'save' };
    }
    this.app.clampSelection();
    this.keepDraft();
    this.app.emit();
  }
}
