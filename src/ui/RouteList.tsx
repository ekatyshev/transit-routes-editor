import { memo, useEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { isEmptyLine, masterOf } from '../model/create';
import { modeOf } from '../model/modes';
import { worst } from '../model/validate';
import type { Area } from '../osm/backend';
import type { OsmRelation } from '../osm/types';
import { shown } from './lang';
import { ModeIcon } from './ModeIcon';
import { Badge, count, CROSS, icon, NewRoute, Spinner, useMenu } from './parts';
import { Actions, Edited, onHold, RouteItem } from './RouteItem';

/** `covered`: another panel lies over it, so it must not take the keyboard. It stays in place to keep its scroll position. */
export function RouteList({ app, covered }: { app: App; covered: boolean }) {
  // With hundreds of routes this takes a while, so it is drawn again only when something it shows has changed, not each time the map moves.
  return <List app={app} covered={covered} of={[app.backend, app.routes(), app.checked, app.selected, app.onLine, app.modes, app.query, app.onlyIssues, app.showMaybe, app.judged, app.lang, app.areas, app.emptyLines(), app.onLine, app.loadedView, app.mayEdit]} />;
}
const BY_NUMBER = new Intl.Collator(undefined, { numeric: true });
const SEARCH = icon('M13.500 8.500a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12.200 12.200l4.300 4.300'), FUNNEL = icon('M3 5h14M5.500 10h9M8 15h4');
type ListProps = { app: App; covered: boolean; of: unknown[] };
const List = memo(function List({ app, covered }: ListProps) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Area[] | null>(null), [looking, setLooking] = useState(false), menu = useMenu(), asked = useRef(0);
  const rows = app.routes(), all = rows.length > 0 && rows.every(r => app.checked.has(r.id));
  const types = app.foundModes(), on = types.filter(m => app.modes.has(m.id)).length;
  const shownAreas = app.areas.filter(a => a.on).length;
  const picked = [on < types.length && `${on} of ${count(types.length, 'route type')}`, shownAreas < app.areas.length && `${shownAreas} of ${count(app.areas.length, 'area')}`, app.onlyIssues && 'only with problems'].filter(Boolean).join(', ');
  const choose = (a: Area) => { setFound(null); setQ(''); app.addArea(a); };
  const look = async () => {
    if (!q.trim()) return;
    const me = ++asked.current;
    setFound(null); setLooking(true);
    const l = await app.findAreas(q.trim());
    if (me !== asked.current) return; // the name was changed meanwhile
    setLooking(false);
    if (l?.length === 1) choose(l[0]); else setFound(l ?? null);
  };
  /** In lines, as the list counts them. */
  const size = (ids: number[]) => new Set(ids.filter(i => app.ds.relation(i)).map(i => masterOf(app.ds, i)?.id ?? i)).size;

  // A line is one row however many variants it has; the panel on the right lists those.
  const groups: { key: string; master?: OsmRelation; items: OsmRelation[] }[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const m = masterOf(app.ds, r.id), key = m ? 'm' + m.id : 'r' + r.id, i = at.get(key);
    if (i !== undefined) groups[i].items.push(r); else { at.set(key, groups.length); groups.push({ key, master: m, items: [r] }); }
  }
  const empty = app.emptyRows(), ref = (g: typeof groups[number]) => g.items[0]?.tags?.ref ?? g.master?.tags?.ref ?? '\uffff';
  if (empty.length) { for (const m of empty) groups.push({ key: 'm' + m.id, master: m, items: [] }); groups.sort((a, b) => BY_NUMBER.compare(ref(a), ref(b))); }
  return (
    <aside className="list" inert={covered}>
      {app.backend.areas && <section className="load">
        <form onSubmit={e => { e.preventDefault(); look(); }} onKeyDown={e => { if (e.key === 'Escape' && found) { e.stopPropagation(); setFound(null); } }}>
          <input aria-label="Find place to preload routes" placeholder="Find place to preload routes" value={q} onChange={e => { asked.current++; setLooking(false); setFound(null); setQ(e.target.value); }} />
          <button className="add" aria-busy={looking} data-tip="Load all routes of a city, district or region">{looking ? <Spinner /> : 'Add'}</button>
        </form>
        {found && <ul className="found">{found.length ? found.map(a => <li key={a.id}><button onClick={() => choose(a)}><b>{a.name}</b><small>{a.level ? `Admin level ${a.level}${a.detail && a.detail !== a.name ? ` · ${a.detail}` : ''}` : a.detail}</small></button></li>) : <li className="none">No administrative area found by that name</li>}</ul>}
        {app.areas.length > 0 && <ul className="chips">{app.areas.map(({ area, state, ids, on }) => (
          <li key={area.id} className={on ? '' : 'off'}>
            <button className="name" data-tip={`${area.name}\n${state === 'failed' ? 'Its routes were not loaded. Click to try again' : 'Show on the map'}`} onClick={() => (state === 'failed' ? app.addArea(area) : area.bbox && app.flyTo(area.bbox))}>{area.name}</button>
            {state === 'done' ? <span className="count">{size(ids)}</span> : state === 'failed' ? <span className="flag maybe" role="img" aria-label="Not loaded">!</span> : <Spinner />}
            <button className="cross" aria-label={`Remove ${area.name}`} data-tip="Remove the area with its routes from the list" onClick={() => app.removeArea(area.id)}>{CROSS}</button>
          </li>
        ))}</ul>}
      </section>}
      <section className="filter">
        <div className="row">
          <span className="search">{SEARCH}<input aria-label="Filter routes" placeholder="Search route by number or name" data-tip="Filter routes" data-key="/" value={app.query} onChange={e => app.set({ query: e.target.value })} />{app.query && <button className="quiet icon" aria-label="Clear the filter" onClick={e => { app.set({ query: '' }); (e.currentTarget.previousElementSibling as HTMLElement).focus(); }}>{CROSS}</button>}</span>
          <button ref={menu.button} className={'quiet icon' + (app.filtered ? ' set' : '')} aria-expanded={menu.open} aria-label="Filters" data-tip={`Filters\n${picked ? `Shown: ${picked}` : 'Choose which routes to show'}`} data-key="T" onClick={menu.toggle}>{FUNNEL}</button>
        </div>
        {menu.open && <div className="more modes" ref={menu.menu}>
          {app.areas.map(({ area, on, ids, state }) => <label key={'a' + area.id}><input type="checkbox" checked={on} onChange={() => app.toggleArea(area.id)} /><span className="t">{area.name}</span>{state === 'done' && <small>{size(ids)}</small>}</label>)}
          {app.areas.length > 0 && <hr />}
          {types.map(m => <label key={m.id}><input type="checkbox" checked={app.modes.has(m.id)} onChange={() => app.toggleMode(m.id)} /><span className="kind" style={{ background: `var(--route-${m.id.replace('_', '-')})` }}><ModeIcon mode={m.id} /></span>{m.label}<small>{m.routes}</small></label>)}
          {types.length > 0 && <hr />}
          <label><input type="checkbox" checked={app.onlyIssues} onChange={e => app.set({ onlyIssues: e.target.checked })} />Only with problems</label>
          <footer><button className="ghost" disabled={!app.filtered} onClick={() => app.clearFilters()}>Clear filters</button></footer>
        </div>}
      </section>
      {app.mayEdit && <div className="new"><NewRoute app={app} /></div>}
      <div className="row head">
        <label>{app.mayEdit && <input type="checkbox" checked={all} disabled={!rows.length} onChange={() => app.checkAll(all ? [] : rows.map(r => r.id))} />}{app.checked.size ? `${app.checkedLines} selected` : count(groups.length, 'route')}</label>
        <span className="grow" />
        {app.checked.size > 0 && <button className="ghost" data-tip="Edit selected" data-key="Shift + E" onClick={() => app.set({ dialog: { kind: 'bulk' } })}>Edit selected</button>}
      </div>
      <div className={'rows' + (app.checked.size ? ' ticking' : '')}>
        {!groups.length && <p className="empty">{app.areas.some(a => a.state === 'waiting' || a.state === 'reading') ? 'Loading the routes.' : app.listed.length || app.filtered ? 'No route matches the filter.' : 'Move the map to a place you know and press “Show routes in this area”.' + (app.backend.areas ? ' You can also add a whole city, district or region with the search above.' : '')}</p>}
        {groups.map(({ key, master, items, items: [r] }) => master ? <Line key={key} app={app} master={master} items={items} /> : (
          <RouteItem key={key} app={app} r={r} onOpen={() => app.open(r.id, true)} check={`Select ${r.tags?.ref ?? r.id}`} actions />
        ))}
      </div>
    </aside>
  );
}, (a, b) => a.covered === b.covered && a.of.every((x, i) => x === b.of[i]));

