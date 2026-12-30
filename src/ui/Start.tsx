import { useEffect } from 'react';
import type { App, Picked } from '../app';
import type { Choice } from '../model/drive';
import { keyOf } from '../osm/types';
import { label } from './lang';
import { count } from './parts';
import { RouteItem } from './RouteItem';

/** Keys while laying a route. They go by position on the keyboard, so any layout works. Returns true when the key was used. */
export function driveKey(app: App, e: KeyboardEvent): boolean {
  if (!app.drive || app.dialog || (e.target as HTMLElement).closest?.('input,textarea,select,dialog')) return false;
  const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1], far = e.shiftKey ? 'busy' : 'near', mod = e.ctrlKey || e.metaKey;
  // A control reached with Tab keeps its own Enter and Space.
  const button = !!(e.target as HTMLElement).closest?.('button,a') && (e.code === 'Enter' || e.code === 'Space');
  if (e.altKey || button || (mod && e.code !== 'KeyZ')) return false;
  if (mod) { e.shiftKey ? app.redo() : app.undo(); }
  else if (digit) app.driveOn(digit, far);
  else if (e.code === 'Space') app.driveOn(null, far);
  else if (e.code === 'Backspace') app.driveBack();
  else if (e.code === 'Enter' || e.code === 'NumpadEnter') app.driveEnd();
  else if (e.code === 'Escape') app.driveEnd();
  else return false;
  e.preventDefault(); e.stopPropagation();
  return true;
}

/** The routes on a road or at a stop. OSM is asked for all of them first, so while that goes on the list may still grow. */
export function PickedRoutes({ app, p }: { app: App; p: Picked }) {
  const what = p.type === 'way' ? 'road' : 'stop', n = p.routes.length;
  return <>
    <p>{p.checking ? 'Fetching all routes here…' : n ? `${count(n, 'route')} ${n === 1 ? 'uses' : 'use'} this ${what}` : `No routes use this ${what} yet`}</p>
    {p.checking && <span className="bar open" role="progressbar" aria-label="Fetching all routes here"><b /></span>}
    <ul>{p.routes.map(id => { const r = app.ds.relation(id); return r && <li key={id}><RouteItem app={app} r={r} onOpen={() => app.open(id)} /></li>; })}</ul>
  </>;
}

export function PickPanel({ app }: { app: App }) {
  const p = app.picked;
  const close = () => (app.tool === 'pick' ? app.setTool('none') : app.unpick());
  const t = p && app.ds.get(keyOf(p.type, p.id))?.tags;
  return (
    <aside className="over" aria-label="Start on the map" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <div className="row"><h2 className="grow">{p ? label(t ?? undefined) ?? (p.type === 'way' ? 'Unnamed road' : 'Unnamed stop') : 'Pick on map'}</h2><button className="quiet" onClick={close} aria-label="Back to all routes" title="Back to all routes (Esc)">✕</button></div>
      {!p && <p>{app.view().zoom < 13 ? 'Zoom in to load roads and stops.' : 'Click a stop or a road to see its routes, or to start a new one there.'}</p>}
      {p && <>
        <button autoFocus key={p.type + p.id} onClick={() => app.newRoute(p)}>Create new route</button>
        <PickedRoutes app={app} p={p} />
      </>}
    </aside>
  );
}

export function DrivePanel({ app }: { app: App }) {
  const v = app.drive!, laid = v.laid, km = laid.reduce((s, e) => s + e.len, 0) / 1000;
  useEffect(() => { (document.activeElement as HTMLElement | null)?.blur?.(); }, []); // the keys belong to the map now
  const name = (w: number) => label(app.ds.way(w)?.tags) ?? 'Unnamed road';
  const where = (c: Choice, edges: number) => {
    const p = c.points.find(x => x.edges === edges), own = new Set(c.edges.slice(0, edges).map(e => name(e.way))), x = p && [...new Set(p.cross.map(name))].filter(n => !own.has(n) && n !== 'Unnamed road');
    return c.open && edges === c.edges.length ? 'end of the loaded roads' : x?.length ? x.slice(0, 2).join(', ') : p && !p.cross.length ? 'end of the road' : 'next intersection';
  };
  return (
    <section className="card" aria-label="Lay the route by keyboard">
      <div className="row"><h2 className="grow">{laid.length || !v.start ? 'Where next?' : 'Which way does it go?'}</h2>{km > 0 && <small>{km.toFixed(1)} km added</small>}<button className="quiet" onClick={() => app.driveEnd()} aria-label="Finish">✕</button></div>
      {v.choices.length ? <ul className="choices">{v.choices.map(c => {
        const busy = c.busy > 0 ? c.points.find(p => p.edges === c.busy) : undefined;
        return (
          <li key={c.key}>
            <button onClick={() => app.driveOn(c.key)}><kbd>{c.key}</kbd><span>{c.uturn ? 'Turn back' : name(c.first.way)}{c.straight && (laid.length > 0 || !v.start) && !c.uturn ? ', straight on' : ''}<small>to {where(c, c.near)}{c.routes ? ` · ${count(c.routes, 'route')}` : ''}</small></span></button>
            {busy && c.busy > c.near && <button onClick={() => app.driveOn(c.key, 'busy')}><kbd>⇧{c.key}</kbd><span>on to {where(c, c.busy)}<small>{busy.turning ? `${busy.turning} of ${count(busy.total, 'route')} turn there` : 'as far as routes go'}</small></span></button>}
          </li>
        );
      })}</ul> : <p>{app.busy || app.reading || v.busy ? 'Loading roads…' : laid.length || !v.start ? 'No road goes on from here. Step back, or finish.' : 'No road for this route type starts here. The type can be changed in the Info tab.'}</p>}
      <p className="keys">{v.choices.some(c => c.straight) && <><kbd>Space</kbd> straight on </>}<kbd>⇧</kbd> with a key: to where many routes turn</p>
      <div className="row">
        <button className="main" onClick={() => app.driveEnd()}>Finish <kbd>Enter</kbd></button>
        <button disabled={!app.lastLaid} onClick={() => app.driveBack()}>Back <kbd>⌫</kbd></button>
      </div>
    </section>
  );
}
