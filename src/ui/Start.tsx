import { useEffect, useLayoutEffect, useRef } from 'react';
import type { App } from '../app';
import type { Loop } from '../editor/loops';
import { type Replace, rowKey } from '../editor/replacing';
import type { Choice } from '../model/drive';
import { boxOf } from '../model/geo';
import { pathIndexes } from '../model/members';
import type { Found } from '../model/swap';
import { keyOf } from '../osm/types';
import { label } from './lang';
import { Alert, CROSS, count, Key, NewRoute, Spinner } from './parts';
import { RouteItem, RouteLabel } from './RouteItem';

/** Keys while laying a route. They go by position on the keyboard, so any layout works. Returns true when the key was used. */
export function driveKey(app: App, e: KeyboardEvent): boolean {
  if (!app.drive || app.dialog || (e.target as HTMLElement).closest?.('input,textarea,[role=combobox],dialog'))
    return false;
  const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1],
    far = e.shiftKey ? 'busy' : 'near',
    mod = e.ctrlKey || e.metaKey;
  // A control reached with Tab keeps its own Enter and Space.
  const button = !!(e.target as HTMLElement).closest?.('button,a') && (e.code === 'Enter' || e.code === 'Space');
  if (e.altKey || button || (mod && e.code !== 'KeyZ')) return false;
  if (mod) {
    e.shiftKey ? app.redo() : app.undo();
  } else if (digit) {
    if (digit === app.loops.stayTip()?.key) app.loops.endAhead();
    else app.driveOn(digit, far);
  } else if (e.code === 'Space') app.driveOn(null, far);
  else if (e.code === 'Backspace') app.driveBack();
  else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (!app.drive.reroute) app.driveEnd();
    else if (app.rerouting.join()) app.rerouting.rejoin();
  } else if (e.code === 'Escape') app.driveEnd();
  else return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}

export function PickPanel({ app }: { app: App }) {
  const p = app.picked,
    n = p?.routes.length ?? 0,
    what = p?.type === 'way' ? 'road' : 'stop';
  const close = () => (app.tool === 'pick' ? app.setTool('none') : app.unpick());
  const t = p && app.ds.get(keyOf(p.type, p.id))?.tags;
  return (
    <aside
      className="over"
      aria-label="Start on the map"
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="row">
        <h2 className="grow">
          {p ? (label(t ?? undefined) ?? (p.type === 'way' ? 'Unnamed road' : 'Unnamed stop')) : 'Pick on map'}
        </h2>
        <button
          className="quiet icon"
          onClick={close}
          aria-label="Back to all routes"
          data-tip="Back to all routes"
          data-key="Esc"
        >
          {CROSS}
        </button>
      </div>
      {!p && (
        <p>
          {app.view().zoom < 13
            ? 'Zoom in to load roads and stops.'
            : 'Click a stop or a road to see its routes' + (app.mayEdit ? ', or to start a new one there.' : '.')}
        </p>
      )}
      {p && (
        <>
          {app.mayEdit && <NewRoute key={p.type + p.id} app={app} from={p} autoFocus />}
          {/* OSM is asked for all of them first, so while that goes on the list may still grow. */}
          <p className="uses" role="status">
            {p.checking ? (
              <>
                <Spinner />
                Fetching all routes here
              </>
            ) : n ? (
              `${count(n, 'route')} ${n === 1 ? 'uses' : 'use'} this ${what}`
            ) : (
              `No routes use this ${what} yet`
            )}
          </p>
          <ul>
            {p.routes.map(id => {
              const r = app.ds.relation(id);
              return (
                r && (
                  <li key={id}>
                    <RouteItem app={app} r={r} onOpen={() => app.open(id)} />
                  </li>
                )
              );
            })}
          </ul>
        </>
      )}
    </aside>
  );
}

