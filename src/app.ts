import { DemoBackend } from './demo/backend';
import { applyTagOp, type TagOp } from './model/bulk';
import {
  applyDirections,
  applyV2,
  autoName,
  createMaster,
  createOpposite,
  createVariant,
  duplicateRoute,
  isEmptyLine,
  isLine,
  isOneDirection,
  type Match,
  masterOf,
  matchOpposite,
  normaliseV2,
  planV2,
  removeRelation,
  type V2Plan,
} from './model/create';
import { cutsOfBoth, type Directions, planDirections } from './model/directions';
import { buildFlow, type Choice, Driver } from './model/drive';
import { boxCentre, boxContains, boxOf, growBox, inBox, lineLength, project } from './model/geo';
import { applyStep, planStep, type Stand, type Step, seatOf, stepCuts } from './model/lay';
import { covers, ESRI_LAYER, INDEX_URL, within as inOutline, type Layer, readIndex, sampleTile } from './model/layers';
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
} from './model/loops';
import {
  classify,
  isPlatformTags,
  isStopTags,
  memberName,
  memberPoint,
  pathIndexes,
  servedStops,
  stopEntries,
} from './model/members';
import { colorOf, isRoute, MODES, modeOf, roadMode } from './model/modes';
import { learnRules, type NameRule, nameParts, PLAIN, setNameRules } from './model/names';
import {
  applyGap,
  applySegment,
  countGaps,
  cutsFor,
  moveMember,
  planGap,
  planSegment,
  planTurn,
  realisePath,
  removeMembers,
  ringCuts,
  type SegmentPlan,
  setPath,
  stopInsertIndex,
  wayInsertIndex,
} from './model/paths';
import {
  cancelReroute,
  endReroute,
  findJoin,
  isRest,
  type Join,
  joinCuts,
  joinOld,
  keptStand,
  oldLegs,
  rerouted,
  restOf,
  standOf,
  startReroute,
  stepOnto,
} from './model/reroute';
import { type Edge, type Path, Router } from './model/router';
import { loopCuts, piecesOf, repairLate, splitWay, undoSplits, unsureTurns } from './model/split';
import { deleteStop, shapeNodes } from './model/stops';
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
} from './model/suggest';
import { syncTags, variantsOf } from './model/sync';
import { isClosed, isRing, type Leg, traceRoute } from './model/trace';
import { apiBlockers, fixSafe, type Issue, validateRoute } from './model/validate';
import { counted } from './model/words';
import { finishSignIn, inOwnTab, leaveToSignIn, signedFetch, signIn, signOut, type User, whoAmI } from './osm/auth';
import {
  type Area,
  type Backend,
  canSave,
  DEFAULT_OVERPASS,
  HttpError,
  LiveBackend,
  LostAnswer,
  loadNeighbours,
  loadParents,
  OLD_OVERPASS,
  prepareSplit,
  SandboxBackend,
  SERVERS,
  type Settings,
  SMALL,
  type Target,
  type Wanted,
} from './osm/backend';
import { Dataset, type Edits, type Incoming, sameMembers, type Tx } from './osm/dataset';
import { type Link, linkTo } from './osm/link';
import { type Conflict, rebase, resolve } from './osm/merge';
import { commitUpload, toOsc } from './osm/osc';
import {
  type BBox,
  type Key,
  keyOf,
  type LonLat,
  type Member,
  type OsmElement,
  type OsmNode,
  type OsmRelation,
  type OsmWay,
  type Tags,
} from './osm/types';
import { label, languages, searchText, setLang } from './ui/lang';

export type Tool = 'none' | 'newstop' | 'pick' | 'drive' | 'split' | 'loop';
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
/** A stop or road chosen on the map, with the routes that use it. */
/** `failed`: OSM could not be asked, so there may be more routes. */
export interface Picked {
  type: OsmElement['type'];
  id: number;
  at: LonLat;
  routes: number[];
  checking: boolean;
  failed?: boolean;
}
/** Zoom up to which routes cannot be fetched for the view, and zoom from which they are fetched without asking. */
const FAR = { live: 10, demo: 10, sandbox: 12 };
export const BY_ITSELF = { live: 13, demo: 13, sandbox: 15 }; // the practice server returns everything in the view, not only routes
/** A route being laid from the keyboard. Nothing is written to the route until it is finished. */
/** One key press: where it led, and the change it made to the data. Going on along the same road makes none. */
interface Laid {
  stand: Stand;
  len: number;
  step: unknown;
}
export interface Drive {
  route: number;
  start: { at: LonLat; way?: number; node?: number } | null;
  laid: Laid[];
  undone: Laid[];
  choices: Choice[];
  busy: boolean;
  reroute?: boolean;
}
export type Dialog =
  | { kind: 'save' }
  | { kind: 'settings' }
  | { kind: 'about' }
  | { kind: 'help'; keys?: boolean }
  | { kind: 'bulk' }
  | { kind: 'opposite'; route: number; matches: Match[] }
  | { kind: 'directions'; route: number; plan: Directions; members: Member[] }
  | { kind: 'segment'; route: number }
  | { kind: 'sync'; master: number }
  | {
      kind: 'split';
      roads: {
        way: number;
        loop: boolean;
        name: string;
        uses: string;
        unsure: { id: number; rule: string }[];
        cuts: { at: LonLat; cross: string }[];
      }[];
      turns: boolean;
      answer: (ok: boolean) => void;
    }
  | { kind: 'conflicts'; list: Conflict[] };
/** An administrative unit whose routes are listed. `ids` are those found in it, once it is `done`. Switched off it keeps them, but they are not listed. */
export interface Chosen {
  area: Area;
  on: boolean;
  state: 'waiting' | 'reading' | 'done' | 'failed';
  ids: number[];
}
export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'error';
  about?: string;
}

/** Begins what a message is about when the routes of a unit could not be loaded. Each unit has its own. */
const OF_AREA = 'area ';
const ANY = '*'; // roads of every kind are loaded
const env = (import.meta as any).env ?? {};
const defaults = (): Settings => ({
  server: env.VITE_OSM_SERVER === 'sandbox' ? 'sandbox' : 'live',
  overpass: DEFAULT_OVERPASS,
  names: null,
  clientId: { live: env.VITE_OSM_CLIENT_ID ?? '', sandbox: env.VITE_OSM_SANDBOX_CLIENT_ID ?? '' },
});
const store = {
  // The prefix is from the first name of the editor. Changing it would lose what people have saved in their browsers.
  get<T>(k: string): T | null {
    try {
      return JSON.parse(localStorage.getItem('tre:' + k) ?? 'null');
    } catch {
      return null;
    }
  },
  set(k: string, v: unknown) {
    try {
      v === null ? localStorage.removeItem('tre:' + k) : localStorage.setItem('tre:' + k, JSON.stringify(v));
    } catch {
      /* storage is a convenience */
    }
  },
};

/** What to do once roads are split, and where: positions in the nodes of each road. */
type SplitPlan<P> = { plan: P; cuts: Map<number, number[]> } | { error: string } | null;
const cutsIn = (p: SplitPlan<unknown>) => JSON.stringify(p && 'cuts' in p ? [...p.cuts] : []);

/** The step that makes a new, empty route. */
const BLANK = 'New route',
  REROUTE = 'Reroute';
/** The names in a value with several, such as “City Bus;Blue Line”. */
const parts = (v?: string) =>
  (v ?? '')
    .split(';')
    .map(x => x.trim())
    .filter(Boolean);
const BY_NUMBER = new Intl.Collator(undefined, { numeric: true });
/** Stands for roads laid before, which Backspace does not take back. */
const LEFT = {};

export class App {
  ds = new Dataset();
  backend!: Backend;
  settings: Settings;
  user: User | null = null;
  listed: number[] = [];
  modes = new Set(MODES.map(m => m.id));
  query = '';
  onlyIssues = false;
  /** Things that may be wrong are shown too, not only what certainly is. The panel of the open route can differ from the rest. */
  get showMaybe() {
    return this.settings.maybe !== false;
  }
  get panelMaybe() {
    return this.inPanel ?? this.showMaybe;
  }
  private inPanel: boolean | null = null;
  /** The stop whose name is being edited, and whether it was just made. */
  stopEdit: { type: OsmElement['type']; id: number; at: LonLat; made?: boolean } | null = null;
  /** Units chosen in the search. While there are any, only their routes are listed, and those added by hand with the button on the map. */
  areas: Chosen[] = [];
  /** Units put into the search field, whose routes are not asked for yet. */
  wanted: Area[] = [];
  /** Operators whose routes are hidden, or with `only` those whose routes are shown. The empty one stands for routes without an operator. */
  opFilter: { only: boolean; ids: Set<string> } = { only: false, ids: new Set() };
  operatorOn(id: string) {
    return this.opFilter.ids.has(id) === this.opFilter.only;
  }
  get fewOperators() {
    return this.opFilter.only || this.opFilter.ids.size > 0;
  }
  /** The list shows only the numbers of the routes. */
  compact = store.get<boolean>('compact') ?? false;
  setCompact(on: boolean) {
    this.compact = on;
    store.set('compact', on || null);
    this.emit();
  }
  leftHand = false;
  /** What lies under the routes, null for the OSM map. */
  layer: Layer | null = store.get<Layer>('layer') ?? (store.get<boolean>('imagery') ? ESRI_LAYER : null);
  /** The last background that covers the whole world, and the last one that was not the OSM map. */
  private world: Layer | null = this.layer?.area ? store.get<Layer>('world') : this.layer;
  private lastLayer = this.layer ?? ESRI_LAYER;
  /** The menu of backgrounds, and the index it is made from: read when the menu is first opened. */
  layersOpen = false;
  layers: Layer[] | 'reading' | 'failed' | null = null;
  /** The layer whose server is being tried. */
  trying: string | null = null;
  get centre(): LonLat {
    return boxCentre(this.view().bbox);
  }
  async readLayers() {
    if (this.layers && this.layers !== 'failed') return;
    this.layers = 'reading';
    this.emit();
    try {
      const r = await fetch(INDEX_URL);
      if (!r.ok) throw new Error();
      this.layers = readIndex(await r.json());
    } catch {
      this.layers = 'failed';
    }
    this.emit();
  }
  private putLayer(l: Layer | null) {
    this.layer = l;
    this.trying = null;
    if (l) this.lastLayer = l;
    if (!l?.area) {
      this.world = l;
      store.set('world', l);
    }
    store.set('layer', l);
    store.set('imagery', null);
    this.emit();
  }
  /** Some servers do not let other websites show their pictures, so one picture is asked for first. */
  async setLayer(l: Layer | null) {
    this.retry('layer');
    if (!l || l.id === ESRI_LAYER.id) return this.putLayer(l);
    this.trying = l.id;
    this.emit();
    let why = '';
    try {
      const r = await fetch(sampleTile(l, this.centre, this.view().zoom + 1), {
        signal: AbortSignal.timeout(15000),
        referrerPolicy: 'strict-origin-when-cross-origin',
      });
      if (!r.ok || !/^image\//.test(r.headers.get('content-type') ?? ''))
        why = 'Its server sent no picture for this place';
    } catch (e) {
      why =
        (e as Error).name === 'TimeoutError'
          ? 'Its server did not answer in time'
          : 'Its server cannot be reached, or does not let other websites show its pictures';
    }
    if (this.trying !== l.id) return; // another one was chosen meanwhile
    if (why) {
      this.trying = null;
      return this.say(`${l.name} cannot be shown. ${why}`, 'error', 'layer');
    }
    this.putLayer(l);
  }
  /** The background to switch to with the key: the OSM map, or from there the last other one. */
  get otherLayer(): Layer | null {
    return this.layer ? null : covers(this.lastLayer, this.centre) ? this.lastLayer : ESRI_LAYER;
  }
  /** A local layer has nothing to show outside its area. */
  leaveLayer() {
    if (!this.layer || covers(this.layer, this.centre)) return;
    const was = this.layer.name;
    this.putLayer(this.world);
    this.say(`${was} does not cover this place. Back to ${this.layer?.name ?? 'the OSM map'}`);
  }
  /** Language of the names shown, '' for the local one. */
  lang = '';
  selected: number | null = null;
  /** The route that is open for changes. Any other one is only looked at. */
  private editId: number | null = null;
  member: number | null = null; // highlighted position in the selected route
  chosen = new Set<number>(); // ticked ways, as positions in relation.members
  checked = new Set<number>();
  /** Route or routes highlighted on the map while pointed at in a list. */
  hover: number | number[] | null = null;
  /** Variants of the open line are being read in the background, or could not be. */
  variants: 'reading' | 'failed' | null = null;
  tool: Tool = 'none';
  /** Route type for picking a start on the map. */
  startMode = 'bus';
  picked: Picked | null = null;
  drive: Drive | null = null;
  /** The road being split by hand. */
  splitting: number | null = null;
  /** A closed way is split at two points. This is the one chosen first. */
  firstCut: number | null = null;
  loop: Loop | null = null;
  /** Streets are being read in the background, without holding anything up. */
  reading = false;
  busy: string | null = null;
  toasts: Toast[] = [];
  dialog: Dialog | null = null;
  /** Whether to split roads is being asked. The map can be moved meanwhile, and nothing else is changed or fetched. */
  get asking() {
    return this.dialog?.kind === 'split' ? this.dialog : null;
  }
  loadedView: BBox | null = null;
  /** Listed routes are being drawn. */
  drawing = false;
  /** Routes for the view are about to be fetched, once the map has been still for a moment. */
  waiting = false;
  /** The map is being moved, so work that can wait does. */
  moving = false;
  /** Grows when problems of routes have been worked out in the background. */
  judged = 0;
  /** Set by the map: current bounds, and a way to move the view. */
  view: () => { bbox: BBox; zoom: number } = () => ({ bbox: [0, 0, 0, 0], zoom: 0 });
  flyTo: (to: BBox | LonLat, near?: number) => void = () => {};
  version = 0;

  private subs = new Set<() => void>();
  private abort: AbortController | null = null;
  private roadsHave: { bbox: BBox; mode: string }[] = [];
  private stopsHave: BBox[] = [];
  private routesHave: BBox[] = [];
  /** Views read before with their routes, to come back to without reading them again. */
  private views: { bbox: BBox; ids: number[] }[] = [];
  private finding: BBox | null = null;
  private errors = 0;
  /** The routes being fetched were not asked for; and that turned out to be too much at once. */
  private auto = false;
  private tooMuch = false;
  /** Other work came in between, so drawing the listed routes has to go on later. */
  private halfDrawn = false;
  /** The view for which fetching failed or was cancelled. It is not tried again by itself. */
  private declined = '';
  private still = 0;
  private quiet: AbortController | null = null;
  private quietFail = 0;
  private driver: { key: string; router: Router; d: Driver } | null = null;
  private issues = new Map<number, { rev: string; geo: number; r: OsmRelation; els: unknown[]; list: Issue[] }>();
  private unjudged = new Set<number>();
  private judging = 0;
  /** The site has an ID of its own for this server, so nobody has to enter one. */
  hasOwnId(server: Settings['server']) {
    return !!defaults().clientId[server];
  }
  private toastId = 0;
  private lastChangeset: string | null = null;

  constructor(
    demo?: Backend,
    private link: Link = {},
  ) {
    const saved = store.get<Partial<Settings>>('settings');
    const d = defaults().clientId,
      own = saved?.clientId;
    // The ID built into the site wins over one entered before: where there is one, Settings does not show the field.
    this.settings = {
      ...defaults(),
      ...saved,
      clientId: { live: d.live || own?.live || '', sandbox: d.sandbox || own?.sandbox || '' },
    };
    if (!demo && link.server && link.server !== this.settings.server) {
      this.settings.server = link.server;
      store.set('settings', this.settings);
      setTimeout(() =>
        this.say(
          `This link is for ${link.server === 'sandbox' ? 'the practice server' : 'OpenStreetMap'}, so the editor was switched to it. The server can be changed in Settings`,
        ),
      );
    }
    if (OLD_OVERPASS.some(o => o.join() === this.settings.overpass.join())) this.settings.overpass = DEFAULT_OVERPASS;
    setNameRules(() => this.settings.names ?? this.areaRules());
    this.setLanguage(store.get<string>('lang') ?? '');
    this.connect(demo);
  }
  private connect(b?: Backend) {
    this.backend =
      b ?? (this.settings.server === 'sandbox' ? new SandboxBackend(this.settings) : new LiveBackend(this.settings));
    this.ds = new Dataset();
    this.listed = [];
    this.selected = null;
    this.onLine = false;
    this.member = null;
    this.chosen = new Set();
    this.checked.clear();
    this.areas = [];
    this.wanted = [];
    this.opFilter = { only: false, ids: new Set() };
    this.viewIds = [];
    this.emptied = [];
    this.roadsHave = [];
    this.stopsHave = [];
    this.routesHave = [];
    this.full = null;
    this.driver = null;
    this.picked = null;
    this.drive = null;
    this.splitting = null;
    this.quiet?.abort();
    this.issues.clear();
    this.unjudged.clear();
    this.loadedView = null;
    this.views = [];
    this.askedUses.clear();
    this.finding = null;
    this.declined = '';
    this.tool = 'none';
    this.settling = this.filling = this.filled = null;
    if (this.backend.name !== 'demo') {
      this.restoreDraft();
      this.readEmptied();
      const back = finishSignIn(this.settings),
        then = store.get<{ save: boolean }>('back');
      store.set('back', null);
      if (back) {
        if (then?.save && this.ds.edits.size && !rerouted(this.ds).length) this.dialog = { kind: 'save' };
        back
          .then(u => {
            this.user = u;
            this.emit();
          })
          .catch(e => this.say((e as Error).message, 'error', 'login'));
      } else
        whoAmI(this.settings)
          .then(u => {
            this.user = u;
            this.emit();
          })
          .catch(() => {});
    }
  }
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  };
  snapshot = () => this.version;
  emit() {
    this.follow();
    this.version++;
    this.subs.forEach(f => f());
  }
  set(
    p: Partial<
      Pick<
        App,
        | 'query'
        | 'onlyIssues'
        | 'leftHand'
        | 'member'
        | 'chosen'
        | 'hover'
        | 'dialog'
        | 'stopEdit'
        | 'picked'
        | 'layersOpen'
      >
    >,
  ) {
    Object.assign(this, p);
    if (p.member != null) this.onLine = false;
    this.emit();
  }

  /** `about` names the action that failed, so that the note goes away once that is tried again. */
  say(text: string, tone: Toast['tone'] = 'info', about?: string) {
    const id = ++this.toastId;
    // A new note replaces the last one; errors stay until read.
    this.toasts = [
      ...this.toasts.filter(t => t.tone === 'error' && t.text !== text).slice(-2),
      { id, text, tone, about },
    ];
    this.emit();
    setTimeout(() => this.dismiss(id), tone === 'error' ? 12000 : Math.max(5000, text.length * 80));
  }
  /** An action starts: what it said when it failed before no longer holds. */
  retry(about: string) {
    if (this.toasts.some(t => t.about === about)) {
      this.toasts = this.toasts.filter(t => t.about !== about);
      this.emit();
    }
  }
  dismiss(id: number) {
    this.toasts = this.toasts.filter(t => t.id !== id);
    this.emit();
  }

