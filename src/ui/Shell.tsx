import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { repeatsOf } from '../model/repeats';
import { isClosed, isRing, traceRoute } from '../model/trace';
import { placeLinks } from '../osm/backend';
import { keyOf, type LonLat } from '../osm/types';
import { Dialogs } from './Dialogs';
import { press } from './keys';
import { LayersMenu } from './Layers';
import { label, languageName } from './lang';
import { MapView, type Pick } from './map';
import { Chevron, CROSS, count, HELP, INFO, icon, Sign, Spinner, useApp } from './parts';
import { pageName } from './RouteItem';
import { RouteList } from './RouteList';
import { finish, RoutePanel } from './RoutePanel';
import {
  DrivePanel,
  driveKey,
  LoopPanel,
  loopKey,
  OfferPanel,
  PickPanel,
  ReplaceOffer,
  ReplacePanel,
  ReroutePanel,
  SplitPanel,
} from './Start';
import { startTips } from './tips';

const UNDO = icon('M7.500 4 3.500 8l4 4M3.500 8h8.500a4.300 4.300 0 0 1 0 8.600H8'),
  REDO = icon('M12.500 4l4 4-4 4M16.500 8H8a4.300 4.300 0 0 0 0 8.600h4');
// "language" from Heroicons (MIT)
const LANGUAGE = icon(
  'm10.500 21 5.250-11.250L21 21m-9-3h7.500M3 5.621a48.474 48.474 0 0 1 6-.371m0 0c1.120 0 2.233.038 3.334.114M9 5.250V3m3.334 2.364C11.176 10.658 7.690 15.080 3 17.502m9.334-12.138c.896.061 1.785.147 2.666.257m-4.589 8.495a18.023 18.023 0 0 1-3.827-5.802',
  24,
);
const GEAR = (() => {
  // eight teeth around a hub
  const p: string[] = [];
  for (let i = 0; i < 8; i++)
    for (const [a, r] of [
      [-15, 6],
      [-9, 8],
      [9, 8],
      [15, 6],
    ] as const) {
      const t = ((i * 45 + a) * Math.PI) / 180;
      p.push(`${(10 + r * Math.sin(t)).toFixed(2)} ${(10 - r * Math.cos(t)).toFixed(2)}`);
    }
  return icon(`M${p.join('L')}ZM12.600 10a2.600 2.600 0 1 1-5.200 0 2.600 2.600 0 0 1 5.200 0Z`);
})();
const HINT = {
  split: 'Click the road where it should be split. Yellow points are intersections',
  loop: 'Click the two places where the loop should be split. Yellow points are intersections',
  second: 'Click the second place, or the first one again to choose another',
  newstop: 'Click where the new platform should be',
};

/** Always usable: before any route is read it offers English and the languages of the browser. */
function LanguageMenu({ app }: { app: App }) {
  const menu = useRef<HTMLDivElement>(null),
    own = navigator.languages.map(l => l.split('-')[0]);
  const found = app.languages(),
    all = ['', ...new Set([...found, ...(app.lang ? [app.lang] : []), 'en', ...own])];
  const name = (l: string) => (l ? languageName(l) : 'Local language');
  return (
    <>
      <button
        className={'quiet icon' + (app.lang ? ' set' : '')}
        popoverTarget="languages"
        aria-label="Language of names"
        data-tip={`Language of names\n${name(app.lang)}`}
        data-key="L"
      >
        {LANGUAGE}
      </button>
      <div id="languages" className="menu" popover="auto" ref={menu}>
        <p>Show names in</p>
        {all.map(l => (
          <button
            key={l}
            aria-pressed={app.lang === l}
            onClick={() => {
              app.setLanguage(l);
              menu.current?.hidePopover();
            }}
          >
            {name(l)}
            {l && !found.includes(l) && <small>no names here yet</small>}
          </button>
        ))}
      </div>
    </>
  );
}

