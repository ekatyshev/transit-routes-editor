import { type KeyboardEvent, memo, useEffect, useId, useRef, useState } from 'react';
import type { App } from '../app';
import { isEmptyLine, masterOf } from '../model/create';
import { modeOf } from '../model/modes';
import { worst } from '../model/validate';
import type { Area } from '../osm/backend';
import type { OsmRelation } from '../osm/types';
import { shown } from './lang';
import { ModeIcon } from './ModeIcon';
import { List as Options, step } from './Picker';
import { Badge, CROSS, count, icon, NewRoute, REFRESH, routeTitle, Spinner, useMenu } from './parts';
import { Actions, Edited, onHold, RouteItem } from './RouteItem';

/** `covered`: another panel lies over it, so it must not take the keyboard. It stays in place to keep its scroll position. */
export function RouteList({ app, covered }: { app: App; covered: boolean }) {
  // With hundreds of routes this takes a while, so it is drawn again only when something it shows has changed, not each time the map moves.
  return (
    <List
      app={app}
      covered={covered}
      of={[
        app.backend,
        app.routes(),
        app.checked,
        app.selected,
        app.onLine,
        app.modes,
        app.query,
        app.onlyIssues,
        app.showMaybe,
        app.judged,
        app.lang,
        app.areas,
        app.wanted,
        app.opFilter,
        app.compact,
        app.emptyLines(),
        app.onLine,
        app.loadedView,
        app.mayEdit,
      ]}
    />
  );
}
const level = (a: Area) =>
  a.level ? `Admin level ${a.level}${a.detail && a.detail !== a.name ? ` · ${a.detail}` : ''}` : a.detail;
/**
 * Where the routes of cities, districts and regions are asked for. Units are chosen one after the other and stay in the field until they
 * are loaded. Names are suggested while one is typed; what is not among them, such as a name in another language, is looked up with Enter.
 */
