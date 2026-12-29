import { useState } from 'react';
import type { App } from '../app';
import { masterOf } from '../model/create';
import { modeOf } from '../model/modes';
import { worst } from '../model/validate';
import type { Area } from '../osm/backend';
import type { OsmRelation } from '../osm/types';
import { shown } from './lang';
import { ModeIcon } from './ModeIcon';
import { Badge, count } from './parts';
import { RouteItem } from './RouteItem';

/** `covered`: another panel lies over it, so it must not take the keyboard. It stays in place to keep its scroll position. */
export function RouteList({ app, covered }: { app: App; covered: boolean }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Area[] | null>(null), [showModes, setShowModes] = useState(false);
  const rows = app.routes(), all = rows.length > 0 && rows.every(r => app.checked.has(r.id));
  const types = app.foundModes(), on = types.filter(m => app.modes.has(m.id)).length;
  const b = app.view().bbox, l = app.loadedView;
  const moved = !!l && (b[0] < l[0] - 1e-9 || b[1] < l[1] - 1e-9 || b[2] > l[2] + 1e-9 || b[3] > l[3] + 1e-9);
  const choose = (a: Area) => { setFound(null); setQ(a.name); app.loadArea(a); };

  // A line is one row however many variants it has; the panel on the right lists those.
  const groups: { key: string; master?: OsmRelation; items: OsmRelation[] }[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const m = masterOf(app.ds, r.id), key = m ? 'm' + m.id : 'r' + r.id, i = at.get(key);
    if (i !== undefined) groups[i].items.push(r); else { at.set(key, groups.length); groups.push({ key, master: m, items: [r] }); }
  }
  return (
    <aside className="list" inert={covered}>
      <section className="load">
        <button className={'main wide' + (moved || (!l && !app.area) ? '' : ' done')} onClick={() => { setFound(null); app.loadView(); }}>{moved ? 'Show routes in the new view' : 'Show routes in this view'}</button>
        {app.backend.areas && (
          <form onSubmit={async e => { e.preventDefault(); if (q.trim()) setFound((await app.findAreas(q.trim())) ?? null); }}>
            <input aria-label="City, district or region" placeholder="Or a city, district, region" value={q} onChange={e => setQ(e.target.value)} />
            <button>Find</button>
            <button type="button" title="Administrative units at the centre of the map" onClick={async () => setFound((await app.areasHere()) ?? null)}>Here</button>
          </form>
        )}
        {found && <ul className="found">{found.length ? found.map(a => <li key={a.id}><button onClick={() => choose(a)}><b>{a.name}</b><small>{a.level ? `Admin level ${a.level}${a.detail && a.detail !== a.name ? ` · ${a.detail}` : ''}` : a.detail}</small></button></li>) : <li className="none">No administrative area found by that name</li>}</ul>}
        {app.area && !found && <p className="where">Inside <b>{app.area.name}</b> <button className="link" onClick={() => app.clearArea()}>Hide outline</button></p>}
      </section>
      <section className="filter">
        <input aria-label="Filter routes" placeholder="Filter by number, name, operator" value={app.query} onChange={e => app.set({ query: e.target.value })} />
        <div className="row">
          {types.length > 0 ? <button className="link" aria-expanded={showModes} onClick={() => setShowModes(!showModes)}>{on === types.length ? 'All route types' : `${on} of ${count(types.length, 'type')}`} {showModes ? '▴' : '▾'}</button> : <span />}
          <label><input type="checkbox" checked={app.onlyIssues} onChange={e => app.set({ onlyIssues: e.target.checked })} />Only with problems</label>
        </div>
        {showModes && types.length > 0 && <div className="modes">{types.map(m => <button key={m.id} aria-pressed={app.modes.has(m.id)} title={count(m.routes, 'route')} style={{ '--c': m.color } as any} onClick={() => app.toggleMode(m.id)}><ModeIcon mode={m.id} />{m.label}</button>)}</div>}
      </section>
      <div className="row head">
        <label><input type="checkbox" checked={all} disabled={!rows.length} onChange={() => app.checkAll(all ? [] : rows.map(r => r.id))} />{app.checked.size ? `${app.checked.size} selected` : count(groups.length, 'route')}</label>
        <span className="grow" />
        {app.checked.size > 0 && <button onClick={() => app.set({ dialog: { kind: 'bulk' } })}>Edit selected</button>}
        <button aria-pressed={app.tool === 'pick'} title="See the routes at a stop or road, and start a new one there (N)" onClick={() => app.setTool('pick')}>Pick on map</button>
        <button onClick={() => app.set({ dialog: { kind: 'create' } })}>New route</button>
      </div>
      <div className="rows">
        {!rows.length && <p className="empty">{app.listed.length ? 'No route matches the filter.' : 'Move the map to a place you know, then show its routes. You can also search for an administrative unit, such as a city or a district.'}</p>}
        {groups.map(({ key, master, items: [r, ...more] }) => master ? <Line key={key} app={app} master={master} items={[r, ...more]} /> : (
          <RouteItem key={key} app={app} r={r} onOpen={() => app.open(r.id, true)}
            before={<input type="checkbox" aria-label={`Select ${r.tags?.ref ?? r.id}`} checked={app.checked.has(r.id)} onChange={() => app.toggleCheck(r.id)} />} />
        ))}
      </div>
    </aside>
  );
}

function Line({ app, master, items }: { app: App; master: OsmRelation; items: OsmRelation[] }) {
  const on = items.filter(r => app.checked.has(r.id)).length, bad = items.map(r => worst(app.issuesOf(r.id))).filter(w => w === 'warning' || w === 'blocker'), name = shown(master.tags, 'name') ?? `Line ${master.tags?.ref ?? ''}`;
  const total = Math.max(items.length, master.members.filter(m => m.type === 'relation').length), current = items.find(r => r.id === app.selected), edited = [master, ...items].some(r => app.ds.edits.has('r' + r.id));
  const check = () => { const c = new Set(app.checked); for (const r of items) on === items.length ? c.delete(r.id) : c.add(r.id); app.checkAll([...c]); };
  const title = [name, [modeOf(items[0].tags).label, shown(master.tags, 'operator')].filter(Boolean).join(' · '), total > items.length ? `${items.length} of ${total} variants in this list` : count(total, 'variant')].join('\n');
  return (
    <div className={'item line' + (current ? ' on' : '')} onMouseEnter={() => app.set({ hover: items.map(r => r.id) })} onMouseLeave={() => app.set({ hover: null })}>
      <input type="checkbox" aria-label={`Select all variants of ${name}`} checked={on === items.length} ref={e => { if (e) e.indeterminate = on > 0 && on < items.length; }} onChange={check} />
      <button aria-current={!!current || undefined} onClick={() => app.open((current ?? items[0]).id, true)}>
        <Badge r={modeOf(master.tags).id === 'other' ? { ...master, tags: { ...master.tags, route_master: items[0].tags?.route ?? '' } } : master} />
        <span className="t" title={title}>{name}</span>
        {edited && <span className="edited" role="img" aria-label="Edited" title="Edited, not saved yet" />}<span className="grow" />
        {bad.length > 0 && <span className={'flag' + (bad.includes('blocker') ? ' stop' : '')} title={`${count(bad.length, 'variant')} with problems`}>{bad.length}</span>}
      </button>
    </div>
  );
}