  /** Run one background job at a time, with a label the user sees and can cancel. */
  private async job<T>(
    label: string,
    fn: (s: AbortSignal) => Promise<T>,
    about = label.replace(/\d+ /, ''),
  ): Promise<T | undefined> {
    this.retry(about);
    this.abort?.abort();
    const a = (this.abort = new AbortController());
    this.busy = label;
    this.drawing = false;
    this.emit();
    try {
      return await fn(a.signal);
    } catch (e) {
      if (!a.signal.aborted) {
        this.errors++;
        const full = e instanceof HttpError && e.status === 400;
        if (full && this.finding) this.tooMuch = true;
        // Nobody asked for what was fetched by itself, so when that is too much, the button to fetch it says enough.
        if (!full || !this.auto) this.say((e as Error).message, 'error', about);
      }
      return undefined;
    } finally {
      if (this.abort === a) {
        this.busy = null;
        this.drawing = false;
        this.abort = null;
        if (this.areas.some(x => x.state === 'waiting'))
          setTimeout(() => {
            if (!this.busy) this.readAreas();
          });
        if (this.tool === 'none')
          setTimeout(() => {
            if (this.tool === 'none') {
              this.readStreets();
              this.fetchHere();
            }
          });
      }
      this.emit();
    }
  }
  /** Stops what the badge on the map is about: work under way, routes about to be fetched, or streets being read. */
  cancel() {
    if (!this.busy && !this.waiting) {
      this.quiet?.abort();
      this.quiet = null;
      this.reading = false;
      return this.emit();
    }
    clearTimeout(this.still);
    if (this.areas.some(a => a.state === 'reading'))
      this.areas = this.areas.map(a => (a.state === 'done' ? a : { ...a, state: 'failed' }));
    this.halfDrawn = false;
    if (this.finding || this.waiting) this.declined = this.view().bbox.join();
    this.waiting = false;
    this.abort?.abort();
    this.busy = null;
    this.emit();
  }

  // ---- Browsing ----------------------------------------------------------
  setLanguage(l: string) {
    this.lang = l;
    setLang(l);
    store.set('lang', l || null);
    this.emit();
  }
  private langs = { rev: -1, list: [] as string[] };
  /** Languages in which the routes read so far have names, listed on the left or only met on the map. */
  languages(): string[] {
    if (this.langs.rev !== this.ds.rev)
      this.langs = {
        rev: this.ds.rev,
        list: languages(
          ([...this.ds.all('relation')] as OsmRelation[]).map(r =>
            /^route(_master)?$/.test(r.tags?.type ?? '') ? r.tags : undefined,
          ),
        ),
      };
    return this.langs.list;
  }
  /** Route types among the listed routes, with the number of routes of each. */
  foundModes() {
    const n = new Map<string, number>();
    for (const i of this.listed) {
      const r = this.ds.relation(i);
      if (r) {
        const m = modeOf(r.tags).id;
        n.set(m, (n.get(m) ?? 0) + 1);
      }
    }
    return MODES.flatMap(m => (n.has(m.id) ? [{ ...m, routes: n.get(m.id)! }] : []));
  }
  private shows(r: OsmRelation) {
    const m = modeOf(r.tags).id;
    return (
      (m === 'other' || this.modes.has(m)) && (!this.fewOperators || this.operatorsOf(r).some(o => this.operatorOn(o)))
    );
  }
  /** Who runs a route, as its tag says or that of its line. One empty name when neither does. */
  private operatorsOf(r: OsmRelation): string[] {
    const l = parts(r.tags?.operator).length ? parts(r.tags?.operator) : parts(masterOf(this.ds, r.id)?.tags?.operator);
    return l.length ? l : [''];
  }
  private operators: { of: unknown[]; list: { id: string; name: string; lines: number }[] } | null = null;
  /** Operators among the listed routes, with the number of lines of each. Those without one come last. */
  foundOperators() {
    const of = [this.ds, this.ds.rev, this.listed, this.lang];
    if (!this.operators || this.operators.of.some((x, i) => x !== of[i])) {
      const found = new Map<string, { name: string; lines: Set<number> }>();
      for (const i of this.listed) {
        const r = this.ds.relation(i);
        if (!r) continue;
        const m = masterOf(this.ds, i),
          t = [r.tags, m?.tags].find(t => parts(t?.operator).length),
          here = parts(t?.[`operator:${this.lang}`]),
          ids = this.operatorsOf(r);
        ids.forEach((id, k) => {
          const o = found.get(id) ?? { name: '', lines: new Set<number>() };
          if (here.length === ids.length) o.name ||= here[k];
          o.lines.add(m?.id ?? i);
          found.set(id, o);
        });
      }
      this.operators = {
        of,
        list: [...found]
          .map(([id, o]) => ({ id, name: o.name || id, lines: o.lines.size }))
          .sort((a, b) => Number(!a.id) - Number(!b.id) || BY_NUMBER.compare(a.name, b.name)),
      };
    }
    return this.operators.list;
  }
  toggleOperator(id: string) {
    const ids = new Set(this.opFilter.ids);
    ids.has(id) ? ids.delete(id) : ids.add(id);
    this.opFilter = { ...this.opFilter, ids };
    this.emit();
    this.drawShown();
  }
  /** Without all of them, operators met later stay hidden as well, until they are chosen. */
  allOperators(on: boolean) {
    this.opFilter = { only: !on, ids: new Set() };
    this.emit();
    this.drawShown();
  }
  /** Routes that were hidden by the filter were listed but not drawn. A drawing under way takes them in by itself. */
  private drawShown() {
    if (!this.busy && this.undrawn().length) this.job('Drawing routes', s => this.draw(s), 'routes');
  }
  toggleMode(id: string) {
    this.modes = new Set(this.modes);
    this.modes.has(id) ? this.modes.delete(id) : this.modes.add(id);
    this.emit();
    if (this.modes.has(id)) this.drawShown();
  }
  async loadView() {
    await this.readView(this.view().bbox);
  }
  /** The last view that held too much to be read at once. */
  private full: { bbox: BBox; zoom: number } | null = null;
  private async readView(bbox: BBox, quiet = false) {
    this.finding = bbox;
    this.auto = quiet;
    const errors = this.errors,
      { zoom } = this.view();
    const ok = await this.loadRoutes({ bbox }, 'Fetching routes', quiet);
    if (this.finding === bbox) this.auto = false; // what is started by hand next has to say why it failed
    if (this.finding === bbox) {
      this.finding = null;
      if (!ok && this.errors > errors) this.declined = this.view().bbox.join();
    }
    if (this.tooMuch) {
      this.tooMuch = false;
      this.full = { bbox, zoom };
    }
    this.emit();
  }
  /**
   * What can be done about routes for the view: `far`, too far out; `ask`, on request; `soon`, it starts by itself;
   * `have`, they are all here already.
   */
  get fetching(): 'far' | 'ask' | 'soon' | 'have' {
    const { bbox: v, zoom } = this.view();
    if ((this.loadedView && boxContains(this.loadedView, v)) || this.inAreas(v)) return 'have';
    if (zoom <= FAR[this.backend.name]) return 'far';
    // That much data is no better from the same height or higher. Closer up, or somewhere else, it may be.
    const f = this.full?.bbox,
      mid = (b: BBox) => boxOf([boxCentre(b)]);
    if (f && zoom < this.full!.zoom + 0.3 && (boxContains(f, mid(v)) || boxContains(v, mid(f)))) return 'far';
    // With administrative units chosen the list stays that of the units until asked otherwise.
    return zoom < BY_ITSELF[this.backend.name] || this.areas.length || this.declined === v.join() ? 'ask' : 'soon';
  }
  /** After each move of the map: fetch the routes here if that goes by itself, a moment after the map has stopped. */
  fetchHere() {
    clearTimeout(this.still);
    if (this.asking) return;
    const was = this.waiting,
      { bbox: v } = this.view(),
      known =
        this.fetching === 'soon' || this.fetching === 'ask'
          ? !this.areas.length && this.views.find(x => boxContains(x.bbox, v))
          : undefined;
    this.waiting = false;
    if (known) {
      this.loadedView = known.bbox;
      this.show(known.ids);
      this.halfDrawn = this.undrawn().length > 0;
      this.emit();
    }
    if (this.halfDrawn && !this.busy && this.tool === 'none')
      return void this.job('Drawing routes', s => this.draw(s), 'routes');
    if (known) return;
    if (
      this.fetching === 'soon' &&
      this.tool === 'none' &&
      !(this.finding && boxContains(this.finding, v)) &&
      (!this.busy || this.finding)
    ) {
      this.waiting = true;
      this.still = window.setTimeout(() => {
        this.waiting = false;
        if (this.fetching !== 'soon' || this.tool !== 'none' || this.moving || (this.busy && !this.finding))
          return this.emit();
        this.readView(growBox(this.view().bbox, 0.3), true);
      }, 700);
    }
    if (was !== this.waiting) this.emit();
  }
  /** Routes of the view, or those added to the chosen units with the button on the map. */
  private viewIds: number[] = [];
  private show(ids: number[]) {
    this.viewIds = this.areas.length ? [...new Set([...this.viewIds, ...ids])] : ids;
    this.compose();
  }
  /** List the routes of the units and of the view, and keep those that are edited, ticked or open. */
  private compose() {
    const edited = [...this.ds.edits].flatMap(([, e]) => (e?.type === 'relation' && isRoute(e.tags) ? [e.id] : [])),
      open = this.selected !== null && !isLine(this.route) ? [this.selected] : [];
    this.listed = [
      ...new Set([
        ...this.areas.flatMap(a => (a.on ? a.ids : [])),
        ...this.viewIds,
        ...edited,
        ...this.checked,
        ...open,
      ]),
    ];
  }
  private changeArea(id: number, by: Partial<Chosen>) {
    this.areas = this.areas.map(a => (a.area.id === id ? { ...a, ...by } : a));
  }
  /** Puts a unit into the search field, and shows the borders of all that are there. */
  want(a: Area) {
    if (this.wanted.some(x => x.id === a.id)) return;
    this.wanted = [...this.wanted, a];
    this.emit();
    this.seeWanted();
    if (!a.outline)
      this.backend
        .outline(a.id, new AbortController().signal)
        .then(o => {
          if (!o || !this.wanted.some(x => x.id === a.id)) return;
          this.wanted = this.wanted.map(x => (x.id === a.id ? { ...x, bbox: o.bbox, outline: o.outline } : x));
          this.emit();
          if (!a.bbox) this.seeWanted();
        })
        .catch(() => {});
  }
  unwant(id: number) {
    this.wanted = this.wanted.filter(a => a.id !== id);
    this.emit();
  }
  private seeWanted() {
    const b = this.wanted.flatMap(a => (a.bbox ? [a.bbox] : []));
    if (b.length)
      this.flyTo(
        boxOf(
          b.flatMap(([w, s, e, n]): LonLat[] => [
            [w, s],
            [e, n],
          ]),
        ),
      );
  }
  /** Lists the routes of the units in the search field. */
  loadWanted() {
    const all = this.wanted;
    this.seeWanted();
    this.wanted = [];
    for (const a of all) this.addArea(a, false);
  }
  /** Lists all routes of a unit, until it is switched off or removed. */
  addArea(a: Area, go = true) {
    const old = this.areas.find(x => x.area.id === a.id);
    if (go && a.bbox) this.flyTo(a.bbox);
    if (old) {
      if (!old.on) this.toggleArea(a.id);
      if (old.state === 'failed') this.changeArea(a.id, { state: 'waiting' });
    } else {
      // The list becomes that of the unit, once its routes are here.
      if (!this.areas.length) this.viewIds = [];
      this.loadedView = null;
      this.areas = [...this.areas, { area: a, on: true, state: 'waiting', ids: [] }];
      if (!a.outline)
        this.backend
          .outline(a.id, new AbortController().signal)
          .then(o => {
            if (o && this.areas.some(x => x.area.id === a.id)) {
              this.changeArea(a.id, { area: { ...a, bbox: o.bbox, outline: o.outline } });
              this.emit();
            }
          })
          .catch(() => {});
      if (a.bbox)
        this.backend
          .leftHandAt(boxCentre(a.bbox), new AbortController().signal)
          .then(l => {
            if (l !== null && l !== this.leftHand) {
              this.leftHand = l;
              this.emit();
            }
          })
          .catch(() => {});
    }
    // Drawing can wait until all units are listed.
    if (this.drawing) this.abort?.abort();
    this.emit();
    return this.readAreas();
  }
  /** Tries again what could not be loaded: one unit, or all of them. */
  reloadAreas(id?: number) {
    this.toasts = this.toasts.filter(t => !t.about?.startsWith(OF_AREA));
    this.areas = this.areas.map(a =>
      a.state === 'failed' && (id === undefined || a.area.id === id) ? { ...a, state: 'waiting' } : a,
    );
    if (this.drawing) this.abort?.abort();
    this.emit();
    return this.readAreas();
  }
  /** Whether a message is about units that can be tried again. */
  canReload(t: Toast) {
    return !!t.about?.startsWith(OF_AREA) && this.areas.some(a => a.state === 'failed');
  }
  private readingAreas = false;
  /** One unit after the other. What was interrupted by something else goes on after that. */
  private async readAreas() {
    if (this.readingAreas) return;
    this.readingAreas = true;
    for (let a: Chosen | undefined; (a = this.areas.find(x => x.state === 'waiting')); ) {
      const { id, name } = a.area,
        errors = this.errors;
      this.changeArea(id, { state: 'reading' });
      await this.loadRoutes({ area: id }, `Finding routes in ${name}`);
      if (this.areas.find(x => x.area.id === id)?.state !== 'reading') continue;
      this.changeArea(id, { state: this.errors > errors ? 'failed' : 'waiting' });
      if (this.errors === errors) break;
    }
    this.readingAreas = false;
    this.emit();
  }
  /** Ticks go with the routes that leave the list, so that nothing out of sight is edited. */
  private relist(was: Chosen) {
    const stay = new Set([...this.areas.flatMap(a => (a.on ? a.ids : [])), ...this.viewIds]),
      gone = was.ids.filter(i => !stay.has(i) && !this.ds.edits.has('r' + i));
    if (gone.some(i => this.checked.has(i))) {
      const c = new Set(this.checked);
      gone.forEach(i => c.delete(i));
      this.checked = c;
    }
    this.compose();
    this.halfDrawn ||= this.undrawn().length > 0;
    this.emit();
    this.fetchHere();
  }
  toggleArea(id: number) {
    const a = this.areas.find(x => x.area.id === id);
    if (a) {
      this.changeArea(id, { on: !a.on });
      this.relist(a);
    }
  }
  removeArea(id: number) {
    const a = this.areas.find(x => x.area.id === id);
    if (!a) return;
    this.areas = this.areas.filter(x => x !== a);
    if (a.state === 'reading') this.abort?.abort();
    this.relist(a);
  }
  /** Whether the whole view lies in units whose routes are listed. Looked at point by point, which is close enough. */
  private inAreas(v: BBox): boolean {
    const rings = this.areas
      .filter(a => a.on && a.state === 'done' && a.area.outline)
      .map(a => {
        const g = a.area.outline as { type: string; coordinates: any };
        return (g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((c: any) => c[0])) as LonLat[][];
      });
    return (
      rings.length > 0 &&
      [0, 1, 2, 3, 4].every(i =>
        [0, 1, 2, 3, 4].every(k =>
          rings.some(r => inOutline([v[0] + ((v[2] - v[0]) * i) / 4, v[1] + ((v[3] - v[1]) * k) / 4], r)),
        ),
      )
    );
  }
  /** Something in the filter menu hides routes. */
  get filtered() {
    return this.onlyIssues || this.modes.size < MODES.length || this.fewOperators || this.areas.some(a => !a.on);
  }
  clearFilters() {
    this.onlyIssues = false;
    this.modes = new Set(MODES.map(m => m.id));
    this.opFilter = { only: false, ids: new Set() };
    this.areas = this.areas.map(a => ({ ...a, on: true }));
    this.compose();
    this.halfDrawn ||= this.undrawn().length > 0;
    this.emit();
    this.fetchHere();
  }
  private async loadRoutes(t: Target, label: string, quiet = false): Promise<boolean> {
    return !!(await this.job(
      label,
      async signal => {
        // Every type is asked for, so that the filter can offer those that exist here.
        const els = await this.backend.routes(
          t,
          MODES.map(m => m.id),
          signal,
        );
        this.ds.load(els, 'overpass');
        const ids = els.filter(e => e.type === 'relation' && e.tags?.type === 'route').map(e => e.id);
        if ('area' in t) {
          this.changeArea(t.area, { state: 'done', ids });
          this.compose();
        } else this.show(ids);
        if ('bbox' in t) {
          this.loadedView = t.bbox;
          this.views = [{ bbox: t.bbox, ids }, ...this.views].slice(0, 20);
        }
        this.emit();
        if (!ids.length && !quiet)
          this.say(
            'area' in t
              ? `No routes in ${this.areas.find(a => a.area.id === t.area)?.area.name ?? 'this area'}`
              : 'No routes here',
          );
        this.halfDrawn = this.undrawn().length > 0;
        if (!this.halfDrawn || this.areas.some(a => a.state === 'waiting')) return true;
        await this.draw(signal);
        return true;
      },
      'area' in t ? OF_AREA + t.area : 'routes',
    ));
  }
  /** Routes shown in the list of which some members have not been read. */
  private undrawn() {
    return this.listed.filter(i => {
      const r = this.ds.relation(i);
      return i > 0 && r && this.shows(r) && this.lacking(i).length;
    });
  }
  private async draw(signal: AbortSignal) {
    await this.drawAll(signal);
    this.halfDrawn = false;
  }
  private async drawAll(signal: AbortSignal) {
    const tried = new Set<number>();
    // Again while types are switched on in the filter meanwhile.
    for (let ids: number[]; (ids = this.undrawn().filter(i => !tried.has(i))).length; ) {
      const want: Wanted = { routes: ids, node: [], way: [], relation: [] },
        asked = new Set<string>();
      for (const id of ids) {
        tried.add(id);
        for (const m of this.lacking(id)) {
          const k = keyOf(m.type, m.ref);
          if (!asked.has(k)) {
            asked.add(k);
            want[m.type].push(m.ref);
          }
        }
      }
      this.busy = `Drawing ${counted(ids.length, 'route')}`;
      this.drawing = true;
      this.emit();
      const draw = this.backend.geometry(want, signal, part => {
        this.ds.load(part, 'overpass');
        this.emit();
      });
      // Without the rest the list still works, and opening a route reads it in full from OSM.
      try {
        await draw;
      } catch (e) {
        if (signal.aborted) throw e;
        this.say(
          'The routes are listed, but not all could be drawn in full. Open a route to read it from OSM',
          'error',
          'routes',
        );
        return;
      }
    }
  }
  /** Units by that name, or undefined when they could not be looked up. Beside everything else, so that units being read go on. */
  async findAreas(q: string): Promise<Area[] | undefined> {
    this.retry('areas');
    try {
      return await this.backend.findAreas(q, AbortSignal.timeout(30000));
    } catch (e) {
      this.say(
        `The place could not be looked up. ${(e as Error).name === 'TimeoutError' ? 'The search did not answer' : (e as Error).message}`,
        'error',
        'areas',
      );
      return undefined;
    }
  }