/** Asked before roads are split. It leaves the map free, so that the places can be looked at; the rest of the editor waits. */
export function SplitPanel({ app, d }: { app: App; d: NonNullable<App['asking']> }) {
  const main = useRef<HTMLButtonElement>(null),
    points = d.roads.flatMap(r => r.cuts),
    title = `Split ${count(d.roads.length, 'road')}?`;
  useLayoutEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    main.current?.focus();
    return () => {
      setTimeout(() => {
        if (!app.drive && was?.isConnected && (!document.activeElement || document.activeElement === document.body))
          was.focus();
      });
    };
  }, []);
  const show = (r: (typeof d.roads)[number]) => {
    if (r.cuts.length)
      app.flyTo(
        boxOf(
          r.cuts.map(c => c.at),
          0.0004,
        ),
        17,
      );
  };
  return (
    <section className="card fixed" role="dialog" aria-label={title}>
      <h2>{title}</h2>
      <div className="body">
        <ul className="roads">
          {d.roads.map(r => (
            <li key={r.way}>
              <button data-tip="Show on the map" onClick={() => show(r)}>
                <b>{r.name}</b>
                {r.cuts.some(c => c.cross) && (
                  <span>at {[...new Set(r.cuts.map(c => c.cross).filter(Boolean))].join(' and ')}</span>
                )}
                <small>{r.uses ? `used by ${r.uses}` : 'not used by any relation'}</small>
              </button>
            </li>
          ))}
        </ul>
        {d.roads.some(r => r.unsure.length) && (
          <Alert of="error">
            <b>Check afterwards</b>
            <span>
              The split goes through a junction where nothing tells which part of the road a turn rule is for. It stays
              on one of them:{' '}
              {[...new Map(d.roads.flatMap(r => r.unsure).map(u => [u.id, u])).values()].map((u, i) => (
                <span key={u.id}>
                  {i > 0 && ', '}
                  {u.rule} (relation {u.id})
                </span>
              ))}
              .
            </span>
          </Alert>
        )}
        <p>
          {d.turns
            ? `The route turns on to or off ${d.roads.length === 1 ? 'this road' : 'these roads'} partway, at the yellow ${points.length === 1 ? 'point' : 'points'} on the map. Splitting there lets it use only the part it needs. `
            : points.length > 1
              ? `It is split at the yellow points on the map${points.length > 2 ? ', which include those where routes enter and leave it' : ''}. `
              : 'It is split at the yellow point on the map. '}
          {d.roads.every(r => r.loop)
            ? `${d.turns ? 'Other routes' : 'Routes'} keep the parts they run over, areas and boundaries keep all of it,`
            : `Routes, areas and boundaries on the road keep both parts,${d.roads.some(r => r.loop) ? ' on a loop other routes keep those they run over,' : ''}`}{' '}
          and a turn restriction keeps the part at its junction.
        </p>
      </div>
      {/* Enter goes on; Space does not, as it is pressed over and over while drawing. */}
      <div className="row">
        <button
          ref={main}
          className="main"
          onKeyUp={e => {
            if (e.key === ' ') e.preventDefault();
          }}
          onClick={() => d.answer(true)}
        >
          Split and continue
        </button>
        <button className="ghost" onClick={() => d.answer(false)}>
          Cancel
        </button>
      </div>
    </section>
  );
}

