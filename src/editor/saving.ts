import type { App } from '../app';
import { DemoBackend } from '../demo/backend';
import { isRoute } from '../model/modes';
import { isRest, rerouted } from '../model/reroute';
import { piecesOf, repairLate } from '../model/split';
import { apiBlockers } from '../model/validate';
import { signedFetch } from '../osm/auth';
import { HttpError, LostAnswer, loadNeighbours, loadParents } from '../osm/backend';
import type { Edits } from '../osm/dataset';
import { type Conflict, rebase, resolve } from '../osm/merge';
import { commitUpload, toOsc } from '../osm/osc';
import { keyOf, type OsmElement, type OsmRelation, type OsmWay } from '../osm/types';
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
  keepDraft() {
    if (this.app.backend.name === 'demo') return;
    store.set(
      'draft:' + this.app.backend.name,
      this.app.ds.edits.size
        ? { edits: [...this.app.ds.edits], origins: [...this.app.ds.origins], splits: [...this.app.ds.splitSeen] }
        : null,
    );
  }
  /** Unsaved changes of the last visit are being read. */
  restoring: Promise<unknown> | null = null;
  restoreDraft() {
    const d = store.get<{
      edits: [string, OsmElement | null][];
      origins: [string, OsmElement][];
      splits?: [number, Record<number, number>][];
    }>('draft:' + this.app.backend.name);
    if (!d?.edits?.length) return;
    for (const [k, e] of d.origins) this.app.ds.base.set(k, e);
    this.app.ds.origins = new Map(d.origins);
    this.app.ds.splitSeen = new Map(d.splits ?? []);
    this.app.ds.edits = new Map(d.edits) as Edits;
    this.app.ds.reserveIds();
    this.app.ds.geoRev++;
    this.app.ds.touch();
    const rel = d.edits.flatMap(([, e]) =>
      e?.type === 'relation' && (isRoute(e.tags) || isRest(e)) ? [e as OsmRelation] : [],
    );
    this.app.listed = rel.filter(r => !isRest(r)).map(r => r.id);
    this.restoring = new Promise(f => setTimeout(f)).then(() =>
      this.app.job('Restoring your unsaved changes', async () => {
        const ways = [
          ...new Set(rel.flatMap(r => r.members.filter(m => m.type === 'way' && m.ref > 0).map(m => m.ref))),
        ];
        const nodes = rel.flatMap(r => r.members.filter(m => m.type === 'node' && m.ref > 0).map(m => m.ref));
        this.app.ds.load(await this.app.backend.current({ ways }), 'api');
        this.app.ds.load(
          await this.app.backend.current({ nodes: [...nodes, ...ways.flatMap(w => this.app.ds.way(w)?.nodes ?? [])] }),
          'api',
        );
        this.app.say(`Restored ${this.changes} unsaved changes`);
      }),
    );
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
