import { type MouseEvent, type TouchEvent, useRef } from 'react';
import type { App } from '../app';
import { modeOf } from '../model/modes';
import { type Issue, worst } from '../model/validate';
import type { Kind, OsmRelation } from '../osm/types';
import { shown } from './lang';
import { Badge, icon, routeTitle } from './parts';

/** Badge and name of a route on one line. Every place that names a route in a list uses this. */
export const RouteLabel = ({ r, plain }: { r: OsmRelation; plain?: boolean }) => (
  <>
    {!plain && <Badge r={r} />}
    <span
      className="t"
      data-tip={[routeTitle(r), [modeOf(r.tags).label, shown(r.tags, 'operator')].filter(Boolean).join(' · ')].join(
        '\n',
      )}
    >
      {routeTitle(r)}
    </span>
  </>
);

export const PEN = icon(
  'M4 16l.8-3.400L13.200 4.200a1.700 1.700 0 0 1 2.600 2.600L7.400 15.200zM11.800 5.600l2.600 2.600',
);
const LINK = icon(
  'M8.500 11.500l3-3M9.500 6l1.700-1.700a3.200 3.200 0 0 1 4.500 4.500L14 10.500M10.500 14l-1.700 1.700a3.200 3.200 0 0 1-4.500-4.500L6 9.500',
);
const OUT = icon('M8.500 4.500H4.500v11h11v-4M11.500 4h4.500v4.500M16 4l-6.500 6.500');
/** What the page of OSM that has an element is called. */
export const pageName = (app: App) =>
  app.backend.name === 'sandbox' ? 'Open on the practice server' : 'Open on osm.org';
/** A small chain that copies a link, and the page of OSM. What is not in OSM yet has neither. */
export const Links = ({ app, type, id, name }: { app: App; type: Kind; id: number; name: string }) => {
  const url = type === 'relation' && modeled(app, id) ? app.linkTo(id) : app.linkToElement(type, id),
    page = app.pageOf(type, id);
  return (
    <>
      {url !== null && (
        <button data-tip="Copy link" aria-label={`Copy link to ${name}`} onClick={() => app.copyLink(url)}>
          {LINK}
        </button>
      )}
      {page !== null && (
        <a
          href={page}
          target="_blank"
          rel="noreferrer"
          data-tip={pageName(app)}
          aria-label={`${pageName(app)}: ${name}`}
        >
          {OUT}
        </a>
      )}
    </>
  );
};
/** A route or line, which opens by itself. Any other relation here is a stop. */
const modeled = (app: App, id: number) => /^route(_master)?$/.test(app.ds.relation(id)?.tags?.type ?? '');
/** Buttons that show while a row is pointed at. `link` is the relation a link opens, `edit` the route to change. */
export const Actions = ({ app, edit, link, name }: { app: App; edit?: number; link: number; name: string }) => {
  const pen = edit !== undefined && app.mayEdit,
    has = app.linkTo(link) !== null || app.pageOf('relation', link) !== null;
  return (
    (pen || has) && (
      <span className="hover-acts">
        <Links app={app} type="relation" id={link} name={name} />
        {pen && (
          <button data-tip="Edit" aria-label={`Edit ${name}`} onClick={() => app.open(edit, true, true)}>
            {PEN}
          </button>
        )}
      </span>
    )
  );
};
/** On a touch screen, where nothing can be pointed at, a long press ticks the row. */
export function onHold(f: () => void) {
  let timer = 0,
    held = false;
  const stop = () => {
    clearTimeout(timer);
    timer = 0;
  };
  return {
    onTouchStart: () => {
      held = false;
      stop();
      timer = window.setTimeout(() => {
        timer = 0;
        held = true;
        f();
      }, 500);
    },
    onTouchMove: stop,
    onTouchCancel: stop,
    onTouchEnd: (e: TouchEvent) => {
      stop();
      if (held) e.preventDefault();
    },
    onContextMenu: (e: MouseEvent) => {
      if ((e.nativeEvent as PointerEvent).pointerType === 'touch') e.preventDefault();
    },
  };
}

/** Sits in the right margin of a row, after everything else, so it does not push the number of problems aside. */
export const Edited = () => <span className="edited" role="img" aria-label="Edited" data-tip="Edited, not saved yet" />;
function Flag({ app, r, inPanel }: { app: App; r: OsmRelation; inPanel?: boolean }) {
  const is = app.seenIssues(r.id, inPanel),
    maybe = is.filter(i => i.severity === 'maybe'),
    sure = is.filter(i => i.severity !== 'maybe'),
    title = (l: Issue[]) => l.map(i => i.title).join('\n');
  return (
    <>
      {maybe.length > 0 && (
        <span className="flag maybe" data-list="" data-tip={title(maybe)}>
          {maybe.length}
        </span>
      )}
      {sure.length > 0 && (
        <span className={'flag' + (worst(is) === 'blocker' ? ' stop' : '')} data-list="" data-tip={title(sure)}>
          {worst(is) === 'blocker' ? '!' : sure.length}
        </span>
      )}
    </>
  );
}

/** A route to open: one line, highlighted on the map while pointed at. With `check` it can be ticked, with `actions` it can be edited from here, and `plain` leaves out the badge where the panel already shows it. */
export function RouteItem({
  app,
  r,
  onOpen,
  check,
  actions,
  plain,
}: {
  plain?: boolean;
  app: App;
  r: OsmRelation;
  onOpen: () => void;
  check?: string;
  actions?: boolean;
}) {
  const hold = useRef(onHold(() => app.toggleCheck(r.id)));
  if (!app.mayEdit) check = undefined; // routes are ticked to be edited
  return (
    <div
      className={'item' + (app.selected === r.id && !app.onLine ? ' on' : '')}
      onMouseEnter={() => app.set({ hover: r.id })}
      onMouseLeave={() => app.set({ hover: null })}
      {...(check && hold.current)}
    >
      {check && (
        <input
          type="checkbox"
          aria-label={check}
          checked={app.checked.has(r.id)}
          onChange={() => app.toggleCheck(r.id)}
        />
      )}
      <button aria-current={(app.selected === r.id && !app.onLine) || undefined} onClick={onOpen}>
        <RouteLabel r={r} plain={plain} />
      </button>
      <Actions app={app} edit={actions ? r.id : undefined} link={r.id} name={routeTitle(r)} />
      <Flag app={app} r={r} inPanel={plain} />
      {app.ds.edits.has('r' + r.id) && <Edited />}
    </div>
  );
}