/** Offered each time the new roads meet the old route. */
function JoinOffer({ app, keys }: { app: App; keys?: boolean }) {
  const j = app.rerouting.join();
  if (!j)
    return (
      <p>
        Click roads on the map{keys && ' or press a key'}. When the new roads meet the old route, you can go on along
        it.
      </p>
    );
  const next = j.next === null ? undefined : app.rerouting.rest?.members[j.next],
    name = next && label(app.ds.way(next.ref)?.tags);
  return (
    <div className="offer">
      <p>
        {next ? (
          <>
            The old route is reached
            {name && (
              <>
                , it goes on along <b>{name}</b>
              </>
            )}
            .
          </>
        ) : (
          'This is where the old route ends.'
        )}
      </p>
      <button className="main" onClick={() => app.rerouting.rejoin()}>
        {next ? 'Join the old route' : 'Finish here'}
        {keys && (
          <>
            {' '}
            <Key>Enter</Key>
          </>
        )}
      </button>
    </div>
  );
}
const RerouteEnd = ({ app, back }: { app: App; back?: boolean }) => (
  <div className="row">
    {back ? (
      <button disabled={!app.lastLaid} onClick={() => app.driveBack()}>
        Back <Key name="Backspace" />
      </button>
    ) : (
      <button onClick={() => app.continueRoute()}>Use keyboard</button>
    )}
    <button data-tip="Leave out all of the old route from here on" onClick={() => app.rerouting.end()}>
      End route here
    </button>
    <span className="grow" />
    <button className="ghost" data-tip="Bring back the old route" onClick={() => app.rerouting.cancel()}>
      Cancel
    </button>
  </div>
);
/** Shown while a route is being rerouted and the keys are put away. */
export const ReroutePanel = ({ app }: { app: App }) => (
  <section className="card" aria-label="Reroute">
    <h2>Reroute</h2>
    <JoinOffer app={app} />
    <RerouteEnd app={app} />
  </section>
);

