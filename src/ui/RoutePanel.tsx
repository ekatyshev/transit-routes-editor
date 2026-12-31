import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { App } from '../app';
import { masterOf } from '../model/create';
import { guessSchema, memberPoint, servedStops, stopEntries, type StopEntry } from '../model/members';
import { hexOf } from '../model/colours';
import { colorOf, modeOf, MODES } from '../model/modes';
import { planTurn } from '../model/paths';
import { isRing, legCoords, linksOf, traceRoute, type Link } from '../model/trace';
import { unevenTags } from '../model/sync';
import type { Issue } from '../model/validate';
import { editorLinks } from '../osm/backend';
import { keyOf, type OsmRelation, type Tags } from '../osm/types';
import { label, languageName, shown } from './lang';
import { Badge, count, CROSS, DOWN, icon, routeTitle, Sign, Spinner, UP, useMenu } from './parts';
import { keyText } from './keys';
import { Picker, Suggest } from './Picker';
import { Edited, onHold, PEN, RouteItem } from './RouteItem';

const lineTitle = (m: OsmRelation) => shown(m.tags, 'name') ?? `Line ${m.tags?.ref ?? ''}`;
/** A route_master that does not say its type is drawn like the route it belongs to. */
const badgeOf = (m: OsmRelation, r: OsmRelation) => (modeOf(m.tags).id === 'other' ? { ...m, tags: { ...m.tags, route_master: r.tags?.route ?? '' } } : m);

/** Done: what is typed in the tag form is kept, as if Apply had been pressed first. */
export function finish(app: App) {
  const form = document.querySelector<HTMLFormElement>('.panel form.tagedit');
  app.retry('form');
  if (form?.querySelector('.bad')) return app.say('Two tags have the same key. Remove one of them first', 'error', 'form');
  if (form?.querySelector('button.main:not(:disabled)')) form.requestSubmit();
  app.setEditing(false);
}

const PLATFORM = icon('M5 17V4.500h8v6H5M3 17h5M15.500 12v5M13 14.500h5'), KEYBOARD = icon('M2.500 5.500h15v9.500h-15zM5.500 8.500h.01M8.500 8.500h.01M11.500 8.500h.01M14.500 8.500h.01M6.500 12h7'), CONVERT = icon('M4 7h11.500M12.500 4l3 3-3 3M16 13.500H4.500M7.500 10.500l-3 3 3 3');
const PATH = icon('M6.500 15.500h5a3 3 0 0 0 0-6h-3a2.700 2.700 0 0 1 0-5.400h4.500M4.500 15.500a1 1 0 1 0 .01 0M15 4.100a1 1 0 1 0 .01 0'), DOTS = icon('M4.500 9.600a.4.4 0 1 0 .01 0M10 9.600a.4.4 0 1 0 .01 0M15.500 9.600a.4.4 0 1 0 .01 0');
/** A button of the toolbar. The picture alone does not say enough, so the tip has the name and what it does. */
const Tool = ({ name, about, hotkey, on, off, f, children }: { name: string; about: string; hotkey?: string; on?: boolean; off?: boolean; f: () => void; children: ReactNode }) => <button className="quiet icon" aria-label={name} data-tip={`${name}\n${about}`} data-key={hotkey} aria-pressed={on} disabled={off} onClick={f}>{children}</button>;
const isBlank = (r: OsmRelation) => r.id < 0 && r.members.length < 2 && !r.tags?.ref;

/** The hotkey of a line in a menu. */
const Hint = ({ k }: { k: string }) => <kbd aria-hidden="true">{keyText(k)}</kbd>;