/** Who is signed in: the picture from OSM, or without one the first letter of the name. */
function Account({ app }: { app: App }) {
  const menu = useRef<HTMLDivElement>(null),
    name = app.user!.name,
    [bad, setBad] = useState<string | null>(null),
    picture = app.user!.picture;
  return (
    <>
      <button
        className="avatar"
        popoverTarget="account"
        aria-label={`Account of ${name}`}
        data-tip={`${name}\nSigned in to ${app.backend.name === 'sandbox' ? 'the practice server' : 'OpenStreetMap'}`}
      >
        {picture && picture !== bad ? (
          <img src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBad(picture)} />
        ) : (
          [...name][0]?.toUpperCase()
        )}
      </button>
      <div id="account" className="menu" popover="auto" ref={menu}>
        <p>{name}</p>
        <a href={app.profile} target="_blank" rel="noreferrer" onClick={() => menu.current?.hidePopover()}>
          Open OSM profile
        </a>
        <button
          className="danger"
          onClick={() => {
            menu.current?.hidePopover();
            app.logout();
          }}
        >
          Log out
        </button>
      </div>
    </>
  );
}

export function Shell({ app, demo }: { app: App; demo: boolean }) {
  useApp(app);
  const el = useRef<HTMLDivElement>(null),
    view = useRef<MapView | null>(null),
    keys = useRef({ alt: false, shift: false });
  const [menu, setMenu] = useState<Pick | null>(null);
  const place = app.stopEdit,
    addStop = async (at: LonLat) => {
      const id = await app.addNewStop(at);
      if (id === undefined) return;
      app.set({ stopEdit: { type: 'node', id, at, made: true } });
      app.moves.start();
    };

  useEffect(() => {
    const onPick = (p: Pick) => {
      if (app.asking) return;
      app.stopEdit = null;
      setMenu(null);
      // The picture may lag a moment behind, and still show a stop that has just been taken out.
      if (p.member !== undefined && p.stop) {
        const m = app.route?.members[p.member];
        if (app.route && (m?.type !== p.stop.type || m.ref !== p.stop.id)) p = { ...p, member: undefined };
      }
      if (app.tool === 'newstop') return void addStop(p.lonlat);
      if (app.tool === 'drive') {
        if (p.drive) {
          p.drive.key === 'join'
            ? app.rerouting.rejoin()
            : p.drive.key === 'stay'
              ? app.loops.endAhead()
              : app.driveOn(p.drive.key, p.drive.edges);
          return;
        }
        if (!app.drive?.reroute) return;
      }
      if (app.tool === 'pick') {
        if (p.stop && p.member === undefined) {
          const n = app.ds.node(p.stop.id);
          app.pick(p.stop.type, p.stop.id, n ? [n.lon, n.lat] : p.lonlat);
        } else if (p.way) app.pick('way', p.way, p.lonlat);
        return;
      }
      if (app.tool === 'split') {
        if (p.split !== undefined) app.splitAt(p.split);
        return;
      }
      if (app.tool === 'loop') {
        if (typeof p.split === 'number') app.loops.point(p.split);
        else if (p.drive) p.drive.key === 'stay' ? app.loops.stay() : app.loops.take(p.drive.key);
        return;
      }
      if (keys.current.shift && app.route) {
        if (!app.mayEdit) return;
        if (!app.editing)
          return app.say(
            app.editMode ? 'Choose a variant to change its stops and roads' : 'Press Edit to change this route',
          );
        // Only what is in the route counts here, so a stop beside its road does not get in the way.
        // The route itself is asked as well as the picture, which may lag a moment behind the last click.
        const has = (type: string, id?: number) => app.route!.members.some(m => m.type === type && m.ref === id),
          o = p.own.find(x => x.way === p.way) ?? p.own[0];
        if (p.stop && (p.member !== undefined || has(p.stop.type, p.stop.id)))
          app.touchOff(p.stop.type, p.stop.id, p.member);
        else if (o && has('way', o.way)) app.touchOff('way', o.way, o.index);
        else if (has('way', p.way)) app.touchOff('way', p.way!);
        else if (p.stop || p.way) app.say('That is not in this route');
        return;
      }
      if (p.member !== undefined) {
        // Another click on the number of a stop that is in the route twice goes on to its next place.
        const on = app.picks.includes(p.member) && app.route ? repeatsOf(app.route).get(p.member) : undefined;
        return app.set({
          member: on ? on.all[on.nth % on.all.length] : p.member,
          single: null,
          chosen: new Set(),
          picked: null,
        });
      }
      if (p.stop) {
        const n = app.ds.node(p.stop.id);
        app.touch(p.stop.type, p.stop.id, n ? [n.lon, n.lat] : p.lonlat, keys.current.alt);
        return;
      }
      if (p.way) {
        app.touch('way', p.way, p.lonlat, keys.current.alt, p.own.find(x => x.way === p.way)?.index);
        return;
      }
      if (app.picked) app.unpick();
      if (p.road !== undefined) {
        if (!app.editing) app.set({ member: null, chosen: new Set() });
        app.pick('way', p.road, p.lonlat);
      } else if (app.member !== null || app.chosen.size) app.set({ member: null, chosen: new Set() });
    };
    const v =
      (view.current =
      (window as any).mapView =
        new MapView(
          el.current!,
          app,
          onPick,
          demo ? { center: [0, 0], zoom: 14 } : { center: [44.7995, 41.7151], zoom: 12.5 },
          demo,
          p => {
            app.stopEdit = null;
            setMenu(
              !app.asking &&
                (app.mayEdit || app.backend.name !== 'demo') &&
                (app.tool === 'none' || app.tool === 'pick')
                ? p
                : null,
            );
          },
        ));
    v.map.on('movestart', () => setMenu(null));
    v.map.once('load', () => app.openLink());
    const off = app.subscribe(() => v.render()),
      noTips = startTips();
    const click = (e: MouseEvent) => {
      keys.current = { alt: e.altKey, shift: e.shiftKey };
    };
    el.current!.addEventListener('mousedown', click, true);
    const key = (e: KeyboardEvent) => {
      if (app.asking) {
        // Only the question and the map take keys. The focus may be on the map after it was moved.
        const own = (e.target as HTMLElement).closest?.('button,a');
        if (e.key === 'Escape' || (e.key === 'Enter' && !own)) {
          e.preventDefault();
          if (!e.repeat) app.asking.answer(e.key === 'Enter');
        } else if ((e.ctrlKey || e.metaKey) && ['KeyS', 'KeyZ', 'KeyY'].includes(e.code)) e.preventDefault();
        return;
      }
      if (e.key === 'Escape' && document.querySelector('.menu:popover-open, .more, .options')) return; // closes the menu only
      const mod = e.ctrlKey || e.metaKey;
      // Ctrl + S is Done. The page itself is nothing to save, so the browser's own dialog never opens.
      if (e.code === 'KeyS' && mod && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (app.editMode && !app.dialog) finish(app);
        return;
      }
      if (driveKey(app, e) || loopKey(app, e)) return;
      // By the place of the key, so that it works with any keyboard layout. In a text field on a Mac, Ctrl + E goes to the end of the line.
      const typing = (e.target as HTMLElement).closest?.('input:not([type=checkbox]),textarea');
      if (
        e.code === 'KeyE' &&
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        app.route &&
        !app.dialog &&
        !(typing && /Mac|iP/.test(navigator.platform) && e.ctrlKey)
      ) {
        e.preventDefault();
        if (!app.editMode && app.mayEdit) app.setEditing(true);
        return;
      }
      if (press(app, e)) return;
      if ((e.target as HTMLElement).closest?.('input,textarea,[role=combobox],dialog')) return;
      const k = e.key.toLowerCase();
      if (mod && !app.mayEdit && 'zy'.includes(k)) return;
      if (mod && k === 'z') {
        e.preventDefault();
        e.shiftKey ? app.redo() : app.undo();
      } else if (mod && k === 'y') {
        e.preventDefault();
        app.redo();
      } else if (e.code === 'KeyN' && !mod && !e.shiftKey && !e.altKey && app.tool === 'none') {
        e.preventDefault();
        app.setTool('pick');
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        app.editing &&
        !app.dialog &&
        (app.member !== null || app.chosen.size)
      ) {
        e.preventDefault();
        app.remove(app.chosen.size ? [...app.chosen] : app.picks);
      } else if (e.key === 'Escape') {
        if (document.querySelector('.context')) return setMenu(null);
        app.stopEdit = null;
        if (app.tool !== 'none') app.setTool('none');
        else if (app.picked) app.unpick();
        else if (app.member !== null || app.chosen.size) app.set({ member: null, chosen: new Set() });
        else if (app.editMode) app.setEditing(false);
        else app.open(null);
      }
    };
    const leave = (e: BeforeUnloadEvent) => {
      if (!demo && app.ds.edits.size && !app.leaving) e.preventDefault();
    };
    // Back from the sign-in page without signing in: the browser may show this page as it was left.
    const shown = () => {
      app.leaving = false;
    };
    // The tab that is looked at goes on, unless something is being edited in the other one.
    const looked = () => {
      if (!document.hidden) app.tabs.sync();
    };
    window.addEventListener('focus', looked);
    document.addEventListener('visibilitychange', looked);
    window.addEventListener('pageshow', shown);
    window.addEventListener('keydown', key, true);
    window.addEventListener('beforeunload', leave);
    return () => {
      off();
      noTips();
      window.removeEventListener('focus', looked);
      document.removeEventListener('visibilitychange', looked);
      window.removeEventListener('pageshow', shown);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('beforeunload', leave);
      v.map.remove();
    };
  }, []);

  const login = () => (app.canSignIn ? app.login() : app.set({ dialog: { kind: 'settings' } }));
  const picking = app.tool === 'pick' || !!app.picked;
  const n = app.saving.changes,
    stepBack = app.lastLaid ? 'Add roads' : app.ds.past.at(-1)?.label,
    stepOn = app.ds.future.at(-1)?.label;
  return (
    <div className={'app' + (app.route ? ' has-route' : '') + (app.asking ? ' asking' : '')}>
      <header className="top" inert={!!app.asking}>
        <div>
          <h1>TREdi</h1>
          {demo && <span className="tag">Sample town, not real data</span>}
          {app.backend.name === 'sandbox' && <span className="tag">Practice server</span>}
        </div>
        {app.mayEdit ? (
          <div>
            <button
              className="quiet icon"
              disabled={!stepBack}
              onClick={() => app.undo()}
              aria-label="Undo"
              data-tip={stepBack ? `Undo\n${stepBack}` : 'Undo'}
              data-key="Ctrl + Z"
            >
              {UNDO}
            </button>
            <button
              className="quiet icon"
              disabled={!stepOn}
              onClick={() => app.redo()}
              aria-label="Redo"
              data-tip={stepOn ? `Redo\n${stepOn}` : 'Redo'}
              data-key="Ctrl + Shift + Z"
            >
              {REDO}
            </button>
            <button
              className="main go"
              disabled={!n}
              onClick={() => app.saving.review()}
              data-tip="Review changes"
              data-key="Ctrl + Enter"
            >
              {n ? `Review ${count(n, 'change')}` : 'No changes'}
            </button>
          </div>
        ) : (
          <div>
            {app.tabs.elsewhere && app.allowed ? (
              <>
                <span className="elsewhere">Editing in another tab</span>
                <button
                  className="main"
                  data-tip={'Continue here\nWith the same changes. The other tab can then only look'}
                  onClick={() => app.tabs.claim(true)}
                >
                  Continue here
                </button>
              </>
            ) : (
              n > 0 && (
                <button
                  className="main"
                  data-tip="Your changes are kept in this browser. Log in to go on with them"
                  onClick={login}
                >
                  {count(n, 'unsaved change')}
                </button>
              )
            )}
          </div>
        )}
        <div>
          <button
            className="quiet icon"
            onClick={() => app.set({ dialog: { kind: 'settings' } })}
            aria-label="Settings"
            data-tip="Settings"
            data-key="Ctrl + ,"
          >
            {GEAR}
          </button>
          <LanguageMenu app={app} />
          <button
            className="quiet icon"
            onClick={() => app.set({ dialog: { kind: 'help' } })}
            aria-label="Help"
            data-tip="Help"
          >
            {HELP}
          </button>
          <button
            className="quiet icon"
            onClick={() => app.set({ dialog: { kind: 'about' } })}
            aria-label="About TREdi"
            data-tip="About TREdi"
          >
            {INFO}
          </button>
          {!demo && app.canSave && (
            <span className="who">
              {app.user ? (
                <Account app={app} />
              ) : (
                <button className="quiet" onClick={login}>
                  Log in
                </button>
              )}
            </span>
          )}
        </div>
      </header>
      <RouteList app={app} covered={picking || !!app.asking} />
      {picking && !app.asking && <PickPanel app={app} />}
      <main>
        <div className="map" ref={el} />
        <div className="atop">
          {app.saving.failed && n > 0 && (
            <div className="unkept" role="alert">
              <Sign of="error" />
              <span>
                <b>Your latest changes are not kept in this browser.</b> There is no room for them. Save them to OSM or
                download the file before you close this tab.
              </span>
              <button onClick={() => app.saving.review()}>Review</button>
            </div>
          )}
          {!app.asking && (app.tool === 'split' || app.tool === 'newstop') && (
            <div className="hint">
              <span>
                {
                  HINT[
                    app.tool === 'split' && app.ds.way(app.splitting!) && isClosed(app.ds.way(app.splitting!)!)
                      ? app.firstCut === null
                        ? 'loop'
                        : 'second'
                      : app.tool
                  ]
                }
              </span>
              <button onClick={() => app.setTool('none')}>Done</button>
            </div>
          )}
          {!app.asking && <Fetch app={app} />}
        </div>
        {app.asking ? (
          <SplitPanel app={app} d={app.asking} />
        ) : app.loops.current ? (
          <LoopPanel app={app} l={app.loops.current} />
        ) : app.drive ? (
          <DrivePanel app={app} />
        ) : app.rerouting.rest && app.tool === 'none' ? (
          <ReroutePanel app={app} />
        ) : app.replacing.now ? (
          <ReplacePanel app={app} s={app.replacing.now} />
        ) : app.suggestions.offer && !app.dialog ? (
          <OfferPanel app={app} />
        ) : (
          app.replacing.offer && !app.dialog && <ReplaceOffer app={app} />
        )}
        {app.editing && !app.asking && app.tool === 'none' && !app.busy && !app.reading && (
          <div className="reading">
            {matchMedia('(hover: none)').matches ? (
              app.closeUp ? (
                <>
                  <b>Tap</b> a stop or road to add it, or tap one of the route to remove it in the panel
                </>
              ) : (
                'Zoom in to add stops and roads'
              )
            ) : app.closeUp ? (
              <>
                <b>Click</b> a stop or road to add it, <b>Shift + click</b> to remove it
              </>
            ) : (
              <>
                <b>Shift + click</b> removes a stop or road. Zoom in to add them
              </>
            )}
          </div>
        )}
        {menu && (
          <ContextMenu
            app={app}
            p={menu}
            close={() => setMenu(null)}
            onStop={() => {
              // Close enough to put it beside the right road.
              if (app.view().zoom >= 16) return addStop(menu.lonlat);
              const m = view.current!.map;
              m.once('moveend', () => addStop(menu.lonlat));
              m.easeTo({ center: menu.lonlat, zoom: 16.5, duration: 400 });
            }}
          />
        )}
        {place && view.current && app.ds.get(keyOf(place.type, place.id)) && (
          <StopEditor
            key={place.type + place.id}
            app={app}
            stop={place}
            at={view.current.map.project(app.moves.now ?? place.at)}
          />
        )}
        {app.layersOpen && <LayersMenu app={app} />}
        <div className="toasts" aria-live="polite">
          {app.toasts.map(t => (
            <div key={t.id} className={t.tone}>
              <Sign of={t.tone} />
              <span>
                {t.text}
                {app.canReload(t) && (
                  <button className="again" onClick={() => app.reloadAreas()}>
                    Try again
                  </button>
                )}
                {app.session.canBringBack(t) && (
                  <button className="again" onClick={() => app.session.bringBack()}>
                    Undo
                  </button>
                )}
              </span>
              <button className="quiet icon" onClick={() => app.dismiss(t.id)} aria-label="Dismiss">
                {CROSS}
              </button>
            </div>
          ))}
        </div>
      </main>
      {app.route && <RoutePanel app={app} r={app.route} />}
      <Dialogs app={app} />
    </div>
  );
}
/** One place for fetching: what can be fetched for this view, or what is being fetched now. */
function Fetch({ app }: { app: App }) {
  const can = app.fetching;
  if (app.busy || app.waiting || app.reading)
    return (
      <div className="fetch" role="status">
        <Spinner />
        {app.busy ?? (app.waiting ? 'Fetching routes' : 'Fetching streets')}
        <button className="quiet icon" onClick={() => app.cancel()} aria-label="Cancel" data-tip="Cancel">
          {CROSS}
        </button>
      </div>
    );
  if (app.tool !== 'none' || can === 'have' || can === 'soon') return null;
  return can === 'far' ? (
    <div className="fetch off">Zoom in to fetch routes</div>
  ) : (
    <button className="fetch main" data-tip="Show routes in this area" data-key="S" onClick={() => app.loadView()}>
      Show routes in this area
    </button>
  );
}
const popAt = (p: { x: number; y: number }) => ({
  left: `min(${p.x + 8}px, calc(100% - 290px))`,
  top: `min(${p.y + 8}px, calc(100% - 260px))`,
});

