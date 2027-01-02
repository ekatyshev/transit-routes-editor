import type { App } from '../app';
import { memberPoint, wayCoords } from '../model/members';
import {
  detachStop,
  moveAlong,
  moveFree,
  type Place,
  partTags,
  placeOf,
  pointsOf,
  spotOn,
  tracksOf,
} from '../model/move';
import { keyOf, type LonLat } from '../osm/types';

/** Moves the stop whose editor is open. */
export class Moving {
  constructor(private app: App) {}

  /** Where the stop is while it is dragged, until it has been moved there. */
  at: LonLat | null = null;
  /** "Move along the way" was chosen for a stop that could also be detached. */
  along = false;
  /** What uses the stop is being read from OSM, so that nothing of it gets lost. */
  private reading: Promise<void> = Promise.resolve();

  /** What can be done with the stop that is open. Undefined when it stays where it is. */
  get place(): Place | undefined {
    const s = this.app.stopEdit;
    return s && this.app.mayEdit ? placeOf(this.app.ds, s.type, s.id) : undefined;
  }
  /** The stop follows the mouse now. */
  get ready() {
    const p = this.place;
    return !!p && (p !== 'way' || this.along);
  }
  /** Where the open stop is drawn. */
  get now(): LonLat | undefined {
    const s = this.app.stopEdit;
    return (this.at ?? (s && memberPoint(this.app.ds, { type: s.type, ref: s.id, role: '' }))) || undefined;
  }
  /** The roads it moves along. */
  lines(): LonLat[][] {
    const s = this.app.stopEdit;
    return s && this.ready && this.place !== 'free'
      ? tracksOf(this.app.ds, s.id).map(w => wayCoords(this.app.ds, w))
      : [];
  }
  /** An editor has been opened. */
  start() {
    this.at = null;
    this.along = false;
    this.read();
  }
  private read() {
    const s = this.app.stopEdit;
    this.reading = s?.type === 'node' ? this.readUses(s.id).then(() => this.app.emit()) : Promise.resolve();
    this.reading.catch(() => {}); // told when the stop is moved
  }
  /** A point, its ways with all their points, and the relations that list it. */
  async readUses(id: number) {
    const { ds, backend } = this.app;
    if (id > 0)
      for (const els of await Promise.all([
        backend.current({ nodes: [id] }),
        backend.waysOf(id),
        backend.parents('node', id),
      ]))
        ds.load(els, 'api');
    await this.readPoints(tracksOf(ds, id));
  }
  /** A road with all its points, before a stop is put into it. */
  async readWay(way: number) {
    if (way > 0 && !this.app.ds.fresh.has(keyOf('way', way)))
      this.app.ds.load(await this.app.backend.current({ ways: [way] }), 'api');
    await this.readPoints([way]);
  }
  private async readPoints(ways: number[]) {
    const { ds, backend } = this.app,
      nodes = pointsOf(ds, ways).filter(n => n > 0 && !ds.fresh.has(keyOf('node', n)));
    if (nodes.length) ds.load(await backend.current({ nodes }), 'api');
  }
  private async known(more?: number): Promise<boolean> {
    const ds = this.app.ds;
    let done = more === undefined;
    if (done) this.reading.then(() => (done = true)).catch(() => {});
    await Promise.resolve();
    if (done) return true;
    const ok = await this.app.job('Checking what uses this place', async () => {
      await (more === undefined ? this.reading : this.readUses(more));
      return true;
    });
    if (!ok && more === undefined) this.read(); // tried again the next time
    return !!ok && ds === this.app.ds;
  }
  private spot(p: LonLat, snap: number) {
    const { ds, stopEdit: s } = this.app;
    return s && spotOn(ds, tracksOf(ds, s.id), p, snap, { id: s.id, tags: partTags(ds.node(s.id)?.tags).stop });
  }
  /** `snap`: how near, in metres, another point of the road has to be to become one with the stop. */
  drag(p: LonLat, snap: number) {
    this.at = this.place === 'free' ? p : (this.spot(p, snap)?.at ?? null);
    this.app.emit();
  }
  cancel() {
    this.at = null;
    this.app.emit();
  }
  async drop(p: LonLat, snap: number) {
    const id = this.app.stopEdit?.id,
      same = () => this.app.stopEdit?.id === id && this.ready;
    if (id === undefined) return;
    if ((await this.known()) && same()) {
      if (this.place === 'free') await this.app.edit([], 'Move stop', tx => moveFree(tx, id, p));
      else {
        const onto = this.spot(p, snap)?.onto;
        if (onto === undefined || onto === id || onto < 0 || ((await this.known(onto)) && same())) {
          const to = this.spot(p, snap);
          if (to && to.onto !== id) await this.app.edit([], 'Move stop', tx => moveAlong(tx, id, to));
        }
      }
    }
    this.cancel();
  }
  async detach() {
    const id = this.app.stopEdit?.id;
    if (id === undefined || !(await this.known()) || this.app.stopEdit?.id !== id || this.place !== 'way') return;
    await this.app.edit([], 'Detach stop', tx => detachStop(tx, id));
  }
}
