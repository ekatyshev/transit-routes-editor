import type { App } from '../app';
import {
  hasPosition,
  joinPosition,
  makePosition,
  type Platform,
  platformOf,
  positionFor,
  spotFor,
} from '../model/position';
import type { Tx } from '../osm/dataset';
import { keyOf, type Member } from '../osm/types';

/** A platform that is to get its stop position. */
interface Wait {
  route: number;
  platform: Member;
  /** List one that is there. */
  add: boolean;
  /** Create one on the road when there is none. */
  make: boolean;
}
/** Adds stop positions together with platforms, and creates those that are missing, as chosen in Settings. */
export class Positions {
  constructor(private app: App) {}

  /** Platforms that the route does not pass yet. */
  private waiting: Wait[] = [];
  /** The stop positions made here, by the key of their platform, so that a name given later goes to both. */
  private made = new Map<string, number>();
  private running = false;

  private get wishes() {
    return { add: !!this.app.settings.addPositions, make: !!this.app.settings.makePositions };
  }
  /**
   * Reads from OSM what a stop position for a platform would change. To be called before the platform is added;
   * what it returns does the rest in the same step.
   */
  async prepare(route: number, p: Platform | null) {
    const w = this.wishes;
    if (p && w.make) await this.read(route, [p]);
    return (tx: Tx, platform: Member) => {
      if (w.add || w.make) this.apply(tx, [{ route, platform, ...w }]);
    };
  }
  /** Platforms that were added together. `add` lists their stop positions whatever is chosen in Settings. */
  wait(route: number, platforms: Member[], add = false) {
    const w = this.wishes;
    if (w.add || w.make || add)
      this.waiting.push(...platforms.map(platform => ({ route, platform, make: w.make, add: w.add || add })));
  }
  private async read(route: number, ps: Platform[]): Promise<void> {
    const { ds } = this.app,
      r = ds.relation(route);
    if (!r) return;
    for (const p of ps) {
      const spot = positionFor(ds, r, p) ? null : spotFor(ds, r, p);
      if (!spot || spot === 'far') continue;
      await this.app.job('Checking the road at the stop', async () => {
        await this.app.moves.readWay(spot.way);
        const now = spotFor(ds, r, p);
        if (now && now !== 'far' && now.onto !== undefined) await this.app.moves.readUses(now.onto);
      });
    }
  }
  private apply(tx: Tx, waits: Wait[]) {
    const { ds } = tx;
    for (const w of waits) {
      const r = ds.relation(w.route),
        p = platformOf(ds, w.platform);
      if (!r || !p || !r.members.some(m => m.type === w.platform.type && m.ref === w.platform.ref)) continue;
      if (hasPosition(ds, r, w.platform)) continue;
      let id = positionFor(ds, r, p)?.id;
      if (id === undefined) {
        const spot = spotFor(ds, r, p);
        if (spot === 'far') this.waiting.push(w);
        else if (spot && w.make && (spot.way < 0 || ds.fresh.has(keyOf('way', spot.way)))) {
          id = makePosition(tx, r, p, spot);
          this.made.set(keyOf(w.platform.type, w.platform.ref), id);
        }
      }
      if (id !== undefined && w.add) joinPosition(tx, w.route, w.platform, id);
    }
  }
  /** After a change of the path: platforms that it passes now get their stop positions. With `join` it is part of the last step. */
  async settle(join = false) {
    const id = this.app.selected,
      { ds } = this.app,
      mine = this.waiting.filter(w => w.route === id),
      step = ds.past.at(-1);
    if (id === null || this.running || !mine.length || this.app.replacing.now) return;
    const r = ds.relation(id),
      near = mine.flatMap(w => {
        const p = r && platformOf(ds, w.platform);
        return p && spotFor(ds, r, p) !== 'far' ? [{ w, p }] : [];
      });
    if (!near.length) return;
    this.running = true;
    try {
      const make = near.filter(x => x.w.make).map(x => x.p);
      if (make.length) await this.read(id, make);
      if (ds !== this.app.ds || this.app.selected !== id) return;
      const now = near.map(x => x.w);
      this.waiting = this.waiting.filter(w => !now.includes(w));
      await this.app.edit([id], 'Add stop positions', tx => this.apply(tx, now), join && ds.past.at(-1) === step);
    } finally {
      this.running = false;
    }
  }
  /** Something has been changed. While a path is being drawn it is not known yet where it goes. */
  later() {
    if (!this.waiting.length || this.running) return;
    setTimeout(() => {
      if (this.app.tool !== 'drive' && this.app.tool !== 'loop' && !this.app.rerouting.rest) this.settle();
    });
  }
  /** The stop position that was made for a platform and still has the same name. */
  madeFor(key: string, name?: string): number | undefined {
    const id = this.made.get(key),
      n = id === undefined ? undefined : this.app.ds.node(id);
    return n && n.tags?.public_transport === 'stop_position' && n.tags.name === name ? n.id : undefined;
  }
}