function Line({ app, master, items }: { app: App; master: OsmRelation; items: OsmRelation[] }) {
  const on = items.filter(r => app.checked.has(r.id)).length, seen = items.map(r => app.seenIssues(r.id)), empty = isEmptyLine(master), bad = seen.map(worst).filter(w => w === 'problem' || w === 'blocker'), maybe = seen.filter(l => l.some(i => i.severity === 'maybe')).length, name = shown(master.tags, 'name') ?? `Line ${master.tags?.ref ?? ''}`;
  const total = Math.max(items.length, master.members.filter(m => m.type === 'relation').length), current = [...items, ...(empty ? [master] : [])].find(r => r.id === app.selected), edited = [master, ...items].some(r => app.ds.edits.has('r' + r.id));
  const check = () => { const c = new Set(app.checked); for (const r of items) on === items.length ? c.delete(r.id) : c.add(r.id); app.checkAll([...c]); };
  const title = [name, [modeOf(items[0]?.tags ?? master.tags).label, shown(master.tags, 'operator')].filter(Boolean).join(' · '), empty ? 'No routes' : total > items.length ? `${items.length} of ${total} variants in this list` : count(total, 'variant')].join('\n');
  const latest = useRef(check); latest.current = check;
  const hold = useRef(onHold(() => latest.current())), id = (current ?? items[0] ?? master).id;
  return (
    <div className={'item line' + (current ? ' on' : '')} onMouseEnter={() => app.set({ hover: items.map(r => r.id) })} onMouseLeave={() => app.set({ hover: null })} {...(app.mayEdit && !empty && hold.current)}>
      {app.mayEdit && <input disabled={empty} type="checkbox" aria-label={`Select all variants of ${name}`} checked={on > 0 && on === items.length} ref={e => { if (e) e.indeterminate = on > 0 && on < items.length; }} onChange={check} />}
      <button aria-current={!!current || undefined} onClick={() => app.open(id, true)}>
        <Badge r={modeOf(master.tags).id === 'other' ? { ...master, tags: { ...master.tags, route_master: items[0]?.tags?.route ?? '' } } : master} />
        <span className="t" data-tip={title}>{name}</span>
      </button>
      <Actions app={app} edit={id} link={master.id} name={name} />
      {maybe > 0 && <span className="flag maybe" data-tip={`${count(maybe, 'variant')} with possible issues`}>{maybe}</span>}
      {empty && <span className="flag" data-tip="Line without routes">1</span>}
      {bad.length > 0 && <span className={'flag' + (bad.includes('blocker') ? ' stop' : '')} data-tip={`${count(bad.length, 'variant')} with problems`}>{bad.length}</span>}
      {edited && <Edited />}
    </div>
  );
}
