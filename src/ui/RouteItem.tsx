import { type MouseEvent, type TouchEvent, useRef } from 'react';
import type { App } from '../app';
import { modeOf } from '../model/modes';
import { type Issue, worst } from '../model/validate';
import type { OsmRelation } from '../osm/types';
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
/** A small chain that copies a link. Without a link, for what is not in OSM yet, there is none. */
export const CopyLink = ({ app, url, name }: { app: App; url: string | null; name: string }) =>
  url !== null && (
    <button data-tip="Copy link" aria-label={`Copy link to ${name}`} onClick={() => app.copyLink(url)}>
      {LINK}
    </button>
  );
/** Buttons that show while a row is pointed at. `link` is the relation a link opens, `edit` the route to change. */
export const Actions = ({ app, edit, link, name }: { app: App; edit?: number; link: number; name: string }) => {
  const pen = edit !== undefined && app.mayEdit,
    url = app.linkTo(link);
  return (
    (pen || url !== null) && (
      <span className="hover-acts">
        <CopyLink app={app} url={url} name={name} />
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
        <span className="flag maybe" data-tip={title(maybe)}>
          {maybe.length}
        </span>
      )}
      {sure.length > 0 && (
        <span className={'flag' + (worst(is) === 'blocker' ? ' stop' : '')} data-tip={title(sure)}>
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