function AreaSearch({ app }: { app: App }) {
  const [q, setQ] = useState(''),
    [found, setFound] = useState<Area[] | null>(null),
    [asked, setAsked] = useState(false),
    [active, setActive] = useState(-1),
    [looking, setLooking] = useState(false);
  const field = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    list = useId(),
    turn = useRef(0),
    timer = useRef(0),
    stop = useRef<AbortController | null>(null),
    off = !app.backend.areas,
    wanted = app.wanted;
  const still = () => {
    clearTimeout(timer.current);
    stop.current?.abort();
    return ++turn.current;
  };
  const clear = () => {
    still();
    setQ('');
    setFound(null);
    setActive(-1);
    setLooking(false);
  };
  useEffect(() => {
    clear();
    return () => {
      still();
    };
  }, [app.backend]);
  /** Not what is there already. */
  const fresh = (l: Area[]) =>
    l.filter(a => !app.wanted.some(x => x.id === a.id) && !app.areas.some(x => x.area.id === a.id));
  const type = (v: string) => {
    const me = still(),
      name = v.trim();
    setQ(v);
    setLooking(false);
    setActive(-1);
    if (name.length < 3) return setFound(null);
    timer.current = window.setTimeout(async () => {
      const a = (stop.current = new AbortController()),
        l = fresh((await app.suggestAreas(name, AbortSignal.any([a.signal, AbortSignal.timeout(8000)]))) ?? []);
      if (me === turn.current) {
        setAsked(false);
        setFound(l);
      }
    }, 400);
  };
  const pick = (a: Area) => {
    clear();
    app.want(a);
    input.current?.focus();
  };
  const look = async () => {
    const me = still();
    setFound(null);
    setLooking(true);
    const l = await app.findAreas(q.trim());
    if (me !== turn.current) return; // the name was changed meanwhile
    setLooking(false);
    setActive(-1);
    setAsked(true);
    const few = l && fresh(l);
    if (l?.length && !few!.length)
      clear(); // it is there already
    else if (few?.length === 1) pick(few[0]);
    else setFound(few ?? null);
  };
  const load = () => {
    clear();
    app.loadWanted();
  };
  const key = (e: KeyboardEvent) => {
    const l = found ?? [];
    if (e.key === 'Escape' && found) {
      e.preventDefault();
      e.stopPropagation();
      still();
      setFound(null);
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && l.length) {
      e.preventDefault();
      setActive(step(e.key, active, l.length)!);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (l[active]) pick(l[active]);
      else if (q.trim()) {
        if (!looking) look();
      } else if (wanted.length) load();
    } else if (e.key === 'Backspace' && !q && wanted.length) {
      e.preventDefault();
      app.unwant(wanted.at(-1)!.id);
    }
  };
  return (
    <form
      className={off ? 'off' : undefined}
      data-tip={off ? 'Not available on the practice server. Move the map to the place instead' : undefined}
      onSubmit={e => e.preventDefault()}
    >
      <div
        className="tokens"
        ref={field}
        onMouseDown={e => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            input.current?.focus();
          }
        }}
      >
        {wanted.map(a => (
          <span key={a.id} className="token">
            <span data-tip={[a.name, level(a)].filter(Boolean).join('\n')}>{a.name}</span>
            <button
              type="button"
              className="cross"
              aria-label={`Take ${a.name} out`}
              onClick={() => {
                app.unwant(a.id);
                input.current?.focus();
              }}
            >
              {CROSS}
            </button>
          </span>
        ))}
        <input
          ref={input}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={!!found}
          aria-controls={found ? list : undefined}
          aria-activedescendant={found && active >= 0 ? `${list}-${active}` : undefined}
          disabled={off}
          aria-label="Find place to preload routes"
          placeholder={wanted.length ? '' : 'Find place to preload routes'}
          value={q}
          onChange={e => type(e.target.value)}
          onKeyDown={key}
          onBlur={() => setFound(null)}
        />
        {looking && <Spinner />}
      </div>
      <button
        type="button"
        className="add"
        disabled={off || !wanted.length}
        data-tip={off ? undefined : 'Load all routes of the chosen places'}
        onClick={load}
      >
        Load
      </button>
      {found && (
        <Options
          key={wanted.length}
          id={list}
          at={field}
          options={found.map(a => ({ value: String(a.id), label: a.name, detail: level(a) }))}
          active={active}
          setActive={setActive}
          pick={o => pick(found.find(a => String(a.id) === o.value)!)}
          close={() => setFound(null)}
          none={
            asked
              ? 'No administrative area found by that name'
              : 'Nothing found yet. Type the whole name and press Enter to look it up'
          }
        />
      )}
    </form>
  );
}
const BY_NUMBER = new Intl.Collator(undefined, { numeric: true });
const NUMBERS = icon('M3 5.500h4.500v4H3zM10.500 5.500H17v4h-6.500zM3 12.500h6.500v4H3zM12.500 12.500H17v4h-4.500z'),
  ROWS = icon('M3 5h14M3 10h14M3 15h14');
const SEARCH = icon('M13.500 8.500a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12.200 12.200l4.300 4.300'),
  FUNNEL = icon('M3 5h14M5.500 10h9M8 15h4');
