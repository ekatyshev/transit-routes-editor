import { useEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { modeOf } from '../model/modes';
import type { LonLat, Tags } from '../osm/types';
import { Dialogs } from './Dialogs';
import { MapView, type Pick } from './map';
import { count, useApp } from './parts';
import { RouteItem } from './RouteItem';
import { languageName } from './lang';
import { RouteList } from './RouteList';
import { DrivePanel, driveKey, PickPanel } from './Start';
import { RoutePanel } from './RoutePanel';

const icon = (d: string, size = 20) => <svg viewBox={`0 0 ${size} ${size}`} width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const UNDO = icon('M7.500 4 3.500 8l4 4M3.500 8h8.500a4.300 4.300 0 0 1 0 8.600H8'), REDO = icon('M12.500 4l4 4-4 4M16.500 8H8a4.300 4.300 0 0 0 0 8.600h4');
// "language" from Heroicons (MIT)
const LANGUAGE = icon('m10.500 21 5.250-11.250L21 21m-9-3h7.500M3 5.621a48.474 48.474 0 0 1 6-.371m0 0c1.120 0 2.233.038 3.334.114M9 5.250V3m3.334 2.364C11.176 10.658 7.690 15.080 3 17.502m9.334-12.138c.896.061 1.785.147 2.666.257m-4.589 8.495a18.023 18.023 0 0 1-3.827-5.802', 24);
const GEAR = (() => { // eight teeth around a hub
  const p: string[] = []; for (let i = 0; i < 8; i++) for (const [a, r] of [[-15, 6], [-9, 8], [9, 8], [15, 6]] as const) { const t = (i * 45 + a) * Math.PI / 180; p.push(`${(10 + r * Math.sin(t)).toFixed(2)} ${(10 - r * Math.cos(t)).toFixed(2)}`); }
  return icon(`M${p.join('L')}ZM12.600 10a2.600 2.600 0 1 1-5.200 0 2.600 2.600 0 0 1 5.200 0Z`);
})();
const HINT = {
  split: 'Click the point where the road should be split. Yellow points are intersections',
  newstop: 'Click where the new platform should be',
};

/** Always usable: before any route is read it offers English and the languages of the browser. */
function LanguageMenu({ app }: { app: App }) {
  const menu = useRef<HTMLDivElement>(null), own = navigator.languages.map(l => l.split('-')[0]);
  const found = app.languages(), all = ['', ...new Set([...found, ...(app.lang ? [app.lang] : []), 'en', ...own])];
  const name = (l: string) => (l ? languageName(l) : 'Local language');
  return <>
    <button className={'quiet icon' + (app.lang ? ' set' : '')} popoverTarget="languages" aria-label="Language of names" title={`Names in: ${name(app.lang)}`}>{LANGUAGE}</button>
    <div id="languages" className="menu" popover="auto" ref={menu}>
      <p>Show names in</p>
      {all.map(l => <button key={l} aria-pressed={app.lang === l} onClick={() => { app.setLanguage(l); menu.current?.hidePopover(); }}>{name(l)}{l && !found.includes(l) && <small>no names here yet</small>}</button>)}
    </div>
  </>;
}

export function Shell({ app, demo }: { app: App; demo: boolean }) {
  useApp(app);
  const el = useRef<HTMLDivElement>(null), view = useRef<MapView | null>(null), keys = useRef({ alt: false, shift: false });
  const [pick, setPick] = useState<Pick | null>(null);
  const [place, setPlace] = useState<{ at: Pick['at']; lonlat: LonLat } | null>(null);

  useEffect(() => {
    const onPick = (p: Pick) => {
      setPick(null); setPlace(null);
      if (app.tool === 'newstop') return setPlace(p);
      if (app.tool === 'drive') { if (p.drive) app.driveOn(p.drive.key, p.drive.edges); return; }
      if (app.tool === 'pick') { if (p.stop && p.member === undefined) { const n = app.ds.node(p.stop.id); app.pick(p.stop.type, p.stop.id, n ? [n.lon, n.lat] : p.lonlat); } else if (p.way) app.pick('way', p.way, p.lonlat); return; }
      if (app.tool === 'split') { if (p.split !== undefined) app.splitAt(p.split); return; }
      if (keys.current.shift && app.route) {
        // Only what is in the route counts here, so a stop beside its road does not get in the way.
        // The route itself is asked as well as the picture, which may lag a moment behind the last click.
        const has = (type: string, id?: number) => app.route!.members.some(m => m.type === type && m.ref === id), o = p.own.find(x => x.way === p.way) ?? p.own[0];
        if (p.stop && (p.member !== undefined || has(p.stop.type, p.stop.id))) app.touchOff(p.stop.type, p.stop.id, p.member);
        else if (o && has('way', o.way)) app.touchOff('way', o.way, o.index);
        else if (has('way', p.way)) app.touchOff('way', p.way!);
        else if (p.stop || p.way) app.say('That is not in this route');
        return;
      }
      if (p.member !== undefined) return app.set({ member: p.member, range: null });
      if (p.stop) { const n = app.ds.node(p.stop.id); app.touch(p.stop.type, p.stop.id, n ? [n.lon, n.lat] : p.lonlat, keys.current.alt); return; }
      if (p.way) { app.touch('way', p.way, p.lonlat, keys.current.alt); return; }
      if (app.picked) app.unpick();
      if (p.routes.length === 1) { app.open(p.routes[0]); return; }
      if (p.routes.length) setPick(p); else if (app.member !== null || app.range) app.set({ member: null, range: null });
    };
    const v = (view.current = (window as any).mapView = new MapView(el.current!, app, onPick, demo ? { center: [0, 0], zoom: 14 } : { center: [44.7995, 41.7151], zoom: 12.5 }, demo));
    if (demo) v.map.once('load', () => app.loadView());
    const off = app.subscribe(() => v.render());
    const click = (e: MouseEvent) => { keys.current = { alt: e.altKey, shift: e.shiftKey }; };
    el.current!.addEventListener('mousedown', click, true);
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.querySelector('.menu:popover-open')) return; // closes the menu only
      if (driveKey(app, e)) return;
      if ((e.target as HTMLElement).closest?.('input,textarea,select,dialog')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? app.redo() : app.undo(); }
      else if (mod && k === 'y') { e.preventDefault(); app.redo(); }
      else if (e.code === 'KeyN' && !mod && !e.shiftKey && !e.altKey && app.tool === 'none') { e.preventDefault(); app.setTool('pick'); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && app.route && !app.dialog && (app.member !== null || app.range)) { e.preventDefault(); const [a, b] = app.range ?? [app.member!, app.member!]; app.removeRange(a, b); }
      else if (e.key === 'Escape') { setPick(null); setPlace(null); if (app.tool !== 'none') app.setTool('none'); else if (app.picked) app.unpick(); else if (app.member !== null || app.range) app.set({ member: null, range: null }); else app.open(null); }
    };
    const leave = (e: BeforeUnloadEvent) => { if (!demo && app.ds.edits.size) e.preventDefault(); };
    window.addEventListener('keydown', key, true); window.addEventListener('beforeunload', leave);
    return () => { off(); window.removeEventListener('keydown', key, true); window.removeEventListener('beforeunload', leave); v.map.remove(); };
  }, []);

  const picking = app.tool === 'pick' || !!app.picked;
  const n = app.ds.edits.size, stepBack = app.ds.past.at(-1)?.label, stepOn = app.ds.future.at(-1)?.label;
  return (
    <div className={'app' + (app.route ? ' has-route' : '')}>
      <header className="top">
        <h1>Transit Routes Editor</h1>
        {demo && <span className="tag">Sample town, not real data</span>}
        {app.backend.name === 'sandbox' && <span className="tag">Practice server</span>}
        {!app.canSave && <span className="tag" title="Saving to OpenStreetMap is switched off for now. Choose the practice server in Settings to save">Saving is off</span>}
        <span className="grow" />
        <LanguageMenu app={app} />
        <button className="quiet icon" disabled={!stepBack} onClick={() => app.undo()} aria-label="Undo" title={stepBack ? `Undo: ${stepBack}` : 'Undo'}>{UNDO}</button>
        <button className="quiet icon" disabled={!stepOn} onClick={() => app.redo()} aria-label="Redo" title={stepOn ? `Redo: ${stepOn}` : 'Redo'}>{REDO}</button>
        {!demo && <button className="quiet icon" onClick={() => app.set({ dialog: { kind: 'settings' } })} aria-label="Settings" title="Settings">{GEAR}</button>}
        {!demo && app.canSave && (app.user ? <button className="quiet" onClick={() => app.logout()} title="Sign out">{app.user}</button> : <button className="quiet" onClick={() => (app.canSignIn ? app.login() : app.set({ dialog: { kind: 'settings' } }))}>Sign in</button>)}
        <button className="main" disabled={!n} onClick={() => app.set({ dialog: { kind: 'save' } })}>{n ? `Review ${count(n, 'change')}` : 'No changes'}</button>
      </header>
      <RouteList app={app} covered={picking} />
      {picking && <PickPanel app={app} />}
      <main>
        <div className="map" ref={el} />
        {app.tool !== 'none' && app.tool !== 'drive' && app.tool !== 'pick' && <div className="hint"><span>{HINT[app.tool]}</span><button onClick={() => app.setTool('none')}>Done</button></div>}
        {app.drive && <DrivePanel app={app} />}
        {app.route && app.tool === 'none' && !app.busy && !app.reading && <div className="reading">{app.closeUp ? <><b>Click</b> a stop or road to add it, <b>Shift + click</b> to remove it</> : <><b>Shift + click</b> removes a stop or road. Zoom in to add them</>}</div>}
        {app.reading && !app.busy && <div className="reading" role="status">Reading streets…</div>}
        {app.busy && <div className="busy" role="status"><i />{app.busy}<button className="quiet" onClick={() => app.cancel()}>Cancel</button></div>}
        {pick && (
          <div className="pop" style={popAt(pick.at)}>
            <p>{count(pick.routes.length, 'route')} here</p>
            {pick.routes.map(id => { const r = app.ds.relation(id); return r && <RouteItem key={id} app={app} r={r} onOpen={() => { setPick(null); app.open(id); }} />; })}
          </div>
        )}
        {place && <NewStop app={app} at={place.at} onAdd={t => { app.addNewStop(place.lonlat, t); setPlace(null); }} />}
        <div className="toasts" aria-live="polite">{app.toasts.map(t => <div key={t.id} className={t.tone}>{t.text}<button className="quiet" onClick={() => app.dismiss(t.id)} aria-label="Dismiss">✕</button></div>)}</div>
      </main>
      {app.route && <RoutePanel app={app} r={app.route} />}
      <Dialogs app={app} />
    </div>
  );
}
const popAt = (p: { x: number; y: number }) => ({ left: `min(${p.x + 8}px, calc(100% - 290px))`, top: `min(${p.y + 8}px, calc(100% - 260px))` });

function NewStop({ app, at, onAdd }: { app: App; at: Pick['at']; onAdd: (t: Tags) => void }) {
  const [name, setName] = useState(''), m = modeOf(app.route?.tags);
  const tags: Tags = { public_transport: 'platform', ...(m.rail ? (m.id === 'tram' ? { railway: 'platform', tram: 'yes' } : { railway: 'platform' }) : { highway: 'bus_stop', [m.id === 'trolleybus' ? 'trolleybus' : m.id === 'share_taxi' ? 'share_taxi' : 'bus']: 'yes' }) };
  return (
    <form className="pop" style={popAt(at)} onSubmit={e => { e.preventDefault(); onAdd(name.trim() ? { ...tags, name: name.trim() } : tags); }}>
      <label htmlFor="stop-name">Name of the new platform</label>
      <input id="stop-name" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Leave empty if unknown" />
      <button className="main">Add platform</button>
    </form>
  );
}
