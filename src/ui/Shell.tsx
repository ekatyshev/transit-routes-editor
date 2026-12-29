import { useEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { modeOf } from '../model/modes';
import type { LonLat, Tags } from '../osm/types';
import { Dialogs } from './Dialogs';
import { MapView, type Pick } from './map';
import { Badge, count, routeTitle, useApp } from './parts';
import { RouteList } from './RouteList';
import { DrivePanel, driveKey, PickPanel } from './Start';
import { RoutePanel } from './RoutePanel';

const HINT = {
  split: 'Click the point where the road should be split. Yellow points are intersections',
  newstop: 'Click where the new platform should be',
};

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

  const n = app.ds.edits.size, stepBack = app.ds.past.at(-1)?.label, stepOn = app.ds.future.at(-1)?.label;
  return (
    <div className={'app' + (app.route ? ' has-route' : '')}>
      <header className="top">
        <h1>Transit Routes Editor</h1>
        {demo && <span className="tag">Sample town, not real data</span>}
        {app.backend.name === 'sandbox' && <span className="tag">Practice server</span>}
        <span className="grow" />
        <button className="quiet" disabled={!stepBack} onClick={() => app.undo()} title={stepBack && `Undo: ${stepBack}`}>Undo</button>
        <button className="quiet" disabled={!stepOn} onClick={() => app.redo()} title={stepOn && `Redo: ${stepOn}`}>Redo</button>
        {!demo && <button className="quiet" onClick={() => app.set({ dialog: { kind: 'settings' } })}>Settings</button>}
        {!demo && (app.user ? <button className="quiet" onClick={() => app.logout()} title="Sign out">{app.user}</button> : <button className="quiet" onClick={() => (app.canSignIn ? app.login() : app.set({ dialog: { kind: 'settings' } }))}>Sign in</button>)}
        <button className="main" disabled={!n} onClick={() => app.set({ dialog: { kind: 'save' } })}>{n ? `Review ${count(n, 'change')}` : 'No changes'}</button>
      </header>
      <RouteList app={app} />
      <main>
        <div className="map" ref={el} />
        {app.tool !== 'none' && app.tool !== 'drive' && app.tool !== 'pick' && <div className="hint"><span>{HINT[app.tool]}</span><button onClick={() => app.setTool('none')}>Done</button></div>}
        {(app.tool === 'pick' || app.picked) && <PickPanel app={app} />}
        {app.drive && <DrivePanel app={app} />}
        {app.route && app.tool === 'none' && !app.busy && !app.reading && <div className="reading">{app.closeUp ? <><b>Click</b> a stop or road to add it, <b>Shift + click</b> to remove it</> : <><b>Shift + click</b> removes a stop or road. Zoom in to add them</>}</div>}
        {app.reading && !app.busy && <div className="reading" role="status">Reading streets…</div>}
        {app.busy && <div className="busy" role="status"><i />{app.busy}<button className="quiet" onClick={() => app.cancel()}>Cancel</button></div>}
        {pick && (
          <div className="pop" style={popAt(pick.at)}>
            <p>{count(pick.routes.length, 'route')} here</p>
            {pick.routes.map(id => { const r = app.ds.relation(id); return r && <button key={id} onMouseEnter={() => app.set({ hover: id })} onMouseLeave={() => app.set({ hover: null })} onClick={() => { setPick(null); app.open(id); }}><Badge r={r} /><span>{routeTitle(r)}</span></button>; })}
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
