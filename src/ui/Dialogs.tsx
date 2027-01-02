import { Component, lazy, type ReactNode, Suspense, useMemo, useState } from 'react';
import type { App, Dialog } from '../app';
import type { TagOp } from '../model/bulk';
import { hexOf } from '../model/colours';
import { isLine, type Match } from '../model/create';
import { type Directions, planDirections, withStop } from '../model/directions';
import { dist, lineLength } from '../model/geo';
import { isPlatformTags, type ServedStop, servedStops } from '../model/members';
import { isMaster } from '../model/modes';
import { countGaps } from '../model/paths';
import { piecesOf } from '../model/split';
import { unevenTags, variantsOf } from '../model/sync';
import { traceRoute } from '../model/trace';
import { sameMembers } from '../osm/dataset';
import { describeChanges } from '../osm/describe';
import { mustUnsplit } from '../osm/merge';
import { summarise } from '../osm/osc';
import { elKey, type Member, type OsmElement, type Tags } from '../osm/types';
import { About } from './About';
import { HOTKEYS, keyText } from './keys';
import { label } from './lang';
import { Field, Picker, Suggest } from './Picker';
import { Alert, CROSS, count, icon, Key, Modal, routeTitle, Spinner } from './parts';
import { RouteLabel } from './RouteItem';
import { SettingsForm } from './Settings';

export function Dialogs({ app }: { app: App }) {
  const d = app.dialog,
    close = () => app.set({ dialog: null });
  if (!d) return null;
  switch (d.kind) {
    case 'save':
      return <Save app={app} close={close} />;
    case 'settings':
      return <SettingsForm app={app} close={close} />;
    case 'about':
      return <About close={close} />;
    case 'help':
      return <Help keys={d.keys} close={close} />;
    case 'bulk':
      return <Bulk app={app} close={close} />;
    case 'directions':
      return <TwoDirections key={d.route} app={app} d={d} close={close} />;
    case 'opposite':
      return <Opposite app={app} d={d} close={close} />;
    case 'sync':
      return <Sync app={app} master={d.master} close={close} />;
    case 'sort':
      return <Order key={d.route} app={app} d={d} close={close} />;
    case 'discard':
      return (
        <Modal
          title="Discard changes?"
          onClose={close}
          foot={
            <>
              <button onClick={close}>Keep editing</button>
              <button className="main risk" onClick={() => app.session.cancel(true)}>
                Discard changes
              </button>
            </>
          }
        >
          <p>
            {count(d.all, 'change')}
            {d.routes > 0 && ` in ${count(d.routes, 'route')}`} made since you pressed Edit will be lost. What you
            changed before that stays.
          </p>
        </Modal>
      );
    case 'conflicts':
      return <Conflicts app={app} d={d} close={close} />;
    case 'split':
      return null; // beside the map, see SplitPanel
  }
}