type ListProps = { app: App; covered: boolean; of: unknown[] };
const List = memo(
  function List({ app, covered }: ListProps) {
    const menu = useMenu();
    const rows = app.routes(),
      all = rows.length > 0 && rows.every(r => app.checked.has(r.id));
    const types = app.foundModes(),
      on = types.filter(m => app.modes.has(m.id)).length;
    const shownAreas = app.areas.filter(a => a.on).length;
    const operators = app.foundOperators(),
      someone = operators.some(o => o.id),
      operatorsOn = operators.filter(o => app.operatorOn(o.id)).length;
    const picked = [
      on < types.length && `${on} of ${count(types.length, 'route type')}`,
      shownAreas < app.areas.length && `${shownAreas} of ${count(app.areas.length, 'area')}`,
      someone && operatorsOn < operators.length && `${operatorsOn} of ${count(operators.length, 'operator')}`,
      app.onlyIssues && 'only with problems',
    ]
      .filter(Boolean)
      .join(', ');
    /** In lines, as the list counts them. */
    const size = (ids: number[]) =>
      new Set(ids.filter(i => app.ds.relation(i)).map(i => masterOf(app.ds, i)?.id ?? i)).size;

    // A line is one row however many variants it has; the panel on the right lists those.
    const groups: { key: string; master?: OsmRelation; items: OsmRelation[] }[] = [];
    const at = new Map<string, number>();
    for (const r of rows) {
      const m = masterOf(app.ds, r.id),
        key = m ? 'm' + m.id : 'r' + r.id,
        i = at.get(key);
      if (i !== undefined) groups[i].items.push(r);
      else {
        at.set(key, groups.length);
        groups.push({ key, master: m, items: [r] });
      }
    }
    const empty = app.emptyRows(),
      ref = (g: (typeof groups)[number]) => g.items[0]?.tags?.ref ?? g.master?.tags?.ref ?? '\uffff';
    if (empty.length) {
      for (const m of empty) groups.push({ key: 'm' + m.id, master: m, items: [] });
      groups.sort((a, b) => BY_NUMBER.compare(ref(a), ref(b)));
    }
    return (
      <aside className="list" inert={covered}>
        <section className="load">
          <AreaSearch app={app} />
          {app.areas.length > 0 && (
            <ul className="chips">
              {app.areas.map(({ area, state, ids, on }) => (
                <li key={area.id} className={on ? '' : 'off'}>
                  <button
                    className="name"
                    data-tip={`${area.name}\nShow on the map`}
                    onClick={() => area.bbox && app.flyTo(area.bbox)}
                  >
                    {area.name}
                  </button>
                  {state === 'done' ? (
                    <span className="count">{size(ids)}</span>
                  ) : state === 'failed' ? (
                    <button
                      className="refresh"
                      aria-label={`Load ${area.name} again`}
                      data-tip={'Try again\nThis place could not be loaded'}
                      onClick={() => app.reloadAreas(area.id)}
                    >
                      <span className="flag maybe">{REFRESH}</span>
                    </button>
                  ) : (
                    <Spinner />
                  )}
                  <button
                    className="cross"
                    aria-label={`Remove ${area.name}`}
                    data-tip="Remove the area with its routes from the list"
                    onClick={() => app.removeArea(area.id)}
                  >
                    {CROSS}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="filter">
          <div className="row">
            <span className="search">
              {SEARCH}
              <input
                aria-label="Filter routes"
                placeholder="Search route by number or name"
                data-tip="Filter routes"
                data-key="/"
                value={app.query}
                onChange={e => app.set({ query: e.target.value })}
              />
              {app.query && (
                <button
                  className="quiet icon"
                  aria-label="Clear the filter"
                  onClick={e => {
                    app.set({ query: '' });
                    (e.currentTarget.previousElementSibling as HTMLElement).focus();
                  }}
                >
                  {CROSS}
                </button>
              )}
            </span>
            <button
              ref={menu.button}
              className={'light icon' + (app.filtered ? ' set' : '')}
              aria-expanded={menu.open}
              aria-label="Filters"
              data-tip={`Filters\n${picked ? `Shown: ${picked}` : 'Choose which routes to show'}`}
              data-key="T"
              onClick={menu.toggle}
            >
              {FUNNEL}
            </button>
          </div>
          {menu.open && (
            <div className="more modes" ref={menu.menu}>
              {app.areas.map(({ area, on, ids, state }) => (
                <label key={'a' + area.id}>
                  <input type="checkbox" checked={on} onChange={() => app.toggleArea(area.id)} />
                  <span className="t">{area.name}</span>
                  {state === 'done' && <small>{size(ids)}</small>}
                </label>
              ))}
              {app.areas.length > 0 && <hr />}
              {types.map(m => (
                <label key={m.id}>
                  <input type="checkbox" checked={app.modes.has(m.id)} onChange={() => app.toggleMode(m.id)} />
                  <span className="kind" style={{ background: `var(--route-${m.id.replace('_', '-')})` }}>
                    <ModeIcon mode={m.id} />
                  </span>
                  {m.label}
                  <small>{m.routes}</small>
                </label>
              ))}
              {types.length > 0 && <hr />}
              {someone && (
                <div className="operators" role="group" aria-label="Operators">
                  {operators.length > 2 && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!app.fewOperators}
                        ref={e => {
                          if (e) e.indeterminate = app.fewOperators && operatorsOn > 0;
                        }}
                        onChange={() => app.allOperators(app.fewOperators)}
                      />
                      All operators
                    </label>
                  )}
                  {operators.map(o => (
                    <label key={o.id}>
                      <input type="checkbox" checked={app.operatorOn(o.id)} onChange={() => app.toggleOperator(o.id)} />
                      <span className="t" data-tip={o.name || undefined}>
                        {o.name || 'No operator'}
                      </span>
                      <small>{o.lines}</small>
                    </label>
                  ))}
                </div>
              )}
              {someone && <hr />}
              <label>
                <input
                  type="checkbox"
                  checked={app.onlyIssues}
                  onChange={e => app.set({ onlyIssues: e.target.checked })}
                />
                Only with problems
              </label>
              <footer>
                <button className="ghost" disabled={!app.filtered} onClick={() => app.clearFilters()}>
                  Clear filters
                </button>
              </footer>
            </div>
          )}
        </section>
        {app.mayEdit && (
          <div className="new">
            <NewRoute app={app} />
          </div>
        )}
        <div className="row head">
          <label>
            {app.mayEdit && (
              <input
                type="checkbox"
                checked={all}
                disabled={!rows.length}
                onChange={() => app.checkAll(all ? [] : rows.map(r => r.id))}
              />
            )}
            {app.checked.size ? `${app.checkedLines} selected` : count(groups.length, 'route')}
          </label>
          <span className="grow" />
          {app.checked.size > 0 && (
            <button
              className="ghost"
              data-tip="Edit selected"
              data-key="Shift + E"
              onClick={() => app.set({ dialog: { kind: 'bulk' } })}
            >
              Edit selected
            </button>
          )}
          <span className="views" role="group" aria-label="View">
            {(
              [
                [false, 'List', ROWS],
                [true, 'Compact', NUMBERS],
              ] as const
            ).map(([v, name, pic]) => (
              <button
                key={name}
                className="light icon"
                aria-label={name}
                data-tip={name}
                aria-pressed={app.compact === v}
                onClick={() => app.setCompact(v)}
              >
                {pic}
              </button>
            ))}
          </span>
        </div>
        <div
          className={'rows' + (app.checked.size ? ' ticking' : '') + (app.compact && groups.length ? ' compact' : '')}
        >
          {!groups.length && (
            <p className="empty">
              {app.areas.some(a => a.state === 'waiting' || a.state === 'reading')
                ? 'Loading the routes.'
                : app.listed.length || app.filtered
                  ? 'No route matches the filter.'
                  : 'Move the map to a place you know and press “Show routes in this area”.' +
                    (app.backend.areas
                      ? ' You can also load a whole city, district or region with the search above.'
                      : '')}
            </p>
          )}
          {groups.map(({ key, master, items, items: [r] }) =>
            app.compact ? (
              <Chip key={key} app={app} master={master} items={items} />
            ) : master ? (
              <Line key={key} app={app} master={master} items={items} />
            ) : (
              <RouteItem
                key={key}
                app={app}
                r={r}
                onOpen={() => app.open(r.id, true)}
                check={`Select ${r.tags?.ref ?? r.id}`}
                actions
              />
            ),
          )}
        </div>
      </aside>
    );
  },
  (a, b) => a.covered === b.covered && a.of.every((x, i) => x === b.of[i]),
);

/** Which variant a line opens with: one that needs a look comes first, as far as its problems are known and shown. */
const firstOf = (app: App, items: OsmRelation[]): OsmRelation | undefined =>
  items.find(r => app.seenIssues(r.id).some(i => i.severity !== 'maybe')) ??
  items.find(r => app.seenIssues(r.id).length) ??
  items[0];

/** A line that does not say its type is drawn like its routes. */
const badgeOf = (master: OsmRelation, items: OsmRelation[]) =>
  modeOf(master.tags).id === 'other'
    ? { ...master, tags: { ...master.tags, route_master: items[0]?.tags?.route ?? '' } }
    : master;
const lineName = (master: OsmRelation) => shown(master.tags, 'name') ?? `Line ${master.tags?.ref ?? ''}`;
/** A line or route by its number alone. With Shift, or a long press on a touch screen, it is ticked instead of opened. */
function Chip({ app, master, items }: { app: App; master?: OsmRelation; items: OsmRelation[] }) {
  const r = master ? badgeOf(master, items) : items[0],
    name = master ? lineName(master) : routeTitle(r),
    ids = items.map(i => i.id),
    on = ids.filter(i => app.checked.has(i)).length,
    empty = !items.length;
  const is = ids.flatMap(i => app.seenIssues(i)),
    sure = is.filter(i => i.severity !== 'maybe').length + Number(empty),
    maybe = is.length > 0,
    edited = [...(master ? [master] : []), ...items].some(x => app.ds.edits.has('r' + x.id));
  const current = [...items, ...(empty ? [r] : [])].find(x => x.id === app.selected),
    can = app.mayEdit && !empty;
  const check = () => {
      const c = new Set(app.checked);
      for (const i of ids) on === ids.length ? c.delete(i) : c.add(i);
      app.checkAll([...c]);
    },
    latest = useRef(check);
  latest.current = check;
  const hold = useRef(onHold(() => latest.current()));
  const about = [modeOf(r.tags).label, shown(r.tags, 'operator')].filter(Boolean).join(' · '),
    notes = [
      empty ? 'No routes' : sure ? 'With problems' : maybe && 'With possible issues',
      edited && 'Edited, not saved yet',
    ]
      .filter(Boolean)
      .join('. ');
  // Without a number the name stands in its place, cut short.
  const shownAs = r.tags?.ref ? r : { ...r, tags: { ...r.tags, ref: name } };
  return (
    <button
      className={'chip' + (current ? ' on' : '') + (on ? ' ticked' : '')}
      aria-current={!!current || undefined}
      aria-label={[name, r.tags?.ref, on > 0 && 'selected', notes].filter(Boolean).join(', ')}
      data-tip={[name, about, notes].filter(Boolean).join('\n')}
      onMouseEnter={() => app.set({ hover: ids })}
      onMouseLeave={() => app.set({ hover: null })}
      {...(can && hold.current)}
      onClick={e => (e.shiftKey && can ? check() : app.open((current ?? firstOf(app, items) ?? r).id, true))}
    >
      <Badge r={shownAs} plain />
      {(sure > 0 || maybe) && <i className={'spot' + (sure ? ' sure' : '')} />}
      {edited && <i className="spot mine" />}
      {on > 0 && <i className="tick" />}
    </button>
  );
}

function Line({ app, master, items }: { app: App; master: OsmRelation; items: OsmRelation[] }) {
  const on = items.filter(r => app.checked.has(r.id)).length,
    seen = items.map(r => app.seenIssues(r.id)),
    empty = isEmptyLine(master),
    bad = seen.map(worst).filter(w => w === 'problem' || w === 'blocker'),
    maybe = seen.filter(l => l.some(i => i.severity === 'maybe')).length,
    name = lineName(master);
  const total = Math.max(items.length, master.members.filter(m => m.type === 'relation').length),
    current = [...items, ...(empty ? [master] : [])].find(r => r.id === app.selected),
    edited = [master, ...items].some(r => app.ds.edits.has('r' + r.id));
  const check = () => {
    const c = new Set(app.checked);
    for (const r of items) on === items.length ? c.delete(r.id) : c.add(r.id);
    app.checkAll([...c]);
  };
  const title = [
    name,
    [modeOf(items[0]?.tags ?? master.tags).label, shown(master.tags, 'operator')].filter(Boolean).join(' · '),
    empty
      ? 'No routes'
      : total > items.length
        ? `${items.length} of ${total} variants in this list`
        : count(total, 'variant'),
  ].join('\n');
  const latest = useRef(check);
  latest.current = check;
  const hold = useRef(onHold(() => latest.current())),
    id = (current ?? firstOf(app, items) ?? master).id;
  return (
    <div
      className={'item line' + (current ? ' on' : '')}
      onMouseEnter={() => app.set({ hover: items.map(r => r.id) })}
      onMouseLeave={() => app.set({ hover: null })}
      {...(app.mayEdit && !empty && hold.current)}
    >
      {app.mayEdit && (
        <input
          disabled={empty}
          type="checkbox"
          aria-label={`Select all variants of ${name}`}
          checked={on > 0 && on === items.length}
          ref={e => {
            if (e) e.indeterminate = on > 0 && on < items.length;
          }}
          onChange={check}
        />
      )}
      <button aria-current={!!current || undefined} onClick={() => app.open(id, true)}>
        <Badge r={badgeOf(master, items)} />
        <span className="t" data-tip={title}>
          {name}
        </span>
      </button>
      <Actions app={app} edit={id} link={master.id} name={name} />
      {maybe > 0 && (
        <span className="flag maybe" data-tip={`${count(maybe, 'variant')} with possible issues`}>
          {maybe}
        </span>
      )}
      {empty && (
        <span className="flag" data-tip="Line without routes">
          1
        </span>
      )}
      {bad.length > 0 && (
        <span
          className={'flag' + (bad.includes('blocker') ? ' stop' : '')}
          data-tip={`${count(bad.length, 'variant')} with problems`}
        >
          {bad.length}
        </span>
      )}
      {edited && <Edited />}
    </div>
  );
}
