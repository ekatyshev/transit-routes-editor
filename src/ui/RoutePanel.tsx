import { useEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { masterOf } from '../model/create';
import { guessSchema, memberPoint, stopEntries, type StopEntry } from '../model/members';
import { colorOf, modeOf } from '../model/modes';
import { routeLength } from '../model/paths';
import { legCoords, traceRoute } from '../model/trace';
import type { Issue } from '../model/validate';
import { keyOf, type OsmRelation, type Tags } from '../osm/types';
import { Badge, count, routeTitle } from './parts';

type Tab = 'stops' | 'ways' | 'tags';
export function RoutePanel({ app, r }: { app: App; r: OsmRelation }) {
  const [tab, setTab] = useState<Tab>('stops'), [more, setMore] = useState(false);
  const stops = stopEntries(app.ds, r), legs = traceRoute(app.ds, r), issues = app.issuesOf(r.id), schema = guessSchema(app.ds, r);
  const master = masterOf(app.ds, r.id), siblings = (master?.members ?? []).filter(m => m.type === 'relation').map(m => app.ds.relation(m.ref)).filter((x): x is OsmRelation => !!x);
  useEffect(() => { setMore(false); }, [r.id]);
  useEffect(() => { if (app.member !== null) setTab(stops.some(s => s.index === app.member) ? 'stops' : legs.some(l => l.index === app.member) ? 'ways' : tab); }, [app.member]);
  const act = (f: () => unknown) => () => { setMore(false); f(); };
  return (
    <aside className="panel" style={{ '--c': colorOf(r.tags) } as any}>
      <header>
        <div className="row"><Badge r={r} /><h2>{routeTitle(r)}</h2><button className="quiet" onClick={() => app.open(null)} aria-label="Close route">✕</button></div>
        <p>{modeOf(r.tags).label} · {count(stops.length, 'stop')} · {(routeLength(app.ds, legs) / 1000).toFixed(1)} km · {schema === 'v2' ? 'PTv2' : schema === 'v1' ? 'PTv1' : 'mixed schema'}{app.backend.name === 'demo' ? '' : r.id > 0 ? <> · <a href={`https://www.openstreetmap.org/relation/${r.id}`} target="_blank" rel="noreferrer">{r.id}</a> v{r.version}</> : ' · new'}</p>
        {siblings.length > 1 && <nav aria-label="Variants of this line">{siblings.map(s => <button key={s.id} aria-pressed={s.id === r.id} onClick={() => app.open(s.id)}>{s.tags?.to ? `to ${s.tags.to}` : routeTitle(s)}</button>)}</nav>}
      </header>
      <div className="tools">
        <button aria-pressed={app.tool === 'stop'} onClick={() => app.setTool('stop')}>Pick stops</button>
        <button aria-pressed={app.tool === 'road'} onClick={() => app.setTool('road')}>Pick roads</button>
        <button aria-pressed={app.tool === 'newstop'} onClick={() => app.setTool('newstop')}>New platform</button>
        <button disabled={!legs.length} title="Lay roads from the end of the route with the keyboard" onClick={() => app.continueRoute()}>Continue by keyboard</button>
        <button disabled={stops.length < 2} title="Route along the roads through all stops in order. Replaces the present ways." onClick={() => app.buildPath()}>Build path from stops</button>
        <button aria-expanded={more} onClick={() => setMore(!more)}>More {more ? '▴' : '▾'}</button>
        {more && <div className="more">
          <button onClick={act(() => app.planOpposite())}>Create the opposite direction</button>
          <button onClick={act(() => app.splitToV2())}>Split into two PTv2 routes</button>
          <button onClick={act(() => app.duplicate())}>Duplicate as a new variant</button>
          <button onClick={act(() => app.zoomTo(r.id))}>Zoom to the route</button>
          {r.id > 0 && app.backend.name === 'live' && <a href={`http://127.0.0.1:8111/load_object?new_layer=true&relation_members=true&objects=r${r.id}`} target="_blank" rel="noreferrer">Open in JOSM</a>}
          <button className="danger" onClick={act(() => app.deleteRoute())}>Delete this route</button>
        </div>}
      </div>
      <Issues app={app} list={issues} />
      <div className="tabs" role="tablist">
        {([['stops', `Stops ${stops.length}`], ['ways', `Ways ${legs.length}`], ['tags', 'Tags']] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>)}
      </div>
      <div className="scroll">
        {tab === 'stops' && <Stops app={app} stops={stops} />}
        {tab === 'ways' && <Ways app={app} r={r} />}
        {tab === 'tags' && <TagEditor key={r.id + ':' + app.ds.rev} tags={r.tags ?? {}} onSave={t => app.setTags(t)} />}
      </div>
    </aside>
  );
}

function Issues({ app, list }: { app: App; list: Issue[] }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return <p className="ok">No problems found</p>;
  const main = list.filter(i => i.severity !== 'hint'), shown = open ? list : main;
  return (
    <ul className="issues">
      {shown.map(i => (
        <li key={i.code + i.title} className={i.severity}>
          <button className="text" disabled={!i.members?.length} onClick={() => { const at = i.members![0]; app.set({ member: at, range: null }); const p = memberPoint(app.ds, app.route!.members[at]); if (p) app.flyTo(p); }}><b>{i.title}</b>{i.detail && <small>{i.detail}</small>}</button>
          {i.code === 'gaps' && !i.bulk && <button onClick={() => app.fillGap(i.members![0])}>Fill{i.members!.length > 1 ? ' first' : ''}</button>}
          {i.fix && <button onClick={() => app.fix(i)}>{i.fix.label}</button>}
        </li>
      ))}
      {list.length > main.length && <li><button className="link" onClick={() => setOpen(!open)}>{open ? 'Hide suggestions' : `Show ${count(list.length - main.length, 'suggestion')}`}</button></li>}
    </ul>
  );
}

function Stops({ app, stops }: { app: App; stops: StopEntry[] }) {
  const drag = useRef<number | null>(null), [over, setOver] = useState<number | null>(null), on = useRef<HTMLLIElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest' }); }, [app.member]);
  if (!stops.length) return <p className="empty">Use “Pick stops” and click the platforms in travel order. The path can then be built for you.</p>;
  return (
    <ol className="stops">
      {stops.map((s, k) => (
        <li key={s.index + ':' + s.member.ref} ref={app.member === s.index ? on : undefined} className={(app.member === s.index ? 'on ' : '') + (over === s.index ? 'over ' : '') + s.cls}
          draggable onDragStart={() => { drag.current = s.index; }} onDragOver={e => { e.preventDefault(); setOver(s.index); }} onDragEnd={() => setOver(null)} onDrop={() => { setOver(null); if (drag.current !== null) app.move(drag.current, s.index); drag.current = null; }}>
          <button className="text" onClick={() => { app.set({ member: s.index, range: null }); if (s.at) app.flyTo(s.at); }}>
            {s.name || (app.ds.get(keyOf(s.member.type, s.member.ref)) ? 'Unnamed stop' : app.ds.isDeleted(keyOf(s.member.type, s.member.ref)) ? 'Deleted in OSM' : 'Not downloaded')}
            <small>{s.member.role || 'no role'}</small>
          </button>
          {app.member === s.index && <span className="acts">
            <button title="Move up" disabled={!k} onClick={() => app.move(s.index, stops[k - 1].index)}>↑</button>
            <button title="Move down" disabled={k === stops.length - 1} onClick={() => app.move(s.index, stops[k + 1].index)}>↓</button>
            <Role value={s.member.role} options={['platform', 'platform_entry_only', 'platform_exit_only', 'stop', 'stop_entry_only', 'stop_exit_only']} onChange={v => app.setRole(s.index, v)} />
            <button onClick={() => app.remove([s.index])}>Remove</button>
          </span>}
        </li>
      ))}
    </ol>
  );
}
function Role({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return <select aria-label="Role" value={value} onChange={e => onChange(e.target.value)}>{[...new Set([value, ...options])].map(o => <option key={o} value={o}>{o || 'no role'}</option>)}</select>;
}

function Ways({ app, r }: { app: App; r: OsmRelation }) {
  const on = useRef<HTMLLIElement>(null), legs = traceRoute(app.ds, r);
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest' }); }, [app.member]);
  if (!legs.length) return <p className="empty">No ways yet. Build the path from the stops, or use “Pick roads”.</p>;
  const range = app.range, chosen = range ? legs.filter(l => l.index >= range[0] && l.index <= range[1]) : [];
  const click = (i: number, shift: boolean) => {
    const a = app.member ?? range?.[0];
    if (shift && a !== undefined && a !== null) app.set({ member: null, range: [Math.min(a, i), Math.max(a, i)] });
    else { app.set({ member: i, range: null }); const l = legs.find(x => x.index === i), c = l && legCoords(app.ds, l); if (c?.length) app.flyTo(c[c.length >> 1]); }
  };
  return (
    <>
      <p className="tip">{chosen.length ? <><b>{count(chosen.length, 'way')} chosen</b><button onClick={() => app.set({ dialog: { kind: 'segment', route: r.id } })}>Apply to other routes</button><button onClick={() => app.remove(chosen.map(l => l.index))}>Remove</button></> : 'Click a way, then Shift-click another to choose a stretch.'}</p>
      <ol className="ways">
        {legs.map(l => {
          const t = app.ds.way(l.way)?.tags ?? {}, m = r.members[l.index], sel = app.member === l.index || (!!range && l.index >= range[0] && l.index <= range[1]);
          return (
            <li key={l.index} ref={app.member === l.index ? on : undefined} className={sel ? 'on' : ''}>
              {l.gapBefore && <div className="gap"><span>{l.joinsMidway ? 'Joins this road in the middle' : 'Gap'}</span><button onClick={() => app.fillGap(l.index)}>Fill along roads</button></div>}
              <button className="text" onClick={e => click(l.index, e.shiftKey)}>
                <span>{l.missing ? '?' : l.dir === 1 ? '→' : '←'}</span>
                <span>{t.name ?? t.ref ?? (l.missing ? (app.ds.isDeleted('w' + l.way) ? 'Deleted in OSM' : 'Not downloaded') : 'Unnamed')}<small>{[t.highway ?? t.railway, t.junction, m.role && `role ${m.role}`, l.lane > 0 && `pass ${l.lane + 1}`].filter(Boolean).join(' · ')}</small></span>
              </button>
              {app.member === l.index && <span className="acts"><Role value={m.role} options={['', 'hail_and_ride', 'forward', 'backward']} onChange={v => app.setRole(l.index, v)} /><button onClick={() => app.remove([l.index])}>Remove</button></span>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

const SUGGESTED = ['ref', 'name', 'from', 'to', 'via', 'operator', 'network', 'colour', 'interval', 'opening_hours', 'duration', 'charge', 'website', 'roundtrip', 'public_transport:version', 'name:en', 'from:en', 'to:en'];
export function TagEditor({ tags, onSave }: { tags: Tags; onSave: (t: Tags) => void }) {
  const [rows, setRows] = useState(() => Object.entries(tags).sort(([a], [b]) => a.localeCompare(b)));
  const keys = rows.map(r => r[0].trim()).filter(Boolean), dup = keys.find((k, i) => keys.indexOf(k) !== i);
  const next = Object.fromEntries(rows.map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k && v));
  const same = JSON.stringify(Object.entries(next).sort()) === JSON.stringify(Object.entries(tags).sort());
  const set = (i: number, j: 0 | 1, v: string) => setRows(rows.map((r, k) => (k === i ? (j ? [r[0], v] : [v, r[1]]) : r)));
  return (
    <form className="tagedit" onSubmit={e => { e.preventDefault(); if (!dup && !same) onSave(next); }}>
      <datalist id="keys">{SUGGESTED.map(k => <option key={k} value={k} />)}</datalist>
      {rows.map(([k, v], i) => <div key={i}><input aria-label="Key" list="keys" value={k} onChange={e => set(i, 0, e.target.value)} /><input aria-label={`Value of ${k}`} value={v} onChange={e => set(i, 1, e.target.value)} /><button type="button" className="quiet" aria-label={`Remove ${k}`} onClick={() => setRows(rows.filter((_, x) => x !== i))}>✕</button></div>)}
      <div className="row"><button type="button" onClick={() => setRows([...rows, ['', '']])}>Add tag</button><span className="grow" />{dup && <small className="bad">“{dup}” appears twice</small>}<button className="main" disabled={same || !!dup}>Apply tags</button></div>
    </form>
  );
}
