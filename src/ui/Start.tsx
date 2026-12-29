import { useEffect, useState } from 'react';
import type { App } from '../app';
import type { Choice } from '../model/drive';
import { MODES } from '../model/modes';
import { keyOf } from '../osm/types';
import { label } from './lang';
import { Badge, count, routeTitle } from './parts';

/** Keys while laying a route. They go by position on the keyboard, so any layout works. Returns true when the key was used. */
export function driveKey(app: App, e: KeyboardEvent): boolean {
  if (!app.drive || app.dialog || (e.target as HTMLElement).closest?.('input,textarea,select,dialog')) return false;
  const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1], far = e.shiftKey ? 'busy' : 'near', mod = e.ctrlKey || e.metaKey;
  // A control reached with Tab keeps its own Enter and Space.
  const button = !!(e.target as HTMLElement).closest?.('button,a') && (e.code === 'Enter' || e.code === 'Space');
  if (e.altKey || button || (mod && e.code !== 'KeyZ')) return false;
  if (mod) { if (!e.shiftKey) app.driveBack(); }
  else if (digit) app.driveOn(digit, far);
  else if (e.code === 'Space') app.driveOn(null, far);
  else if (e.code === 'Backspace') app.driveBack();
  else if (e.code === 'Enter' || e.code === 'NumpadEnter') app.driveFinish();
  else if (e.code === 'Escape') app.driveCancel();
  else return false;
  e.preventDefault(); e.stopPropagation();
  return true;
}

export function PickPanel({ app }: { app: App }) {
  const p = app.picked, [ref, setRef] = useState('');
  useEffect(() => setRef(''), [p?.type, p?.id]);
  const close = () => (app.tool === 'pick' ? app.setTool('none') : app.unpick());
  const t = p && app.ds.get(keyOf(p.type, p.id))?.tags;
  return (
    <section className="card" aria-label="Start on the map" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      {!p && <p>{app.view().zoom < 13 ? 'Zoom in to load roads and stops.' : 'Click a stop or a road to see its routes, and to start a new one there.'}</p>}
      <div className="row"><label className="row grow">Route type<select value={app.startMode} onChange={e => app.setStartMode(e.target.value)}>{MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label><button className="quiet" onClick={close} aria-label="Close">✕</button></div>
      {p && <>
        <h2>{label(t ?? undefined) ?? (p.type === 'way' ? 'Unnamed road' : 'Unnamed stop')}</h2>
        <form className="row" onSubmit={e => { e.preventDefault(); app.startNew(ref); }}>
          <input autoFocus key={p.type + p.id} aria-label="Number of the new route" placeholder="Number of a new route" value={ref} onChange={e => setRef(e.target.value)} />
          <button className="main">Start here</button>
        </form>
        {p.type === 'way' && <button onClick={() => app.startSplit(p.id)}>Split this road</button>}
        <p>{p.routes.length ? `${count(p.routes.length, 'route')} ${p.routes.length === 1 ? 'uses' : 'use'} this ${p.type === 'way' ? 'road' : 'stop'}` : p.checking ? '' : `No routes use this ${p.type === 'way' ? 'road' : 'stop'} yet`}{p.checking && ' Checking with OSM…'}</p>
        <ul>{p.routes.map(id => { const r = app.ds.relation(id); return r && <li key={id}><button onMouseEnter={() => app.set({ hover: id })} onMouseLeave={() => app.set({ hover: null })} onClick={() => app.open(id)}><Badge r={r} /><span>{routeTitle(r)}</span></button></li>; })}</ul>
      </>}
    </section>
  );
}

export function DrivePanel({ app }: { app: App }) {
  const v = app.drive!, laid = v.steps.flat(), km = laid.reduce((s, e) => s + e.len, 0) / 1000;
  useEffect(() => { (document.activeElement as HTMLElement | null)?.blur?.(); }, []); // the keys belong to the map now
  const name = (w: number) => label(app.ds.way(w)?.tags) ?? 'Unnamed road';
  const where = (c: Choice, edges: number) => {
    const p = c.points.find(x => x.edges === edges), own = new Set(c.edges.slice(0, edges).map(e => name(e.way))), x = p && [...new Set(p.cross.map(name))].filter(n => !own.has(n) && n !== 'Unnamed road');
    return c.open && edges === c.edges.length ? 'end of the loaded roads' : x?.length ? x.slice(0, 2).join(', ') : p && !p.cross.length ? 'end of the road' : 'next intersection';
  };
  return (
    <section className="card" aria-label="Lay the route by keyboard">
      <div className="row"><h2 className="grow">{v.steps.length || v.route !== null ? 'Where next?' : 'Which way does it go?'}</h2>{laid.length > 0 && <small>{km.toFixed(1)} km laid</small>}<button className="quiet" onClick={() => app.driveCancel()} aria-label="Cancel">✕</button></div>
      {v.choices.length ? <ul className="choices">{v.choices.map(c => {
        const busy = c.busy > 0 ? c.points.find(p => p.edges === c.busy) : undefined;
        return (
          <li key={c.key}>
            <button onClick={() => app.driveOn(c.key)}><kbd>{c.key}</kbd><span>{c.uturn ? 'Turn back' : name(c.first.way)}{c.straight && v.steps.length > 0 && !c.uturn ? ', straight on' : ''}<small>to {where(c, c.near)}{c.routes ? ` · ${count(c.routes, 'route')}` : ''}</small></span></button>
            {busy && c.busy > c.near && <button onClick={() => app.driveOn(c.key, 'busy')}><kbd>⇧{c.key}</kbd><span>on to {where(c, c.busy)}<small>{busy.turning ? `${busy.turning} of ${count(busy.total, 'route')} turn there` : 'as far as routes go'}</small></span></button>}
          </li>
        );
      })}</ul> : <p>{app.busy ? 'Loading roads…' : 'No road goes on from here. Step back, or finish.'}</p>}
      <p className="keys">{v.choices.some(c => c.straight) && <><kbd>Space</kbd> straight on </>}<kbd>⇧</kbd> with a key: to where many routes turn</p>
      {v.sure && <p className="warn">{km.toFixed(1)} km would be lost. Press Esc again to drop it, or Enter to keep it.</p>}
      <div className="row">
        <button className="main" disabled={!laid.length} onClick={() => app.driveFinish()}>Finish <kbd>Enter</kbd></button>
        <button disabled={!laid.length} onClick={() => app.driveBack()}>Back <kbd>⌫</kbd></button>
      </div>
    </section>
  );
}