type Tab = 'stops' | 'ways' | 'info';
const TABS: Tab[] = ['stops', 'ways', 'info'];
export function RoutePanel({ app, r }: { app: App; r: OsmRelation }) {
  const [tab, setTab] = useState<Tab>(isBlank(r) ? 'info' : 'stops');
  const stops = stopEntries(app.ds, r), legs = traceRoute(app.ds, r), issues = app.issuesOf(r.id), schema = guessSchema(app.ds, r), edit = app.editing;
  const master = masterOf(app.ds, r.id), siblings = (master?.members ?? []).filter(m => m.type === 'relation').map(m => app.ds.relation(m.ref)).filter((x): x is OsmRelation => !!x), unread = app.unreadVariants().length;
  // A route just made opens at its number and type.
  useEffect(() => { menuOf.current(); if (isBlank(r)) setTab('info'); }, [r.id]);
  useEffect(() => { if (app.member !== null) setTab(stops.some(s => s.index === app.member) ? 'stops' : legs.some(l => l.index === app.member) ? 'ways' : tab); }, [app.member]);
  // Only when the download that follows selecting a route was cancelled or failed.
  const lack = app.busy || app.settling === r.id || app.filling === r.id ? 0 : app.missing(r.id).length;
  const { open: more, close: closeMore, ...menu } = useMenu();
  const menuOf = useRef(closeMore); menuOf.current = closeMore;
  const rerouting = !!app.rest;
  const act = (f: () => unknown) => () => { closeMore(); f(); };
  const others = (id: number, text = 'in') => editorLinks(id, app.backend.name).map(l => <a key={l.name} className={text === 'in' ? 'link' : undefined} onClick={() => closeMore()} href={l.url} target="_blank" rel="noreferrer" data-tip={`Open the version saved in OSM${l.name === 'JOSM' ? '. JOSM has to be running with Remote Control on' : ''}`}>{text} {l.name}</a>);
  const nav = master && (
    <nav aria-label="This line">
      <div className={'item whole' + (app.onLine ? ' on' : '')} onMouseEnter={() => app.set({ hover: siblings.map(s => s.id) })} onMouseLeave={() => app.set({ hover: null })}>
        <button aria-current={app.onLine || undefined} data-tip="Properties of the whole line (route_master)" onClick={() => app.showLine()}><span className="t">Whole line</span></button>
        <small>{count(siblings.length + unread, 'variant')}</small>
        {app.ds.edits.has('r' + master.id) && <Edited />}
      </div>
      <div>{siblings.map(s => <RouteItem key={s.id} plain app={app} r={s} onOpen={() => app.open(s.id, false, app.editMode)} />)}</div>
      {unread > 0 && app.variants && <p>{app.variants === 'reading' ? <><Spinner /> Reading {unread} more</> : <>{unread} more could not be read. <button className="link" onClick={() => app.readVariants()}>Try again</button></>}</p>}
    </nav>
  );
  const uneven = master ? unevenTags(app.ds, master) : [], notable = uneven.filter(t => t.notable).map(t => t.key === 'route' ? 'type' : t.key);
  const differ = notable.length > 0 && <div className="lack"><Sign of="info" /><span data-tip={notable.join(', ')}>{notable.length > 2 ? `${notable.length} tags differ` : `${notable.join(' and ')} ${notable.length > 1 ? 'differ' : 'differs'}`} within this line</span>{app.editMode && <button onClick={() => app.set({ dialog: { kind: 'sync', master: master!.id } })}>Sync…</button>}</div>;
  const mode = app.editMode ? <div className="editing"><b>Editing</b><span className="grow" /><button className="main" data-tip="Done" data-key="Ctrl + S" aria-keyshortcuts="Control+S Meta+S" onClick={() => finish(app)}>Done</button></div> : null;
  const start = <button className="main" data-tip="Edit" data-key="Ctrl + E" aria-keyshortcuts="Control+E Meta+E" onClick={() => app.setEditing(true)}>{PEN}Edit</button>;
  // The title stands for the whole line, so it stays the same whichever variant is open.
  const first = siblings[0] ?? r, whole = master && { ...badgeOf(master, first), tags: { ...(first.tags?.ref && { ref: first.tags.ref }), ...(first.tags?.colour && { colour: first.tags.colour }), ...badgeOf(master, first).tags } };
  const top = <div className="row"><Badge r={whole ?? r} /><h2>{master ? lineTitle(master) : routeTitle(r)}</h2><button className="quiet icon" onClick={() => app.open(null)} aria-label="Close route" data-tip="Close route">{CROSS}</button></div>;
  const look = { '--c': colorOf((whole ?? r).tags) } as any;
  if (app.onLine && master) return (
    <aside className="panel" style={look} inert={!!app.asking}>
      <header>
        {top}
        {nav}
      </header>
      {mode ?? <div className="tools">{start}{others(master.id)}</div>}
      {app.editMode && !differ && <div className="tools"><button disabled={!uneven.length} data-tip={uneven.length ? 'Compare the tags of the line with those of its variants' : 'The shared tags are the same on the whole line'} onClick={() => app.set({ dialog: { kind: 'sync', master: master.id } })}>Sync tags with variants</button></div>}
      {differ}
      <div className="scroll line-tags">
        {app.editMode ? <TagEditor key={master.id + JSON.stringify(master.tags)} whole lang={app.lang} tags={master.tags ?? {}} onSave={t => app.setLineTags(t)} suggest={t => app.suggestLineName(t)} /> : <TagView whole tags={master.tags ?? {}} />}
      </div>
    </aside>
  );
  return (
    <aside className="panel" style={look} inert={!!app.asking}>
      <header>
        {top}
        {nav}
      </header>
      {!edit && <div className="tools">
        {start}
        {others(r.id)}
      </div>}
      {mode}
      {edit && <div className="tools">
        <Tool name="New platform" hotkey="P" about="Click the map where the platform is" on={app.tool === 'newstop'} f={() => app.setTool('newstop')}>{PLATFORM}</Tool>
        <Tool name="Continue by keyboard" hotkey="K" about="Lay roads from the end of the route" off={!legs.length || rerouting} f={() => app.continueRoute()}>{KEYBOARD}</Tool>
        <Tool name="Build path from stops" hotkey="B" about="Along the roads through all stops in order. Replaces the present ways" off={stops.length < 2 || rerouting} f={() => app.buildPath()}>{PATH}</Tool>
        {schema !== 'v2' && <Tool name="Convert to PTv2" about="One route for each direction under a route_master, stops first in travel order, ways without forward and backward" off={rerouting} f={() => app.convertToV2()}>{CONVERT}</Tool>}
        <span className="grow" />
        <button className="quiet icon" ref={menu.button} aria-label="More" data-tip="More" disabled={rerouting} aria-expanded={more} onClick={menu.toggle}>{DOTS}</button>
        {more && <div className="more" ref={menu.menu}>
          <button data-key="O" onClick={act(() => app.planOpposite())}>Create the opposite direction<Hint k="O" /></button>
          <button data-key="D" onClick={act(() => app.duplicate())}>Duplicate as a new variant<Hint k="D" /></button>
          <button data-key="Z" onClick={act(() => app.zoomTo(r.id))}>Zoom to the route<Hint k="Z" /></button>
          {others(r.id, 'Open in')}
          <hr />
          <button className="danger" onClick={act(() => app.deleteRoute())}>Delete this route</button>
        </div>}
      </div>}
      {lack > 0 && <div className="lack"><Sign of="info" /><span>{count(lack, 'member')} not downloaded</span><button onClick={() => app.downloadMembers()}>Download</button></div>}
      {differ}
      <Issues app={app} list={issues} />
      <div className="tabs" role="tablist">
        {([['stops', 'Stops', stops.length], ['ways', 'Ways', legs.length], ['info', 'Info']] as const).map(([k, t, n]) => <button key={k} role="tab" aria-selected={tab === k} data-tip={t} data-name="" data-key={TABS[(TABS.indexOf(tab) + 1) % 3] === k ? ']' : tab === k ? undefined : '['} onClick={() => setTab(k)}>{t}{n !== undefined && <> <span className="count">{n}</span></>}</button>)}
      </div>
      <div className="scroll">
        {tab === 'stops' && <Stops app={app} r={r} stops={stops} />}
        {tab === 'ways' && <Ways app={app} r={r} />}
        {tab === 'info' && !edit && <TagView tags={r.tags ?? {}} />}
        {tab === 'info' && edit && <TagEditor key={r.id + JSON.stringify(r.tags)} lang={app.lang} tags={r.tags ?? {}} onSave={t => app.setTags(t)} suggest={t => app.suggestName(t, r.id)} />}
      </div>
    </aside>
  );
}