const metres = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50 || 50} m` : `${(m / 1000).toFixed(1)} km`);
/** After a change of the ways, the stops that go with it; after a change of the stops, a path. Shown on the map as well. */
export function OfferPanel({ app }: { app: App }) {
  const o = app.suggestions.offer!,
    end = (
      <div className="row">
        <button
          className="main"
          data-tip={o.kind === 'path' ? 'Use this path' : 'Apply'}
          data-key="A"
          onClick={() => app.suggestions.take()}
        >
          {o.kind === 'path' ? 'Use this path' : 'Apply'}
        </button>
        <button className="ghost" onClick={() => app.suggestions.dismiss()}>
          Dismiss
        </button>
      </div>
    );
  if (o.kind === 'path') {
    const names = [...new Set(o.off.filter(Boolean))],
      who = names.length
        ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` and ${names.length - 2} more` : '')
        : o.off.length > 1
          ? 'the changed stops'
          : 'this stop',
      far = metres(Math.abs(o.longer)),
      cut = o.cuts.size;
    return (
      <section className="card" aria-label="Suggested path">
        <h2>Suggested path</h2>
        <p>
          {o.add.length && o.longer > -150 ? (
            <>
              Goes past <b>{who}</b>
              {o.longer > 50 && <>, {far} longer</>}.
            </>
          ) : o.add.length ? (
            <>
              The direct way without <b>{who}</b>, {far} shorter.
            </>
          ) : (
            <>
              Without <b>{who}</b> the route can be {far} shorter.
            </>
          )}
          {cut > 0 && ` ${count(cut, 'road')} will be split.`}
        </p>
        {end}
      </section>
    );
  }
  const list = (l: typeof o.add, sign: string, title: string) =>
    l.length > 0 && (
      <>
        <h3>{title}</h3>
        <ul className={sign === '+' ? 'adds' : 'drops'}>
          {l.map(x => {
            const k = keyOf(x.member.type, x.member.ref);
            return (
              <li key={k}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!app.suggestions.skipped.has(k)}
                    onChange={() => app.suggestions.skip(k)}
                  />
                  {label(app.ds.get(k)?.tags) ?? 'Unnamed stop'}
                  {x.member.role.startsWith('stop') && <small>stop position</small>}
                </label>
                <button
                  className="quiet icon"
                  aria-label="Show on the map"
                  data-tip="Show on the map"
                  onClick={() => app.flyTo(x.at)}
                >
                  {TARGET}
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );
  return (
    <section className="card fixed" aria-label="Suggested stops">
      <h2>Suggested stops</h2>
      <div className="body">
        {list(o.add, '+', 'Add along the new path')}
        {list(o.drop, '-', 'Take out, no longer on the path')}
      </div>
      {end}
    </section>
  );
}
/** Another route in the list of the panel below. */
function OtherRoute({ app, f }: { app: App; f: Found }) {
  const r = app.ds.relation(f.route);
  return r ? <RouteLabel r={r} /> : null;
}
/** The routes that have the same path as a part of the open one. First they are only listed; once there is a new path they can be ticked. */
export function ReplacePanel({ app, s }: { app: App; s: Replace }) {
  const same = s.rows.filter(f => f.ok && !f.back),
    back = s.rows.filter(f => f.ok && f.back),
    no = s.rows.filter(f => !f.ok),
    n = new Set(app.replacing.picked.map(f => f.route)).size,
    shown = s.stage === 'preview';
  const what = s.how === 'segment' ? 'Apply to other routes' : shown ? 'Replace in other routes' : 'Find and replace';
  const list = (l: Found[], title?: string) =>
    l.length > 0 && (
      <>
        {title && <h3>{title}</h3>}
        <ul className="others">
          {l.map(f => (
            <li key={rowKey(f)}>
              {shown ? (
                <label className="check">
                  <input type="checkbox" checked={s.on.has(rowKey(f))} onChange={() => app.replacing.tick(f)} />
                  <OtherRoute app={app} f={f} />
                </label>
              ) : (
                <OtherRoute app={app} f={f} />
              )}
            </li>
          ))}
        </ul>
      </>
    );
  const ways = s.ways > 1 ? `These ${s.ways} ways in a row are` : s.ways ? 'This way is' : 'The same gap is';
  return (
    <section className="card fixed" aria-label={what}>
      <h2>{what}</h2>
      <div className="body">
        <p>
          {shown
            ? 'Red is the old path, green the new one. Stops do not change.'
            : same.length + back.length
              ? `${ways} also in ${count(new Set([...same, ...back].map(f => f.route)).size, 'other route')}. Draw the new path once, then choose which routes get it.`
              : !s.asking && `${ways.replace(/ are$| is$/, '')} ${s.ways > 1 ? 'are' : 'is'} in no other route.`}
        </p>
        {list(same)}
        {list(back, 'Opposite direction')}
        {shown && !same.length && !back.length && !s.asking && (
          <p>
            <b>No other route can take this path.</b>
          </p>
        )}
        {s.asking && (
          <p className="wait">
            <Spinner /> Looking for more routes in OSM
          </p>
        )}
        {s.failed && <p>OSM could not be asked for more routes, so only loaded ones are listed.</p>}
        {no.length > 0 && (
          <details>
            <summary>{count(no.length, 'route')} cannot take it</summary>
            <ul className="others">
              {no.map(f => (
                <li key={rowKey(f)}>
                  <OtherRoute app={app} f={f} />
                  <small>{f.note}</small>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className="row">
        {shown ? (
          (same.length > 0 || back.length > 0) && (
            <button className="main" disabled={!n || !!app.busy} onClick={() => app.replacing.apply()}>
              {s.how === 'segment' ? 'Apply to' : 'Replace in'} {count(n, 'route')}
            </button>
          )
        ) : (
          <button
            className="main"
            disabled={s.stays === null}
            data-tip={
              s.stays === null
                ? 'The new path starts at the way before the ticked ones, so the first way of the route cannot be replaced like this'
                : undefined
            }
            onClick={() => app.replacing.draw()}
          >
            Draw new path
          </button>
        )}
        <button className="ghost" onClick={() => app.replacing.cancel()}>
          Cancel
        </button>
      </div>
    </section>
  );
}
/** After a part of a route was changed that other routes have as it was. */
export function ReplaceOffer({ app }: { app: App }) {
  const n = new Set(app.replacing.offer!.rows.map(f => f.route)).size;
  return (
    <section className="card" aria-label="Old path in other routes">
      <h2>Old path in other routes</h2>
      <p>
        {count(n, 'other route')} {n === 1 ? 'has' : 'have'} the old path here. Replace it there too?
      </p>
      <div className="row">
        <button
          className="main"
          data-tip="Shows the routes and both paths first"
          onClick={() => app.replacing.takeOffer()}
        >
          Show routes
        </button>
        <button className="ghost" onClick={() => app.replacing.dismiss()}>
          Dismiss
        </button>
      </div>
    </section>
  );
}
const TARGET = (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="12" cy="12" r="6" />
    <path d="M12 2v5M12 17v5M2 12h5M17 12h5" />
  </svg>
);

/** Keys while it is asked how the route runs over a loop. */
export function loopKey(app: App, e: KeyboardEvent): boolean {
  if (
    !app.loops.current ||
    app.dialog ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    (e.target as HTMLElement).closest?.('input,textarea,[role=combobox],dialog')
  )
    return false;
  const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1];
  if (digit) {
    if (digit === app.loops.stayTip()?.key) app.loops.stay();
    else app.loops.take(digit);
  } else if (e.code === 'Backspace') app.loops.back();
  else if (e.code === 'Escape') app.loops.leave();
  else return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}
/** How the route runs over a closed way: along which exit it leaves a roundabout, or between which points of any other loop. */
export function LoopPanel({ app, l }: { app: App; l: Loop }) {
  const { side, round, way } = l.place,
    choices = app.loops.choices(),
    starts = side === 'start',
    first = side === 'none' && !l.points.length,
    name = label(app.ds.way(way)?.tags),
    what = round ? 'roundabout' : 'loop';
  const last = app.route && pathIndexes(app.ds, app.route).at(-1),
    came = last === undefined ? undefined : app.route!.members[last].ref;
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, []); // the keys belong to the map now
  const title = l.pointing
    ? first
      ? 'Where does the route enter it?'
      : starts
        ? 'Where does the route start?'
        : side === 'end'
          ? 'Where does the route finish?'
          : 'Where does it leave or finish?'
    : l.points.length
      ? 'Which way round?'
      : starts
        ? 'Where does the route come from?'
        : 'Which exit does the route take?';
  return (
    <section className="card" aria-label={round ? 'Roundabout' : 'Loop'}>
      <div className="row">
        <h2 className="grow">{title}</h2>
        <button
          className="quiet icon"
          onClick={() => app.loops.leave()}
          aria-label="Cancel"
          data-tip="Cancel"
          data-key="Esc"
        >
          {CROSS}
        </button>
      </div>
      {l.pointing ? (
        <p>
          Click a point of {name ? <b>{name}</b> : `the ${what}`} on the map. Large yellow points are intersections.
          {!first && !starts && !l.arcs && ' The point where the route comes on to it stands for the whole way round.'}
        </p>
      ) : (
        <ul className="choices">
          {choices.map(c => (
            <li key={c.key}>
              <button disabled={l.busy} onClick={() => app.loops.take(c.key)}>
                {Number(c.key) < 10 ? <Key>{c.key}</Key> : <Key>·</Key>}
                <span>
                  {c.arm
                    ? (label(app.ds.way(c.arm.way)?.tags) ?? 'Unnamed road')
                    : c.key === '1'
                      ? 'The shorter way'
                      : 'The longer way'}
                  <small>
                    {c.arm
                      ? c.arm.back && !starts && c.arm.way === came
                        ? 'back the way it came'
                        : starts
                          ? 'on to the roundabout'
                          : `exit ${c.key}`
                      : metres(c.len)}
                  </small>
                </span>
              </button>
            </li>
          ))}
          {app.loops.canStay && (
            <li>
              <button disabled={l.busy} onClick={() => app.loops.stay()}>
                <Key>{app.loops.stayTip()?.key || '·'}</Key>
                <span>
                  {starts ? 'Starts on the roundabout' : 'Finishes on the roundabout'}
                  <small>choose the point on the map</small>
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
      {(l.points.length > 0 || l.stay || (l.pointing && round && side !== 'none')) && (
        <div className="row">
          <button disabled={l.busy} onClick={() => app.loops.back()}>
            Back <Key name="Backspace" />
          </button>
        </div>
      )}
    </section>
  );
}

export function DrivePanel({ app }: { app: App }) {
  const v = app.drive!,
    loop = app.loops.ahead(),
    laid = v.laid,
    km = laid.reduce((s, e) => s + e.len, 0) / 1000;
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, []); // the keys belong to the map now
  const name = (w: number) => label(app.ds.way(w)?.tags) ?? 'Unnamed road';
  const where = (c: Choice, edges: number) => {
    const p = c.points.find(x => x.edges === edges),
      own = new Set(c.edges.slice(0, edges).map(e => name(e.way))),
      x = p && [...new Set(p.cross.map(name))].filter(n => !own.has(n) && n !== 'Unnamed road');
    return c.open && edges === c.edges.length
      ? 'end of the loaded roads'
      : x?.length
        ? x.slice(0, 2).join(', ')
        : p && !p.cross.length
          ? 'end of the road'
          : 'next intersection';
  };
  return (
    <section className="card" aria-label={v.reroute ? 'Reroute' : 'Lay the route by keyboard'}>
      <div className="row">
        <h2 className="grow">
          {v.reroute ? 'Reroute: where next?' : laid.length || !v.start ? 'Where next?' : 'Which way does it go?'}
        </h2>
        {km > 0 && <small>{km.toFixed(1)} km added</small>}
        {!v.reroute && (
          <button className="quiet icon" onClick={() => app.driveEnd()} aria-label="Finish">
            {CROSS}
          </button>
        )}
      </div>
      {v.reroute && <JoinOffer app={app} keys />}
      {v.choices.length ? (
        <ul className="choices">
          {v.choices.map(c => {
            const busy = c.busy > 0 ? c.points.find(p => p.edges === c.busy) : undefined;
            return (
              <li key={c.key}>
                <button onClick={() => app.driveOn(c.key)}>
                  <Key>{c.key}</Key>
                  <span>
                    {c.uturn ? 'Turn back' : name(c.first.way)}
                    {c.straight && (laid.length > 0 || !v.start) && !c.uturn ? ', straight on' : ''}
                    <small>
                      to {where(c, c.near)}
                      {c.routes ? ` · ${count(c.routes, 'route')}` : ''}
                    </small>
                  </span>
                </button>
                {busy && c.busy > c.near && (
                  <button onClick={() => app.driveOn(c.key, 'busy')}>
                    <Key name="Shift">{c.key}</Key>
                    <span>
                      on to {where(c, c.busy)}
                      <small>
                        {busy.turning
                          ? `${busy.turning} of ${count(busy.total, 'route')} turn there`
                          : 'as far as routes go'}
                      </small>
                    </span>
                  </button>
                )}
              </li>
            );
          })}
          {loop && (
            <li>
              <button disabled={v.busy} onClick={() => app.loops.endAhead()}>
                <Key>{app.loops.stayTip()?.key || '·'}</Key>
                <span>
                  Finishes on the {loop.round ? 'roundabout' : 'loop'}
                  <small>choose the point on the map</small>
                </span>
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p>
          {app.busy || app.reading || v.busy ? (
            <>
              <Spinner /> Loading roads
            </>
          ) : laid.length || !v.start ? (
            'No road goes on from here. Step back, or finish.'
          ) : (
            'No road for this route type starts here. The type can be changed in the Info tab.'
          )}
        </p>
      )}
      <p className="keys">
        {v.choices.some(c => c.straight) && (
          <>
            <Key>Space</Key> straight on{' '}
          </>
        )}
        <Key name="Shift" /> with a key: to where many routes turn
      </p>
      {v.reroute ? (
        <RerouteEnd app={app} back />
      ) : (
        <div className="row">
          <button className="main" onClick={() => app.driveEnd()}>
            Finish <Key>Enter</Key>
          </button>
          <button disabled={!app.lastLaid} onClick={() => app.driveBack()}>
            Back <Key name="Backspace" />
          </button>
        </div>
      )}
    </section>
  );
}