/** The stop or road at the point of a click, and a link to it. */
const elementAt = (p: Pick) => p.stop ?? (p.way !== undefined ? { type: 'way' as const, id: p.way } : null);
const linkAt = (app: App, p: Pick) => {
  const on = elementAt(p);
  return on && app.linkToElement(on.type, on.id);
};
/** What can be done at the point of a right click or a long press. Someone who is not logged in can copy a link, or open the place elsewhere. */
function ContextMenu({ app, p, close, onStop }: { app: App; p: Pick; close: () => void; onStop: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    el.current?.querySelector('button')?.focus({ preventScroll: true });
    const out = (e: Event) => {
      if (!(e.target as Element).closest?.('.context')) close();
    };
    setMore(false);
    window.addEventListener('pointerdown', out, true);
    return () => window.removeEventListener('pointerdown', out, true);
  }, [p]);
  const on = elementAt(p),
    may = app.mayEdit,
    url = linkAt(app, p),
    page = on && app.pageOf(on.type, on.id),
    there = placeLinks(p.lonlat, app.view().zoom, app.backend.name, on ?? undefined);
  // The editors stand beside their line of the menu, or under it where there is no room for that.
  const [more, setMore] = useState(false),
    beside = innerWidth > 640,
    row = useRef<HTMLButtonElement>(null),
    [spot, setSpot] = useState({ left: p.at.x + 2, top: p.at.y + 2, side: 0, down: 0 });
  useLayoutEffect(() => {
    const e = el.current!,
      box = e.parentElement!.getBoundingClientRect(),
      left = Math.max(6, Math.min(p.at.x + 2, box.width - e.offsetWidth - 6)),
      top = Math.max(6, Math.min(p.at.y + 2, box.height - e.offsetHeight - 6)),
      right = left + e.offsetWidth;
    setSpot({
      left,
      top,
      side: right + 176 > box.width ? left - 174 : right - 2,
      down: Math.min(top + (row.current?.offsetTop ?? 0) - e.scrollTop - 6, box.height - 90),
    });
  }, [p, more]);
  // The pass that was clicked, or the selected one when the route uses this road more than once.
  const own = app.onLine ? [] : p.own.filter(o => o.way === p.way).map(o => o.index),
    pass = own.find(i => i === app.member) ?? own[0],
    last = app.route && traceRoute(app.ds, app.route).at(-1)?.index;
  const item = (text: string, f: () => void) => (
    <button
      role="menuitem"
      onClick={() => {
        close();
        f();
      }}
    >
      {text}
    </button>
  );
  const road = p.stop || p.way === undefined ? undefined : app.ds.way(p.way),
    n = road?.nodes.length ?? 0;
  const walk = (e: KeyboardEvent) => {
    const all = [...document.querySelectorAll<HTMLElement>('.context :is(button:not(:disabled),a)')],
      i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    }
  };
  const unsaved = app.saving.changes > 0 ? '. Changes that are not saved yet are not there' : '',
    editors = (
      <>
        {there.map(l => (
          <a
            key={l.name}
            role="menuitem"
            href={l.url}
            target="_blank"
            rel="noreferrer"
            data-tip={`${l.name === 'JOSM' ? 'JOSM has to be running with Remote Control on' : 'Opens the editor of openstreetmap.org'}${unsaved}`}
            onClick={e => {
              close();
              if (l.name !== 'JOSM') return;
              e.preventDefault();
              app.askJosm(l.url);
            }}
          >
            in {l.name}
          </a>
        ))}
      </>
    );
  const menu = (
    <div
      className="pop context"
      role="menu"
      ref={el}
      style={{ left: spot.left, top: spot.top }}
      onKeyDown={e => walk(e.nativeEvent)}
      onContextMenu={e => e.preventDefault()}
    >
      {on && (
        <p className="what">
          {label(app.ds.get(keyOf(on.type, on.id))?.tags) ?? (p.stop ? 'Unnamed stop' : 'Unnamed road')}
        </p>
      )}
      {/* First what is done to the road or stop itself, then what is done to a route. Only what can be done here and now. */}
      {may && p.stop && item('Edit stop', () => app.editStop(p.stop!.type, p.stop!.id))}
      {may && n > 1 && (!isClosed(road!) || isRing(road!)) && item('Split', () => app.startSplit(p.way!))}
      {url && item('Copy link', () => app.copyLink(url))}
      {page && (
        <a role="menuitem" href={page} target="_blank" rel="noreferrer" onClick={close}>
          {pageName(app)}
        </a>
      )}
      {may && on && <hr />}
      {may &&
        road &&
        pass !== undefined &&
        !app.rerouting.rest &&
        pass !== last &&
        item('Reroute from here', () => app.rerouting.start(pass))}
      {may &&
        on &&
        item('New route from here', () => {
          const n = on.type === 'node' ? app.ds.node(on.id) : undefined;
          app.newRoute({ type: on.type, id: on.id, at: n ? [n.lon, n.lat] : p.lonlat });
        })}
      {may && !on && item('Add new stop', onStop)}
      {!on && !app.closeUp && <p>Zoom in to choose a single road or stop</p>}
      {there.length > 0 && (
        <>
          {(may || on) && <hr />}
          <button
            ref={row}
            role="menuitem"
            className="into"
            aria-haspopup="menu"
            aria-expanded={more}
            onPointerEnter={e => e.pointerType === 'mouse' && beside && setMore(true)}
            onClick={() => setMore(!more || beside)}
          >
            Open location
            <Chevron up={more && !beside} />
          </button>
          {more && !beside && editors}
        </>
      )}
    </div>
  );
  return (
    <>
      {menu}
      {more && beside && (
        <div
          className="pop context beside"
          role="menu"
          aria-label="Open location"
          style={{ left: spot.side, top: spot.down }}
          onKeyDown={e => walk(e.nativeEvent)}
        >
          {editors}
        </div>
      )}
    </>
  );
}

