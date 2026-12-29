import { useState } from 'react';
import type { App } from '../app';
import { masterOf } from '../model/create';
import { modeOf, MODES } from '../model/modes';
import { worst } from '../model/validate';
import type { Area } from '../osm/backend';
import type { OsmRelation } from '../osm/types';
import { languageName, shown } from './lang';
import { Badge, count, routeTitle } from './parts';

export function RouteList({ app }: { app: App }) {
  const [q, setQ] = useState(''), [found, setFound] = useState<Area[] | null>(null), [showModes, setShowModes] = useState(false), [open, setOpen] = useState<Set<string>>(new Set());
  const rows = app.routes(), all = rows.length > 0 && rows.every(r => app.checked.has(r.id));
  const b = app.view().bbox, l = app.loadedView;
  const moved = !!l && (b[0] < l[0] - 1e-9 || b[1] < l[1] - 1e-9 || b[2] > l[2] + 1e-9 || b[3] > l[3] + 1e-9);
  const choose = (a: Area) => { setFound(null); setQ(a.name); app.loadArea(a); };

  // Variants of one line sit together under their route_master.
  const groups: { key: string; master?: OsmRelation; items: OsmRelation[] }[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const m = masterOf(app.ds, r.id), key = m ? 'm' + m.id : 'r' + r.id, i = at.get(key);
    if (i !== undefined) groups[i].items.push(r); else { at.set(key, groups.length); groups.push({ key, master: m, items: [r] }); }
  }
  // Lines stay closed, except the one being worked on and while a filter is looking for something in them.
  const isOpen = (g: { key: string; items: OsmRelation[] }) => open.has(g.key) !== (!!app.query.trim() || g.items.some(r => r.id === app.selected));
  return (
    <aside className="list">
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
          <button className="link" aria-expanded={showModes} onClick={() => setShowModes(!showModes)}>{app.modes.size === MODES.length ? 'All route types' : `${app.modes.size} of ${MODES.length} types`} {showModes ? '▴' : '▾'}</button>
          <label><input type="checkbox" checked={app.onlyIssues} onChange={e => app.set({ onlyIssues: e.target.checked })} />Only with problems</label>
        </div>
        {app.languages().length > 0 && <label className="row lang">Names in<select value={app.lang} onChange={e => app.setLanguage(e.target.value)}><option value="">local language</option>{[...new Set([...app.languages(), app.lang])].filter(Boolean).map(l => <option key={l} value={l}>{languageName(l)}</option>)}</select></label>}
        {showModes && <div className="modes">{MODES.map(m => <button key={m.id} aria-pressed={app.modes.has(m.id)} style={{ '--c': m.color } as any} onClick={() => app.toggleMode(m.id)}>{m.label}</button>)}</div>}
      </section>
      <div className="row head">
        <label><input type="checkbox" checked={all} disabled={!rows.length} onChange={() => app.checkAll(all ? [] : rows.map(r => r.id))} />{app.checked.size ? `${app.checked.size} selected` : count(rows.length, 'route')}</label>
        <span className="grow" />
        {app.checked.size > 0 && <button onClick={() => app.set({ dialog: { kind: 'bulk' } })}>Edit selected</button>}
        <button aria-pressed={app.tool === 'pick'} title="See the routes at a stop or road, and start a new one there (N)" onClick={() => app.setTool('pick')}>Pick on map</button>
        <button onClick={() => app.set({ dialog: { kind: 'create' } })}>New route</button>
      </div>
      <div className="rows">
        {!rows.length && <p className="empty">{app.listed.length ? 'No route matches the filter.' : 'Move the map to a place you know, then show its routes. You can also search for an administrative unit, such as a city or a district.'}</p>}
        {groups.map(g => (
          <div key={g.key} className={g.master ? 'group' : ''}>
            {g.master && <Line app={app} master={g.master} items={g.items} open={isOpen(g)} toggle={() => { const n = new Set(open); n.has(g.key) ? n.delete(g.key) : n.add(g.key); setOpen(n); }} />}
            {(!g.master || isOpen(g)) && g.items.map(r => {
              const is = app.issuesOf(r.id), w = worst(is), k = 'r' + r.id;
              return (
                <div key={r.id} className={'item' + (app.selected === r.id ? ' on' : '')} onMouseEnter={() => app.set({ hover: r.id })} onMouseLeave={() => app.set({ hover: null })}>
                  <input type="checkbox" aria-label={`Select ${r.tags?.ref ?? r.id}`} checked={app.checked.has(r.id)} onChange={() => app.toggleCheck(r.id)} />
                  <button onClick={() => app.open(r.id, true)}>
                    <Badge r={r} />
                    <span className="t" title={[routeTitle(r), [modeOf(r.tags).label, shown(r.tags, 'operator')].filter(Boolean).join(' · ')].join('\n')}>{routeTitle(r)}</span>
                    {app.ds.edits.has(k) && <span className="edited" role="img" aria-label="Edited" title="Edited, not saved yet" />}<span className="grow" />
                    {w === 'warning' && <span className="flag" title={is.filter(i => i.severity === 'warning').map(i => i.title).join('\n')}>{is.filter(i => i.severity === 'warning').length}</span>}
                    {w === 'blocker' && <span className="flag stop" title={is[0].title}>!</span>}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </aside>
  );
}

function Line({ app, master, items, open, toggle }: { app: App; master: OsmRelation; items: OsmRelation[]; open: boolean; toggle: () => void }) {
  const on = items.filter(r => app.checked.has(r.id)).length, bad = items.filter(r => ['warning', 'blocker'].includes(worst(app.issuesOf(r.id)))).length, name = shown(master.tags, 'name') ?? `Line ${master.tags?.ref ?? ''}`;
  const total = Math.max(items.length, master.members.filter(m => m.type === 'relation').length);
  const check = () => { const c = new Set(app.checked); for (const r of items) on === items.length ? c.delete(r.id) : c.add(r.id); app.checkAll([...c]); };
  const title = [name, `${total > items.length ? `${items.length} of ${total} variants listed` : count(total, 'variant')}`].join('\n');
  return (
    <div className="top-row">
      <input type="checkbox" aria-label={`Select all variants of ${name}`} checked={on === items.length} ref={e => { if (e) e.indeterminate = on > 0 && on < items.length; }} onChange={check} />
      <button className="linehead" aria-expanded={open} onClick={toggle}>
        <Badge r={modeOf(master.tags).id === 'other' ? { ...master, tags: { ...master.tags, route_master: items[0].tags?.route ?? '' } } : master} />
        <span className="t" title={title}>{name}</span><span className="more-of" aria-label={count(total, 'variant')}>{open ? '▾' : '▸'} {total}</span><span className="grow" />
        {bad > 0 && <span className="flag" title={`${count(bad, 'variant')} with problems`}>{bad}</span>}
      </button>
    </div>
  );
}