  /** Units that fit what has been typed so far. A help only, so that it says nothing when it fails: the name can still be looked up. */
  async suggestAreas(q: string, signal: AbortSignal): Promise<Area[] | null> {
    try {
      return await this.backend.suggestAreas(q, this.view().zoom > 5 ? this.centre : null, signal);
    } catch {
      return null;
    }
  }

  // ---- Lines without routes --------------------------------------------------
  /** Lines saved without routes from this browser. They have no place on the map, so nothing else would find them again. */
  private emptied: number[] = [];
  private putEmptied(ids: number[]) {
    this.emptied = ids;
    if (this.backend.name !== 'demo') store.set('empty:' + this.backend.name, ids.length ? ids : null);
  }
  private async readEmptied() {
    const ids = store.get<number[]>('empty:' + this.backend.name) ?? [],
      ds = this.ds;
    if (!ids.length) return;
    try {
      const got = await this.backend.current({ relations: ids });
      if (ds !== this.ds) return;
      ds.load(got, 'api');
    } catch {
      return;
    }
    this.keepEmptied(ids);
    this.emit();
  }
  /** These lines are as saved in OSM now. Those without routes are remembered, the rest forgotten. */
  private keepEmptied(ids: number[]) {
    this.putEmptied(
      [...new Set([...this.emptied, ...ids])].filter(
        i =>
          isEmptyLine(this.ds.base.get('r' + i) as OsmRelation | undefined) &&
          this.ds.base.get('r' + i)!.visible !== false,
      ),
    );
  }
  private empties = { rev: -1, ds: null as Dataset | null, of: null as unknown, list: [] as OsmRelation[] };
  emptyLines(): OsmRelation[] {
    if (this.empties.rev !== this.ds.rev || this.empties.ds !== this.ds || this.empties.of !== this.emptied) {
      const ids = new Set([
        ...this.emptied,
        ...[...this.ds.edits.values()].flatMap(e => (e?.type === 'relation' ? [e.id] : [])),
      ]);
      this.empties = {
        rev: this.ds.rev,
        ds: this.ds,
        of: this.emptied,
        list: [...ids].map(i => this.ds.relation(i)).filter((r): r is OsmRelation => isEmptyLine(r)),
      };
    }
    return this.empties.list;
  }
  /** Those that pass the filter. Being without routes is a problem, so “Only with problems” keeps them. */
  emptyRows(): OsmRelation[] {
    return this.emptyLines().filter(r => this.shows(r) && this.matches(r.tags));
  }