function Issues({ app, list }: { app: App; list: Issue[] }) {
  const open = app.panelMaybe;
  if (!list.length) return null;
  const main = list.filter(i => i.severity !== 'maybe'), shown = open ? list : main;
  return (
    <ul className="issues">
      {shown.map(i => (
        <li key={i.code + i.title} className={i.severity}>
          <Sign of={i.severity === 'maybe' ? 'maybe' : 'error'} />
          <button className="text" disabled={!i.members?.length} onClick={() => { const at = i.members![0]; app.set({ member: at, chosen: new Set() }); const p = memberPoint(app.ds, app.route!.members[at]); if (p) app.flyTo(p); }}><b>{i.title}</b>{i.detail && <small>{i.detail}</small>}</button>
          {app.editing && i.code === 'gaps' && !i.bulk && <button onClick={() => app.fillGap(i.members![0])}>Fill{i.members!.length > 1 ? ' first' : ''}</button>}
          {app.editing && i.fix && <button onClick={() => app.fix(i)}>{i.fix.label}</button>}
        </li>
      ))}
      {list.length > main.length && <li className="possible"><button className="link" data-tip="These may be fine as they are, or cannot be changed in the route itself" onClick={() => app.setMaybe(!open)}>{open ? 'Hide possible issues' : `Show ${count(list.length - main.length, 'possible issue')}`}</button></li>}
    </ul>
  );
}

