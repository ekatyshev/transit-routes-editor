import { type DragEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { App } from '../app';
import { hexOf } from '../model/colours';
import { isEmptyLine, masterOf } from '../model/create';
import { guessSchema, memberPoint, type ServedStop, type StopEntry, servedStops } from '../model/members';
import { colorOf, MODES, modeOf } from '../model/modes';
import { planTurn } from '../model/paths';
import { repeatsOf } from '../model/repeats';
import { unevenTags } from '../model/sync';
import { isRing, type Link, legCoords, linksOf, traceRoute } from '../model/trace';
import type { Issue } from '../model/validate';
import { editorLinks } from '../osm/backend';
import { keyOf, type OsmRelation, type Tags } from '../osm/types';
import { keyText, leaveField } from './keys';
import { label, languageName, shown } from './lang';
import { Picker, Suggest } from './Picker';
import { Badge, Chevron, CROSS, count, DOWN, icon, routeTitle, Sign, Spinner, UP, useMenu } from './parts';
import { Actions, Edited, Links, onHold, PEN, RouteItem } from './RouteItem';

const lineTitle = (m: OsmRelation) => shown(m.tags, 'name') ?? `Line ${m.tags?.ref ?? ''}`;
/** A route_master that does not say its type is drawn like the route it belongs to. */
const badgeOf = (m: OsmRelation, r: OsmRelation) =>
  modeOf(m.tags).id === 'other' ? { ...m, tags: { ...m.tags, route_master: r.tags?.route ?? '' } } : m;

/** Done: the field that is still being edited is left first, so that it counts. */
export async function finish(app: App) {
  leaveField();
  app.retry('form');
  if (document.querySelector('.panel form.tagedit .bad'))
    return app.say('Two tags have the same key. Remove one of them first', 'error', 'form');
  await app.pending;
  app.setEditing(false);
}
/** Cancel: the same, but what was changed since Edit goes. */
function cancel(app: App) {
  leaveField();
  return app.session.cancel();
}

const VARIANT = icon('M3 5.500h14M3 10h7M3 14.500h5M14.500 10v7M11 13.500h7');
const PLATFORM = icon('M5 17V4.500h8v6H5M3 17h5M15.500 12v5M13 14.500h5'),
  KEYBOARD = icon(
    'M2.500 5.500h15v9.500h-15zM5.500 8.500h.01M8.500 8.500h.01M11.500 8.500h.01M14.500 8.500h.01M6.500 12h7',
  ),
  CONVERT = icon('M4 7h11.500M12.500 4l3 3-3 3M16 13.500H4.500M7.500 10.500l-3 3 3 3');
const PATH = icon(
    'M6.500 15.500h5a3 3 0 0 0 0-6h-3a2.700 2.700 0 0 1 0-5.400h4.500M4.500 15.500a1 1 0 1 0 .01 0M15 4.100a1 1 0 1 0 .01 0',
  ),
  DOTS = icon('M4.500 9.600a.4.4 0 1 0 .01 0M10 9.600a.4.4 0 1 0 .01 0M15.500 9.600a.4.4 0 1 0 .01 0');
/** A button of the toolbar. The picture alone does not say enough, so the tip has the name and what it does. */
const Tool = ({
  name,
  about,
  hotkey,
  on,
  off,
  f,
  children,
}: {
  name: string;
  about: string;
  hotkey?: string;
  on?: boolean;
  off?: boolean;
  f: () => void;
  children: ReactNode;
}) => (
  <button
    className="quiet icon"
    aria-label={name}
    data-tip={`${name}\n${about}`}
    data-key={hotkey}
    aria-pressed={on}
    disabled={off}
    onClick={f}
  >
    {children}
  </button>
);
const isBlank = (r: OsmRelation) => r.id < 0 && r.members.length < 2 && !r.tags?.ref;

/** The hotkey of a line in a menu. */
const Hint = ({ k }: { k: string }) => <kbd aria-hidden="true">{keyText(k)}</kbd>;

type Tab = 'stops' | 'ways' | 'info';
const TABS: Tab[] = ['stops', 'ways', 'info'];
export function RoutePanel({ app, r }: { app: App; r: OsmRelation }) {
  const [tab, setTab] = useState<Tab>(isBlank(r) ? 'info' : 'stops');
  const stops = servedStops(app.ds, r),
    legs = traceRoute(app.ds, r),
    issues = app.issuesOf(r.id),
    schema = guessSchema(app.ds, r),
    edit = app.editing;
  const master = app.onLine ? app.line : masterOf(app.ds, r.id),
    siblings = (master?.members ?? [])
      .filter(m => m.type === 'relation')
      .map(m => app.ds.relation(m.ref))
      .filter((x): x is OsmRelation => !!x),
    unread = app.unreadVariants().length;
  // A route just made opens at its number and type, and a new variant, which has them, at its stops.
  useEffect(() => {
    menuOf.current();
    if (isBlank(r)) setTab('info');
    else if (r.id < 0 && !r.members.length) setTab('stops');
  }, [r.id]);
  useEffect(() => {
    if (app.member !== null)
      setTab(
        stops.some(s => s.entries.some(e => e.index === app.member))
          ? 'stops'
          : legs.some(l => l.index === app.member)
            ? 'ways'
            : tab,
      );
  }, [app.member]);
  // Only when the download that follows selecting a route was cancelled or failed.
  const lack = app.busy || app.settling === r.id || app.filling === r.id ? 0 : app.missing(r.id).length;
  const { open: more, close: closeMore, ...menu } = useMenu();
  const menuOf = useRef(closeMore);
  menuOf.current = closeMore;
  const rerouting = !!app.rerouting.rest;
  const act = (f: () => unknown) => () => {
    closeMore();
    f();
  };
  const others = (id: number, text: string) =>
    editorLinks(id, app.backend.name).map(l => (
      <a
        key={l.name}
        onClick={() => closeMore()}
        href={l.url}
        target="_blank"
        rel="noreferrer"
        data-tip={`Open the version saved in OSM${l.name === 'JOSM' ? '. JOSM has to be running with Remote Control on' : ''}`}
      >
        {text} {l.name}
      </a>
    ));
  const nav = master && (
    <nav aria-label="This line">
      <div
        className={'item whole' + (app.onLine ? ' on' : '')}
        onMouseEnter={() => app.set({ hover: siblings.map(s => s.id) })}
        onMouseLeave={() => app.set({ hover: null })}
      >
        <button
          aria-current={app.onLine || undefined}
          data-tip="Properties of the whole line (route_master)"
          onClick={() => app.showLine()}
        >
          <span className="t">Whole line</span>
        </button>
        <Actions app={app} link={master.id} name={lineTitle(master)} />
        <small>{count(siblings.length + unread, 'variant')}</small>
        {app.ds.edits.has('r' + master.id) && <Edited />}
      </div>
      <div>
        {siblings.map(s => (
          <RouteItem key={s.id} plain app={app} r={s} onOpen={() => app.open(s.id, false, app.editMode)} />
        ))}
      </div>
      {unread > 0 && app.variants && (
        <p>
          {app.variants === 'reading' ? (
            <>
              <Spinner /> Reading {unread} more
            </>
          ) : (
            <>
              {unread} more could not be read.{' '}
              <button className="link" onClick={() => app.readVariants()}>
                Try again
              </button>
            </>
          )}
        </p>
      )}
    </nav>
  );
  // Apart from the others, which change the route that is open.
  const another = (
    <button
      className="quiet icon apart"
      aria-label="Create route variant"
      data-tip={`Create route variant\nA new, empty route of this line with the same number, colour, operator and network${master ? '' : '. The line is created as well'}`}
      disabled={rerouting}
      onClick={() => app.newVariant()}
    >
      {VARIANT}
    </button>
  );
  const uneven = master ? unevenTags(app.ds, master) : [],
    notable = uneven.filter(t => t.notable).map(t => (t.key === 'route' ? 'type' : t.key));
  const differ = notable.length > 0 && (
    <div className="lack">
      <Sign of="info" />
      <span data-tip={notable.join(', ')}>
        {notable.length > 2
          ? `${notable.length} tags differ`
          : `${notable.join(' and ')} ${notable.length > 1 ? 'differ' : 'differs'}`}{' '}
        within this line
      </span>
      {app.editMode && <button onClick={() => app.set({ dialog: { kind: 'sync', master: master!.id } })}>Sync…</button>}
    </div>
  );
  const mode = app.editMode ? (
    <div className="editing">
      <b>Editing</b>
      <span className="grow" />
      {!app.rerouting.rest && (
        <button data-tip={'Cancel\nLeave without the changes made since Edit'} onClick={() => cancel(app)}>
          Cancel
        </button>
      )}
      <button
        className="main"
        data-tip="Done"
        data-key="Ctrl + S"
        aria-keyshortcuts="Control+S Meta+S"
        onClick={() => finish(app)}
      >
        Done
      </button>
    </div>
  ) : null;
  // Editing starts here or in another editor: two buttons joined into one, as UUI's ControlGroup.
  const start = (id: number) => {
    const there = others(id, app.mayEdit ? 'Edit in' : 'Open in');
    return (
      (app.mayEdit || there.length > 0) && (
        <div className="tools">
          <span className="joined">
            {app.mayEdit && (
              <button
                className="main"
                data-tip="Edit"
                data-key="Ctrl + E"
                aria-keyshortcuts="Control+E Meta+E"
                onClick={() => app.setEditing(true)}
              >
                {PEN}Edit
              </button>
            )}
            {there.length > 0 && (
              <button
                className={app.mayEdit ? 'main arrow' : 'open-in'}
                ref={menu.button}
                aria-label={app.mayEdit ? 'Edit in another editor' : undefined}
                data-tip={app.mayEdit ? 'Edit in another editor' : undefined}
                aria-expanded={more}
                onClick={menu.toggle}
              >
                {!app.mayEdit && 'Open in…'}
                <Chevron up={more} />
              </button>
            )}
          </span>
          {more && there.length > 0 && (
            <div className="more editors" ref={menu.menu}>
              {there}
            </div>
          )}
        </div>
      )
    );
  };
  // The title stands for the whole line, so it stays the same whichever variant is open.
  const first = siblings[0] ?? r,
    whole = master && {
      ...badgeOf(master, first),
      tags: {
        ...(first.tags?.ref && { ref: first.tags.ref }),
        ...(first.tags?.colour && { colour: first.tags.colour }),
        ...badgeOf(master, first).tags,
      },
    };
  const top = (
    <div className="row">
      <Badge r={whole ?? r} />
      <h2>{master ? lineTitle(master) : routeTitle(r)}</h2>
      <button className="quiet icon" onClick={() => app.open(null)} aria-label="Close route" data-tip="Close route">
        {CROSS}
      </button>
    </div>
  );
  if (app.onLine && master)
    return (
      <aside className="panel" inert={!!app.asking}>
        <header>
          {top}
          {nav}
        </header>
        {mode ?? start(master.id)}
        {app.editMode && (
          <div className="tools">
            {!differ && !isEmptyLine(master) && (
              <button
                disabled={!uneven.length}
                data-tip={
                  uneven.length
                    ? 'Compare the tags of the line with those of its variants'
                    : 'The shared tags are the same on the whole line'
                }
                onClick={() => app.set({ dialog: { kind: 'sync', master: master.id } })}
              >
                Sync tags with variants
              </button>
            )}
            {another}
          </div>
        )}
        {differ}
        {isEmptyLine(master) && (
          <ul className="issues">
            <li className="problem">
              <Sign of="error" />
              <span className="text">
                <b>Line without routes</b>
              </span>
              {app.editMode && <button onClick={() => app.deleteLine(master.id)}>Delete the line</button>}
            </li>
          </ul>
        )}
        <div className="scroll line-tags">
          {app.editMode ? (
            <TagEditor
              key={master.id + app.lang}
              whole
              lang={app.lang}
              tags={master.tags ?? {}}
              onSave={t => app.changeTags(master.id, t)}
              suggest={t => app.suggestLineName(t)}
            />
          ) : (
            <TagView whole tags={master.tags ?? {}} />
          )}
        </div>
      </aside>
    );
  return (
    <aside className="panel" inert={!!app.asking}>
      <header>
        {top}
        {nav}
      </header>
      {!edit && start(r.id)}
      {mode}
      {edit && (
        <div className="tools">
          <Tool
            name="New platform"
            hotkey="P"
            about="Click the map where the platform is"
            on={app.tool === 'newstop'}
            f={() => app.setTool('newstop')}
          >
            {PLATFORM}
          </Tool>
          <Tool
            name="Continue by keyboard"
            hotkey="K"
            about="Lay roads from the end of the route"
            off={!legs.length || rerouting}
            f={() => app.continueRoute()}
          >
            {KEYBOARD}
          </Tool>
          <Tool
            name="Build path from stops"
            hotkey="B"
            about="Along the roads through all stops in order. Replaces the present ways"
            off={stops.length < 2 || rerouting}
            f={() => app.buildPath()}
          >
            {PATH}
          </Tool>
          {schema !== 'v2' && (
            <Tool
              name="Convert to PTv2"
              about="One route for each direction under a route_master, stops first in travel order, ways without forward and backward"
              off={rerouting}
              f={() => app.convertToV2()}
            >
              {CONVERT}
            </Tool>
          )}
          {another}
          <span className="grow" />
          <button
            className="quiet icon"
            ref={menu.button}
            aria-label="More"
            data-tip="More"
            disabled={rerouting}
            aria-expanded={more}
            onClick={menu.toggle}
          >
            {DOTS}
          </button>
          {more && (
            <div className="more" ref={menu.menu}>
              <button data-key="O" onClick={act(() => app.planOpposite())}>
                Create the opposite direction
                <Hint k="O" />
              </button>
              <button disabled={!legs.length} onClick={act(() => app.planDirections())}>
                Split into two directions
              </button>
              <button data-key="D" onClick={act(() => app.duplicate())}>
                Duplicate as a new variant
                <Hint k="D" />
              </button>
              <button data-key="Z" onClick={act(() => app.zoomTo(r.id))}>
                Zoom to the route
                <Hint k="Z" />
              </button>
              {others(r.id, 'Open in')}
              <hr />
              <button className="danger" onClick={act(() => app.deleteRoute())}>
                Delete this route
              </button>
            </div>
          )}
        </div>
      )}
      {lack > 0 && (
        <div className="lack">
          <Sign of="info" />
          <span>{count(lack, 'member')} not downloaded</span>
          <button onClick={() => app.downloadMembers()}>Download</button>
        </div>
      )}
      {differ}
      <Issues app={app} list={issues} />
      <div className="tabs" role="tablist">
        {(
          [
            ['stops', 'Stops', stops.length],
            ['ways', 'Ways', legs.length],
            ['info', 'Info'],
          ] as const
        ).map(([k, t, n]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            data-tip={t}
            data-key={TABS[(TABS.indexOf(tab) + 1) % 3] === k ? ']' : tab === k ? undefined : '['}
            onClick={() => setTab(k)}
          >
            {t}
            {n !== undefined && (
              <>
                {' '}
                <span className="count">{n}</span>
              </>
            )}
          </button>
        ))}
      </div>
      <div className="scroll">
        {tab === 'stops' && <Stops app={app} r={r} stops={stops} />}
        {tab === 'ways' && <Ways app={app} r={r} />}
        {tab === 'info' && !edit && <TagView tags={r.tags ?? {}} />}
        {tab === 'info' && edit && (
          <TagEditor
            key={r.id + app.lang}
            lang={app.lang}
            tags={r.tags ?? {}}
            onSave={t => app.changeTags(r.id, t)}
            suggest={t => app.suggestName(t, r.id)}
          />
        )}
      </div>
    </aside>
  );
}

/** What is pointed at in a list, by mouse or keyboard, is shown on the map. */
const shows = (app: App, members: number[] = []) => ({
  onMouseEnter: () => app.point(members),
  onMouseLeave: () => app.point([]),
  onFocus: () => app.point(members),
  onBlur: () => app.point([]),
});
type Repeats = ReturnType<typeof repeatsOf>;
/** Which time this is that the route has the stop or road. A click goes on to the next one. */
function Nth({
  app,
  of,
  what,
  go,
}: {
  app: App;
  of: ReturnType<Repeats['get']>;
  what: string;
  go: (i: number) => void;
}) {
  if (!of) return null;
  const n = of.all.length;
  return (
    <button
      className="nth"
      data-tip={`This ${what} is in the route ${n} times`}
      onClick={() => {
        app.point([]);
        go(of.all[of.nth % n]);
      }}
    >
      {of.nth} of {n}
    </button>
  );
}

function Issues({ app, list }: { app: App; list: Issue[] }) {
  useEffect(() => () => app.point([]), []);
  const open = app.panelMaybe;
  if (!list.length) return null;
  const main = list.filter(i => i.severity !== 'maybe'),
    shown = open ? list : main;
  return (
    <ul className="issues">
      {shown.map(i => (
        <li key={i.code + i.title} className={i.severity} {...shows(app, i.members)}>
          <Sign of={i.severity === 'maybe' ? 'maybe' : 'error'} />
          <button
            className="text"
            disabled={!i.members?.length}
            onClick={() => {
              const at = i.members![0];
              app.set({ member: at, chosen: new Set() });
              const p = memberPoint(app.ds, app.route!.members[at]);
              if (p) app.flyTo(p);
            }}
          >
            <b>{i.title}</b>
            {i.detail && <small>{i.detail}</small>}
          </button>
          {app.editing && !app.rerouting.rest && app.replacing.sameProblem(i) > 0 && (
            <button
              className="also"
              data-tip="Shows these routes. Then you draw the new path once for all"
              onClick={() => app.replacing.findProblem(i)}
            >
              Also in {count(app.replacing.sameProblem(i), 'other route')}
            </button>
          )}
          {app.editing && i.code === 'gaps' && !i.bulk && (
            <button onClick={() => app.fillGap(i.members![0])}>Fill{i.members!.length > 1 ? ' first' : ''}</button>
          )}
          {app.editing && i.code === 'gaps' && !i.bulk && !app.rerouting.rest && app.sortPlan() && (
            <button
              data-tip="Puts the ways in the order in which the route passes its stops. Shows the result first"
              onClick={() => app.planSort()}
            >
              Fix order…
            </button>
          )}
          {app.editing && i.fix && !(i.code === 'gaps' && !i.bulk && app.sortPlan()) && (
            <button data-tip={i.fix.about} onClick={() => app.fix(i)}>
              {i.fix.label}
            </button>
          )}
        </li>
      ))}
      {list.length > main.length && (
        <li className="possible">
          <button
            className="link"
            data-tip="These may be fine as they are, or cannot be changed in the route itself"
            onClick={() => app.setMaybe(!open)}
          >
            {open ? 'Hide possible issues' : `Show ${count(list.length - main.length, 'possible issue')}`}
          </button>
        </li>
      )}
    </ul>
  );
}

const STOP_ROLES = [
  'platform',
  'platform_entry_only',
  'platform_exit_only',
  'stop',
  'stop_entry_only',
  'stop_exit_only',
];
function Stops({ app, r, stops }: { app: App; r: OsmRelation; stops: ServedStop[] }) {
  const repeats = repeatsOf(r),
    same = repeats.get(app.member ?? -1)?.all ?? [];
  useEffect(() => () => app.point([]), []);
  const drag = useRef<number[] | null>(null),
    [over, setOver] = useState<{ stop: number; down: boolean } | null>(null),
    on = useRef<HTMLElement>(null);
  useEffect(() => {
    on.current?.scrollIntoView({ block: 'nearest' });
  }, [app.member, app.single]);
  if (!stops.length)
    return (
      <p className="empty">
        {!app.editing
          ? 'This route has no stops yet.' + (app.mayEdit ? ' Press Edit to add them.' : '')
          : 'Zoom in and click the platforms on the map in travel order. The path can then be built for you.'}
      </p>
    );
  const first = (k: number) => stops[k].entries[0].index,
    after = (k: number) => stops[k].entries.at(-1)!.index + 1,
    keyIn = (e: StopEntry) => keyOf(e.member.type, e.member.ref);
  const start = (which: number[]) => (e: DragEvent) => {
    e.stopPropagation(); // a row is dragged without the rest of its stop
    drag.current = which;
  };
  const choose = (e: StopEntry, single: boolean) => () => {
    app.set({ member: e.index, single: single ? e.index : null, chosen: new Set() });
    if (e.at) app.flyTo(e.at);
  };
  const entryAt = (i: number) => stops.flatMap(s => s.entries).find(e => e.index === i)!;
  /** What can be done with a whole stop, or with one of its two rows. `k` is the place of the stop. */
  const acts = (k: number, which: StopEntry[]) => {
    const ix = which.map(e => e.index),
      [one] = which,
      role = which.length === 1,
      moves = !role || stops[k].entries.length === 1 || one.cls === 'stop';
    return (
      <span className="acts">
        {/* A platform is moved together with its stop position, by the stop they make. */}
        {moves && (
          <>
            <button
              className="icon"
              aria-label="Move up"
              data-tip="Move up"
              data-key="Alt + ↑"
              disabled={!k}
              onClick={() => app.move(ix, first(k - 1))}
            >
              {UP}
            </button>
            <button
              className="icon"
              aria-label="Move down"
              data-tip="Move down"
              data-key="Alt + ↓"
              disabled={k === stops.length - 1}
              onClick={() => app.move(ix, after(k + 1))}
            >
              {DOWN}
            </button>
          </>
        )}
        {role && <Role value={one.member.role} options={STOP_ROLES} onChange={v => app.setRole(one.index, v)} />}
        <button data-tip={'Remove\nTake it out of this route'} data-key="Delete" onClick={() => app.remove(ix)}>
          Remove
        </button>
        {role && app.ds.get(keyIn(one)) && (
          <button
            data-tip="Rename, move or delete the stop itself"
            onClick={() => app.editStop(one.member.type, one.member.ref)}
          >
            Edit stop…
          </button>
        )}
      </span>
    );
  };
  const link = (e: StopEntry, name: string) =>
    app.ds.get(keyIn(e)) && (
      <span className="hover-acts">
        <Links app={app} type={e.member.type} id={e.member.ref} name={name} />
      </span>
    );
  const handle = app.editing && (
    <span className="drag" data-tip="Drag to reorder">
      {DRAG}
    </span>
  );
  return (
    <ol className={'stops' + (app.editing ? ' movable' : '')}>
      {stops.map((s, k) => {
        // The name is that of the platform, and the same for both.
        const both = [...s.entries].sort((a, b) => Number(b.cls === 'platform') - Number(a.cls === 'platform')),
          [main] = both,
          pair = both.length > 1;
        const name =
          both.map(e => shown(app.ds.get(keyIn(e))?.tags, 'name')).find(Boolean) ||
          s.name ||
          (app.ds.get(keyIn(main))
            ? 'Unnamed stop'
            : app.ds.isDeleted(keyIn(main))
              ? 'Deleted in OSM'
              : 'Not downloaded');
        const chosen = s.entries.some(e => e.index === app.member),
          single = pair && chosen && app.single === app.member,
          whole = chosen && !single,
          ix = s.entries.map(e => e.index),
          times = [main, ...both].map(e => repeats.get(e.index)).find(Boolean);
        return (
          <li
            key={`${main.index}:${main.member.ref}`}
            ref={whole ? (on as RefObject<HTMLLIElement>) : undefined}
            className={
              (whole ? 'on ' : !chosen && ix.some(i => same.includes(i)) ? 'also ' : '') +
              (pair ? 'both ' : '') +
              (over?.stop === k ? (over.down ? 'over down' : 'over') : '')
            }
            {...shows(app, ix)}
            draggable={app.editing}
            onDragStart={start(ix)}
            onDragOver={e => {
              e.preventDefault();
              const down = !!drag.current && drag.current[0] < first(k);
              if (over?.stop !== k || over.down !== down) setOver({ stop: k, down });
            }}
            onDragEnd={() => setOver(null)}
            onDrop={() => {
              setOver(null);
              const from = drag.current;
              drag.current = null;
              // On its own stop nothing changes. Further down it goes after the stop it is dropped on, further up before it.
              if (from && !s.entries.some(e => e.index === from[0]))
                app.move(from, from[0] < first(k) ? after(k) : first(k));
            }}
          >
            {handle}
            <span className="num">{k + 1}</span>
            <button
              className="text"
              data-tip={pair ? undefined : main.member.role || 'no role'}
              onClick={choose(main, false)}
            >
              {name}
            </button>
            <Nth app={app} of={times} what="stop" go={i => choose(entryAt(i), false)()} />
            {!pair && link(main, name)}
            {pair && (
              <div className="parts">
                {both.map(e => {
                  const picked = single && e.index === app.member,
                    what = e.cls === 'platform' ? 'Platform' : 'Stop position';
                  return (
                    <div
                      key={e.cls}
                      ref={picked ? (on as RefObject<HTMLDivElement>) : undefined}
                      className={picked ? 'on' : ''}
                      draggable={app.editing && e.cls === 'stop'}
                      onDragStart={e.cls === 'stop' ? start([e.index]) : undefined}
                    >
                      {e.cls === 'stop' && handle}
                      <button className="text" data-tip={e.member.role || 'no role'} onClick={choose(e, true)}>
                        {what}
                      </button>
                      {link(e, `${what}, ${name}`)}
                      {app.editing && picked && acts(k, [e])}
                    </div>
                  );
                })}
              </div>
            )}
            {app.editing && whole && acts(k, s.entries)}
          </li>
        );
      })}
    </ol>
  );
}
const DRAG = (
  <svg viewBox="0 0 6 14" width="6" height="14" aria-hidden="true" fill="currentColor">
    {[2, 7, 12].flatMap(y => [1, 5].map(x => <circle key={`${x}${y}`} cx={x} cy={y} r="1" />))}
  </svg>
);
function Role({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <Picker
      label="Role"
      value={value}
      onChange={onChange}
      options={[...new Set([value, ...options])].map(o => ({ value: o, label: o || 'no role' }))}
    />
  );
}

function Ways({ app, r }: { app: App; r: OsmRelation }) {
  const on = useRef<HTMLLIElement>(null),
    last = useRef<number | null>(null),
    legs = traceRoute(app.ds, r),
    links = linksOf(app.ds, r, legs),
    two = links.some(l => l.some(x => x.rail === 1)),
    old = app.rerouting.oldRoads(),
    repeats = repeatsOf(r),
    same = repeats.get(app.member ?? -1)?.all ?? [];
  useEffect(() => () => app.point([]), []);
  useEffect(() => {
    on.current?.scrollIntoView({ block: 'nearest' });
  }, [app.member]);
  if (!legs.length)
    return (
      <p className="empty">
        {app.editing
          ? 'No ways yet. Build the path from the stops, or zoom in and click roads on the map.'
          : 'This route has no ways yet. Press Edit to add them.'}
      </p>
    );
  const n = app.chosen.size,
    all = n === legs.length,
    first = legs.findIndex(l => app.chosen.has(l.index)),
    whole = n > 0 && legs.slice(first, first + n).every(l => app.chosen.has(l.index));
  const tick = (is: number[], yes: boolean) => {
    const c = new Set(app.chosen);
    for (const i of is) yes ? c.add(i) : c.delete(i);
    app.set({ chosen: c, member: null });
  };
  /** With Shift everything from the last way touched up to this one is ticked. */
  const upTo = (i: number, shift: boolean) => {
    const from = shift ? (last.current ?? app.member) : null;
    last.current = i;
    if (from === null) return false;
    tick(
      legs.map(l => l.index).filter(x => x >= Math.min(from, i) && x <= Math.max(from, i)),
      true,
    );
    return true;
  };
  const click = (i: number, shift: boolean) => {
    if (upTo(i, shift && app.editing)) return;
    app.set({ member: i, chosen: new Set() });
    const l = legs.find(x => x.index === i),
      c = l && legCoords(app.ds, l);
    if (c?.length) app.flyTo(c[c.length >> 1]);
  };
  return (
    <>
      {app.editing && (
        <div className="row head">
          <label>
            <input
              type="checkbox"
              aria-label="Select all ways"
              checked={all}
              onChange={() =>
                tick(
                  legs.map(l => l.index),
                  !all,
                )
              }
            />
            {n ? `${n} selected` : 'Select all'}
          </label>
          <span className="grow" />
          {n > 0 && (
            <button className="ghost" onClick={() => app.remove([...app.chosen])}>
              Remove
            </button>
          )}
        </div>
      )}
      <ol className={'ways' + (app.editing ? ' tickable' : '') + (two ? ' two' : '') + (n ? ' ticking' : '')}>
        {legs.map((l, n) => {
          const t = app.ds.way(l.way)?.tags ?? {},
            m = r.members[l.index],
            ticked = app.chosen.has(l.index),
            name =
              label(t) ??
              (l.missing ? (app.ds.isDeleted('w' + l.way) ? 'Deleted in OSM' : 'Not downloaded') : 'Unnamed');
          const more = [t.junction, m.role && `role ${m.role}`].filter(Boolean).join(' · ');
          return (
            <WayRow
              key={l.index}
              at={app.member === l.index ? on : undefined}
              className={ticked || app.member === l.index ? 'on' : same.includes(l.index) ? 'also' : ''}
              shows={shows(app, [l.index])}
              onHold={() => app.editing && tick([l.index], !app.chosen.has(l.index))}
            >
              {links[n].map(k => (
                <Rail
                  key={k.rail}
                  k={k}
                  two={two}
                  warn={app.panelMaybe}
                  end={k.rail ? undefined : !n ? 'first' : n === legs.length - 1 ? 'last' : undefined}
                />
              ))}
              {l.gapBefore && !two && <Gap app={app} r={r} at={l.index} leg={n} />}
              {app.editing && (
                <input
                  type="checkbox"
                  aria-label={`Select ${name}`}
                  checked={ticked}
                  onChange={e => {
                    if (!upTo(l.index, (e.nativeEvent as MouseEvent).shiftKey)) tick([l.index], !ticked);
                  }}
                />
              )}
              <button className="text" onClick={e => click(l.index, e.shiftKey)}>
                <span>{name}</span>
                {more && <small>{more}</small>}
              </button>
              <Nth app={app} of={repeats.get(l.index)} what="way" go={i => click(i, false)} />
              {!l.missing && (
                <span className="hover-acts">
                  <Links app={app} type="way" id={l.way} name={name} />
                </span>
              )}
              {app.editing && app.member === l.index && (
                <span className="acts">
                  <Role
                    value={m.role}
                    options={['', 'hail_and_ride', 'forward', 'backward']}
                    onChange={v => app.setRole(l.index, v)}
                  />
                  {!l.missing && isRing(app.ds.way(l.way)!) && n === legs.length - 1 && (
                    <button
                      data-tip={'Exit or end…\nWhere the route leaves this loop, or ends on it'}
                      onClick={() => app.loops.ask(l.way)}
                    >
                      Exit or end…
                    </button>
                  )}
                  {!l.missing && (
                    <button data-tip="Split…" data-key="X" onClick={() => app.startSplit(l.way)}>
                      Split…
                    </button>
                  )}
                  <button data-tip="Remove" data-key="Delete" onClick={() => app.remove([l.index])}>
                    Remove
                  </button>
                  {!l.missing && !app.rerouting.rest && n < legs.length - 1 && (
                    <button
                      data-tip={'Reroute from here\nGive the route a new shape after this road'}
                      data-key="R"
                      onClick={() => app.rerouting.start(l.index)}
                    >
                      Reroute from here
                    </button>
                  )}
                </span>
              )}
            </WayRow>
          );
        })}
        {old.length > 0 && <li className="was">Old route from here. Click a road to use it again</li>}
        {old.map(l => {
          const name = label(app.ds.way(l.way)?.tags) ?? 'Unnamed',
            c = legCoords(app.ds, l);
          return (
            <li key={'old' + l.index} className="old">
              <span className="rail" style={{ left: 13 }} />
              <button
                className="text"
                data-tip="Add this road to the new part"
                disabled={l.missing || app.drive?.busy}
                onClick={() => app.addRoad(l.way, c[c.length >> 1])}
              >
                <span>{name}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {app.editing && n > 0 && (
        <div className="more-acts">
          <button
            className="ghost"
            disabled={!whole}
            data-tip={whole ? undefined : 'Only for ways that follow each other'}
            onClick={() => app.replacing.shareChosen()}
          >
            Apply to other routes
          </button>
          <button
            className="ghost"
            disabled={!whole}
            data-tip={
              whole
                ? 'Lists the routes with these ways. Then you draw the new path once'
                : 'Only for ways that follow each other'
            }
            onClick={() => app.replacing.findChosen()}
          >
            Find in all routes and replace
          </button>
        </div>
      )}
    </>
  );
}
function WayRow({
  at,
  className,
  shows,
  onHold: f,
  children,
}: {
  at?: RefObject<HTMLLIElement | null>;
  className: string;
  shows: object;
  onHold: () => void;
  children: ReactNode;
}) {
  const latest = useRef(f);
  latest.current = f;
  const hold = useRef(onHold(() => latest.current()));
  return (
    <li ref={at} className={className} {...shows} {...hold.current}>
      {children}
    </li>
  );
}

function Gap({ app, r, at, leg }: { app: App; r: OsmRelation; at: number; leg: number }) {
  const turn = planTurn(app.ds, r, leg);
  return (
    <div className="gap">
      <svg className="torn" viewBox="29 27 20 35" aria-hidden="true">
        <path d="M33.500 30.500C35.500 30.500 37 29 37 27H41C41 30 39.500 32.500 36.500 33.500L33.500 30.500ZM44.500 58.500C42.500 58.500 41 60 41 62L37 62C37 59 38.500 56.500 41.500 55.500L44.500 58.500Z" />
      </svg>
      <button className="text" data-tip="Show on the map" onClick={() => app.zoomToGap(leg)}>
        {turn ? 'Turns off partway along the road' : 'Gap'}
      </button>
      {app.editing && <button onClick={() => app.fillGap(at)}>{turn ? 'Split there' : 'Fill along roads'}</button>}
    </div>
  );
}
/** One row of the line of travel. With possible issues shown it is orange where it goes against one-way. */
function Rail({ k, two, warn, end }: { k: Link; two: boolean; warn: boolean; end?: 'first' | 'last' }) {
  const text = [
    end && `${end} way of the route`,
    two && (k.rail ? 'Backward line' : 'Forward line'),
    k.missing
      ? 'not downloaded'
      : k.ring
        ? 'roundabout'
        : k.dir === 1
          ? 'along the direction of the road'
          : 'against the direction of the road',
    k.against && 'against one-way',
    k.gap && 'gap before this road',
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <span
      className={[
        'rail',
        k.first && 'first',
        k.last && 'last',
        k.gap && (two ? 'brk' : 'torn'),
        k.missing && 'missing',
        warn && k.against && 'against',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ left: k.rail ? 33 : 13 }}
      role="img"
      aria-label={text}
      data-tip={end && !k.missing ? (end === 'first' ? 'The route starts here' : 'The route ends here') : undefined}
    >
      {end && !k.missing ? (
        <svg viewBox="0 0 20 20">
          <circle cx="10" cy="10" r="8" fill="var(--uui-text-tertiary)" />
          {end === 'first' ? (
            <path
              d="M6.500 7.500h7L10 13.800z"
              fill="var(--uui-neutral-0)"
              stroke="var(--uui-neutral-0)"
              strokeLinejoin="round"
            />
          ) : (
            <rect x="6.800" y="6.800" width="6.400" height="6.400" rx="1" fill="var(--uui-neutral-0)" />
          )}
        </svg>
      ) : (
        (k.missing || k.ring) && (
          <svg viewBox="0 0 20 20">
            {k.missing ? (
              <text x="10" y="15" textAnchor="middle" fontWeight="600">
                ?
              </text>
            ) : (
              <circle
                cx="10"
                cy="10"
                r="6"
                fill="var(--uui-neutral-0)"
                stroke={warn && k.against ? 'var(--route-against-oneway)' : 'var(--route-way-line)'}
                strokeWidth="3"
              />
            )}
          </svg>
        )
      )}
    </span>
  );
}

/** The tags nearly every route needs. They keep their place even when empty; everything else is listed below them. */
const MAIN: [key: string, label: string][] = [
  ['ref', 'Number'],
  ['name', 'Name'],
  ['from', 'From'],
  ['to', 'To'],
  ['via', 'Via'],
  ['operator', 'Operator'],
  ['network', 'Network'],
  ['colour', 'Colour'],
];
const TRANSLATED = ['name', 'from', 'to', 'via', 'operator', 'network'];
const SUGGESTED = [
  'interval',
  'opening_hours',
  'duration',
  'charge',
  'website',
  'roundtrip',
  'public_transport:version',
  'name:en',
  'from:en',
  'to:en',
  'note',
  'fixme',
];
/** A route_master has no ends of its own. */
const mainOf = (whole?: boolean) => (whole ? MAIN.filter(([k]) => !['from', 'to', 'via'].includes(k)) : MAIN);
function TagView({ tags, whole }: { tags: Tags; whole?: boolean }) {
  const type = whole ? 'route_master' : 'route',
    main = [[type, 'Type'], ...mainOf(whole)].filter(([k]) => tags[k]),
    rest = Object.keys(tags)
      .filter(k => !main.some(m => m[0] === k))
      .sort();
  const link = (v: string) =>
    /^https?:\/\/\S+$/.test(v) ? (
      <a href={v} target="_blank" rel="noreferrer">
        {v}
      </a>
    ) : (
      v
    );
  return (
    <div className="tagview">
      <dl>
        {main.map(([k, text]) => (
          <div key={k}>
            <dt>{text}</dt>
            <dd>
              {k === 'colour' && <i style={{ background: colorOf(tags) }} />}
              {k === type ? modeOf(tags).label : TRANSLATED.includes(k) ? shown(tags, k) : tags[k]}
            </dd>
          </div>
        ))}
      </dl>
      {rest.length > 0 && (
        <>
          <h3>Other tags</h3>
          <dl>
            {rest.map(k => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{link(tags[k])}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}
/** What the browser's colour window gives. It reports every move, so the choice counts when the window is closed. */
function ColourField({
  value,
  onMove,
  onChoose,
}: {
  value: string;
  onMove: (v: string) => void;
  onChoose: () => void;
}) {
  const el = useRef<HTMLInputElement>(null),
    done = useRef(onChoose);
  done.current = onChoose;
  useEffect(() => {
    const e = el.current!,
      f = () => done.current();
    e.addEventListener('change', f);
    return () => e.removeEventListener('change', f);
  }, []);
  return (
    <input ref={el} type="color" aria-label="Choose the colour" value={value} onChange={e => onMove(e.target.value)} />
  );
}
/** Another tag. `was` is the key it has in the data now, empty for a tag that is not there yet. */
interface Row {
  id: number;
  k: string;
  v: string;
  was: string;
}
let rowId = 0;
/**
 * There is no button to apply: a field counts when it is left or Enter is pressed, so that Undo takes back a whole field.
 * `onSave` gets only what has changed, null for a tag that goes. Changes from elsewhere, such as Undo, come into the fields
 * that are not being edited, and the form itself stays, so nothing half done gets lost.
 */
export function TagEditor({
  tags,
  lang,
  onSave,
  suggest,
  whole,
}: {
  whole?: boolean;
  tags: Tags;
  lang: string;
  onSave: (t: Record<string, string | null>) => Promise<void>;
  suggest: (t: Tags) => string;
}) {
  // With another language chosen, its own version of each name can be edited next to the local one.
  const type = whole ? 'route_master' : 'route',
    shownFirst = mainOf(whole);
  const fixed = [type, ...shownFirst.flatMap(([k]) => (lang && TRANSLATED.includes(k) ? [k, `${k}:${lang}`] : [k]))],
    isFixed = (k: string) => fixed.includes(k.trim());
  const [main, putMain] = useState<Tags>(() => Object.fromEntries(fixed.map(k => [k, tags[k] ?? ''])));
  const [rows, putRows] = useState<Row[]>(() =>
    Object.entries(tags)
      .filter(([k]) => !isFixed(k))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({ id: ++rowId, k, v, was: k })),
  );
  // What is in the fields at this moment, also between two drawings.
  const now = useRef({ main, rows, tags, onSave, sent: null as Tags | null });
  now.current.onSave = onSave;
  const setMain = (p: Tags) => putMain((now.current.main = { ...now.current.main, ...p })),
    setRows = (r: Row[]) => putRows((now.current.rows = r));
  const set = (id: number, p: Partial<Row>) => setRows(now.current.rows.map(x => (x.id === id ? { ...x, ...p } : x)));
  /** A key that is there already. Only the row where it was typed is wrong. */
  const twice = (x: Row, all: Row[]) => {
    const k = x.k.trim();
    return !!k && k !== x.was && (isFixed(k) || all.some(y => y !== x && y.k.trim() === k));
  };
  const wanted = () => {
    const { main, rows, tags } = now.current,
      kept = rows.filter(x => twice(x, rows) && x.was && tags[x.was]).map(x => [x.was, tags[x.was]]);
    return Object.fromEntries(
      [...kept, ...Object.entries(main), ...rows.filter(x => !twice(x, rows)).map(x => [x.k, x.v])]
        .map(([k, v]) => [k.trim(), v.trim()])
        .filter(([k, v]) => k && v),
    ) as Tags;
  };
  const commit = () => {
    const next = wanted(),
      tags = now.current.sent ?? now.current.tags,
      d = Object.fromEntries([
        ...Object.keys(tags)
          .filter(k => !next[k])
          .map(k => [k, null]),
        ...Object.entries(next).filter(([k, v]) => tags[k] !== v),
      ]);
    if (!Object.keys(d).length) return;
    now.current.sent = next;
    now.current.onSave(d).finally(() => {
      if (now.current.sent === next) now.current.sent = null;
    });
  };
  const latest = useRef(commit);
  latest.current = commit;
  // What a tag changes can move the form, by a warning more or less above it. So when a press of the mouse takes the focus away,
  // the field counts just before the click, or else what was pressed would slide off from under the pointer.
  const down = useRef(false);
  useEffect(() => {
    const press = () => {
        down.current = true;
      },
      release = () => {
        down.current = false;
      };
    window.addEventListener('pointerdown', press, true);
    for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, release, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      for (const n of ['pointerup', 'pointercancel']) window.removeEventListener(n, release, true);
    };
  }, []);
  const leave = () => {
    if (!down.current) return commit();
    // Only once: after the click the next field may be in use already, and what is half typed there does not count yet.
    let done = false;
    const go = () => {
      window.removeEventListener('click', go, true);
      if (!done) {
        done = true;
        latest.current();
      }
    };
    window.addEventListener('click', go, true);
    window.addEventListener('pointerup', () => setTimeout(go), { once: true });
  };
  // The map can open another route without taking the focus out of the field first.
  useEffect(() => () => latest.current(), []);
  const json = JSON.stringify(tags);
  useLayoutEffect(() => {
    const { tags: old, main, rows } = now.current;
    if (old === tags) return;
    now.current.tags = tags;
    const moved = (k: string) => (old[k] ?? '') !== (tags[k] ?? ''),
      idle = (k: string, v: string) => v.trim() === (old[k] ?? '');
    setMain(Object.fromEntries(fixed.filter(k => moved(k) && idle(k, main[k])).map(k => [k, tags[k] ?? ''])));
    const left = rows.flatMap((x): Row[] => {
      const k = x.k.trim();
      if (k && moved(k) && idle(k, x.v)) return tags[k] ? [{ ...x, v: tags[k], was: k }] : [];
      if (tags[k] && tags[k] === x.v.trim()) return [{ ...x, was: k }];
      return [{ ...x, was: tags[x.was] ? x.was : '' }];
    });
    const more = Object.keys(tags).filter(
      k => !isFixed(k) && moved(k) && !left.some(x => x.k.trim() === k || x.was === k),
    );
    setRows([...left, ...more.map(k => ({ id: ++rowId, k, v: tags[k], was: k }))]);
  }, [json]);
  const made = suggest(wanted()),
    add = useRef<HTMLDivElement>(null);
  const field = (k: string, text: string, id = 'tag-' + k) => (
    <div key={k}>
      <label htmlFor={id} data-tip={k}>
        {text}
      </label>
      {k === type ? (
        <Picker
          id={id}
          value={main[type]}
          onChange={v => {
            setMain({ [type]: v });
            commit();
          }}
          options={[...new Set([main[type], ...MODES.map(m => m.id)])].map(m => ({
            value: m,
            label: MODES.find(x => x.id === m)?.label ?? (m || 'not set'),
          }))}
        />
      ) : (
        <input id={id} autoComplete="off" value={main[k]} onChange={e => setMain({ [k]: e.target.value })} />
      )}
      {k === 'colour' && (
        <ColourField value={hexOf(main.colour) ?? '#888888'} onMove={colour => setMain({ colour })} onChoose={commit} />
      )}
      {k === 'name' && (
        <button
          type="button"
          disabled={!made || made === main.name}
          data-tip={
            !made
              ? whole
                ? 'Needs a number'
                : 'Needs From and To'
              : made === main.name
                ? 'The name already is what the other fields give'
                : `Make it from the other fields: ${made}`
          }
          onClick={() => {
            setMain({ name: made });
            commit();
          }}
        >
          Generate
        </button>
      )}
    </div>
  );
  return (
    <form
      className="tagedit"
      autoComplete="off"
      onSubmit={e => e.preventDefault()}
      onBlur={e => {
        if (e.target instanceof HTMLInputElement) leave();
      }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.defaultPrevented && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          commit();
        }
      }}
    >
      <div className="main-tags">
        {field(type, 'Type')}
        {shownFirst.flatMap(([k, text]) => [
          field(k, text),
          ...(lang && TRANSLATED.includes(k) ? [field(`${k}:${lang}`, `${text}, ${languageName(lang)}`)] : []),
        ])}
      </div>
      <h3>Other tags</h3>
      {rows.map(x => {
        const bad = twice(x, rows);
        return (
          <div key={x.id} ref={x === rows.at(-1) ? add : undefined} className={bad ? 'twice' : undefined}>
            <Suggest label="Key" options={SUGGESTED} value={x.k} onChange={k => set(x.id, { k })} />
            <input aria-label={`Value of ${x.k}`} value={x.v} onChange={e => set(x.id, { v: e.target.value })} />
            <button
              type="button"
              className="quiet icon"
              aria-label={`Remove ${x.k}`}
              onClick={() => {
                setRows(now.current.rows.filter(y => y.id !== x.id));
                commit();
              }}
            >
              {CROSS}
            </button>
            {bad && (
              <small className="bad" role="alert">
                “{x.k.trim()}” is there already. Change or remove one of them
              </small>
            )}
          </div>
        );
      })}
      <div className="row">
        <button
          type="button"
          onClick={() => {
            flushSync(() => setRows([...now.current.rows, { id: ++rowId, k: '', v: '', was: '' }]));
            add.current?.querySelector('input')?.focus();
          }}
        >
          Add tag
        </button>
      </div>
    </form>
  );
}