/** How the stop can be moved. One that is a point of a way either stays in it or is taken out first. */
function Place({ app }: { app: App }) {
  const { place, along } = app.moves;
  if (!place) return null;
  if (place === 'way' && !along)
    return (
      <div className="row ways-out">
        <button
          type="button"
          data-tip="Drag the stop to another place on the same road"
          onClick={() => {
            app.moves.along = true;
            app.emit();
          }}
        >
          Move along the way
        </button>
        <button
          type="button"
          data-tip="Make the stop a point of its own, which can be placed beside the road"
          onClick={() => app.moves.detach()}
        >
          Detach from the way
        </button>
      </div>
    );
  return (
    <small>{place === 'free' ? 'Drag the stop on the map to move it' : 'Drag the stop along the way to move it'}</small>
  );
}

/** Rename or delete a stop. A new one is on the map already, so for it this only asks the name. */
function StopEditor({
  app,
  stop: { type, id, made },
  at,
}: {
  app: App;
  stop: NonNullable<App['stopEdit']>;
  at: Pick['at'];
}) {
  const tags = app.ds.get(keyOf(type, id))?.tags ?? {},
    keys = ['name', ...(app.lang ? [`name:${app.lang}`] : [])];
  const [names, setNames] = useState(() => Object.fromEntries(keys.map(k => [k, tags[k] ?? '']))),
    [ask, setAsk] = useState<'checking' | { inRoad: boolean; others: string } | null>(null);
  const save = () => {
      app.nameStop(type, id, Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.trim()])));
    },
    close = () => app.set({ stopEdit: null });
  const remove = async () => {
    setAsk('checking');
    const uses = await app.stopUses(type, id);
    if (app.stopEdit?.id !== id) return; // closed meanwhile
    if (uses?.others) setAsk(uses);
    else {
      setAsk(null);
      if (uses) app.deleteStop(type, id);
    }
  };
  return (
    <form
      className={'pop stop-edit' + (app.moves.at ? ' moving' : '')}
      style={popAt(at)}
      onSubmit={e => {
        e.preventDefault();
        save();
        close();
      }}
    >
      {keys.map((k, i) => (
        <div key={k} className="field">
          <label htmlFor={'stop-' + k}>
            {i ? `Name, ${languageName(app.lang)}` : made ? 'Name of the new stop' : 'Name of the stop'}
          </label>
          <input
            id={'stop-' + k}
            autoFocus={!i}
            autoComplete="off"
            value={names[k]}
            onChange={e => setNames({ ...names, [k]: e.target.value })}
            onBlur={save}
            placeholder="Leave empty if unknown"
          />
        </div>
      ))}
      <Place app={app} />
      {ask && ask !== 'checking' ? (
        <>
          <p role="alert">
            Also used by {ask.others}. Deleting takes it out of {/^1 [^,]*$/.test(ask.others) ? 'it' : 'all of them'}{' '}
            too.
          </p>
          <div className="row">
            <button type="button" onClick={() => setAsk(null)}>
              Keep it
            </button>
            <button type="button" className="danger" onClick={() => app.deleteStop(type, id)}>
              Delete everywhere
            </button>
          </div>
        </>
      ) : (
        <div className="row">
          {/* Keeps the focus in the field, so that an unfinished name is not saved on the way. */}
          <button
            type="button"
            className="danger"
            disabled={ask === 'checking'}
            data-tip="Delete the stop from the map, not only from a route"
            onMouseDown={e => e.preventDefault()}
            onClick={remove}
          >
            {ask === 'checking' ? (
              <>
                <Spinner /> Checking
              </>
            ) : (
              'Delete'
            )}
          </button>
          <button className="main">Done</button>
        </div>
      )}
    </form>
  );
}