function Stops({ app, r, stops }: { app: App; r: OsmRelation; stops: StopEntry[] }) {
  const drag = useRef<number | null>(null), [over, setOver] = useState<number | null>(null), on = useRef<HTMLLIElement>(null);
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest' }); }, [app.member]);
  if (!stops.length) return <p className="empty">{!app.editing ? 'This route has no stops yet. Press Edit to add them.' : 'Zoom in and click the platforms on the map in travel order. The path can then be built for you.'}</p>;
  // Numbered as on the map: a stop position and its platform are one stop, so the second of them gets a plain dot.
  const number = new Map(servedStops(app.ds, r).map((s, i) => [s.entries[0].index, i + 1]));
  return (
    <ol className={'stops' + (app.editing ? ' movable' : '')}>
      {stops.map((s, k) => (
        <li key={s.index + ':' + s.member.ref} ref={app.member === s.index ? on : undefined} className={(app.member === s.index ? 'on ' : '') + (over === s.index ? 'over ' : '')}
          draggable={app.editing} onDragStart={() => { drag.current = s.index; }} onDragOver={e => { e.preventDefault(); setOver(s.index); }} onDragEnd={() => setOver(null)} onDrop={() => { setOver(null); if (drag.current !== null) app.move(drag.current, s.index); drag.current = null; }}>
          {app.editing && <span className="drag" data-tip="Drag to reorder">{DRAG}</span>}
          {number.has(s.index) ? <span className="num">{number.get(s.index)}</span> : <span className="num dot" />}
          <button className="text" data-tip={s.member.role || 'no role'} onClick={() => { app.set({ member: s.index, chosen: new Set() }); if (s.at) app.flyTo(s.at); }}>
            {shown(app.ds.get(keyOf(s.member.type, s.member.ref))?.tags, 'name') || s.name || (app.ds.get(keyOf(s.member.type, s.member.ref)) ? 'Unnamed stop' : app.ds.isDeleted(keyOf(s.member.type, s.member.ref)) ? 'Deleted in OSM' : 'Not downloaded')}
          </button>
          {app.editing && app.member === s.index && <span className="acts">
            <button className="icon" aria-label="Move up" data-tip="Move up" data-key="Alt + ↑" disabled={!k} onClick={() => app.move(s.index, stops[k - 1].index)}>{UP}</button>
            <button className="icon" aria-label="Move down" data-tip="Move down" data-key="Alt + ↓" disabled={k === stops.length - 1} onClick={() => app.move(s.index, stops[k + 1].index)}>{DOWN}</button>
            <Role value={s.member.role} options={['platform', 'platform_entry_only', 'platform_exit_only', 'stop', 'stop_entry_only', 'stop_exit_only']} onChange={v => app.setRole(s.index, v)} />
            <button data-tip={'Remove\nTake it out of this route'} data-key="Delete" onClick={() => app.remove([s.index])}>Remove</button>
            {app.ds.get(keyOf(s.member.type, s.member.ref)) && <button data-tip="Rename or delete the stop itself" onClick={() => app.editStop(s.member.type, s.member.ref)}>Edit stop…</button>}
          </span>}
        </li>
      ))}
    </ol>
  );
}
const DRAG = <svg viewBox="0 0 6 14" width="6" height="14" aria-hidden="true" fill="currentColor">{[2, 7, 12].flatMap(y => [1, 5].map(x => <circle key={`${x}${y}`} cx={x} cy={y} r="1" />))}</svg>;
function Role({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return <Picker label="Role" value={value} onChange={onChange} options={[...new Set([value, ...options])].map(o => ({ value: o, label: o || 'no role' }))} />;
}

function Ways({ app, r }: { app: App; r: OsmRelation }) {
  const on = useRef<HTMLLIElement>(null), last = useRef<number | null>(null), legs = traceRoute(app.ds, r), links = linksOf(app.ds, r, legs), two = links.some(l => l.some(x => x.rail === 1)), old = app.oldRoads();
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest' }); }, [app.member]);
  if (!legs.length) return <p className="empty">{app.editing ? 'No ways yet. Build the path from the stops, or zoom in and click roads on the map.' : 'This route has no ways yet. Press Edit to add them.'}</p>;
  const n = app.chosen.size, all = n === legs.length, first = legs.findIndex(l => app.chosen.has(l.index)), whole = n > 0 && legs.slice(first, first + n).every(l => app.chosen.has(l.index));
  const tick = (is: number[], yes: boolean) => { const c = new Set(app.chosen); for (const i of is) yes ? c.add(i) : c.delete(i); app.set({ chosen: c, member: null }); };
  /** With Shift everything from the last way touched up to this one is ticked. */
  const upTo = (i: number, shift: boolean) => {
    const from = shift ? last.current ?? app.member : null; last.current = i;
    if (from === null) return false;
    tick(legs.map(l => l.index).filter(x => x >= Math.min(from, i) && x <= Math.max(from, i)), true); return true;
  };
  const click = (i: number, shift: boolean) => {
    if (upTo(i, shift && app.editing)) return;
    app.set({ member: i, chosen: new Set() }); const l = legs.find(x => x.index === i), c = l && legCoords(app.ds, l); if (c?.length) app.flyTo(c[c.length >> 1]);
  };
  return (
    <>
      {app.editing && <div className="row head">
        <label><input type="checkbox" aria-label="Select all ways" checked={all} onChange={() => tick(legs.map(l => l.index), !all)} />{n ? `${n} selected` : 'Select all'}</label>
        <span className="grow" />
        {n > 0 && <><button className="ghost" disabled={!whole} data-tip={whole ? undefined : 'Only for ways that follow each other'} onClick={() => app.set({ dialog: { kind: 'segment', route: r.id } })}>Apply to other routes</button><button className="ghost" onClick={() => app.remove([...app.chosen])}>Remove</button></>}
      </div>}
      <ol className={'ways' + (app.editing ? ' tickable' : '') + (two ? ' two' : '') + (n ? ' ticking' : '')}>
        {legs.map((l, n) => {
          const t = app.ds.way(l.way)?.tags ?? {}, m = r.members[l.index], ticked = app.chosen.has(l.index), name = label(t) ?? (l.missing ? (app.ds.isDeleted('w' + l.way) ? 'Deleted in OSM' : 'Not downloaded') : 'Unnamed');
          const more = [t.junction, m.role && `role ${m.role}`, l.lane > 0 && `pass ${l.lane + 1}`].filter(Boolean).join(' · ');
          return (
            <WayRow key={l.index} at={app.member === l.index ? on : undefined} className={ticked || app.member === l.index ? 'on' : ''} onHold={() => app.editing && tick([l.index], !app.chosen.has(l.index))}>
              {links[n].map(k => <Rail key={k.rail} k={k} two={two} warn={app.panelMaybe} end={k.rail ? undefined : !n ? 'first' : n === legs.length - 1 ? 'last' : undefined} />)}
              {l.gapBefore && !two && <Gap app={app} r={r} at={l.index} leg={n} />}
              {app.editing && <input type="checkbox" aria-label={`Select ${name}`} checked={ticked} onChange={e => { if (!upTo(l.index, (e.nativeEvent as MouseEvent).shiftKey)) tick([l.index], !ticked); }} />}
              <button className="text" onClick={e => click(l.index, e.shiftKey)}>
                <span>{name}</span>{more && <small>{more}</small>}
              </button>
              {app.editing && app.member === l.index && <span className="acts"><Role value={m.role} options={['', 'hail_and_ride', 'forward', 'backward']} onChange={v => app.setRole(l.index, v)} />{!l.missing && (!isRing(app.ds.way(l.way)!) ? <button data-tip="Split…" data-key="X" onClick={() => app.startSplit(l.way)}>Split…</button> : n === legs.length - 1 && <button data-tip={'Exit or end…\nWhere the route leaves this loop, or ends on it'} data-key="X" onClick={() => app.startSplit(l.way)}>Exit or end…</button>)}<button data-tip="Remove" data-key="Delete" onClick={() => app.remove([l.index])}>Remove</button>{!l.missing && !app.rest && n < legs.length - 1 && <button data-tip={'Reroute from here\nGive the route a new shape after this road'} data-key="R" onClick={() => app.startReroute(l.index)}>Reroute from here</button>}</span>}
            </WayRow>
          );
        })}
        {old.length > 0 && <li className="was">Old route from here. Click a road to use it again</li>}
        {old.map(l => {
          const name = label(app.ds.way(l.way)?.tags) ?? 'Unnamed', c = legCoords(app.ds, l);
          return <li key={'old' + l.index} className="old"><span className="rail" style={{ left: 13 }} /><button className="text" data-tip="Add this road to the new part" disabled={l.missing || app.drive?.busy} onClick={() => app.addRoad(l.way, c[c.length >> 1])}><span>{name}</span></button></li>;
        })}
      </ol>
    </>
  );
}
function WayRow({ at, className, onHold: f, children }: { at?: RefObject<HTMLLIElement | null>; className: string; onHold: () => void; children: ReactNode }) {
  const latest = useRef(f); latest.current = f;
  const hold = useRef(onHold(() => latest.current()));
  return <li ref={at} className={className} {...hold.current}>{children}</li>;
}

function Gap({ app, r, at, leg }: { app: App; r: OsmRelation; at: number; leg: number }) {
  const turn = planTurn(app.ds, r, leg);
  return <div className="gap"><svg className="torn" viewBox="29 27 20 35" aria-hidden="true"><path d="M33.500 30.500C35.500 30.500 37 29 37 27H41C41 30 39.500 32.500 36.500 33.500L33.500 30.500ZM44.500 58.500C42.500 58.500 41 60 41 62L37 62C37 59 38.500 56.500 41.500 55.500L44.500 58.500Z" /></svg><button className="text" data-tip="Show on the map" onClick={() => app.zoomToGap(leg)}>{turn ? 'Turns off partway along the road' : 'Gap'}</button>{app.editing && <button onClick={() => app.fillGap(at)}>{turn ? 'Split there' : 'Fill along roads'}</button>}</div>;
}
/** One row of the line of travel. With possible issues shown it is orange where it goes against one-way. */
function Rail({ k, two, warn, end }: { k: Link; two: boolean; warn: boolean; end?: 'first' | 'last' }) {
  const text = [end && `${end} way of the route`, two && (k.rail ? 'Backward line' : 'Forward line'), k.missing ? 'not downloaded' : k.ring ? 'roundabout' : k.dir === 1 ? 'along the direction of the road' : 'against the direction of the road', k.against && 'against one-way', k.gap && 'gap before this road'].filter(Boolean).join(', ');
  return (
    <span className={['rail', k.first && 'first', k.last && 'last', k.gap && (two ? 'brk' : 'torn'), k.missing && 'missing', warn && k.against && 'against'].filter(Boolean).join(' ')} style={{ left: k.rail ? 33 : 13 }} role="img" aria-label={text} data-tip={end && !k.missing ? (end === 'first' ? 'The route starts here' : 'The route ends here') : undefined}>
      {end && !k.missing ? <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="var(--uui-text-tertiary)" />{end === 'first' ? <path d="M6.500 7.500h7L10 13.800z" fill="var(--uui-neutral-0)" stroke="var(--uui-neutral-0)" strokeLinejoin="round" /> : <rect x="6.800" y="6.800" width="6.400" height="6.400" rx="1" fill="var(--uui-neutral-0)" />}</svg>
        : (k.missing || k.ring) && <svg viewBox="0 0 20 20">{k.missing ? <text x="10" y="15" textAnchor="middle" fontWeight="600">?</text> : <circle cx="10" cy="10" r="6" fill="var(--uui-neutral-0)" stroke={warn && k.against ? 'var(--route-against-oneway)' : 'var(--route-way-line)'} strokeWidth="3" />}</svg>}
    </span>
  );
}

/** The tags nearly every route needs. They keep their place even when empty; everything else is listed below them. */
const MAIN: [key: string, label: string][] = [['ref', 'Number'], ['name', 'Name'], ['from', 'From'], ['to', 'To'], ['via', 'Via'], ['operator', 'Operator'], ['network', 'Network'], ['colour', 'Colour']];
const TRANSLATED = ['name', 'from', 'to', 'via', 'operator', 'network'];
const SUGGESTED = ['interval', 'opening_hours', 'duration', 'charge', 'website', 'roundtrip', 'public_transport:version', 'name:en', 'from:en', 'to:en', 'note', 'fixme'];
/** A route_master has no ends of its own. */
const mainOf = (whole?: boolean) => (whole ? MAIN.filter(([k]) => !['from', 'to', 'via'].includes(k)) : MAIN);
function TagView({ tags, whole }: { tags: Tags; whole?: boolean }) {
  const type = whole ? 'route_master' : 'route', main = [[type, 'Type'], ...mainOf(whole)].filter(([k]) => tags[k]), rest = Object.keys(tags).filter(k => !main.some(m => m[0] === k)).sort();
  const link = (v: string) => (/^https?:\/\/\S+$/.test(v) ? <a href={v} target="_blank" rel="noreferrer">{v}</a> : v);
  return (
    <div className="tagview">
      <dl>{main.map(([k, text]) => <div key={k}><dt>{text}</dt><dd>{k === 'colour' && <i style={{ background: colorOf(tags) }} />}{k === type ? modeOf(tags).label : TRANSLATED.includes(k) ? shown(tags, k) : tags[k]}</dd></div>)}</dl>
      {rest.length > 0 && <><h3>Other tags</h3><dl>{rest.map(k => <div key={k}><dt>{k}</dt><dd>{link(tags[k])}</dd></div>)}</dl></>}
    </div>
  );
}
export function TagEditor({ tags, lang, onSave, suggest, whole }: { whole?: boolean; tags: Tags; lang: string; onSave: (t: Tags) => void; suggest: (t: Tags) => string }) {
  // With another language chosen, its own version of each name can be edited next to the local one.
  const type = whole ? 'route_master' : 'route', shownFirst = mainOf(whole);
  const fixed = [type, ...shownFirst.flatMap(([k]) => (lang && TRANSLATED.includes(k) ? [k, `${k}:${lang}`] : [k]))];
  const [main, setMain] = useState<Tags>(tags);
  const [rows, setRows] = useState(() => Object.entries(tags).filter(([k]) => ![type, ...shownFirst.map(m => m[0])].includes(k)).sort(([a], [b]) => a.localeCompare(b)).map(([k, v], id) => ({ id, k, v, was: k })));
  const isFixed = (k: string) => fixed.includes(k.trim()), others = rows.filter(x => !isFixed(x.was));
  const keys = others.map(x => x.k.trim()).filter(Boolean), dup = keys.find((k, i) => keys.indexOf(k) !== i || isFixed(k));
  const all = [...fixed.map(k => [k, main[k] ?? '']), ...others.map(x => [x.k, x.v])];
  const next = Object.fromEntries(all.map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k && v));
  const same = JSON.stringify(Object.entries(next).sort()) === JSON.stringify(Object.entries(tags).sort());
  const made = suggest(next);
  const set = (id: number, p: { k?: string; v?: string }) => setRows(rows.map(x => (x.id === id ? { ...x, ...p } : x)));
  const field = (k: string, text: string, id = 'tag-' + k) => (
    <div key={k}><label htmlFor={id} data-tip={k}>{text}</label>
      {k === type ? <Picker id={id} value={main[type] ?? ''} onChange={v => setMain({ ...main, [type]: v })} options={[...new Set([main[type] ?? '', ...MODES.map(m => m.id)])].map(m => ({ value: m, label: MODES.find(x => x.id === m)?.label ?? (m || 'not set') }))} />
        : <input id={id} value={main[k] ?? ''} onChange={e => setMain({ ...main, [k]: e.target.value })} />}
      {k === 'colour' && <input type="color" aria-label="Choose the colour" value={hexOf(main.colour) ?? '#888888'} onChange={e => setMain({ ...main, colour: e.target.value })} />}
      {k === 'name' && <button type="button" disabled={!made || made === main.name} data-tip={!made ? (whole ? 'Needs a number' : 'Needs From and To') : made === main.name ? 'The name already is what the other fields give' : `Make it from the other fields: ${made}`} onClick={() => setMain({ ...main, name: made })}>Generate</button>}</div>
  );
  return (
    <form className="tagedit" onSubmit={e => { e.preventDefault(); if (!dup && !same) onSave(next); }}>
      <div className="main-tags">
        {field(type, 'Type')}
        {shownFirst.flatMap(([k, text]) => [field(k, text), ...(lang && TRANSLATED.includes(k) ? [field(`${k}:${lang}`, `${text}, ${languageName(lang)}`)] : [])])}
      </div>
      <h3>Other tags</h3>
      {others.map(({ id, k, v }) => <div key={id}><Suggest label="Key" options={SUGGESTED} value={k} onChange={k => set(id, { k })} /><input aria-label={`Value of ${k}`} value={v} onChange={e => set(id, { v: e.target.value })} /><button type="button" className="quiet icon" aria-label={`Remove ${k}`} onClick={() => setRows(rows.filter(x => x.id !== id))}>{CROSS}</button></div>)}
      <div className="row"><button type="button" onClick={() => setRows([...rows, { id: Math.max(0, ...rows.map(x => x.id)) + 1, k: '', v: '', was: '' }])}>Add tag</button><span className="grow" />{dup && <small className="bad">“{dup}” appears twice</small>}<button className="main" disabled={same || !!dup}>Apply</button></div>
    </form>
  );
}