const Manual = lazy(() => import('./Manual'));
const Help = ({ close, keys }: { close: () => void; keys?: boolean }) => {
  const [tab, setTab] = useState<'manual' | 'keys'>(keys ? 'keys' : 'manual');
  return (
    <Modal wide title="Help" onClose={close}>
      <div className="tabs" role="tablist">
        {(
          [
            ['manual', 'User manual'],
            ['keys', 'Hotkeys'],
          ] as const
        ).map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {t}
          </button>
        ))}
      </div>
      <div className="tab-body" role="tabpanel">
        {tab === 'manual' ? (
          <Offline>
            <Suspense
              fallback={
                <p className="wait" role="status">
                  <Spinner />
                  Opening the manual
                </p>
              }
            >
              <Manual toHotkeys={() => setTab('keys')} />
            </Suspense>
          </Offline>
        ) : (
          <Keys />
        )}
      </div>
    </Modal>
  );
};
/** The manual is fetched when it is first opened, which can fail. */
class Offline extends Component<{ children: ReactNode }, { bad: boolean }> {
  override state = { bad: false };
  static getDerivedStateFromError() {
    return { bad: true };
  }
  override render() {
    return this.state.bad ? (
      <p>
        The manual could not be loaded. Reload the page, or read it{' '}
        <a href="https://github.com/ekatyshev/tredi/blob/main/docs/manual/README.md" target="_blank" rel="noreferrer">
          on GitHub
        </a>
        .
      </p>
    ) : (
      this.props.children
    );
  }
}
const Keys = () => (
  <div className="hotkeys">
    {HOTKEYS.map(([group, keys]) => (
      <section key={group}>
        <h4>{group}</h4>
        <dl>
          {keys.map(([k, name]) => (
            <div key={k}>
              <dt>{name}</dt>
              <dd>
                <Key>{keyText(k)}</Key>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    ))}
  </div>
);

function diffTags(a: Tags = {}, b: Tags = {}) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort()
    .filter(k => a[k] !== b[k])
    .map(k => (
      <li key={k}>
        <code>{k}</code> {a[k] !== undefined && <del>{a[k]}</del>} {b[k] !== undefined && <ins>{b[k]}</ins>}
      </li>
    ));
}
const title = (e: OsmElement) =>
  e.type === 'relation' && (e.tags?.type === 'route' || isMaster(e.tags)) ? (
    <div className="item">
      <RouteLabel r={e} />
      {isMaster(e.tags) && <small>line</small>}
    </div>
  ) : (
    `${e.type === 'node' ? 'Point' : e.type === 'way' ? 'Road' : 'Relation'} ${label(e.tags) ?? (e.id > 0 ? e.id : '')}`
  );
const download = (text: string, name: string) => {
  const u = URL.createObjectURL(new Blob([text], { type: 'application/xml' })),
    a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
};
function Save({ app, close }: { app: App; close: () => void }) {
  const [typed, setTyped] = useState<string | null>(null),
    [source, setSource] = useState(''),
    [osc, setOsc] = useState<string | null>(null);
  const auto = useMemo(() => describeChanges(app.ds), [app.ds.rev]),
    comment = typed ?? auto;
  const s = summarise(app.ds),
    bad = app.saving.blockers(),
    demo = app.backend.name === 'demo',
    ready = demo || !!app.user;
  const members = (e: OsmElement) => {
    const b = app.ds.base.get(elKey(e));
    if (e.type !== 'relation' || b?.type !== 'relation' || sameMembers(e.members, b.members)) return null;
    const k = (m: { type: string; ref: number }) => m.type + m.ref,
      x = new Set(b.members.map(k)),
      y = new Set(e.members.map(k));
    const add = e.members.filter(m => !x.has(k(m))).length,
      rem = b.members.filter(m => !y.has(k(m))).length;
    return (
      <li>
        {[
          add && `${count(add, 'member')} added`,
          rem && `${rem} removed`,
          !add && !rem && 'members reordered or roles changed',
        ]
          .filter(Boolean)
          .join(', ')}
      </li>
    );
  };
  return (
    <Modal
      wide
      title="Review changes"
      onClose={close}
      foot={
        <>
          <button className="danger" onClick={() => app.saving.discard()}>
            Discard all
          </button>
          <span className="grow" />
          {demo ? (
            <button onClick={() => setOsc(osc ? null : app.saving.osc())}>{osc ? 'Hide' : 'Show'} change file</button>
          ) : (
            <button
              className={app.canSave ? '' : 'main'}
              onClick={() => download(app.saving.osc(), 'transit-routes.osc')}
            >
              Download .osc
            </button>
          )}
          {!app.canSave ? null : ready ? (
            <button
              className="main go"
              disabled={!!bad.length || !comment.trim() || !!app.busy}
              onClick={() => app.saving.save(comment.trim(), source.trim())}
            >
              {app.busy ??
                (demo
                  ? 'Save to the sample'
                  : app.backend.name === 'sandbox'
                    ? 'Save to practice server'
                    : 'Save to OpenStreetMap')}
            </button>
          ) : (
            <button
              className="main"
              onClick={() => (app.canSignIn ? app.login() : app.set({ dialog: { kind: 'settings' } }))}
            >
              Sign in to save
            </button>
          )}
        </>
      }
    >
      {!app.canSave && (
        <Alert of="info">
          Your changes are kept in this browser. Download them as a change file to open them in JOSM
          {app.settings.clientId.live && ', or choose “OSM with saving” in Settings to save them from here'}.
        </Alert>
      )}
      {bad.length > 0 && (
        <Alert of="error">
          <b>OSM would refuse this:</b>
          <ul>
            {bad.map((b, i) => (
              <li key={i}>
                {b.name}: {b.text}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {(
        [
          ['Added', s.created],
          ['Changed', s.modified],
          ['Deleted', s.deleted],
        ] as const
      ).map(
        ([t, els]) =>
          els.length > 0 && (
            <details key={t} open>
              <summary>
                {t} <b>{els.length}</b>
              </summary>
              <ul className="changes">
                {els.slice(0, 200).map(e => {
                  const b = app.ds.base.get(elKey(e));
                  return (
                    <li key={elKey(e)}>
                      {title(e)}
                      {t === 'Changed' && (
                        <ul>
                          {diffTags(b?.tags, e.tags)}
                          {members(e)}
                          {e.type === 'way' && b?.type === 'way' && b.nodes.length !== e.nodes.length && (
                            <li>
                              {(piecesOf(app.ds, b)?.length ?? 0) > 1 ? 'shortened by a split' : 'points changed'}
                            </li>
                          )}
                          {e.type === 'node' && b?.type === 'node' && (e.lat !== b.lat || e.lon !== b.lon) && (
                            <li>moved {Math.max(1, Math.round(dist([e.lon, e.lat], [b.lon, b.lat])))} m</li>
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </details>
          ),
      )}
      {osc && <pre>{osc.replace(/></g, '>\n<').slice(0, 20000)}</pre>}
      {app.canSave && (
        <>
          <Field id="comment" label="What did you change, and why?">
            <textarea
              id="comment"
              rows={3}
              maxLength={255}
              value={comment}
              onChange={e => setTyped(e.target.value)}
              placeholder="Update route 21 after the detour on Mill Lane"
            />
            {typed !== null && typed !== auto ? (
              <button className="link" onClick={() => setTyped(null)}>
                Use the automatic description
              </button>
            ) : (
              <small>Written from your changes. Add the reason if it is not obvious.</small>
            )}
          </Field>
          <Field id="source" label="Source">
            <input
              id="source"
              maxLength={255}
              value={source}
              onChange={e => setSource(e.target.value)}
              placeholder="survey, operator website, local knowledge"
            />
          </Field>
        </>
      )}
    </Modal>
  );
}

function Conflicts({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'conflicts' }>; close: () => void }) {
  return (
    <Modal wide title="Someone else changed the same things" onClose={close}>
      <p>Everything that did not overlap has been merged. Choose which version to keep for the rest.</p>
      {d.list.map(c => {
        const e = (c.mine ?? c.theirs)!;
        return (
          <div className="note" key={c.key}>
            <b>{title(e)}</b>
            <p>
              {c.reasons.join(', ')}
              {c.theirs?.user && `. Last edited by ${c.theirs.user}`}
            </p>
            <div className="row">
              {c.theirs && !mustUnsplit(c) && <button onClick={() => app.saving.settle(c, 'mine')}>Keep mine</button>}
              <button onClick={() => app.saving.settle(c, 'theirs')}>
                {!c.theirs ? 'Drop my change' : mustUnsplit(c) ? 'Undo my split' : 'Take theirs'}
              </button>
            </div>
          </div>
        );
      })}
    </Modal>
  );
}

function Opposite({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'opposite' }>; close: () => void }) {
  const [ms, setMs] = useState(d.matches);
  const nodes = app.stopNodes().filter(n => isPlatformTags(n.tags)),
    found = ms.filter(m => m.platform).length;
  const set = (i: number, v: string) =>
    setMs(
      ms.map(
        (m, k): Match =>
          k !== i
            ? m
            : {
                ...m,
                how: 'near',
                platform:
                  v === ''
                    ? null
                    : {
                        type: v[0] === 'n' ? 'node' : v[0] === 'w' ? 'way' : 'relation',
                        ref: Number(v.slice(1)),
                        role: 'platform',
                      },
              },
      ),
    );
  return (
    <Modal
      wide
      title="Create the opposite direction"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="main" disabled={found < 2} onClick={() => app.applyOpposite(d.route, ms)}>
            Create with {count(found, 'stop')}
          </button>
        </>
      }
    >
      <p>
        For each stop, the platform across the street was looked up by name and distance. Check the choices; skipped
        stops can be added later on the map.
      </p>
      <ol className="match">
        {ms.map((m, i) => {
          const at = m.stop.at,
            own = m.stop.entries[0].member,
            cur = m.platform ? m.platform.type[0] + m.platform.ref : '';
          const opts = at
            ? nodes
                .map(n => ({ n, d: dist(at, [n.lon, n.lat]) }))
                .filter(x => x.d < 300 && x.n.id !== own.ref)
                .sort((a, b) => a.d - b.d)
                .slice(0, 8)
            : [];
          return (
            <li key={i} className={m.platform ? '' : 'none'}>
              <span>{m.stop.name || 'Unnamed stop'}</span>
              <Picker
                label={`Platform for ${m.stop.name}`}
                value={cur}
                onChange={v => set(i, v)}
                options={[
                  { value: '', label: 'Skip' },
                  { value: own.type[0] + own.ref, label: 'Same platform' },
                  ...opts.map(o => ({
                    value: 'n' + o.n.id,
                    label: `${label(o.n.tags) ?? 'Unnamed'}, ${Math.round(o.d)} m`,
                  })),
                ]}
              />
            </li>
          );
        })}
      </ol>
    </Modal>
  );
}

const RIGHT = icon('M4 10h11.500M11 5.500l4.500 4.500-4.500 4.500'),
  LEFT = icon('M16 10H4.500M9 5.500L4.500 10 9 14.500');
const sameStop = (a: Member, b: Member) => a.type === b.type && a.ref === b.ref;
function TwoDirections({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'directions' }>; close: () => void }) {
  const r = app.ds.relation(d.route)!,
    [plan, setPlan] = useState(d.plan),
    [stops, setStops] = useState([d.plan.there.stops, d.plan.back.stops]),
    [unused, setUnused] = useState(d.plan.unused);
  const take = (p: Directions) => {
    setPlan(p);
    setStops([p.there.stops, p.back.stops]);
    setUnused(p.unused);
  };
  const turnAt = (v: string) => {
    const p = planDirections(app.ds, r, app.leftHand, Number(v));
    if (!('error' in p)) take(p);
  };
  const served = (ms: Member[]) => servedStops(app.ds, { ...r, members: ms }),
    lines = [plan.there.line, plan.back.line];
  const without = (ms: Member[], s: ServedStop) => ms.filter(m => !s.entries.some(e => sameStop(e.member, m))),
    has = (ms: Member[], s: ServedStop) => s.entries.every(e => ms.some(m => sameStop(m, e.member)));
  const put = (s: ServedStop, to: number, from?: number) => {
    setStops(
      stops.map((ms, k) =>
        k === to ? (has(ms, s) ? ms : withStop(app.ds, without(ms, s), s, lines[k])) : k === from ? without(ms, s) : ms,
      ),
    );
    if (from === undefined) setUnused(without(unused, s));
  };
  const lists = stops.map(served),
    rest = served(unused),
    few = lists.some(l => l.length < 2),
    name = (s: ServedStop) => s.name || 'Unnamed stop';
  return (
    <Modal
      wide
      title="Split into two directions"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button
            className="main"
            disabled={lists.some(l => !l.length)}
            onClick={() => app.applyDirections(d.route, d.members, plan.turn, stops[0], stops[1])}
          >
            Split
          </button>
        </>
      }
    >
      {plan.turn !== null && (
        <div className="turn">
          <span>The route turns back at</span>
          <Picker
            label="The route turns back at"
            value={String(plan.turn)}
            onChange={turnAt}
            options={plan.turns.map(t => ({
              value: String(t.stop),
              label: t.name || 'Unnamed stop',
              detail: `stop ${t.stop + 1}`,
            }))}
          />
        </div>
      )}
      {few && <Alert of="maybe">One direction has almost no stops. Maybe this route runs in one direction only.</Alert>}
      <div className="halves">
        {lists.map((l, k) => (
          <section key={k}>
            <h4>{l.length ? `${name(l[0])} – ${name(l.at(-1)!)}` : 'No stops'}</h4>
            <small>
              {k ? 'New route' : 'This route'}, {count(l.length, 'stop')}, {(lineLength(lines[k]) / 1000).toFixed(1)} km
            </small>
            <ol>
              {l.map((s, i) => {
                const both = has(stops[1 - k], s);
                return (
                  <li key={i}>
                    <span>{name(s)}</span>
                    <button
                      className="quiet icon"
                      aria-label={
                        both ? `Take ${name(s)} out of this direction` : `Move ${name(s)} to the other direction`
                      }
                      data-tip={both ? 'In both directions. Take it out of this one' : 'Move to the other direction'}
                      onClick={() => put(s, 1 - k, k)}
                    >
                      {both ? CROSS : k ? LEFT : RIGHT}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
      {rest.length > 0 && (
        <section className="neither">
          <h4>Fits neither direction</h4>
          <ul>
            {rest.map((s, i) => (
              <li key={i}>
                <span>{name(s)}</span>
                <button onClick={() => put(s, 0)}>To this route</button>
                <button onClick={() => put(s, 1)}>To the new route</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(rest.length > 0 || plan.leftWays > 0) && (
        <p>
          <small>
            {[rest.length > 0 && count(rest.length, 'stop'), plan.leftWays > 0 && count(plan.leftWays, 'way')]
              .filter(Boolean)
              .join(' and ')}{' '}
            will be left out of both routes.
          </small>
        </p>
      )}
    </Modal>
  );
}

/** The ways in the order of the stops: roads that follow each other under one name are one line. */
function Order({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'sort' }>; close: () => void }) {
  const { plan } = d,
    [out, setOut] = useState(() => new Set<number>()),
    nameOf = (m: Member) => label(app.ds.way(m.ref)?.tags) ?? 'Unnamed',
    was = countGaps(traceRoute(app.ds, app.ds.relation(d.route)!)),
    rows = useMemo(() => {
      const list: { name: string; n: number; gap: boolean }[] = [];
      for (const l of traceRoute(app.ds, { ...app.ds.relation(d.route)!, members: plan.ways })) {
        const name = nameOf(plan.ways[l.index]),
          last = list.at(-1);
        if (last && last.name === name && !l.gapBefore) last.n++;
        else list.push({ name, n: 1, gap: l.gapBefore });
      }
      return list;
    }, [plan]);
  return (
    <Modal
      wide
      title="Fix order"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button
            className="main"
            onClick={() =>
              app.applySort(d.route, d.members, plan, new Set(plan.unused.map(m => m.ref).filter(ref => !out.has(ref))))
            }
          >
            Use this order
          </button>
        </>
      }
    >
      <p>
        The ways are put in the order in which the route passes its stops. A road that is driven twice is listed twice.{' '}
        {plan.gaps
          ? `${count(was, 'gap')} now, ${plan.gaps} left after that.`
          : `The path has ${count(was, 'gap')} now and none after that.`}
      </p>
      {plan.unused.length > 0 && (
        <section className="unused">
          <h4>Not on the way between the stops</h4>
          <small>They stay at the end of the list. Tick those to take out of the route.</small>
          <ul>
            {plan.unused.map(m => (
              <li key={m.ref}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={out.has(m.ref)}
                    onChange={() => {
                      const s = new Set(out);
                      s.delete(m.ref) || s.add(m.ref);
                      setOut(s);
                    }}
                  />
                  {nameOf(m)}
                </label>
                <small>way {m.ref}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      <h4>New order, {count(plan.ways.length, 'way')}</h4>
      <ol className="order">
        {rows.map((x, i) => (
          <li key={i} className={x.gap ? 'broken' : undefined}>
            {x.gap && <b>Gap</b>}
            <span>{x.name}</span>
            {x.n > 1 && <small>{x.n} ways</small>}
          </li>
        ))}
      </ol>
    </Modal>
  );
}

function Sync({ app, master, close }: { app: App; master: number; close: () => void }) {
  const m = app.ds.relation(master)!,
    variants = variantsOf(app.ds, m),
    [rows] = useState(() => unevenTags(app.ds, m)),
    unread = app.unreadVariants().length;
  // A value set in this session is the one wanted, even when most of the line still has the old one.
  const justSet = (id: number, k: string) => {
    const get = (t: Tags = {}) => t[k === 'route' && isMaster(t) ? 'route_master' : k],
      was = app.ds.base.get(`r${id}`);
    return !!was && get(was.tags) !== get(app.ds.relation(id)?.tags);
  };
  const wanted = (r: (typeof rows)[number]) =>
    r.values.find(v => v.ids.some(i => justSet(i, r.key)))?.value ?? r.common;
  // Ticked is what most variants have or what was just set. Where they contradict each other, the user decides.
  const [on, setOn] = useState(() => new Set(rows.filter(r => wanted(r) !== undefined).map(r => r.key))),
    [value, setValue] = useState<Record<string, string>>(() =>
      Object.fromEntries(rows.map(r => [r.key, wanted(r) ?? r.values[0].value])),
    );
  const who = (ids: number[]) => {
    const n = ids.filter(i => i !== master).length;
    return [
      ids.includes(master) && 'route_master',
      n > 0 &&
        (n === variants.length
          ? n === 1
            ? 'its variant'
            : n === 2
              ? 'both variants'
              : `all ${n} variants`
          : n === 1
            ? routeTitle(app.ds.relation(ids.find(i => i !== master)!)!)
            : `${n} of ${variants.length} variants`),
    ]
      .filter(Boolean)
      .join(' and ');
  };
  const flip = (k: string, yes = !on.has(k)) =>
    setOn(s => {
      const n = new Set(s);
      yes ? n.add(k) : n.delete(k);
      return n;
    });
  return (
    <Modal
      wide
      title="Sync tags of the line"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button
            className="main"
            disabled={!on.size}
            onClick={() => app.syncLine(master, Object.fromEntries([...on].map(k => [k, value[k]])))}
          >
            Sync {count(on.size, 'tag')}
          </button>
        </>
      }
    >
      <p>
        These tags describe the whole line, so they are normally the same on the route_master and all its variants. A
        ticked tag gets the chosen value on all of them.
        {unread > 0 && ` ${count(unread, 'variant')} not read yet will stay as they are.`}
      </p>
      <ul className="sync">
        {rows.map(r => (
          <li key={r.key} className={on.has(r.key) ? '' : 'off'}>
            <label className="check">
              <input type="checkbox" checked={on.has(r.key)} onChange={() => flip(r.key)} />
              {r.key === 'route' ? 'type' : r.key}
            </label>
            <div>
              {r.values.map(v => (
                <label key={v.value}>
                  <input
                    type="radio"
                    name={'sync-' + r.key}
                    checked={value[r.key] === v.value}
                    onChange={() => {
                      setValue({ ...value, [r.key]: v.value });
                      flip(r.key, true);
                    }}
                  />
                  {r.key === 'colour' && hexOf(v.value) && <i style={{ background: hexOf(v.value) }} />}
                  <span>
                    {v.value}
                    <small>{who(v.ids)}</small>
                  </span>
                </label>
              ))}
              {r.missing.length > 0 && <small>Not set on {who(r.missing)}</small>}
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Bulk({ app, close }: { app: App; close: () => void }) {
  const [kind, setKind] = useState<TagOp['kind']>('set'),
    [key, setKey] = useState('operator'),
    [a, setA] = useState(''),
    [b, setB] = useState(''),
    [flag, setFlag] = useState(false);
  const op: TagOp =
    kind === 'name'
      ? { kind, onlyMissing: flag }
      : kind === 'set'
        ? { kind, key, value: a, onlyMissing: flag }
        : kind === 'remove'
          ? { kind, key }
          : kind === 'rename'
            ? { kind, key, to: a }
            : { kind, key, find: a, value: b, regex: flag };
  let prev: ReturnType<App['previewTags']> = [],
    err = '';
  try {
    prev = app.previewTags(op);
  } catch {
    err = 'This pattern is not valid';
  }
  const fixes = app.bulkFixes(),
    [on, setOn] = useState(() => new Set<string>()),
    ids = [...app.checked];
  const values = [...new Set(ids.map(i => app.ds.relation(i)?.tags?.[key]).filter(Boolean))].slice(0, 30) as string[];
  const alone = ids.filter(i => !app.ds.parents('relation', i).some(isLine));
  const canLine = ids.length > 1 && alone.length === ids.length,
    [tab, setTab] = useState<'tags' | 'fixes' | 'line'>('tags'),
    now = tab === 'line' && !canLine ? 'tags' : tab;
  return (
    <Modal
      wide
      title={`Edit ${app.checkedLines === ids.length ? count(ids.length, 'route') : `${count(app.checkedLines, 'line')}, ${count(ids.length, 'variant')}`}`}
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          {now === 'tags' ? (
            <button className="main" disabled={!prev.length} onClick={() => app.bulkTags(op)}>
              Change {count(prev.length, 'route')}
            </button>
          ) : now === 'fixes' ? (
            <button className="main" disabled={![...on].some(c => fixes.has(c))} onClick={() => app.applyBulkFixes(on)}>
              Apply fixes
            </button>
          ) : (
            <button
              className="main"
              onClick={() => {
                app.newMaster(ids);
                close();
              }}
            >
              Create route_master
            </button>
          )}
        </>
      }
    >
      <div className="tabs" role="tablist">
        {(
          [['tags', 'Tags'], ['fixes', 'Safe fixes', fixes.size], ...(canLine ? [['line', 'Line']] : [])] as [
            'tags' | 'fixes' | 'line',
            string,
            number?,
          ][]
        ).map(([k, t, n]) => (
          <button key={k} role="tab" aria-selected={now === k} onClick={() => setTab(k)}>
            {t}
            {!!n && (
              <>
                {' '}
                <span className="count">{n}</span>
              </>
            )}
          </button>
        ))}
      </div>
      <div className="tab-body" role="tabpanel">
        {now === 'tags' && (
          <>
            <div className="fields">
              <Field id="op" label="Do this">
                <Picker
                  id="op"
                  value={kind}
                  onChange={v => {
                    setKind(v as TagOp['kind']);
                    setFlag(false);
                  }}
                  options={[
                    { value: 'set', label: 'Set a value' },
                    { value: 'replace', label: 'Find and replace in a value' },
                    { value: 'rename', label: 'Rename a key' },
                    { value: 'remove', label: 'Remove a tag' },
                    { value: 'name', label: 'Generate the name from other fields' },
                  ]}
                />
              </Field>
              {kind !== 'name' && (
                <Field id="bk" label="Key">
                  <Suggest
                    id="bk"
                    options={[...new Set(ids.flatMap(i => Object.keys(app.ds.relation(i)?.tags ?? {})))].sort()}
                    value={key}
                    onChange={setKey}
                  />
                </Field>
              )}
              {kind !== 'remove' && kind !== 'name' && (
                <Field id="ba" label={kind === 'set' ? 'New value' : kind === 'rename' ? 'New key' : 'Find'}>
                  <Suggest id="ba" options={kind === 'rename' ? [] : values} value={a} onChange={setA} />
                </Field>
              )}
              {kind === 'replace' && (
                <Field id="bb" label="Replace with">
                  <input id="bb" value={b} onChange={e => setB(e.target.value)} />
                </Field>
              )}
            </div>
            {kind === 'name' && (
              <small>The wording is set under Settings, Routes. Routes without From and To are left as they are.</small>
            )}
            {(kind === 'set' || kind === 'replace' || kind === 'name') && (
              <label className="check">
                <input type="checkbox" checked={flag} onChange={e => setFlag(e.target.checked)} />
                {kind === 'set'
                  ? 'Only where the tag is missing'
                  : kind === 'name'
                    ? 'Only where the name is missing'
                    : 'Use a regular expression'}
              </label>
            )}
            <div className="preview">
              {err ||
                (prev.length ? (
                  <table>
                    <tbody>
                      {prev.slice(0, 100).map(p => {
                        const r = app.ds.relation(p.id)!;
                        return (
                          <tr key={p.id}>
                            <td>
                              <div className="item">
                                <RouteLabel r={r} />
                              </div>
                            </td>
                            <td>
                              <ul>{diffTags(p.before, p.after)}</ul>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  'Nothing would change yet'
                ))}
            </div>
          </>
        )}
        {now === 'fixes' &&
          (fixes.size ? (
            <ul className="plain">
              {[...fixes].map(([c, f]) => (
                <li key={c}>
                  <label data-tip={f.about || undefined}>
                    <input
                      type="checkbox"
                      checked={on.has(c)}
                      onChange={() => {
                        const s = new Set(on);
                        s.has(c) ? s.delete(c) : s.add(c);
                        setOn(s);
                      }}
                    />
                    {f.title}
                    <small>{count(f.routes, 'route')}</small>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nothing to fix automatically in these routes.</p>
          ))}
        {now === 'line' && <p>Puts these routes in one new route_master, as variants of one line.</p>}
      </div>
    </Modal>
  );
}