  // ---- Links -----------------------------------------------------------------
  /** A link that opens a route or line in the editor. None for what is not in OSM yet, or where the page has no address of its own. */
  linkTo(id: number): string | null {
    return this.address({ relation: id });
  }
  /** To a road or stop: in the open route if it is there in OSM too, otherwise by itself. */
  linkToElement(type: OsmElement['type'], id: number): string | null {
    const r =
      this.selected === null || this.onLine
        ? undefined
        : (this.ds.base.get('r' + this.selected) as OsmRelation | undefined);
    return this.address({
      ...(r?.members.some(m => m.type === type && m.ref === id) && { relation: r.id }),
      element: { type, id },
    });
  }
  private address(l: Link) {
    return (l.relation ?? 1) < 0 || (l.element?.id ?? 1) < 0 || env.VITE_DEMO === '1'
      ? null
      : linkTo(location.origin + location.pathname, l, this.backend.name);
  }
  async copyLink(url: string | null) {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Without https the browser has no clipboard for pages.
      const t = document.createElement('textarea');
      t.value = url;
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.append(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) return this.say(`The link could not be copied: ${url}`, 'error');
    }
    this.say('Link copied');
  }
  /** Opens what the address of the page asked for, for viewing. Called once the map is there. */
  async openLink() {
    const { relation: id, element } = this.link,
      ds = this.ds;
    this.link = {};
    if (!id) {
      if (element) {
        await this.restoring;
        await this.showElement(element);
      }
      return;
    }
    await this.restoring;
    const found = await this.job(
      'Opening the route of the link',
      async () => {
        const where = this.backend.name === 'sandbox' ? 'on the practice server' : 'in OpenStreetMap';
        let got: Incoming[] | undefined;
        try {
          got = await this.backend.current({ relations: [id] });
        } catch (e) {
          if (!(e instanceof HttpError && e.status === 404)) throw e;
        }
        const r = got?.find(e => e.type === 'relation' && e.id === id) as OsmRelation | undefined;
        if (!r) throw new Error(`There is no relation ${id} ${where}`);
        if (r.visible === false) throw new Error(`Relation ${id} has been deleted ${where}`);
        if (r.tags?.type !== 'route' && !isLine(r)) throw new Error(`Relation ${id} is not a route`);
        ds.load(got!, 'api');
        const variants = isLine(r) ? r.members.filter(m => m.type === 'relation').map(m => m.ref) : [];
        if (variants.length) ds.load(await this.backend.current({ relations: variants }), 'api');
        const first = isLine(r) ? variants.find(i => ds.relation(i)) : id;
        if (first !== undefined) {
          ds.load(await this.backend.full(first), 'api');
          ds.load(await this.backend.parents('relation', first), 'api');
        }
        return { first, line: isLine(r) };
      },
      'link',
    );
    if (!found || ds !== this.ds) return;
    if (found.first === undefined) {
      this.keepEmptied([id]);
      return this.open(id);
    }
    this.viewIds = [...this.viewIds, found.first];
    this.compose();
    const opened = this.open(found.first, !element);
    if (found.line) this.showLine();
    if (element) await this.showElement(element);
    await opened;
  }
  /** Chosen in the open route if it is there, otherwise with the routes that use it. */
  private async showElement({ type, id }: NonNullable<Link['element']>) {
    const r = this.onLine ? undefined : this.route,
      what = type === 'way' ? 'road' : 'stop',
      mine = (x?: OsmRelation) => x?.members.findIndex(m => m.type === type && m.ref === id) ?? -1,
      ds = this.ds;
    const at = await this.job(
      `Opening the ${what} of the link`,
      async () => {
        const where = this.backend.name === 'sandbox' ? 'on the practice server' : 'in OpenStreetMap';
        if (!this.place(type, id)) {
          let got: Incoming[] | undefined;
          try {
            got =
              type === 'relation' ? await this.backend.full(id) : await this.backend.current({ [`${type}s`]: [id] });
          } catch (e) {
            if (!(e instanceof HttpError && [404, 410].includes(e.status))) throw e;
          }
          ds.load(got ?? [], 'api');
          const nodes = ds.way(type === 'way' ? id : 0)?.nodes.filter(n => !ds.node(n)) ?? [];
          if (nodes.length) ds.load(await this.backend.current({ nodes }), 'api');
        }
        const at = this.place(type, id);
        if (!at)
          throw new Error(
            ds.isDeleted(keyOf(type, id))
              ? `The ${what} of this link has been deleted ${where}`
              : `There is no ${type} ${id} ${where}`,
          );
        return at;
      },
      'link',
    );
    if (!at || ds !== this.ds) return;
    this.flyTo(at);
    if (r && this.selected !== r.id) return; // another route was opened meanwhile
    const i = mine(this.route);
    if (r && !this.onLine && i >= 0) return this.set({ member: i, chosen: new Set() });
    if (r) this.say(`The ${what} of this link is not in the route any more. It is shown on the map`);
    await this.pick(type, id, at);
  }
  private place(type: OsmElement['type'], id: number): LonLat | undefined {
    const r = type === 'relation' ? this.ds.relation(id) : undefined,
      c =
        type === 'way'
          ? this.ds
              .way(id)
              ?.nodes.map(n => this.ds.coord(n))
              .filter((p): p is LonLat => !!p)
          : undefined;
    return c
      ? c[c.length >> 1]
      : (memberPoint(this.ds, { type, ref: id, role: '' }) ??
          r?.members.map(m => memberPoint(this.ds, m)).find(Boolean));
  }

  private rows: { of: unknown[]; list: OsmRelation[] } | null = null;
  /** The routes to show, by number. Worked out again only when something they depend on has changed. */
  routes(): OsmRelation[] {
    const of = [
      this.ds,
      this.ds.rev,
      this.listed,
      this.modes,
      this.opFilter,
      this.query,
      this.lang,
      this.onlyIssues && [this.showMaybe, this.judged].join(),
    ];
    if (!this.rows || this.rows.of.some((x, i) => x !== of[i])) this.rows = { of, list: this.findRows() };
    return this.rows.list;
  }
  private matches(t?: Tags, line?: Tags) {
    const words = this.query.trim().toLowerCase().split(/\s+/).filter(Boolean),
      s = words.length ? searchText(t, line) : '';
    return words.every(w => s.includes(w));
  }
  private findRows(): OsmRelation[] {
    return this.listed
      .map(i => this.ds.relation(i))
      .filter((r): r is OsmRelation => !!r)
      .filter(r => this.shows(r))
      .filter(r => this.matches(r.tags, masterOf(this.ds, r.id)?.tags))
      .filter(r => !this.onlyIssues || this.seenIssues(r.id).length > 0)
      .sort(
        (a, b) =>
          BY_NUMBER.compare(a.tags?.ref ?? '\uffff', b.tags?.ref ?? '\uffff') ||
          BY_NUMBER.compare(a.tags?.name ?? '', b.tags?.name ?? ''),
      );
  }
  setMaybe(on: boolean) {
    this.inPanel = on;
    this.emit();
  }
  /** For lists: what is known now. Routes not looked at yet, or changed since, are worked through in the background. */
  seenIssues(id: number, inPanel = false): Issue[] {
    const c = this.issues.get(id),
      now = id === this.selected || this.valid(id);
    if (!now) {
      this.unjudged.add(id);
      this.judging ||= window.setTimeout(() => this.judge(), 50);
    }
    return (now ? this.issuesOf(id) : (c?.list ?? [])).filter(
      i => (inPanel ? this.panelMaybe : this.showMaybe) || i.severity !== 'maybe',
    );
  }
  private judge() {
    this.judging = 0;
    const end = performance.now() + 8;
    // While routes are still being drawn most of them would have to be looked at again.
    if (!this.moving && !(this.busy && this.drawing))
      for (const id of this.unjudged) {
        this.unjudged.delete(id);
        this.issuesOf(id);
        if (performance.now() > end) break;
      }
    if (this.unjudged.size) this.judging = window.setTimeout(() => this.judge(), this.moving || this.busy ? 300 : 5);
    if (!this.unjudged.size || Date.now() > this.judgedAt + 1000) {
      this.judgedAt = Date.now();
      this.judged++;
      this.emit();
    }
  }
  private judgedAt = 0;
  private revOf(id: number) {
    return `${masterOf(this.ds, id)?.id ?? ''}|${this.ds.fresh.has('r' + id)}`;
  }
  private members(r: OsmRelation) {
    return r.members.map(m => this.ds.get(keyOf(m.type, m.ref)));
  }
  /** What was found out about the route still holds: neither it nor anything in it has changed. */
  private valid(id: number): boolean {
    const c = this.issues.get(id),
      r = this.ds.relation(id);
    if (!r) return true;
    if (!c || c.r !== r || c.rev !== this.revOf(id)) return false;
    if (c.geo === this.ds.geoRev) return true;
    const els = this.members(r);
    if (id === this.selected || els.some((e, i) => e !== c.els[i])) return false;
    c.geo = this.ds.geoRev;
    return true;
  }
  issuesOf(id: number): Issue[] {
    const r = this.ds.relation(id);
    if (!r) return [];
    if (this.valid(id)) return this.issues.get(id)!.list;
    // Until its members have arrived, a route cannot be judged.
    const ready = r.members.every(
      m => m.type === 'relation' || this.ds.base.has(keyOf(m.type, m.ref)) || this.ds.edits.has(keyOf(m.type, m.ref)),
    );
    const list = ready || this.ds.fresh.has('r' + id) ? validateRoute(this.ds, r) : [];
    this.issues.set(id, { rev: this.revOf(id), geo: this.ds.geoRev, r, els: this.members(r), list });
    return list;
  }

  // ---- Selecting a route --------------------------------------------------
  get route(): OsmRelation | undefined {
    return this.selected === null ? undefined : this.ds.relation(this.selected);
  }
  isFresh(id: number) {
    return id < 0 || this.ds.fresh.has('r' + id) || this.ds.edits.has('r' + id);
  }
  /** Edit mode is on, for the route or for its line. */
  get editMode() {
    return this.selected !== null && this.editId === this.selected;
  }
  /** Stops and ways of the open route can be changed. */
  get editing() {
    return this.editMode && !this.onLine;
  }
  /** The panel shows the route_master of the open route. */
  onLine = false;
  /** A line without routes stands for itself. */
  get line(): OsmRelation | undefined {
    return this.selected === null ? undefined : isLine(this.route) ? this.route : masterOf(this.ds, this.selected);
  }
  /** Look at the whole line. View or edit mode stays as it is. */
  async showLine() {
    const m = this.line,
      ds = this.ds;
    if (!m) return;
    this.leaveTool();
    this.member = null;
    this.chosen = new Set();
    this.hover = null;
    this.onLine = true;
    this.emit();
    this.loadForTool();
    if (this.isFresh(m.id)) return;
    try {
      const got = await this.backend.current({ relations: [m.id] });
      if (ds === this.ds) ds.load(got, 'api');
      this.emit();
    } catch {
      /* read again before the first change */
    }
  }
  /** The panel of a line that has routes, whichever of them is known. */
  private async openLine(m: OsmRelation, edit = false) {
    const ids = m.members.filter(x => x.type === 'relation').map(x => x.ref),
      known = () => ids.find(i => isRoute(this.ds.relation(i)?.tags)),
      ds = this.ds,
      was = this.selected;
    if (known() === undefined) {
      try {
        const got = await this.backend.current({ relations: ids });
        if (ds === this.ds) ds.load(got, 'overpass');
      } catch {
        /* then there is nothing to show */
      }
    }
    const first = known();
    if (first === undefined || ds !== this.ds || this.selected !== was) return;
    const opened = this.open(first, false, edit);
    this.showLine();
    await opened;
  }
  async syncLine(master: number, chosen: Record<string, string>) {
    this.dialog = null;
    const m = this.ds.relation(master),
      n = Object.keys(chosen).length;
    if (
      !m ||
      (await this.edit([master, ...variantsOf(this.ds, m).map(r => r.id)], 'Sync tags of the line', tx => {
        syncTags(tx, master, chosen);
        return true;
      })) === undefined
    )
      return;
    this.say(`${counted(n, 'tag is', 'tags are')} the same on the whole line now`);
  }
  /** Where changes are saved, only someone who is logged in can make them. The sample town needs no login, and the main OSM data has none while saving there is off. */
  get mayEdit() {
    return this.backend.name === 'demo' || !this.canSave || !!this.user;
  }
  setEditing(on: boolean) {
    if (on && !this.mayEdit) return;
    if (!on && this.rest) return void this.say('Join the old route, end it, or cancel rerouting first');
    this.editId = on ? this.selected : null;
    if (!on) {
      this.leaveTool();
      this.chosen = new Set();
    }
    this.emit();
    this.loadForTool();
    if (on) return this.downloadMembers(true);
  }
  /** Opens a route to look at, or with `edit` to change it. The one being edited stays so when it is opened again. */
  async open(id: number | null, zoom = false, edit = false) {
    if (!this.mayEdit) edit = false;
    if (id !== this.selected) this.dropBlank();
    if (edit) this.editId = id;
    else if (this.editId !== id) this.editId = null;
    this.selected = id;
    this.member = null;
    this.chosen = new Set();
    this.hover = null;
    this.onLine = id !== null && isLine(this.ds.relation(id));
    this.stopEdit = null;
    if (id !== null && !this.onLine && this.areas.length) this.list([id]);
    if (['pick', 'drive', 'split', 'loop'].includes(this.tool) || id === null) this.leaveTool();
    this.picked = null;
    if (id === null) return this.emit();
    this.emit();
    const partial = id > 0 && this.lacking(id).length > 0;
    if (zoom) this.zoomTo(id);
    if (this.editing) {
      if (!this.isFresh(id)) await this.refresh([id]);
      if (this.selected === id) await this.downloadMembers(true);
    } else if (!this.allRead(id)) {
      // Whoever clicks quickly through the list does not start a download for each route.
      this.settling = id;
      this.emit();
      await new Promise(f => setTimeout(f, 400));
      if (this.settling === id) this.settling = null;
      if (this.selected === id && !this.editing && !this.allRead(id)) await this.fill(id);
      this.emit();
    }
    // Before that only a part of it may have been known.
    if (zoom && partial && this.selected === id) this.zoomTo(id);
    if (this.selected === id) await this.readVariants();
  }
  /** The selected route whose members are about to be downloaded, and the one for which this is under way. */
  settling: number | null = null;
  filling: number | null = null;
  private filled: Promise<unknown> | null = null;
  /** Download everything in a route in the background, so that routes still being drawn on the map are not interrupted. */
  private async fill(id: number) {
    const ds = this.ds,
      run = (this.filled = this.readAll(id));
    this.filling = id;
    this.retry('members');
    this.emit();
    try {
      await run;
    } catch (e) {
      if (ds === this.ds && this.selected === id && !this.editing)
        this.say(`Not all members could be downloaded. ${(e as Error).message}`, 'error', 'members');
    } finally {
      if (this.filled === run) {
        this.filling = null;
        this.filled = null;
      }
      this.emit();
    }
  }
  /** Members of the line of the open route that are not known yet, such as variants outside the view. */
  unreadVariants(): number[] {
    const m = this.line;
    return (m?.members ?? [])
      .filter(
        x => x.type === 'relation' && x.ref > 0 && !this.ds.base.has('r' + x.ref) && !this.ds.edits.has('r' + x.ref),
      )
      .map(x => x.ref);
  }
  /** Reads their names only, without holding anything up; opening one reads the rest. */
  async readVariants() {
    const ids = this.unreadVariants(),
      ds = this.ds;
    if (!ids.length) {
      if (this.variants) {
        this.variants = null;
        this.emit();
      }
      return;
    }
    this.variants = 'reading';
    this.emit();
    let ok = true;
    try {
      const got = await this.backend.current({ relations: ids });
      if (ds === this.ds) ds.load(got, 'overpass');
    } catch {
      ok = false;
    }
    if (ds !== this.ds) return;
    this.variants = ok ? null : 'failed';
    this.emit();
  }
  zoomTo(id: number) {
    const r = this.ds.relation(id);
    if (r)
      this.fit([
        ...traceRoute(this.ds, r).flatMap(l => l.nodes.map(n => this.ds.coord(n))),
        ...stopEntries(this.ds, r).map(s => s.at),
      ]);
  }
  /** Show a gap between the two ways beside it. `leg` is the first one after the gap. */
  zoomToGap(leg: number) {
    const legs = this.route ? traceRoute(this.ds, this.route) : [];
    this.fit([legs[leg - 1], legs[leg]].flatMap(l => l?.nodes.map(n => this.ds.coord(n)) ?? []));
  }
  private fit(at: (LonLat | undefined)[]) {
    const pts = at.filter(Boolean) as LonLat[];
    if (pts.length) this.flyTo(boxOf(pts));
  }
  /** Re-read routes from the OSM database so that edits start from the current version. */
  private async refresh(ids: number[]): Promise<boolean> {
    const need = ids.filter(i => !this.isFresh(i));
    if (!need.length) return true;
    return !!(await this.job(
      need.length > 1 ? `Reading ${need.length} routes from OSM` : 'Reading the latest version from OSM',
      async () => {
        if (need.length === 1) {
          this.ds.load(await this.backend.full(need[0]), 'api');
          this.ds.load(await this.backend.parents('relation', need[0]), 'api');
        } else {
          this.ds.load(await this.backend.current({ relations: need }), 'api');
          const lost = need.filter(i => this.ds.isDeleted('r' + i));
          if (lost.length) this.say(`${lost.length} routes have been deleted in OSM meanwhile`);
        }
        return true;
      },
    ));
  }
  /** Everything that contains a route or a line. */
  private async readParents(id: number): Promise<boolean> {
    return !!(await this.job('Checking which relations contain this route', async () => {
      if (id > 0) this.ds.load(await this.backend.parents('relation', id), 'api');
      return true;
    }));
  }
  /** All edits go through here: fresh data first, then one undoable step. */
  private async edit<T>(ids: number[], label: string, fn: (tx: Tx) => T, join = false): Promise<T | undefined> {
    this.retry('edit');
    if (!this.mayEdit) {
      this.say('Log in to edit', 'error', 'edit');
      return undefined;
    }
    if (!(await this.refresh(ids))) return undefined;
    const before = this.ds.edits;
    let whole: OsmWay[] = [];
    try {
      // While a route is being rerouted, its old shape is still to be decided about.
      const out = this.ds.change(
        label,
        tx => {
          const x = fn(tx);
          if (!rerouted(tx.ds).length) whole = undoSplits(tx, before);
          return x;
        },
        join,
      );
      if (this.layer) store.set('imagery-used', [...new Set([...this.layersUsed, this.layer.name])]);
      if (whole.length) {
        this.member = null;
        this.say(
          `${whole.length === 1 ? wholeRoad(whole[0].tags) : `${whole.length} roads are`} whole again, because no route uses only a part`,
        );
      }
      this.clampSelection();
      this.replan();
      this.saveDraft();
      this.emit();
      return out;
    } catch (e) {
      this.say((e as Error).message, 'error', 'edit');
      return undefined;
    }
  }
  /** Backgrounds that were shown while something was changed. It was only one before, and kept as true. */
  private get layersUsed(): string[] {
    const u = store.get<string[] | true>('imagery-used');
    return u === true ? [ESRI_LAYER.name] : (u ?? []);
  }
  private clampSelection() {
    // Undo gave an empty line its route back.
    const line = this.route,
      v = isLine(line)
        ? line!.members.find(m => m.type === 'relation' && isRoute(this.ds.relation(m.ref)?.tags))
        : undefined;
    if (v) {
      if (this.editId === this.selected) this.editId = v.ref;
      this.selected = v.ref;
      this.onLine = true;
    }
    if (this.selected !== null && !this.ds.relation(this.selected)) {
      this.selected = null;
      this.leaveTool();
    }
    if (!this.line) this.onLine = false;
    // Undo went back to before the start of rerouting.
    if (this.drive?.reroute && !restOf(this.ds, this.drive.route)) this.leaveTool();
    const n = this.route?.members.length ?? 0;
    if (this.member !== null && this.member >= n) this.member = null;
    if (this.chosen.size) this.chosen = new Set(); // positions may have moved
    this.listed = this.listed.filter(i => this.ds.relation(i) || this.ds.base.has('r' + i));
  }
  undo() {
    if (this.loop) this.leaveTool();
    if (this.lastLaid) return this.driveBack();
    const l = this.ds.undo();
    if (l) {
      this.clampSelection();
      this.suits(false);
      this.replan();
      this.saveDraft();
      this.say(`Undid: ${l}`);
    }
  }
  redo() {
    if (this.loop) this.leaveTool();
    const v = this.drive,
      u = v?.undone.at(-1);
    if (v && u && (!u.step || this.ds.future.at(-1) === u.step)) {
      if (u.step) {
        this.ds.redo();
        this.saveDraft();
      }
      v.undone.pop();
      v.laid.push(u);
      this.replan();
      this.emit();
      return this.lookAhead();
    }
    const l = this.ds.redo();
    if (l) {
      this.clampSelection();
      this.suits(false);
      this.replan();
      this.saveDraft();
      this.say(`Redid: ${l}`);
    }
  }

  // ---- Editing one route --------------------------------------------------
  /** Only these tags of a route or line change, null takes one away. Whatever someone else has changed meanwhile stays. */
  async changeTags(id: number, by: Record<string, string | null>) {
    if (!this.ds.relation(id)) return;
    await this.edit([id], this.line?.id === id ? 'Edit tags of the line' : 'Edit tags', tx => {
      if (tx.ds.relation(id))
        tx.tags('relation', id, t =>
          Object.fromEntries(Object.entries({ ...t, ...by }).filter((e): e is [string, string] => e[1] !== null)),
        );
    });
  }
  fix(i: Issue) {
    const id = this.selected!;
    return this.edit([id], i.fix!.label, tx => {
      const now = validateRoute(tx.ds, tx.ds.relation(id)!).find(x => x.code === i.code && x.fix);
      now?.fix?.run(tx);
      this.suitsNext = true;
    });
  }
  setRole(i: number, role: string) {
    const id = this.selected!;
    return this.edit([id], 'Change role', tx => tx.members(id, ms => ms.map((m, k) => (k === i ? { ...m, role } : m))));
  }
  remove(ix: number[]) {
    const id = this.selected!;
    this.member = null;
    this.chosen = new Set();
    return this.edit([id], ix.length > 1 ? `Remove ${ix.length} members` : 'Remove member', tx =>
      removeMembers(tx, id, new Set(ix)),
    );
  }
  unpick() {
    this.picked = null;
    this.emit();
  }
  move(from: number, to: number) {
    if (from === to) return;
    const id = this.selected!;
    this.member = to;
    return this.edit([id], 'Move member', tx => moveMember(tx, id, from, to));
  }

  setTool(t: Tool) {
    const next = this.tool === t ? 'none' : t;
    this.leaveTool();
    this.tool = next;
    // The open route stays open beside it.
    if (next === 'pick') {
      this.startMode = 'bus';
      this.member = null;
      this.chosen = new Set();
    }
    this.emit();
    this.loadForTool();
    this.fetchHere();
  }
  /** Where drawing was left, to go on from there and not from the far end of the last road. */
  private leftAt: { route: number; stand: Stand } | null = null;
  private leaveTool() {
    const l = this.drive?.laid.at(-1);
    if (l) this.leftAt = { route: this.drive!.route, stand: l.stand };
    this.tool = 'none';
    this.drive = null;
    this.picked = null;
    this.splitting = this.firstCut = null;
    this.loop = null;
  }
  /** The route type whose roads the current tool works with. */
  get toolMode() {
    return this.tool === 'pick' || !this.route ? this.startMode : roadMode(this.route.tags);
  }
  /** Stops and roads are fetched only while a tool needs them and the view is close enough. */
  async loadForTool() {
    if (this.asking) return;
    if (this.tool === 'none' || this.tool === 'split' || this.tool === 'loop') return this.readStreets();
    const { bbox, zoom } = this.view(),
      inside = (h: BBox) => boxContains(h, bbox);
    if (zoom < 13 || this.busy) return;
    const wide = growBox(bbox, 0.3);
    const mode = this.toolMode,
      map = this.tool === 'pick' || this.tool === 'drive',
      ds = this.ds;
    const jobs: ((s: AbortSignal) => Promise<void>)[] = [],
      what: string[] = [];
    if (map && !this.roadsHave.some(h => (h.mode === mode || h.mode === ANY) && inside(h.bbox))) {
      what.push('roads');
      jobs.push(async s => {
        ds.load(await this.backend.roads(wide, mode, s), 'overpass');
        this.roadsHave.push({ bbox: wide, mode });
      });
    }
    if ((this.tool === 'newstop' || this.tool === 'pick') && !this.stopsHave.some(inside)) {
      what.push('stops');
      jobs.push(async s => {
        ds.load(await this.backend.stops(wide, s), 'overpass');
        this.stopsHave.push(wide);
      });
    }
    if (map && !this.routesHave.some(inside)) {
      what.push('routes');
      jobs.push(async s => {
        const els = await this.backend.routes(
          { bbox: wide },
          MODES.map(m => m.id),
          s,
        );
        ds.load(els, 'overpass');
        this.routesHave.push(wide);
        this.list(els.filter(e => e.type === 'relation' && isRoute(e.tags)).map(e => e.id));
      });
    }
    if (!jobs.length) return;
    await this.job(`Loading ${what.join(', ').replace(/, (?=\w+$)/, ' and ')}`, async s => {
      // Street by street the OSM database answers in a second or two, where Overpass may take a minute.
      if (map)
        for (const k of [0.3, 0.12, 0.02]) {
          const b = growBox(bbox, k),
            ask = this.backend.streets?.(b, s);
          if (!ask) continue;
          const els = await ask.catch(e => {
            if (s.aborted) throw e;
            return null;
          });
          if (!els) break;
          ds.load(els, 'overpass');
          this.roadsHave.push({ bbox: b, mode: ANY });
          this.stopsHave.push(b);
          this.routesHave.push(b);
          this.list(els.filter(e => e.type === 'relation' && isRoute(e.tags)).map(e => e.id));
          return this.replan();
        }
      const res = await Promise.allSettled(jobs.map(j => j(s)));
      this.replan();
      const bad = res.find(r => r.status === 'rejected') as PromiseRejectedResult | undefined;
      if (bad) throw bad.reason;
    });
  }
  /** Close enough for single stops and roads to be clicked without choosing a tool first. */
  get closeUp() {
    const { bbox: b, zoom } = this.view();
    return zoom >= 15 && (b[2] - b[0]) * (b[3] - b[1]) * 1.09 <= SMALL; // with the narrowest margin it still has to be one request
  }
  /** With no tool on, the streets in view are read quietly so that they can be clicked. */
  private async readStreets() {
    const { bbox: v } = this.view();
    if (
      !this.closeUp ||
      this.roadsHave.some(h => h.mode === ANY && boxContains(h.bbox, v)) ||
      Date.now() < this.quietFail + 20000
    )
      return;
    this.quiet?.abort();
    const a = (this.quiet = new AbortController()),
      ds = this.ds;
    try {
      for (const k of [0.3, 0.12, 0.02]) {
        const b = growBox(v, k),
          ask = this.backend.streets?.(b, a.signal);
        if (!ask) continue;
        this.reading = true;
        this.emit();
        const els = await ask;
        if (a.signal.aborted || ds !== this.ds) return;
        ds.load(els, 'overpass');
        this.roadsHave.push({ bbox: b, mode: ANY });
        this.stopsHave.push(b);
        this.routesHave.push(b);
        break;
      }
    } catch {
      if (!a.signal.aborted) this.quietFail = Date.now();
    } finally {
      // the tools report failures; this is only a convenience
      if (this.quiet === a) {
        this.quiet = null;
        this.reading = false;
        this.emit();
      }
    }
  }
  /** While units are chosen, what else is met on the map stays out of the list, unless it is edited or open. */
  private list(ids: number[]) {
    this.listed = [
      ...new Set([
        ...this.listed,
        ...(this.areas.length ? ids.filter(i => i === this.selected || this.ds.edits.has('r' + i)) : ids),
      ]),
    ];
  }

  // ---- Starting from the map, laying a route from the keyboard --------------
  /** A new route starting here has to suit the road or track that was clicked. */
  private suit(type: OsmElement['type'], id: number) {
    const rail = this.ds.get(keyOf(type, id))?.tags?.railway;
    if (type === 'way' && !!rail !== modeOf({ route: this.startMode }).rail)
      this.startMode = !rail ? 'bus' : MODES.some(m => m.id === rail) ? rail : 'train';
  }
  /** When OSM was last asked what uses a road or stop. The answer is good for a minute, or until a route there is saved. */
  private askedUses = new Map<string, number>();
  /** Look at a road or stop: the routes that use it are listed on the left, however many there are. */
  async pick(type: OsmElement['type'], id: number, at: LonLat) {
    this.suit(type, id);
    const p: Picked = (this.picked = {
        type,
        id,
        at,
        routes: [],
        checking: Date.now() - (this.askedUses.get(keyOf(type, id)) ?? 0) > 60000,
      }),
      ds = this.ds;
    this.retry('pick');
    const using = () => {
      p.routes = this.ds
        .parents(type, id)
        .filter(r => isRoute(r.tags))
        .map(r => r.id);
      this.list(p.routes);
    };
    using();
    this.emit();
    // What is loaded may be old or partial, so the answer comes from the OSM database.
    if (p.checking)
      try {
        const els = await this.backend.parents(type, id);
        if (ds !== this.ds) return;
        ds.load(els, 'api');
        this.askedUses.set(keyOf(type, id), Date.now());
        using();
      } catch (e) {
        p.failed = true;
        if (this.picked === p)
          this.say(`Could not check which routes use it: ${(e as Error).message}`, 'error', 'pick');
      }
    p.checking = false;
    this.emit();
  }
  /** A click on a stop or road with no tool on: to the open route, or else a look at what uses it. */
  touch(type: OsmElement['type'], id: number, at: LonLat, again: boolean) {
    const r = this.route;
    if (!r) return this.pick(type, id, at);
    const has = r.members.flatMap((m, i) => (m.type === type && m.ref === id ? [i] : []));
    if (this.onLine && this.editMode && !has.length) return this.say('Choose a variant to change its stops and roads');
    // While a route is only looked at, a click elsewhere lists the routes there. The open one stays until another is chosen.
    if (!this.editing && !has.length) {
      this.member = null;
      this.chosen = new Set();
      return this.pick(type, id, at);
    }
    this.picked = null;
    // Another click on a road the route passes twice goes on to the next pass.
    if (has.length && (!again || !this.editing))
      return this.set({ member: has[(has.indexOf(this.member ?? -1) + 1) % has.length], chosen: new Set() });
    const t = this.ds.get(keyOf(type, id))?.tags;
    return (type === 'way' && !isPlatformTags(t) ? this.addRoad(id, at) : this.addStop(type, id))?.then(() => {
      if (this.rest && type === 'way') return; // the panel over the map says how it goes on
      if (this.route?.members.some(m => m.type === type && m.ref === id))
        this.say(`Added ${nameOf(type, t)}. Shift + click removes it`);
    });
  }
  /** Shift + click: take a stop or road out of the open route. `index` is the pass that was clicked, when that is known. */
  touchOff(type: OsmElement['type'], id: number, index?: number) {
    const r = this.route;
    if (!r || !this.editing) return;
    const has = r.members.flatMap((m, i) => (m.type === type && m.ref === id ? [i] : []));
    if (!has.length) return this.say('That is not in this route');
    const at = index !== undefined && has.includes(index) ? index : has.at(-1)!;
    // A platform and its stop position are shown as one circle, so they go together.
    const ix = servedStops(this.ds, r)
        .find(s => s.entries.some(e => e.index === at))
        ?.entries.map(e => e.index) ?? [at],
      name = nameOf(type, this.ds.get(keyOf(type, id))?.tags);
    return this.remove(ix)?.then(() =>
      this.say(
        `Removed ${name}${type === 'way' && has.length > 1 ? `. The route still passes it ${has.length === 2 ? 'once' : `${has.length - 1} times`}` : ''}`,
      ),
    );
  }

  // ---- Splitting a road by hand --------------------------------------------
  startSplit(way: number) {
    const w = this.ds.way(way);
    if (!w) return;
    if (isClosed(w) && !isRing(w)) return this.say('An area can not be split');
    if (w.nodes.length < 3) return this.say('This road has no point in the middle to split at');
    this.leaveTool();
    this.tool = 'split';
    this.splitting = way;
    const c = w.nodes.map(n => this.ds.coord(n)).filter(Boolean) as LonLat[],
      { bbox: b } = this.view();
    if (!this.closeUp || !c.some(p => p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]))
      this.flyTo(c[c.length >> 1]);
    this.emit();
    this.loadForTool();
  }
  /** Points inside the road, those where another road meets it first of all. */
  splitPoints(): { node: number; at: LonLat; junction: boolean }[] {
    const w = this.splitting === null ? undefined : this.ds.way(this.splitting);
    if (!w || (this.loop && !this.loop.pointing)) return [];
    const arcs = this.loop?.arcs,
      inner = new Set(arcs ? arcs.keys() : this.loop ? w.nodes : w.nodes.slice(1, -1)),
      met = new Set<number>();
    for (const o of this.ds.all('way') as Generator<OsmWay>)
      if (o.id !== w.id && !(arcs && isRoundabout(o)) && (o.tags?.highway || o.tags?.railway))
        for (const n of o.nodes) if (inner.has(n)) met.add(n);
    return [...inner].flatMap(node => {
      const at = this.ds.coord(node);
      return at ? [{ node, at, junction: met.has(node) }] : [];
    });
  }
  async splitAt(node: number) {
    const way = this.splitting!,
      w = this.ds.way(way),
      index = () => this.ds.way(way)?.nodes.indexOf(node) ?? -1;
    if (w && isClosed(w)) return this.splitLoop(way, node);
    const plan = await this.confirmSplits(() => {
      const i = index();
      return i > 0 && i < this.ds.way(way)!.nodes.length - 1 ? { plan: true, cuts: new Map([[way, [i]]]) } : null;
    }, false);
    if (!plan) return;
    const ids = await this.edit(this.selected === null ? [] : [this.selected], 'Split road', tx =>
      splitWay(tx, way, [index()]),
    );
    if (!ids) return;
    this.leaveTool();
    const used = this.route?.members.some(m => m.type === 'way' && ids.includes(m.ref));
    this.say(
      used
        ? 'Road split. Both parts are still in the route: click the one it does not use and press Delete'
        : 'Road split. Every relation on it now has both parts',
    );
  }

  /** One cut does not divide a loop, so it takes two points. Each route keeps the parts it runs over, which may need cuts where others come and go. */
  private async splitLoop(way: number, node: number) {
    const a = this.firstCut;
    if (a === null || a === node) {
      this.firstCut = a === null ? node : null;
      return this.emit();
    }
    const cuts = () => {
      const w = this.ds.way(way);
      return w && isClosed(w) ? loopCuts(this.ds, way, [a, node]) : [];
    };
    const plan = await this.confirmSplits(() => {
      const at = cuts();
      return at.length > 1 ? { plan: true, cuts: new Map([[way, at]]) } : null;
    }, false);
    if (!plan) return;
    const ids = await this.edit(this.selected === null ? [] : [this.selected], 'Split road', tx =>
      splitWay(tx, way, cuts()),
    );
    if (!ids) return;
    this.leaveTool();
    const n = new Set(this.route?.members.flatMap(m => (m.type === 'way' && ids.includes(m.ref) ? [m.ref] : []))).size,
      what = isRoundabout(this.ds.way(ids[0])!) ? 'Roundabout' : 'Loop';
    this.say(
      n === ids.length
        ? `${what} split. All parts are still in the route: click one it does not use and press Delete`
        : n
          ? `${what} split. The route keeps only what it drives`
          : `${what} split. Every route on it keeps what it drives`,
    );
  }

  // ---- Loops ----------------------------------------------------------------
  /** Asks how the route runs over a closed way. False when nothing has to be asked. */
  askLoop(way: number, stay = false): boolean {
    const r = this.route,
      p = r && placeLoop(this.ds, r, way, this.stand, !!this.rest);
    // A roundabout away from the ends of the route is only the first road of what comes next.
    if (!p || (p.round && p.side === 'none' && !p.replace)) return false;
    const resume = this.drive;
    this.leaveTool();
    this.tool = 'loop';
    this.splitting = way;
    this.member = null;
    this.chosen = new Set();
    this.loop = {
      route: r.id,
      place: p,
      points: [],
      pointing: stay || !p.round || p.side === 'none',
      resume,
      stay,
      busy: false,
    };
    const b = boxOf(coordsOf(this.ds, this.ds.way(way)!.nodes)),
      v = this.view();
    if (v.zoom < 17 && !(v.zoom >= 15.5 && b[2] - b[0] > (v.bbox[2] - v.bbox[0]) / 6)) {
      const m = Math.max(b[2] - b[0], b[3] - b[1], 0.0004) * 0.8;
      this.flyTo(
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
    this.emit();
    this.loadForTool();
    return true;
  }
  /** The exits of a roundabout, or both ways round once two points are known. */
  loopChoices(): LoopChoice[] {
    const l = this.loop,
      r = l && this.ds.relation(l.route),
      w = l && this.ds.way(l.place.way);
    if (!l || !r || !w || l.pointing || !isClosed(w)) return []; // right after the split it is a loop no more
    const of = `${this.ds.rev}|${l.points}|${l.place.way}`;
    if (this.loopKnown.of !== of) {
      const ends = this.loopEnds(l);
      const all: Omit<LoopChoice, 'key'>[] = ends
        ? loopDirs(this.ds, r, w.id)
            .map(dir => ({
              dir,
              coords: coordsOf(this.ds, around(w, ...ends, dir)),
              len: lengthOf(this.ds, w, ...ends, dir),
            }))
            .sort((a, b) => a.len - b.len)
        : armsOf(this.ds, r, l.place).map(arm => ({ arm, coords: arm.coords, len: lineLength(arm.coords) }));
      this.loopKnown = { of, list: all.map((c, i) => ({ ...c, key: String(i + 1) })) };
    }
    return this.loopKnown.list;
  }
  private loopKnown = { of: '', list: [] as LoopChoice[] };
  /** Where the route comes on to the loop and leaves it, once both are known. */
  private loopEnds(l: Loop): [number, number] | null {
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
  get loopStays() {
    const l = this.loop;
    return !!l && l.place.round && l.place.side !== 'none' && !l.pointing && !l.points.length;
  }
  /** The key after those of the roads, for ending on the loop itself, and its middle, where the map shows it. */
  stayTip(): { key: string; at: LonLat } | null {
    const v = this.drive,
      to = v && this.driveLoop(),
      w = this.loopStays ? this.loop!.place.way : to?.way;
    if (w === undefined) return null;
    const n = (v ? v.choices.filter(c => !c.uturn) : this.loopChoices()).length + 1,
      nodes = to && !to.whole ? [to.from, ...this.driving().d.ringPoints(to.from).keys()] : this.ds.way(w)!.nodes;
    return n < 10 ? { key: String(n), at: boxCentre(boxOf(coordsOf(this.ds, nodes))) } : null;
  }
  /** The route starts or ends on the roundabout itself. */
  loopStay() {
    if (this.loop && !this.loop.busy) {
      this.loop.pointing = true;
      this.emit();
    }
  }
  loopBack() {
    const l = this.loop;
    if (!l || l.busy) return;
    if (l.points.length) {
      l.points.pop();
      l.pointing = true;
    } else if (!l.stay && l.pointing && l.place.round && l.place.side !== 'none') l.pointing = false;
    else return this.loopLeave();
    this.emit();
  }
  loopLeave() {
    const v = this.loop?.resume;
    if (!v || v.route !== this.selected) return this.setTool('none');
    this.setTool('drive');
    this.drive = v;
    this.replan();
    this.emit();
    this.lookAhead();
  }
  /** The loop that the route has reached while it is being laid, if it can end on it. */
  driveLoop(): { way: number; round: boolean; from: number; whole: boolean } | null {
    const v = this.drive,
      r = v && this.ds.relation(v.route);
    if (!v || !r) return null;
    for (const c of v.choices) {
      const e = c.edges[0],
        w = c.uturn ? undefined : this.ds.way(e.way);
      if (!w || (!isClosed(w) && !isRoundabout(w))) continue;
      if (!isClosed(w)) return this.unlaid ? null : { way: w.id, round: true, from: e.from, whole: false };
      if (placeLoop(this.ds, r, w.id, this.stand, true)?.side === 'end')
        return { way: w.id, round: isRoundabout(w), from: e.from, whole: true };
    }
    return null;
  }
  /** The route ends on that loop. The point is clicked next. */
  driveStay() {
    const v = this.drive,
      to = this.driveLoop();
    if (!v || !to || v.busy) return;
    if (to.whole) return void this.askLoop(to.way, true);
    const arcs = this.driving().d.ringPoints(to.from);
    this.leaveTool();
    this.tool = 'loop';
    this.splitting = to.way;
    this.member = null;
    this.chosen = new Set();
    this.loop = {
      route: v.route,
      place: { way: to.way, round: true, side: 'end', at: to.from, index: 0, replace: 0, trim: null },
      points: [],
      pointing: true,
      resume: v,
      stay: true,
      arcs,
      busy: false,
    };
    this.emit();
    this.loadForTool();
  }
  /** Up to a point of a roundabout that is drawn in several ways, the last of which is split there. */
  private async endOnArc(l: Loop, edges: Edge[]) {
    const id = l.route,
      now = l.resume?.laid.at(-1)?.stand,
      stand = now && seatOf(this.ds, this.ds.relation(id)!, now) ? now : null;
    this.retry('path');
    l.busy = true;
    try {
      if (!(await this.refresh([id])) || this.loop !== l) return;
      let moved = false;
      const s = await this.confirmSplits<Step>(() => {
        const p = planStep(this.ds, this.ds.relation(id)!, stand, edges, false, true);
        moved = !p;
        return p && { plan: p, cuts: stepCuts(this.ds, p) };
      });
      if (this.loop !== l) return;
      if (!s) {
        if (moved) {
          this.say('This road or the route has just been changed. Click the road again', 'error', 'path');
          this.setTool('none');
        }
        return;
      }
      if (
        !s.same &&
        (await this.edit([id], 'Add road', tx => {
          applyStep(tx, id, s);
          return true;
        })) === undefined
      )
        return;
      this.loopLaid(l, null);
    } finally {
      l.busy = false;
      this.emit();
    }
  }
  async loopPoint(node: number) {
    const l = this.loop,
      w = l && this.ds.way(l.place.way);
    if (!l || !w || !l.pointing || l.busy) return;
    if (l.arcs) {
      const to = l.arcs.get(node);
      return to && this.endOnArc(l, to);
    }
    l.points.push(node);
    const ends = this.loopEnds(l),
      dirs = loopDirs(this.ds, this.ds.relation(l.route)!, w.id);
    if (!ends) return this.emit();
    l.pointing = false;
    if (dirs.length > 1 && ends[0] !== ends[1]) return this.emit();
    if (!(await this.layLoop(p => planPart(this.ds, p, ...ends, dirs[0]))) && this.loop === l) {
      l.points.pop();
      l.pointing = true;
      this.emit();
    }
  }
  async loopTake(key: string) {
    const l = this.loop,
      c = this.loopChoices().find(c => c.key === key),
      ends = l && this.loopEnds(l);
    if (!l || !c || l.busy) return;
    await this.layLoop(p => {
      if (c.dir) return planPart(this.ds, p, ...ends!, c.dir);
      const arm = armsOf(this.ds, this.ds.relation(l.route)!, p).find(
        a => a.way === c.arm!.way && a.node === c.arm!.node && a.to > a.from === c.arm!.to > c.arm!.from,
      );
      return arm ? planExit(this.ds, p, arm) : null;
    });
  }
  private async layLoop(make: (p: LoopPlace) => LoopPlan | null): Promise<boolean> {
    const l = this.loop!,
      id = l.route,
      at = l.place;
    this.retry('path');
    l.busy = true;
    try {
      if (!(await this.refresh([id])) || this.loop !== l) return false;
      let moved = false;
      const plan = await this.confirmSplits<LoopPlan>(() => {
        // Where the drawing was left is told by the place itself, which must still be the same.
        const now = placeLoop(this.ds, this.ds.relation(id)!, at.way, this.stand, !!this.rest),
          p = now && now.side === at.side && now.at === at.at && now.index === at.index ? make(now) : null;
        moved = !p;
        return p && { plan: p, cuts: p.cuts };
      });
      if (this.loop !== l) return false;
      if (!plan) {
        if (moved) {
          this.say('This road or the route has just been changed. Click the road again', 'error', 'path');
          this.setTool('none');
        }
        return false;
      }
      const road = label(this.ds.way(plan.arm?.way ?? at.way)?.tags);
      if (
        (await this.edit([id], 'Add road', tx => {
          applyLoop(tx, id, plan);
          return true;
        })) === undefined
      )
        return false;
      await this.loopLaid(l, road);
      return true;
    } finally {
      l.busy = false;
      this.emit();
    }
  }
  private async loopLaid(l: Loop, road: string | null | undefined) {
    this.leaveTool();
    this.leftAt = null;
    const last = traceRoute(this.ds, this.ds.relation(l.route)!).at(-1);
    if (this.rest && last && !last.missing) this.leftAt = { route: l.route, stand: standOf(last) };
    this.emit();
    if (l.resume && !l.stay) return this.continueRoute();
    this.say(l.stay ? `The route ends on the ${l.place.round ? 'roundabout' : 'loop'}` : `Added ${road ?? 'the road'}`);
    this.loadForTool();
    this.fetchHere();
  }
  private lacking(id: number) {
    return (
      this.ds
        .relation(id)
        ?.members.filter(
          m =>
            m.type !== 'relation' &&
            !this.ds.base.has(keyOf(m.type, m.ref)) &&
            !this.ds.edits.has(keyOf(m.type, m.ref)),
        ) ?? []
    );
  }
  /** Members of any kind that have not been read. */
  missing(id: number) {
    return (
      this.ds
        .relation(id)
        ?.members.filter(m => !this.ds.base.has(keyOf(m.type, m.ref)) && !this.ds.edits.has(keyOf(m.type, m.ref))) ?? []
    );
  }
  /** True when the route and all its members came from the OSM API, or were made here. */
  private allRead(id: number, relations = true) {
    const r = this.ds.relation(id),
      read = (k: Key) => this.ds.fresh.has(k) || this.ds.edits.has(k);
    return (
      !r ||
      ((id < 0 || read(keyOf('relation', id))) &&
        r.members.every(m => m.ref < 0 || (!relations && m.type === 'relation') || read(keyOf(m.type, m.ref))))
    );
  }
  private async readAll(id: number, again = false) {
    const ds = this.ds,
      known = this.isFresh(id);
    if (id > 0 && (again || !this.allRead(id, false))) ds.load(await this.backend.full(id), 'api');
    if (id > 0 && !known) ds.load(await this.backend.parents('relation', id), 'api');
    if (ds !== this.ds) return;
    const refs = (t: Member['type']) =>
      (ds.relation(id)?.members ?? []).filter(m => m.type === t && m.ref > 0).map(m => m.ref);
    // Members added here, and stop areas, are not part of what OSM returns for the route.
    const rest = this.missing(id),
      ways = rest.filter(m => m.type === 'way').map(m => m.ref),
      relations = refs('relation');
    if (ways.length || relations.length) ds.load(await this.backend.current({ ways, relations }), 'api');
    const nodes = [
      ...rest.filter(m => m.type === 'node').map(m => m.ref),
      ...refs('way')
        .flatMap(w => ds.way(w)?.nodes ?? [])
        .filter(n => n > 0 && !ds.node(n)),
    ];
    if (nodes.length) ds.load(await this.backend.current({ nodes }), 'api');
  }
  /**
   * Read the route and everything in it from OSM again. With `quiet`, as when editing starts, only if something
   * has not come from the OSM API yet, and without a word when all went well.
   */
  async downloadMembers(quiet = false): Promise<boolean> {
    const r = this.route;
    if (!r) return false;
    if (isEmptyLine(r) || (quiet && this.allRead(r.id))) return true;
    const ok = await this.job(`Downloading ${r.members.length} members`, async () => {
      if (this.filling === r.id) await this.filled?.catch(() => {});
      if (!quiet || !this.allRead(r.id)) await this.readAll(r.id, !quiet);
      return true;
    });
    if (!ok) return false;
    const gone = this.ds.relation(r.id)?.members.filter(m => this.ds.isDeleted(keyOf(m.type, m.ref))).length ?? 0,
      left = this.missing(r.id).length;
    if (!quiet || left)
      this.say(
        left
          ? `${left} members could not be read`
          : gone
            ? `All members downloaded. ${gone} no longer exist in OSM`
            : 'All members downloaded',
      );
    return !left;
  }
  private driverKey() {
    return `${this.ds.geoRev}|${this.ds.rev}|${this.toolMode}|${this.drive?.route}`;
  }
  private driving() {
    const mode = this.toolMode,
      key = this.driverKey();
    if (this.driver?.key === key) return this.driver;
    const m = modeOf({ route: mode }),
      router = new Router(this.ds, m),
      have = this.roadsHave.filter(h => h.mode === mode || h.mode === ANY).map(h => h.bbox);
    const d = new Driver(this.ds, router, buildFlow(this.ds, m, this.drive?.route), p => have.some(b => inBox(b, p)));
    return (this.driver = { key, router, d });
  }
  /** Work the directions out again: after a step, and when more roads have arrived. */
  private replan() {
    const v = this.drive,
      r = v && this.ds.relation(v.route);
    if (!v || !r || v.busy) return;
    const { router, d } = this.driving(),
      seat = seatOf(this.ds, r, v.laid.at(-1)?.stand),
      head = seat && router.arriving(seat.way, seat.dir, seat.to);
    // Without a place to go on from, or when the route was changed otherwise meanwhile, its end is taken.
    v.choices = head
      ? d.next([head])
      : this.unlaid
        ? d.begin(router.startAt(v.start!.at, v.start!, this.leftHand))
        : d.next(d.headsOf(r));
  }
  /** A new route that has only the place it starts from. */
  private get unlaid() {
    const r = this.drive?.start && this.ds.relation(this.drive.route);
    return !!r && pathIndexes(this.ds, r).length === 0;
  }
  /** The last key press, when it is also the last change made. */
  get lastLaid(): boolean {
    const l = this.drive?.laid.at(-1);
    return !!l && (!l.step || this.ds.past.at(-1) === l.step);
  }
  /**
   * Start a new route and open it for editing at once. With a stop or road to start from, its way is laid from
   * there by keyboard. The number, type and the rest are filled in in the panel, whenever that suits.
   */
  async newRoute(from?: { type: OsmElement['type']; id: number; at: LonLat }) {
    if (!this.mayEdit) return;
    if (from) this.suit(from.type, from.id);
    else this.startMode = 'bus';
    const t = from && this.ds.get(keyOf(from.type, from.id))?.tags;
    const stop: Member | null =
      !from || (from.type === 'way' && !isPlatformTags(t))
        ? null
        : { type: from.type, ref: from.id, role: isStopTags(t) && !isPlatformTags(t) ? 'stop' : 'platform' };
    this.dropBlank();
    const id = await this.edit([], BLANK, tx =>
      tx.create({
        type: 'relation',
        tags: {
          type: 'route',
          route: this.startMode,
          'public_transport:version': '2',
          ...(stop && t?.name && { from: t.name }),
        },
        members: stop ? [stop] : [],
      }),
    );
    if (id === undefined) return;
    this.list([id]);
    await this.open(id, false, true);
    if (!from) return this.loadForTool();
    if (this.selected !== id) return;
    this.setTool('drive');
    this.drive = {
      route: id,
      start: { at: from.at, ...(stop ? (from.type === 'node' ? { node: from.id } : {}) : { way: from.id }) },
      laid: [],
      undone: [],
      choices: [],
      busy: false,
    };
    this.replan();
    this.emit();
    this.lookAhead();
  }
  /** A new route beside the open one, in the same line. Without a line both get one, in the same step, so that undoing takes both back. */
  async newVariant() {
    const id = this.selected;
    if (id === null || !this.mayEdit || this.rest) return;
    const like = isLine(this.route) ? undefined : id;
    if (!(await this.refresh([id])) || (like !== undefined && !(await this.readParents(id))) || this.selected !== id)
      return;
    const line = this.line?.id,
      made = await this.edit(
        [...(like === undefined ? [] : [like]), ...(line === undefined ? [] : [line])],
        BLANK,
        tx => createVariant(tx, line, like),
      );
    if (made === undefined) return;
    this.list([made]);
    await this.open(made, false, true);
    return this.loadForTool();
  }
  /** A new route that was left before anything was done to it goes away without a trace. */
  private dropBlank() {
    const id = this.selected,
      last = this.ds.past.at(-1);
    if (id === null || id > 0 || last?.label !== BLANK || last.after !== this.ds.edits || last.before.has('r' + id))
      return;
    this.ds.undo();
    this.ds.future.pop();
    this.listed = this.listed.filter(i => i !== id);
    this.selected = null;
    this.editId = null;
    this.leaveTool();
    this.saveDraft();
  }
  /** Go on from the end of the open route. */
  async continueRoute() {
    const left = this.leftAt;
    const r = this.route;
    if (!r || !(await this.refresh([r.id])) || this.selected !== r.id) return;
    const now = this.ds.relation(r.id)!,
      legs = traceRoute(this.ds, now),
      rest = this.rest,
      stand = left?.route === r.id ? left.stand : rest ? keptStand(this.ds, rest) : null,
      end = legs.at(-1)?.nodes.at(-1),
      at = end !== undefined ? this.ds.coord(end) : undefined;
    if (!at)
      return this.say(
        legs.length
          ? 'The last road of this route is not available'
          : 'This route has no roads yet. Pick its first road, or build the path from its stops',
      );
    this.setTool('drive');
    this.drive = {
      route: r.id,
      reroute: !!restOf(this.ds, r.id),
      start: null,
      laid: stand && seatOf(this.ds, now, stand) ? [{ stand, len: 0, step: LEFT }] : [],
      undone: [],
      choices: [],
      busy: false,
    };
    this.flyTo((this.drive!.laid.length && this.ds.coord(stand!.node)) || at);
    this.replan();
    this.emit();
    this.loadForTool();
  }
  /** Take a direction: up to the nearest intersection, to where many routes turn, or to a chosen point on the way. The roads go into the route at once. */
  async driveOn(key: string | null, to: 'near' | 'busy' | number = 'near') {
    const v = this.drive,
      c = v?.choices.find(x => (key === null ? x.straight : x.key === key));
    if (!v || !c || v.busy) return;
    const edges = c.edges.slice(0, to === 'near' ? c.near : to === 'busy' ? c.busy || c.near : to),
      route = () => this.ds.relation(v.route)!;
    // The stand counts only while the route still ends there.
    const now = v.laid.at(-1)?.stand,
      stand = now && seatOf(this.ds, route(), now) ? now : null,
      open = this.unlaid;
    v.busy = true;
    this.retry('path');
    try {
      if (!(await this.refresh([v.route]))) return;
      let moved = false,
        asked = false;
      const s = await this.confirmSplits<Step>(() => {
        const p = planStep(this.ds, route(), stand, edges, open);
        moved = !p;
        if (!p) return null;
        const cuts = stepCuts(this.ds, p);
        asked = cuts.size > 0;
        return { plan: p, cuts };
      });
      if (this.drive !== v) return;
      if (!s) {
        if (moved) this.say('One of these roads has just been changed in OSM. Choose again', 'error', 'path');
        return;
      }
      const shape = this.ds.geoRev;
      if (
        !s.same &&
        (await this.edit([v.route], 'Add roads', tx => {
          applyStep(tx, v.route, s);
          return true;
        })) === undefined
      )
        return;
      // As long as no road was split the directions worked out before still hold, which saves most of the work.
      if (!asked && this.ds.geoRev === shape && this.driver) this.driver.key = this.driverKey();
      v.laid.push({ stand: s.stand, len: s.path.length, step: s.same ? null : this.ds.past.at(-1) });
      v.undone = [];
    } finally {
      v.busy = false;
      if (this.drive === v) {
        this.replan();
        this.emit();
        this.lookAhead();
      }
    }
  }
  /** Take the last key press back. */
  driveBack() {
    const v = this.drive;
    if (!v || v.busy || !this.lastLaid) return;
    const l = v.laid.pop()!;
    if (l.step) {
      this.ds.undo();
      this.clampSelection();
      this.saveDraft();
    }
    if (this.drive !== v) return this.emit();
    v.undone.push(l);
    this.replan();
    this.emit();
    this.lookAhead();
  }
  // ---- Rerouting ------------------------------------------------------------
  /** The old shape of the open route while it gets a new one from some road on. */
  get rest(): OsmRelation | undefined {
    return this.editing ? restOf(this.ds, this.selected!) : undefined;
  }
  /** The old roads that are left out for now, in travel order. */
  oldRoads(): Leg[] {
    const r = this.rest;
    if (!r) return [];
    const of = [r, this.ds.geoRev];
    if (!this.old || this.old.of.some((x, i) => x !== of[i])) this.old = { of, list: oldLegs(this.ds, r) };
    return this.old.list;
  }
  private old: { of: unknown[]; list: Leg[] } | null = null;
  /** Where the last step ended, also after the keys were put away. */
  private get stand(): Stand | null {
    const v = this.drive,
      r = this.rest,
      s = v ? v.laid.at(-1)?.stand : this.leftAt?.route === this.selected ? this.leftAt?.stand : null;
    return s ?? (r ? keptStand(this.ds, r) : null);
  }
  /** Where the new roads meet the old route, so that the rest of it can be taken over. */
  join(): Join | null {
    const r = this.rest;
    return r && this.route ? findJoin(this.ds, this.route, r, this.stand) : null;
  }
  /** Everything after this road, a position in the route, gets a new shape. */
  async startReroute(index: number) {
    const id = this.selected,
      m = this.route?.members[index],
      n = this.route?.members.length;
    if (id === null || !m) return;
    this.leaveTool();
    if (!this.editing) {
      this.onLine = false;
      await this.setEditing(true);
    }
    if (!(await this.refresh([id])) || this.selected !== id || this.rest) return;
    const now = this.route!,
      l = traceRoute(this.ds, now).find(l => l.index === index && l.way === m.ref);
    if (!l || now.members.length !== n)
      return this.say('This route has just been changed in OSM. Choose the road again', 'error', 'path');
    if (l.missing) return this.say('This road is not available, so the route cannot go on from it');
    if (
      (await this.edit([id], REROUTE, tx => {
        startReroute(tx, id, index);
        return true;
      })) === undefined
    )
      return;
    this.setTool('drive');
    const stand = standOf(l),
      at = this.ds.coord(stand.node);
    this.drive = {
      route: id,
      reroute: true,
      start: null,
      laid: [{ stand, len: 0, step: LEFT }],
      undone: [],
      choices: [],
      busy: false,
    };
    this.member = null;
    this.chosen = new Set();
    if (at) this.flyTo(at);
    this.replan();
    this.emit();
    this.loadForTool();
  }
  /** A clicked road is added after the end of the new part. Where it is met partway, it goes on to the clicked side. */
  private async rerouteOnto(way: number, at: LonLat) {
    const id = this.selected!,
      v = this.drive,
      busy = (on: boolean) => {
        if (v) v.busy = on;
      };
    if (v?.busy) return;
    const side = (nodes: number[]) => {
      const c = nodes.map(n => this.ds.coord(n)).filter(Boolean) as LonLat[];
      return c.length > 1 ? project(at, c).d : Infinity;
    };
    busy(true);
    this.retry('path');
    try {
      if (!(await this.refresh([id]))) return;
      const touches = () => stepOnto(this.ds, this.ds.relation(id)!, this.stand, way, side);
      const step = touches();
      let stand = step?.stand;
      if (step) {
        const s = await this.confirmSplits<Step>(() => {
          const p = touches();
          return p && { plan: p, cuts: stepCuts(this.ds, p) };
        });
        if (!s || this.selected !== id) return;
        stand = s.stand;
        if (
          (await this.edit([id], 'Add road', tx => {
            applyStep(tx, id, s);
            return true;
          })) === undefined
        )
          return;
      } else {
        if (
          (await this.edit([id], 'Add road', tx => {
            const r = tx.ds.relation(id)!,
              i = this.afterKept(r, way);
            tx.members(id, ms => [...ms.slice(0, i), { type: 'way', ref: way, role: '' }, ...ms.slice(i)]);
            return true;
          })) === undefined
        )
          return;
        const l = traceRoute(this.ds, this.ds.relation(id)!).at(-1);
        if (l && !l.missing) stand = standOf(l);
        if (l?.gapBefore)
          this.say('This road does not touch the end of the new part. The gap can be filled in the list of ways');
      }
      if (v && this.drive === v && stand) {
        v.laid.push({ stand, len: 0, step: this.ds.past.at(-1) });
        v.undone = [];
      } else if (stand) this.leftAt = { route: id, stand };
    } finally {
      busy(false);
      if (this.drive === v) this.replan();
      this.emit();
      if (v && this.drive === v) this.lookAhead();
    }
  }
  /** A road that closes a gap goes there, any other after all roads. */
  private afterKept(r: OsmRelation, way: number) {
    const i = wayInsertIndex(this.ds, r, way),
      kept = this.rest?.members.filter(m => m.role.startsWith('\0')).length ?? 0,
      path = pathIndexes(this.ds, r);
    return i > (path[Math.min(kept, path.length) - 1] ?? -1) ? i : (path.at(-1) ?? r.members.length - 1) + 1;
  }
  /** Take over the old route from where the new roads meet it. */
  async rejoin() {
    const id = this.selected!,
      first = this.join(),
      v = this.drive;
    if (!first || v?.busy) return;
    if (v) v.busy = true;
    try {
      if (!(await this.refresh([id]))) return;
      const plan = await this.confirmSplits<Join>(() => {
        const j = this.join();
        return j && { plan: j, cuts: joinCuts(this.ds, j) };
      });
      if (!plan || this.selected !== id) return;
      if (
        (await this.edit([id], 'Join the old route', tx => {
          joinOld(tx, id, plan);
          return true;
        })) === undefined
      )
        return;
      this.rerouteDone();
      this.say(
        `Rerouted. ${plan.dropped ? `${counted(plan.dropped, 'old road was', 'old roads were')} taken out. ` : ''}`,
      );
    } finally {
      if (v) v.busy = false;
      this.emit();
    }
  }
  async endReroute() {
    const id = this.selected!;
    if (
      this.drive?.busy ||
      (await this.edit([id], 'End the route here', tx => {
        endReroute(tx, id);
        return true;
      })) === undefined
    )
      return;
    this.rerouteDone();
  }
  async cancelReroute() {
    const id = this.selected!,
      { past } = this.ds;
    if (this.drive?.busy) return;
    const from = past.findLastIndex(
      s =>
        s.label === REROUTE && restOf({ edits: s.after } as Dataset, id) && !restOf({ edits: s.before } as Dataset, id),
    );
    // When nothing else was done meanwhile it is as if it had never started, roads split on the way included.
    if (from >= 0 && past.slice(from + 1).every(s => ['Add road', 'Add roads'].includes(s.label))) {
      for (let n = past.length - from; n > 0; n--) this.ds.undo();
      this.clampSelection();
      this.saveDraft();
    } else if (
      (await this.edit([id], 'Cancel rerouting', tx => {
        cancelReroute(tx, id);
        return true;
      })) === undefined
    )
      return;
    this.rerouteDone();
  }
  private rerouteDone() {
    this.leaveTool();
    this.leftAt = null;
    this.member = null;
    this.emit();
    this.loadForTool();
    this.fetchHere();
  }
  /** Number of changes to be saved. */
  get changes() {
    let n = 0;
    for (const e of this.ds.edits.values()) if (!isRest(e)) n++;
    return n;
  }
  /** Asks to review the changes. A route that is being rerouted has to be finished first, or its old end would be lost. */
  review() {
    const id = rerouted(this.ds)[0];
    if (id === undefined) return this.set({ dialog: { kind: 'save' } });
    if (this.selected !== id || !this.editing) this.open(id, true, true);
    this.say('This route is still being rerouted. Join the old route, end it, or cancel first');
  }

  /** Everything laid is in the route already, so this only puts the keys away. */
  driveEnd() {
    if (!this.drive?.busy) this.setTool('none');
  }
  /** Keep the end of the line well inside the view, so that the roads after it are loaded in time. */
  private lookAhead() {
    const v = this.drive,
      last = v?.laid.at(-1),
      at = v && (last ? this.ds.coord(last.stand.node) : v.start?.at);
    if (!at) return;
    const { bbox: b, zoom } = this.view(),
      x = (at[0] - b[0]) / (b[2] - b[0]),
      y = (at[1] - b[1]) / (b[3] - b[1]);
    if (zoom < 15 || x < 0.3 || x > 0.7 || y < 0.3 || y > 0.7) this.flyTo(at);
    else this.loadForTool();
  }

  addStop(type: OsmElement['type'], ref: number) {
    const r = this.route;
    if (!r) return;
    const t = this.ds.get(keyOf(type, ref))?.tags,
      role = isStopTags(t) && !isPlatformTags(t) ? 'stop' : 'platform';
    return this.edit([r.id], 'Add stop', tx => {
      const cur = tx.ds.relation(r.id)!,
        m: Member = { type, ref, role },
        i = stopInsertIndex(tx.ds, cur, memberPoint(tx.ds, m));
      this.member = i;
      tx.members(r.id, ms => [...ms.slice(0, i), m, ...ms.slice(i)]);
    });
  }
  addRoad(id: number, at?: LonLat) {
    const r = this.route;
    if (!r) return;
    if (this.askLoop(id)) return;
    if (this.rest) return this.rerouteOnto(id, at ?? this.ds.coord(this.ds.way(id)?.nodes[0] ?? 0) ?? [0, 0]);
    const has = r.members.flatMap((m, i) =>
      m.type === 'way' && m.ref === id && classify(this.ds, m) === 'path' ? [i] : [],
    );
    return this.edit([r.id], 'Add road', tx => {
      const cur = tx.ds.relation(r.id)!,
        i = has.length ? has.at(-1)! + 1 : wayInsertIndex(tx.ds, cur, id);
      this.member = i;
      tx.members(r.id, ms => [...ms.slice(0, i), { type: 'way', ref: id, role: '' }, ...ms.slice(i)]);
    });
  }
  /**
   * Puts the node on the map at once; its name comes after. Goes into the route being edited,
   * otherwise it is a stop of its own that routes can use later. Returns the id of the node.
   */
  async addNewStop(at: LonLat): Promise<number | undefined> {
    const r = this.editing ? this.route : undefined,
      m = r ? modeOf(r.tags) : this.modeNear(at);
    const tags: Tags = {
      public_transport: 'platform',
      ...(m.rail
        ? { railway: 'platform', ...(m.id === 'tram' && { tram: 'yes' }) }
        : { highway: 'bus_stop', [['trolleybus', 'share_taxi'].includes(m.id) ? m.id : 'bus']: 'yes' }),
    };
    return this.edit(r ? [r.id] : [], 'New stop', tx => {
      const ref = tx.create({ type: 'node', lon: at[0], lat: at[1], tags });
      if (r) {
        const i = stopInsertIndex(tx.ds, tx.ds.relation(r.id)!, at);
        this.member = i;
        tx.members(r.id, ms => [...ms.slice(0, i), { type: 'node', ref, role: 'platform' }, ...ms.slice(i)]);
      }
      return ref;
    });
  }
  /** Open the editor of a stop that exists, whether or not it is in the open route. */
  editStop(type: OsmElement['type'], id: number) {
    const at = memberPoint(this.ds, { type, ref: id, role: '' });
    if (!at) return this.say('This stop is not downloaded yet');
    this.stopEdit = { type, id, at };
    this.emit();
    const b = this.view().bbox;
    if (!inBox(b, at)) this.flyTo(at);
  }
  /** What else uses a stop, asked from the OSM database, since what is loaded may not show it all. Undefined when that failed. */
  async stopUses(type: OsmElement['type'], id: number): Promise<{ inRoad: boolean; others: string } | undefined> {
    const ds = this.ds;
    this.retry('stop');
    try {
      if (id > 0) {
        const got = await Promise.all([
          this.backend.current({ [`${type}s`]: [id] }),
          this.backend.parents(type, id),
          type === 'node' ? this.backend.waysOf(id) : [],
        ]);
        for (const els of got) ds.load(els, 'api');
        if (type === 'relation') ds.load(await this.backend.full(id), 'api');
      }
      // The corners of a shape go with it unless something else uses them, and everything here tells that.
      const c = shapeNodes(ds, type, id)
          .map(n => ds.coord(n))
          .filter(Boolean) as LonLat[],
        pad = 0.00002;
      if (type !== 'node' && c.length) {
        const all = this.backend.streets?.(boxOf(c, pad), new AbortController().signal);
        if (!all) throw new Error('It is too large');
        ds.load(await all, 'api');
      }
    } catch (e) {
      this.say(`Could not check what uses this stop, so it was not deleted: ${(e as Error).message}`, 'error', 'stop');
      return undefined;
    }
    if (ds !== this.ds) return undefined;
    this.emit();
    const own = this.editing ? this.selected : null;
    return {
      inRoad: ([...ds.all('way')] as OsmWay[]).some(w => type === 'node' && w.nodes.includes(id)),
      others: usesOf(ds.parents(type, id).filter(r => r.id !== own)),
    };
  }
  async deleteStop(type: OsmElement['type'], id: number) {
    const name = nameOf(type, this.ds.get(keyOf(type, id))?.tags);
    const how = await this.edit(
      this.ds.parents(type, id).map(r => r.id),
      'Delete stop',
      tx => deleteStop(tx, type, id),
    );
    if (!how) return;
    this.stopEdit = null;
    this.set({ member: null, chosen: new Set() });
    this.say(
      `Deleted ${name}${how === 'untagged' ? `. ${type === 'node' ? 'Its point stays, because it is part of a road' : 'Its shape stays, because it is also something else'}` : ''}${this.canSave ? '. Nothing changes in OSM until you save' : ''}`,
    );
  }
  /** `names` holds name, name:en and so on. For a new stop it is part of the same step, so that one Undo takes the stop back. */
  nameStop(type: OsmElement['type'], id: number, names: Tags) {
    const n = this.ds.get(keyOf(type, id));
    if (!n || Object.entries(names).every(([k, v]) => (n.tags?.[k] ?? '') === v)) return;
    const joined =
      this.ds.past.at(-1)?.label === 'New stop' && !this.ds.past.at(-1)!.before.has(keyOf(type, id)) && id < 0;
    return this.edit(
      [],
      joined ? 'New stop' : 'Name stop',
      tx =>
        tx.tags(type, id, t =>
          Object.fromEntries(Object.entries({ ...t, ...names }).filter(([k, v]) => v || !(k in names))),
        ),
      joined,
    );
  }
  /** Beside a track a new stop belongs to its trains or trams, anywhere else to buses. */
  private modeNear(at: LonLat) {
    let best = { d: 25, rail: '' };
    for (const w of this.ds.all('way') as Generator<OsmWay>) {
      const rail = w.tags?.railway ?? '';
      if (!(rail && !/platform|station/.test(rail)) && !w.tags?.highway) continue;
      const c = w.nodes.map(n => this.ds.coord(n)).filter(Boolean) as LonLat[],
        d = c.length > 1 ? project(at, c).d : Infinity;
      if (d < best.d) best = { d, rail: w.tags?.highway ? '' : rail };
    }
    return modeOf({ route: !best.rail ? 'bus' : MODES.some(m => m.id === best.rail) ? best.rail : 'train' });
  }

  private router(r: OsmRelation, prefer?: Set<number>) {
    return new Router(this.ds, modeOf(r.tags), prefer);
  }
  private async roadsFor(r: OsmRelation, line: LonLat[], label: string) {
    return this.job(label, async s => {
      this.ds.load(await this.backend.roadsAlong(line, roadMode(r.tags), s), 'overpass');
      return true;
    });
  }
  /**
   * Check the roads a plan would split against the OSM database and ask the user.
   * `plan` runs again whenever a road turns out to have changed. Where there is none it returns null, or the `error` to show.
   */
  private async confirmSplits<P>(plan: () => SplitPlan<P>, turns = true): Promise<P | null> {
    this.retry('path');
    for (let round = 0; round < 4; round++) {
      const p = plan();
      if (!p) return null;
      if ('error' in p) {
        this.say(p.error, 'error', 'path');
        return null;
      }
      if (!p.cuts.size) return p.plan;
      const changed = await this.job('Checking the roads to split', () =>
        prepareSplit(this.backend, this.ds, [...p.cuts.keys()]),
      );
      if (!changed) return null;
      // Routes found only now may have to be cut free from a loop at other points as well.
      if (changed.length || cutsIn(plan()) !== cutsIn(p)) continue;
      const unsure = unsureTurns(this.ds, p.cuts).flatMap(i => this.ds.relation(i) ?? []);
      const roads = [...p.cuts].map(([way, at]) => {
        const w = this.ds.way(way)!,
          own = w.tags?.name;
        return {
          way,
          loop: isClosed(w),
          name: label(w.tags) ?? (isRoundabout(w) ? 'Roundabout' : 'Unnamed road'),
          uses: usesOf(this.ds.parents('way', way)),
          unsure: unsure
            .filter(r => r.members.some(m => m.type === 'way' && m.ref === way))
            .map(r => ({ id: r.id, rule: ruleOf(r.tags) })),
          cuts: at.flatMap(i => {
            const node = w.nodes[i],
              q = this.ds.coord(node),
              names = ([...this.ds.all('way')] as OsmWay[])
                .filter(o => o.id !== way && o.nodes.includes(node) && o.tags?.name !== own)
                .map(o => label(o.tags));
            return q
              ? [{ at: q, cross: [...new Set(names.filter((n): n is string => !!n))].slice(0, 2).join(', ') }]
              : [];
          }),
        };
      });
      const cuts = roads.flatMap(r => r.cuts.map(c => c.at));
      if (cuts.length) this.flyTo(boxOf(cuts, 0.0008));
      const were = [...p.cuts.keys()].map(w => this.ds.way(w));
      this.stopEdit = null;
      const ok = await new Promise<boolean>(answer => {
        this.dialog = { kind: 'split', roads, turns, answer };
        this.emit();
      });
      this.dialog = null;
      this.emit();
      this.loadForTool();
      this.fetchHere();
      if (!ok) return null;
      if ([...p.cuts.keys()].every((w, i) => this.ds.way(w) === were[i])) return p.plan;
    }
    this.say('These roads are being changed right now by someone else. Try again in a moment', 'error', 'path');
    return null;
  }

  /** Route along the roads through all stops, replacing the present ways. */
  async buildPath() {
    this.retry('path');
    const id = this.selected!;
    if (!(await this.refresh([id]))) return;
    const pts = () =>
      servedStops(this.ds, this.ds.relation(id)!)
        .filter(s => s.at)
        .map(s => ({
          at: s.at!,
          node: s.entries[0].member.type === 'node' ? s.entries[0].member.ref : undefined,
          name: s.name,
        }));
    if (pts().length < 2) return this.say('Add at least two stops first');
    if (
      !(await this.roadsFor(
        this.ds.relation(id)!,
        pts().map(p => p.at),
        'Loading roads along the stops',
      ))
    )
      return;
    const plan = await this.confirmSplits<{ path: Path; rings: Map<number, number[]> }>(() => {
      const p = pts(),
        res = this.router(this.ds.relation(id)!).through(p, this.leftHand);
      if (!('path' in res))
        return {
          error: `No way to reach stop ${res.failedAt + 1}${p[res.failedAt].name ? ` (${p[res.failedAt].name})` : ''} by road`,
        };
      const rings = ringCuts(this.ds, res.path, { start: true, end: true }, id);
      return { plan: { path: res.path, rings }, cuts: new Map([...cutsFor(this.ds, res.path, true), ...rings]) };
    });
    if (!plan) return;
    await this.edit([id], 'Build path from stops', tx => setPath(tx, id, plan.path, plan.rings));
    this.suits();
    this.chosen = new Set();
    this.emit();
  }
  /** `memberIndex` is the way that comes right after the gap. */
  async fillGap(memberIndex: number) {
    this.retry('path');
    const id = this.selected!;
    if (!(await this.refresh([id]))) return;
    const find = () => {
      const r = this.ds.relation(id)!,
        legs = traceRoute(this.ds, r);
      return { r, legs, i: legs.findIndex(l => l.index === memberIndex) };
    };
    const { r, legs, i } = find();
    if (i < 1 || !legs[i].gapBefore) return;
    const ends = [legs[i - 1], legs[i]]
      .flatMap(l => [l.nodes[0], l.nodes.at(-1)!])
      .map(n => this.ds.coord(n))
      .filter(Boolean) as LonLat[];
    // Where the two roads cross, nothing is missing: the route just turns off partway.
    const turn = () => {
      const f = find(),
        t = planTurn(this.ds, f.r, f.i);
      return t?.legal ? t : null;
    };
    if (!turn() && !(await this.roadsFor(r, ends, 'Loading roads around the gap'))) return;
    const plan = await this.confirmSplits(() => {
      const f = find(),
        p = turn() ?? planGap(this.ds, f.r, f.i, prefer => this.router(f.r, prefer)) ?? planTurn(this.ds, f.r, f.i);
      if (!p) return { error: 'No connection found along the roads. Add a road by hand, then try again' };
      return { plan: p, cuts: new Map([...cutsFor(this.ds, p.path, false), ...(p.rings ?? [])]) };
    });
    if (!plan) return;
    await this.edit([id], 'Fill gap', tx => applyGap(tx, id, plan));
    const left = countGaps(traceRoute(this.ds, this.ds.relation(id)!));
    this.say(left ? `Gap filled, ${left} left` : 'Gap filled. The path is continuous');
  }

  // ---- Suggestions ---------------------------------------------------------
  /** What would suit the last change of the route being edited: stops for its new ways, or a path for its new stops. */
  offer: Offer | null = null;
  /** Suggested stops that are not wanted. */
  offerOff = new Set<string>();
  /** For the route being edited, what it was like when its stops and ways last suited each other, by the step of editing. */
  private suited: {
    route: number;
    at: Map<unknown, { members: OsmRelation['members']; geo: number; shape: Shape }>;
    now: { members: OsmRelation['members']; geo: number; shape: Shape };
    key: string;
    rev: OsmRelation;
    asked: Set<string>;
  } | null = null;
  private suitsNext = false;
  private thinking = 0;
  private lookup: AbortController | null = null;
  private asItIs() {
    const r = this.route!;
    return { members: r.members, geo: this.ds.geoRev, shape: shapeOf(this.ds, r) };
  }
  /** From here on the stops and ways are taken to suit each other. With `always` off, only when nothing is known about this step. */
  private suits(always = true) {
    const f = this.suited,
      step = this.ds.past.at(-1);
    if (!f || f.route !== this.selected || !this.route || (!always && f.at.has(step))) return;
    f.at.set(step, this.asItIs());
    this.offer = null;
    f.key = '';
  }
  /** Called with every change on the screen, so it only looks whether there is something to think about. */
  private follow() {
    const id = this.editing && this.route ? this.selected : null;
    if (id === null) {
      this.suitsNext = false;
      this.suited = null;
      this.offer = null;
      clearTimeout(this.thinking);
      this.lookup?.abort();
      return;
    }
    const step = this.ds.past.at(-1),
      r = this.route!;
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
      f.now.geo !== this.ds.geoRev &&
      (f.now.members === r.members || JSON.stringify(f.now.members) === JSON.stringify(r.members))
    )
      f.now = this.asItIs();
    f.at.set(step, f.now);
    if (f.rev !== r) {
      f.rev = r;
      this.offer = null;
    } // positions in it may have moved
    const quiet = this.tool === 'none' && !this.rest && !this.busy && !this.dialog,
      k = quiet ? `${this.ds.rev}|${this.ds.geoRev}|${this.leftHand}` : '';
    if (!quiet && !this.dialog && !this.busy) this.offer = null;
    if (k === f.key) return;
    f.key = k;
    clearTimeout(this.thinking);
    this.lookup?.abort();
    if (k && f.now.members !== r.members) this.thinking = window.setTimeout(() => this.think(), 150);
  }
  private async think() {
    const f = this.suited,
      r = this.route,
      ds = this.ds;
    if (!f || !r || f.route !== r.id) return;
    const was = f.now.shape,
      a = (this.lookup = new AbortController()),
      same = () => !a.signal.aborted && this.suited === f && this.route === r;
    const within = (l: BBox[], b: BBox) => l.some(h => boxContains(h, b));
    /** Read what is not known yet, once. Without it there is just less to suggest. */
    const read = async (what: string, b: BBox, ask: () => Promise<OsmElement[]>) => {
      const k = `${what}|${b}`;
      if (f.asked.has(k)) return;
      try {
        const got = await ask();
        if (a.signal.aborted || ds !== this.ds) return;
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
        this.roadsHave.filter(h => h.mode === mode || h.mode === ANY).map(h => h.bbox),
        boxOf(roads, 0.002),
      )
    )
      await read('roads', boxOf(roads, 0.002), () => this.backend.roadsAlong(roads, mode, a.signal));
    if (!same()) return;
    let o: Offer | null = offerPath(ds, r, was, this.leftHand);
    const fresh = o ? null : whereNew(ds, r, was),
      b = fresh && boxOf(fresh, 0.0006);
    if (b && b[2] - b[0] < 0.4 && b[3] - b[1] < 0.4 && !within(this.stopsHave, b)) {
      await read('stops', b, () => this.backend.stopsAlong(fresh!, a.signal));
      if (!same()) return;
    }
    o ??= offerStops(ds, r, was, this.leftHand);
    if (!o && isSettled(ds, r, was)) {
      f.at.set(ds.past.at(-1), this.asItIs());
      f.now = f.at.get(ds.past.at(-1))!;
    }
    const said = JSON.stringify(o);
    if (said !== JSON.stringify(this.offer)) {
      this.offer = o;
      this.offerOff = new Set();
    }
    this.emit();
  }
  skipOffer(k: string) {
    const s = new Set(this.offerOff);
    s.has(k) ? s.delete(k) : s.add(k);
    this.offerOff = s;
    this.emit();
  }
  dismissOffer() {
    this.suits();
    this.offer = null;
    this.emit();
  }
  async takeOffer() {
    const o = this.offer,
      id = this.selected,
      was = this.suited?.now.shape;
    if (!o || !was || id === null) return;
    this.retry('path');
    if (o.kind === 'stops') {
      const on = (l: StopChange[]) => l.filter(x => !this.offerOff.has(keyOf(x.member.type, x.member.ref))),
        add = on(o.add),
        drop = on(o.drop);
      if (add.length + drop.length)
        await this.edit([id], 'Change stops to suit the path', tx => {
          this.suitsNext = true;
          this.member = null;
          tx.members(id, () => withStops(tx.ds, tx.ds.relation(id)!, add, drop));
        });
      return add.length + drop.length ? undefined : this.dismissOffer();
    }
    const plan = await this.confirmSplits<PathOffer>(() => {
      const r = this.ds.relation(id),
        p = r && offerPath(this.ds, r, was, this.leftHand);
      return p ? { plan: p, cuts: p.cuts } : null;
    });
    if (!plan || this.selected !== id || !this.editing) return;
    await this.edit([id], 'Change path to suit the stops', tx => {
      this.member = null;
      applyGap(tx, id, plan.plan, plan.plan.loose);
    });
    const f = this.suited;
    if (f && this.route) {
      f.at.set(this.ds.past.at(-1), { ...this.asItIs(), members: [], shape: afterPath(this.ds, this.route, was) });
      f.key = '';
    }
    this.emit();
  }

  // ---- Creating routes ----------------------------------------------------
  private learned = { ds: null as Dataset | null, ids: '', rules: [] as NameRule[], from: 0 };
  /** Templates worked out from the names of the routes in the list, and from how many. Kept until the list changes or `again`. */
  areaNames(again = false) {
    const ids = this.listed.filter(i => i > 0).join();
    if (again || this.learned.ds !== this.ds || this.learned.ids !== ids) {
      const named = this.listed
        .filter(i => i > 0)
        .flatMap(i => {
          const tags = this.ds.relation(i)?.tags;
          return tags?.name ? [{ tags, line: masterOf(this.ds, i)?.tags?.name }] : [];
        });
      const rules = learnRules(named);
      this.learned = { ds: this.ds, ids, rules: rules.length ? rules : PLAIN, from: rules.length ? named.length : 0 };
    }
    return this.learned;
  }
  areaRules() {
    return this.areaNames().rules;
  }
  /** A loaded route of the same type whose name can serve as a pattern. */
  nameModel(route: string): Tags | undefined {
    return this.listed
      .map(i => this.ds.relation(i)?.tags)
      .find(t => t?.route === route && t.ref && t.name?.includes(t.ref) && /=>|→|⇒/.test(t.name));
  }
  /** A name made of the other fields: by the templates in Settings, or for a type without one in the wording of a similar route. */
  suggestName(t: Tags, id?: number): string {
    if (!t.from || !t.to) return '';
    const m = id === undefined ? undefined : masterOf(this.ds, id),
      old = id === undefined ? undefined : this.ds.relation(id)?.tags;
    const near = [old, ...(m?.members ?? []).map(x => this.ds.relation(x.ref)?.tags)].find(
      x => x?.route === t.route && x?.ref && x.name?.includes(x.ref) && /=>|→|⇒/.test(x.name),
    );
    return autoName(t, near ?? this.nameModel(t.route ?? ''), m?.tags?.name);
  }
  /** The name of a line is what its variants say before their stops: "Bus 201". */
  suggestLineName(t: Tags): string {
    if (!t.ref) return '';
    const { route_master: route = '', type: _, ...rest } = t;
    return nameParts(this.suggestName({ ...rest, route, from: 'A', to: 'B' }))?.prefix.replace(/[:：]\s*$/, '') ?? '';
  }
  async planOpposite() {
    const id = this.selected!;
    if (!(await this.refresh([id]))) return;
    const pts = servedStops(this.ds, this.route!)
      .map(s => s.at)
      .filter(Boolean) as LonLat[];
    if (!pts.length) return this.say('This route has no stops to mirror yet');
    await this.job('Looking for stops across the street', async s => {
      this.ds.load(await this.backend.stopsAlong(pts, s), 'overpass');
    });
    this.dialog = { kind: 'opposite', route: id, matches: matchOpposite(this.ds, this.route!) };
    this.emit();
  }
  async applyOpposite(route: number, matches: Match[]) {
    this.dialog = null;
    if (!(await this.refresh([route])) || !(await this.readParents(route))) return;
    const id = await this.edit([route], 'Create opposite direction', tx =>
      createOpposite(tx, tx.ds.relation(route)!, matches),
    );
    if (id === undefined) return;
    this.listed = [...this.listed, id];
    await this.open(id, false, true);
    await this.buildPath();
  }
  /** One route per direction, stops first, plain ways. A route that runs one way only stays one relation. */
  async convertToV2() {
    this.retry('path');
    const id = this.selected!;
    if (
      !(await this.refresh([id])) ||
      !(await this.downloadMembers(true)) ||
      !(await this.readParents(id)) ||
      this.selected !== id
    )
      return;
    if (isOneDirection(this.ds, this.route!, this.leftHand)) {
      await this.edit([id], 'Convert to PTv2', tx => {
        normaliseV2(tx, id);
        validateRoute(tx.ds, tx.ds.relation(id)!)
          .find(x => x.code === 'jumbled')
          ?.fix?.run(tx);
      });
      return this.say('Converted to PTv2. It already runs in one direction, so it stays one route');
    }
    const plan = await this.confirmBoth(id);
    if (!plan) return;
    const res = await this.edit([id], 'Convert to PTv2', tx => {
      const p = this.splitFor(tx, id, plan.p, plan.cuts);
      return { ids: applyV2(tx, id, p, path => realisePath(tx, path, false)), stops: p.unused, ways: p.leftWays };
    });
    if (!res) return;
    this.suits();
    if (res.ids[1] !== null) this.listed = [...this.listed, res.ids[1]];
    const n = res.stops.length,
      names = [...new Set(res.stops.map(m => memberName(this.ds, m)).filter(Boolean))].slice(0, 3).join(', ');
    const left = [
      n && `${counted(n, 'stop')}${names && ` (${names}${n > 3 ? '…' : ''})`}`,
      res.ways && counted(res.ways, 'way'),
    ]
      .filter(Boolean)
      .join(' and ');
    this.say(
      (res.ids[1] === null
        ? 'Converted to PTv2. Only one direction can be driven on these roads, so it stays one route.'
        : 'Converted to PTv2: one route for each direction.') +
        (left ? ` Left out because they fit neither direction: ${left}` : ''),
    );
    this.emit();
  }
  /** Show what the two directions of the route would be. Nothing changes before `applyDirections`. */
  async planDirections() {
    this.retry('path');
    const id = this.selected!;
    if (!(await this.refresh([id])) || !(await this.downloadMembers(true)) || this.selected !== id) return;
    const r = this.route!,
      plan = planDirections(this.ds, r, this.leftHand);
    if ('error' in plan) return this.say(plan.error, 'error', 'path');
    this.dialog = { kind: 'directions', route: id, plan, members: r.members };
    this.emit();
  }
  /** `turn` is the stop where the route turns back, or null when the order of the members does not tell. The stops are as chosen in the window. */
  async applyDirections(id: number, was: Member[], turn: number | null, there: Member[], back: Member[]) {
    this.dialog = null;
    this.emit();
    if (!(await this.refresh([id])) || !(await this.readParents(id)) || this.selected !== id) return;
    if (!sameMembers(this.route!.members, was)) {
      await this.planDirections();
      return this.say('Someone else has changed this route meanwhile. Check the two directions again');
    }
    const plan = turn !== null ? null : await this.confirmBoth(id);
    if (turn === null && !plan) return;
    const made = await this.edit([id], 'Split into two directions', tx => {
      tx.tags('relation', id, ({ roundtrip: _, ...t }) => t);
      if (!plan) {
        const d = planDirections(tx.ds, tx.ds.relation(id)!, this.leftHand, turn!);
        if ('error' in d) throw new Error(d.error);
        return applyDirections(tx, id, { stops: there, ways: d.there.ways! }, () => ({
          stops: back,
          ways: d.back.ways!,
        }));
      }
      const p = this.splitFor(tx, id, plan.p, plan.cuts);
      return applyV2(tx, id, { ...p, there: { ...p.there, stops: there }, back: { ...p.back, stops: back } }, path =>
        realisePath(tx, path, false),
      );
    });
    if (!made) return;
    this.suits();
    this.listed = [...this.listed, made[1]!];
    this.say(
      'Split into two routes, one for each direction. This is the original, and the new one is next to it in the line',
    );
    this.emit();
  }
  /** The two directions of a route, worked out from its roads, once the user agrees to the splits they need. */
  private confirmBoth(id: number) {
    return this.confirmSplits(() => {
      const p = planV2(this.ds, this.ds.relation(id)!, this.leftHand);
      if ('error' in p) return p;
      const cuts = cutsOfBoth(this.ds, p);
      return { plan: { p, cuts }, cuts };
    });
  }
  /** Split the roads, and plan again on the pieces, because their ids are new. */
  private splitFor(tx: Tx, id: number, p: V2Plan, cuts: Map<number, number[]>): V2Plan {
    if (!cuts.size) return p;
    for (const [w, at] of cuts) splitWay(tx, w, at);
    const again = planV2(tx.ds, tx.ds.relation(id)!, this.leftHand);
    if ('error' in again) throw new Error(again.error);
    return again;
  }
  async duplicate() {
    if (!(await this.refresh([this.selected!])) || !(await this.readParents(this.selected!))) return;
    const id = await this.edit([this.selected!], 'Duplicate route', tx =>
      duplicateRoute(tx, tx.ds.relation(this.selected!)!),
    );
    if (id !== undefined) {
      this.listed = [...this.listed, id];
      await this.open(id, false, true);
      this.say('This is the copy. The original is unchanged');
    }
  }
  async deleteRoute() {
    const id = this.selected!;
    if (!(await this.refresh([id])) || !(await this.readParents(id))) return;
    const line = masterOf(this.ds, id)?.id;
    if (
      (await this.edit([id], 'Delete route', tx => {
        removeRelation(tx, id);
        return true;
      })) === undefined
    )
      return;
    const m = line === undefined ? undefined : this.ds.relation(line),
      left = isEmptyLine(m);
    // The old route may be wrong for certain while the new one is not clear yet, so what happens to the line is decided apart.
    if (left) await this.open(line!, false, true);
    else if (m) await this.openLine(m, true);
    this.say(
      `Route marked for deletion${left ? '. Its line has no routes now. It stays, unless you delete it too' : this.canSave ? '. Nothing changes in OSM until you save' : ''}`,
    );
  }
  /** Only for a line without routes. */
  async deleteLine(id: number) {
    if (!(await this.refresh([id])) || !(await this.readParents(id)) || !isEmptyLine(this.ds.relation(id))) return;
    if (
      (await this.edit([id], 'Delete line', tx => {
        removeRelation(tx, id);
        return true;
      })) === undefined
    )
      return;
    this.say(`Line marked for deletion${this.canSave ? '. Nothing changes in OSM until you save' : ''}`);
  }
  /** What is ticked, in lines as the list shows them. A route without a line counts as one. */
  get checkedLines(): number {
    return new Set([...this.checked].map(i => masterOf(this.ds, i)?.id ?? i)).size;
  }
  newMaster(ids: number[]) {
    return this.edit(ids, 'Create route_master', tx => createMaster(tx, ids));
  }

  // ---- Many routes at once -------------------------------------------------
  toggleCheck(id: number) {
    const c = new Set(this.checked);
    c.has(id) ? c.delete(id) : c.add(id);
    this.checked = c;
    this.emit();
  }
  checkAll(ids: number[]) {
    this.checked = new Set(ids);
    this.emit();
  }
  private retag(r: OsmRelation, op: TagOp): Tags | null {
    const t = r.tags ?? {};
    if (op.kind !== 'name') return applyTagOp(t, op);
    const name = op.onlyMissing && t.name ? '' : this.suggestName(t, r.id);
    return name && name !== t.name ? { ...t, name } : null;
  }
  previewTags(op: TagOp) {
    return [...this.checked].flatMap(id => {
      const r = this.ds.relation(id),
        after = r && this.retag(r, op);
      return after ? [{ id, before: r.tags ?? {}, after }] : [];
    });
  }
  async bulkTags(op: TagOp) {
    const ids = [...this.checked];
    const n = await this.edit(ids, 'Bulk tag change', tx => {
      let n = 0;
      for (const id of ids) {
        const r = tx.ds.relation(id),
          t = r && this.retag(r, op);
        if (t) {
          tx.tags('relation', id, () => t);
          n++;
        }
      }
      return n;
    });
    if (n !== undefined) this.say(`Changed ${counted(n, 'route')}`);
  }
  bulkFixes() {
    const out = new Map<string, { title: string; routes: number }>();
    for (const id of this.checked)
      for (const i of this.issuesOf(id))
        if (i.fix && i.bulk) {
          const o = out.get(i.code) ?? { title: i.fix.label, routes: 0 };
          o.routes++;
          out.set(i.code, o);
        }
    return out;
  }
  async applyBulkFixes(codes: Set<string>) {
    const ids = [...this.checked];
    const n = await this.edit(
      ids,
      'Bulk fixes',
      tx => ids.filter(id => tx.ds.relation(id) && fixSafe(tx, id, codes) > 0).length,
    );
    if (n !== undefined) this.say(`Fixed ${counted(n, 'route')}`);
  }
  segment(route: number): Leg[] {
    const r = this.ds.relation(route);
    if (!r) return [];
    return traceRoute(this.ds, r).filter(l => this.chosen.has(l.index));
  }
  segmentPlans(route: number): SegmentPlan[] {
    const s = this.segment(route);
    if (!s.length || s.some(l => l.missing) || s.slice(1).some(l => l.gapBefore)) return [];
    const mode = modeOf(this.ds.relation(route)!.tags);
    return this.listed
      .filter(i => i !== route)
      .flatMap(i => {
        const r = this.ds.relation(i);
        return r && modeOf(r.tags).rail === mode.rail ? [planSegment(this.ds, r, s)] : [];
      });
  }
  async shareSegment(route: number, targets: number[]) {
    const s = this.segment(route);
    this.dialog = null;
    const n = await this.edit([route, ...targets], 'Apply shared segment', tx => {
      let n = 0;
      for (const id of targets) {
        const r = tx.ds.relation(id),
          p = r && planSegment(tx.ds, r, s);
        if (p?.ok) {
          applySegment(tx, p, s);
          n++;
        }
      }
      return n;
    });
    if (n !== undefined) this.say(`Segment applied to ${counted(n, 'route')}`);
  }

  // ---- Drafts, sign-in, saving ---------------------------------------------
  /** The page is left to sign in, with the changes kept, so the browser need not ask. */
  leaving = false;
  private saveDraft() {
    if (this.backend.name === 'demo') return;
    store.set(
      'draft:' + this.backend.name,
      this.ds.edits.size
        ? { edits: [...this.ds.edits], origins: [...this.ds.origins], splits: [...this.ds.splitSeen] }
        : null,
    );
  }
  /** Unsaved changes of the last visit are being read. */
  private restoring: Promise<unknown> | null = null;
  private restoreDraft() {
    const d = store.get<{
      edits: [string, OsmElement | null][];
      origins: [string, OsmElement][];
      splits?: [number, Record<number, number>][];
    }>('draft:' + this.backend.name);
    if (!d?.edits?.length) return;
    for (const [k, e] of d.origins) this.ds.base.set(k, e);
    this.ds.origins = new Map(d.origins);
    this.ds.splitSeen = new Map(d.splits ?? []);
    this.ds.edits = new Map(d.edits) as Edits;
    this.ds.reserveIds();
    this.ds.geoRev++;
    this.ds.touch();
    const rel = d.edits.flatMap(([, e]) =>
      e?.type === 'relation' && (isRoute(e.tags) || isRest(e)) ? [e as OsmRelation] : [],
    );
    this.listed = rel.filter(r => !isRest(r)).map(r => r.id);
    this.restoring = new Promise(f => setTimeout(f)).then(() =>
      this.job('Restoring your unsaved changes', async () => {
        const ways = [
          ...new Set(rel.flatMap(r => r.members.filter(m => m.type === 'way' && m.ref > 0).map(m => m.ref))),
        ];
        const nodes = rel.flatMap(r => r.members.filter(m => m.type === 'node' && m.ref > 0).map(m => m.ref));
        this.ds.load(await this.backend.current({ ways }), 'api');
        this.ds.load(
          await this.backend.current({ nodes: [...nodes, ...ways.flatMap(w => this.ds.way(w)?.nodes ?? [])] }),
          'api',
        );
        this.say(`Restored ${this.changes} unsaved changes`);
      }),
    );
  }
  discardAll() {
    this.ds.change('Discard all changes', tx => {
      tx.ds.edits = new Map();
    });
    this.clampSelection();
    this.suits();
    this.saveDraft();
    this.dialog = null;
    this.say('All changes discarded. Undo brings them back');
  }
  blockers() {
    return [...this.ds.edits].flatMap(([k, e]) =>
      e ? apiBlockers(e).map(text => ({ key: k, text, name: e.tags?.name ?? e.tags?.ref ?? k })) : [],
    );
  }
  osc() {
    return toOsc(this.ds);
  }
  async login() {
    this.retry('login');
    try {
      if (!inOwnTab()) this.user = await signIn(this.settings);
      else {
        // The page is left for a while. The map comes back by its address and the changes by the draft, if that could be kept.
        store.set('back', { hash: location.hash, save: this.dialog?.kind === 'save' });
        this.saveDraft();
        this.leaving =
          JSON.stringify(store.get<{ edits: unknown[] }>('draft:' + this.backend.name)?.edits ?? []) ===
          JSON.stringify([...this.ds.edits]);
        await leaveToSignIn(this.settings);
      }
    } catch (e) {
      this.leaving = false;
      this.say((e as Error).message, 'error', 'login');
    }
    this.emit();
  }
  /** The changes stay, and can be worked on again after the next login. */
  logout() {
    signOut(this.settings);
    this.user = null;
    this.onlyLook();
    this.emit();
  }
  /** Ends what only those who may edit can do. */
  private onlyLook() {
    if (!this.mayEdit) {
      this.leaveTool();
      this.editId = null;
      this.stopEdit = null;
      this.offer = null;
      this.chosen = new Set();
      this.checked = new Set();
    }
  }
  /** False while the server is for viewing only. */
  get canSave() {
    return this.backend.name === 'demo' || canSave(this.settings);
  }
  get profile() {
    return `${SERVERS[this.settings.server].web}/user/${encodeURIComponent(this.user?.name ?? '')}`;
  }
  get canSignIn() {
    return !!this.settings.clientId[this.settings.server];
  }
  saveSettings(s: Settings) {
    const moved = s.server !== this.settings.server;
    this.retry('settings');
    if (moved && this.ds.edits.size)
      return this.say('Save or discard your changes before switching servers', 'error', 'settings');
    if ((s.maybe !== false) !== this.showMaybe) this.inPanel = null;
    this.settings = s;
    store.set('settings', s);
    this.issues.clear();
    this.dialog = null;
    if (moved || this.backend.name !== 'demo') {
      if (moved) this.connect();
      else {
        this.backend = s.server === 'sandbox' ? new SandboxBackend(s) : new LiveBackend(s);
        whoAmI(s)
          .then(u => {
            this.user = u;
            this.emit();
          })
          .catch(() => {});
      }
    }
    this.onlyLook();
    this.emit();
  }
  get lastSaved() {
    return this.lastChangeset;
  }

  /** An upload whose answer got lost, and a mark of what was in it. Kept in the browser like the changes themselves. */
  private get unsure() {
    return store.get<{ changeset: number; mark: number }>('sent:' + this.backend.name);
  }
  private set unsure(u: { changeset: number; mark: number } | null) {
    if (this.backend.name !== 'demo') store.set('sent:' + this.backend.name, u);
  }
  private mark() {
    let h = 0;
    for (const c of toOsc(this.ds)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
    return h;
  }
  /** Looks whether an upload without an answer has arrived after all. True when there is nothing left to save. */
  private async arrivedBefore(): Promise<boolean> {
    const u = this.unsure;
    if (!u) return false;
    const there = await this.backend.arrived?.(u.changeset),
      same = u.mark === this.mark();
    this.unsure = null;
    if (!there) return false;
    if (!same)
      throw new Error(
        `Your last save did arrive in OSM, as changeset ${u.changeset}, but you have changed more since. Look through the changes before you save again, or things may be added twice`,
      );
    const keys = [...this.ds.edits.keys()],
      old = (t: string) =>
        keys
          .filter(k => k[0] === t)
          .map(k => Number(k.slice(1)))
          .filter(i => i > 0);
    this.ds.forgetEdits();
    this.askedUses.clear();
    this.suited = null;
    this.leaveTool();
    this.saveDraft();
    this.dialog = null;
    this.lastChangeset = String(u.changeset);
    try {
      this.ds.load(await this.backend.current({ nodes: old('n'), ways: old('w'), relations: old('r') }), 'api');
      this.keepEmptied(old('r'));
    } catch {
      /* read again when they are opened or fetched */
    }
    this.listed = this.listed.filter(i => this.ds.relation(i));
    this.checked = new Set([...this.checked].filter(i => this.ds.relation(i)));
    this.clampSelection();
    if (this.selected === null) this.editId = null;
    this.views = [];
    this.loadedView = null;
    this.say(
      `Saved as changeset ${u.changeset}. New routes show up in the list once the area is fetched again, which can take a few minutes`,
    );
    return true;
  }

  async save(comment: string, source: string) {
    if (this.blockers().length || !this.canSave || rerouted(this.ds).length) return;
    const result = await this.job('Checking for changes by others', async () => {
      if (await this.arrivedBefore()) return null;
      const ids = { nodes: [] as number[], ways: [] as number[], relations: [] as number[] };
      for (const k of this.ds.edits.keys()) {
        const id = Number(k.slice(1));
        if (id > 0) (k[0] === 'n' ? ids.nodes : k[0] === 'w' ? ids.ways : ids.relations).push(id);
      }
      this.ds.load(await this.backend.current(ids), 'api');
      // Points that others have added to these roads.
      const points = [
        ...new Set(
          ids.ways.flatMap(i => {
            const w = this.ds.base.get(keyOf('way', i));
            return w?.type === 'way' ? (w.nodes ?? []) : [];
          }),
        ),
      ].filter(n => !this.ds.base.has(keyOf('node', n)));
      if (points.length) this.ds.load(await this.backend.current({ nodes: points }), 'api');
      // Has anyone put a road we split into another relation meanwhile? Then that relation needs the pieces too.
      const split = [...this.ds.origins.values()]
        .filter((o): o is OsmWay => o.type === 'way' && (piecesOf(this.ds, o)?.length ?? 0) > 1)
        .map(o => o.id);
      if (split.length) {
        await loadParents(this.backend, this.ds, split, true);
        await loadNeighbours(this.backend, this.ds, split);
      }
      const list = rebase(this.ds);
      if (!list.length && split.length) this.ds.change('Repair relations changed meanwhile', tx => repairLate(tx));
      this.saveDraft();
      if (list.length) {
        this.dialog = { kind: 'conflicts', list };
        return null;
      }
      if (!this.changes) {
        this.dialog = null;
        this.clampSelection();
        this.say('Nothing is left to save: someone else has already made the same changes');
        return null;
      }
      this.busy = 'Saving to OSM';
      this.emit();
      if (this.backend instanceof DemoBackend) return this.backend.accept(this.ds.edits);
      return this.backend
        .upload(
          c => toOsc(this.ds, c),
          {
            created_by: 'TREdi 0.1',
            comment,
            source,
            imagery_used: this.layersUsed.join(';'),
            locale: navigator.language,
          },
          signedFetch(this.settings),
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
    for (const [k, e] of this.ds.edits) {
      this.askedUses.delete(k);
      for (const x of [e, this.ds.base.get(k)])
        if (x?.type === 'relation') for (const m of x.members) this.askedUses.delete(keyOf(m.type, m.ref));
    }
    const mine = [...this.ds.edits.keys()].filter(k => k[0] === 'r').map(k => Number(k.slice(1)));
    const ids = commitUpload(this.ds, result.rows),
      real = (i: number) => ids.get('r' + i) ?? i;
    this.keepEmptied(mine.map(real));
    this.viewIds = [...new Set([...this.viewIds, ...this.listed.filter(i => i < 0).map(real)])];
    this.listed = this.listed.map(real).filter(i => this.ds.relation(i));
    this.checked = new Set([...this.checked].map(real));
    if (this.editId !== null) this.editId = real(this.editId);
    if (this.selected !== null) this.selected = real(this.selected);
    this.clampSelection();
    this.suited = null;
    this.dialog = null;
    this.lastChangeset = String(result.changeset);
    store.set('imagery-used', null);
    this.saveDraft();
    this.say(
      this.backend.name === 'demo'
        ? 'Saved in this sample only. Nothing was sent to OSM'
        : `Saved as changeset ${result.changeset}`,
    );
  }
  settle(c: Conflict, side: 'mine' | 'theirs') {
    resolve(this.ds, c, side, this.dialog?.kind === 'conflicts' ? this.dialog.list.filter(x => x !== c) : []);
    if (this.dialog?.kind === 'conflicts') {
      const list = this.dialog.list.filter(x => x !== c);
      this.dialog = list.length ? { kind: 'conflicts', list } : { kind: 'save' };
    }
    this.clampSelection();
    this.saveDraft();
    this.emit();
  }
  stopNodes(): OsmNode[] {
    return ([...this.ds.all('node')] as OsmNode[]).filter(
      n => n.tags && (isPlatformTags(n.tags) || isStopTags(n.tags)),
    );
  }
}
const nameOf = (type: OsmElement['type'], t?: Tags) =>
  label(t) ?? (type === 'way' ? 'an unnamed road' : 'an unnamed stop');
/** "no u turn", or the kind of relation when it says no more. */
const ruleOf = (t: Tags = {}) =>
  (Object.entries(t).find(([k]) => /^restriction(:|$)/.test(k))?.[1] ?? t.type ?? 'turn rule').replace(/_/g, ' ');
/** "3 routes, 1 turn restriction, 1 boundary": what else a road belongs to. */
const wholeRoad = (t?: Tags) => `${label(t) ?? 'A split road'} is`;
function usesOf(rs: OsmRelation[]): string {
  const names: Record<string, string> = {
      public_transport: 'stop area',
      route_master: 'route_master',
      restriction: 'turn restriction',
      multipolygon: 'area',
      route: 'route',
      boundary: 'boundary',
    },
    n = new Map<string, number>();
  for (const r of rs) {
    if (isRest(r)) continue;
    const t = r.tags?.type ?? 'other',
      k = names[t] ?? (t === 'other' ? 'other relation' : `“${t}” relation`);
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n].map(([k, c]) => `${c} ${c === 1 ? k : k.endsWith('y') ? k.slice(0, -1) + 'ies' : k + 's'}`).join(', ');
}

export { colorOf, masterOf };
