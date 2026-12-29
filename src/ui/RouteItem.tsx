import type { ReactNode } from 'react';
import type { App } from '../app';
import { modeOf } from '../model/modes';
import { worst } from '../model/validate';
import type { OsmRelation } from '../osm/types';
import { shown } from './lang';
import { Badge, routeTitle } from './parts';

/** Badge and name of a route on one line. Every place that names a route in a list uses this. */
export const RouteLabel = ({ r }: { r: OsmRelation }) => <>
  <Badge r={r} />
  <span className="t" title={[routeTitle(r), [modeOf(r.tags).label, shown(r.tags, 'operator')].filter(Boolean).join(' · ')].join('\n')}>{routeTitle(r)}</span>
</>;

function Status({ app, r }: { app: App; r: OsmRelation }) {
  const is = app.issuesOf(r.id), w = worst(is), warnings = is.filter(i => i.severity === 'warning');
  return <>
    {app.ds.edits.has('r' + r.id) && <span className="edited" role="img" aria-label="Edited" title="Edited, not saved yet" />}<span className="grow" />
    {w === 'warning' && <span className="flag" title={warnings.map(i => i.title).join('\n')}>{warnings.length}</span>}
    {w === 'blocker' && <span className="flag stop" title={is[0].title}>!</span>}
  </>;
}

/** A route to open: one line, highlighted on the map while pointed at. `before` is for a checkbox. */
export const RouteItem = ({ app, r, onOpen, before }: { app: App; r: OsmRelation; onOpen: () => void; before?: ReactNode }) => (
  <div className={'item' + (app.selected === r.id ? ' on' : '')} onMouseEnter={() => app.set({ hover: r.id })} onMouseLeave={() => app.set({ hover: null })}>
    {before}
    <button aria-current={app.selected === r.id || undefined} onClick={onOpen}><RouteLabel r={r} /><Status app={app} r={r} /></button>
  </div>
);
