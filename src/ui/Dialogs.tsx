import { useMemo, useState } from 'react';
import type { App, Dialog } from '../app';
import type { TagOp } from '../model/bulk';
import type { Match } from '../model/create';
import { isPlatformTags } from '../model/members';
import { hexOf } from '../model/colours';
import { MODES } from '../model/modes';
import { unevenTags, variantsOf } from '../model/sync';
import { dist } from '../model/geo';
import { sameMembers } from '../osm/dataset';
import { describeChanges } from '../osm/describe';
import { summarise } from '../osm/osc';
import { elKey, type OsmElement, type Tags } from '../osm/types';
import { label } from './lang';
import { count, Modal, routeTitle } from './parts';
import { RouteLabel } from './RouteItem';
import { SettingsForm } from './Settings';

export function Dialogs({ app }: { app: App }) {
  const d = app.dialog, close = () => app.set({ dialog: null });
  if (!d) return null;
  switch (d.kind) {
    case 'save': return <Save app={app} close={close} />;
    case 'settings': return <SettingsForm app={app} close={close} />;
    case 'bulk': return <Bulk app={app} close={close} />;
    case 'create': return <Create app={app} close={close} />;
    case 'opposite': return <Opposite app={app} d={d} close={close} />;
    case 'sync': return <Sync app={app} master={d.master} close={close} />;
    case 'segment': return <Segment app={app} route={d.route} close={close} />;
    case 'conflicts': return <Conflicts app={app} d={d} close={close} />;
    case 'split': return (
      <Modal title={`Split ${count(d.roads.length, 'road')}?`} onClose={() => d.answer(false)} foot={<><button onClick={() => d.answer(false)}>Cancel</button><button className="main" onClick={() => d.answer(true)}>Split and continue</button></>}>
        <p>{d.turns && `The route turns off partway along ${d.roads.length === 1 ? 'this road' : 'these roads'}. Splitting lets it use only the part it needs. `}Routes, areas and boundaries on the road keep both parts, and a turn restriction keeps the part at its junction.</p>
        <ul className="plain">{d.roads.map((r, i) => <li key={i}><b>{r.name}</b> <small>{r.uses ? `used by ${r.uses}` : 'not used by any relation'}</small></li>)}</ul>
      </Modal>
    );
  }
}

function diffTags(a: Tags = {}, b: Tags = {}) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter(k => a[k] !== b[k]).map(k => <li key={k}><code>{k}</code> {a[k] !== undefined && <del>{a[k]}</del>} {b[k] !== undefined && <ins>{b[k]}</ins>}</li>);
}
const title = (e: OsmElement) => (e.type === 'relation' && (e.tags?.type === 'route' || e.tags?.type === 'route_master') ? <div className="item"><RouteLabel r={e} />{e.tags.type === 'route_master' && <small>line</small>}</div> : `${e.type === 'node' ? 'Point' : e.type === 'way' ? 'Road' : 'Relation'} ${label(e.tags) ?? (e.id > 0 ? e.id : '')}`);
function Save({ app, close }: { app: App; close: () => void }) {
  const [typed, setTyped] = useState<string | null>(null), [source, setSource] = useState(''), [osc, setOsc] = useState<string | null>(null);
  const auto = useMemo(() => describeChanges(app.ds), [app.ds.rev]), comment = typed ?? auto;
  const s = summarise(app.ds), bad = app.blockers(), demo = app.backend.name === 'demo', ready = demo || !!app.user;
  const file = () => { const u = URL.createObjectURL(new Blob([app.osc()], { type: 'application/xml' })), a = document.createElement('a'); a.href = u; a.download = 'transit-routes.osc'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  const members = (e: OsmElement) => {
    const b = app.ds.base.get(elKey(e));
    if (e.type !== 'relation' || b?.type !== 'relation' || sameMembers(e.members, b.members)) return null;
    const k = (m: { type: string; ref: number }) => m.type + m.ref, x = new Set(b.members.map(k)), y = new Set(e.members.map(k));
    const add = e.members.filter(m => !x.has(k(m))).length, rem = b.members.filter(m => !y.has(k(m))).length;
    return <li>{[add && `${count(add, 'member')} added`, rem && `${rem} removed`, !add && !rem && 'members reordered or roles changed'].filter(Boolean).join(', ')}</li>;
  };
  return (
    <Modal wide title="Review changes" onClose={close} foot={<>
      <button className="danger" onClick={() => app.discardAll()}>Discard all</button><span className="grow" />
      {demo ? <button onClick={() => setOsc(osc ? null : app.osc())}>{osc ? 'Hide' : 'Show'} change file</button> : <button onClick={file}>Download .osc</button>}
      {!app.canSave ? <button className="main" disabled>Saving is off</button> : ready ? <button className="main" disabled={!!bad.length || !comment.trim() || !!app.busy} onClick={() => app.save(comment.trim(), source.trim())}>{app.busy ?? (demo ? 'Save to the sample' : app.backend.name === 'sandbox' ? 'Save to practice server' : 'Save to OpenStreetMap')}</button>
        : <button className="main" onClick={() => (app.canSignIn ? app.login() : app.set({ dialog: { kind: 'settings' } }))}>Sign in to save</button>}
    </>}>
      {!app.canSave && <div className="note">Saving to OpenStreetMap is switched off for now. To try saving, choose the practice server in Settings.</div>}
      {bad.length > 0 && <div className="note bad"><b>OSM would refuse this:</b><ul>{bad.map((b, i) => <li key={i}>{b.name}: {b.text}</li>)}</ul></div>}
      {([['Added', s.created], ['Changed', s.modified], ['Deleted', s.deleted]] as const).map(([t, els]) => els.length > 0 && (
        <details key={t} open><summary>{t} <b>{els.length}</b></summary><ul className="changes">{els.slice(0, 200).map(e => { const b = app.ds.base.get(elKey(e)); return <li key={elKey(e)}>{title(e)}{t === 'Changed' && <ul>{diffTags(b?.tags, e.tags)}{members(e)}{e.type === 'way' && b?.type === 'way' && b.nodes.length !== e.nodes.length && <li>shortened by a split</li>}</ul>}</li>; })}</ul></details>
      ))}
      {osc && <pre>{osc.replace(/></g, '>\n<').slice(0, 20000)}</pre>}
      <label htmlFor="comment">What did you change, and why?</label>
      <textarea id="comment" rows={3} maxLength={255} value={comment} onChange={e => setTyped(e.target.value)} placeholder="Update route 21 after the detour on Mill Lane" />
      {typed !== null && typed !== auto ? <button className="link" onClick={() => setTyped(null)}>Use the automatic description</button> : <small>Written from your changes. Add the reason if it is not obvious.</small>}
      <label htmlFor="source">Source</label>
      <input id="source" maxLength={255} value={source} onChange={e => setSource(e.target.value)} placeholder="survey, operator website, local knowledge" />
    </Modal>
  );
}

function Conflicts({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'conflicts' }>; close: () => void }) {
  return (
    <Modal wide title="Someone else changed the same things" onClose={close}>
      <p>Everything that did not overlap has been merged. Choose which version to keep for the rest.</p>
      {d.list.map(c => { const e = (c.mine ?? c.theirs)!; return (
        <div className="note" key={c.key}><b>{title(e)}</b><p>{c.reasons.join(', ')}{c.theirs?.user && `. Last edited by ${c.theirs.user}`}</p>
          <div className="row">{c.theirs && <button onClick={() => app.settle(c, 'mine')}>Keep mine</button>}<button onClick={() => app.settle(c, 'theirs')}>{c.theirs ? 'Take theirs' : 'Drop my change'}</button></div></div>); })}
    </Modal>
  );
}

function Create({ app, close }: { app: App; close: () => void }) {
  const [t, set] = useState<Tags>({ route: 'bus', ref: '', from: '', to: '', operator: '', network: '', colour: '' });
  const f = (k: string, label: string, hint = '') => <div key={k}><label htmlFor={'new-' + k}>{label}</label><input id={'new-' + k} value={t[k]} placeholder={hint} onChange={e => set({ ...t, [k]: e.target.value })} /></div>;
  const [own, setOwn] = useState<string | null>(null);
  const clean = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  const name = (own ?? (clean.from && clean.to ? app.suggestName(clean) : '')).trim();
  return (
    <Modal title="New route" onClose={close} foot={<><button onClick={close}>Cancel</button><button className="main" onClick={() => app.createRoute(name ? { ...clean, name } : clean)}>Create</button></>}>
      <p>Only the type is needed now. Next, click the platforms in travel order and the path is built along the roads.</p>
      <div className="fields">
        <div><label htmlFor="new-route">Type</label><select id="new-route" value={t.route} onChange={e => set({ ...t, route: e.target.value })}>{MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></div>
        {f('ref', 'Number')}{f('from', 'From', 'First stop')}{f('to', 'To', 'Last stop')}{f('operator', 'Operator')}{f('network', 'Network')}{f('colour', 'Colour', '#d1495b')}
      </div>
      <label htmlFor="new-name">Name</label><input id="new-name" value={own ?? name} onChange={e => setOwn(e.target.value)} placeholder="Filled in from the number, from and to" />
    </Modal>
  );
}

function Opposite({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'opposite' }>; close: () => void }) {
  const [ms, setMs] = useState(d.matches);
  const nodes = app.stopNodes().filter(n => isPlatformTags(n.tags)), found = ms.filter(m => m.platform).length;
  const set = (i: number, v: string) => setMs(ms.map((m, k): Match => (k !== i ? m : { ...m, how: 'near', platform: v === '' ? null : { type: v[0] === 'n' ? 'node' : v[0] === 'w' ? 'way' : 'relation', ref: Number(v.slice(1)), role: 'platform' } })));
  return (
    <Modal wide title="Create the opposite direction" onClose={close} foot={<><button onClick={close}>Cancel</button><button className="main" disabled={found < 2} onClick={() => app.applyOpposite(d.route, ms)}>Create with {count(found, 'stop')}</button></>}>
      <p>For each stop, the platform across the street was looked up by name and distance. Check the choices; skipped stops can be added later on the map.</p>
      <ol className="match">{ms.map((m, i) => {
        const at = m.stop.at, own = m.stop.entries[0].member, cur = m.platform ? m.platform.type[0] + m.platform.ref : '';
        const opts = at ? nodes.map(n => ({ n, d: dist(at, [n.lon, n.lat]) })).filter(x => x.d < 300 && x.n.id !== own.ref).sort((a, b) => a.d - b.d).slice(0, 8) : [];
        return <li key={i} className={m.platform ? '' : 'none'}><span>{m.stop.name || 'Unnamed stop'}</span><select aria-label={`Platform for ${m.stop.name}`} value={cur} onChange={e => set(i, e.target.value)}>
          <option value="">Skip</option><option value={own.type[0] + own.ref}>Same platform</option>{opts.map(o => <option key={o.n.id} value={'n' + o.n.id}>{label(o.n.tags) ?? 'Unnamed'}, {Math.round(o.d)} m</option>)}
        </select></li>;
      })}</ol>
    </Modal>
  );
}

function Sync({ app, master, close }: { app: App; master: number; close: () => void }) {
  const m = app.ds.relation(master)!, variants = variantsOf(app.ds, m), [rows] = useState(() => unevenTags(app.ds, m)), unread = app.unreadVariants().length;
  // A value set in this session is the one wanted, even when most of the line still has the old one.
  const justSet = (id: number, k: string) => { const get = (t: Tags = {}) => t[k === 'route' && t.type === 'route_master' ? 'route_master' : k], was = app.ds.base.get(`r${id}`); return !!was && get(was.tags) !== get(app.ds.relation(id)?.tags); };
  // What clashes is ticked. Tags that are only missing somewhere are offered, since not repeating them is fine too.
  const [on, setOn] = useState(() => new Set(rows.filter(r => r.notable).map(r => r.key))), [value, setValue] = useState<Record<string, string>>(() => Object.fromEntries(rows.map(r => [r.key, (r.values.find(v => v.ids.some(i => justSet(i, r.key))) ?? r.values[0]).value])));
  const who = (ids: number[]) => {
    const n = ids.filter(i => i !== master).length;
    return [ids.includes(master) && 'route_master', n > 0 && (n === variants.length ? (n === 1 ? 'its variant' : n === 2 ? 'both variants' : `all ${n} variants`) : n === 1 ? routeTitle(app.ds.relation(ids.find(i => i !== master)!)!) : `${n} of ${variants.length} variants`)].filter(Boolean).join(' and ');
  };
  const flip = (k: string, yes = !on.has(k)) => setOn(s => { const n = new Set(s); yes ? n.add(k) : n.delete(k); return n; });
  return (
    <Modal wide title="Sync tags of the line" onClose={close} foot={<><button onClick={close}>Cancel</button><button className="main" disabled={!on.size} onClick={() => app.syncLine(master, Object.fromEntries([...on].map(k => [k, value[k]])))}>Sync {count(on.size, 'tag')}</button></>}>
      <p>These tags describe the whole line, so they are normally the same on the route_master and all its variants. A ticked tag gets the chosen value on all of them.{unread > 0 && ` ${count(unread, 'variant')} not read yet will stay as they are.`}</p>
      <ul className="sync">{rows.map(r => (
        <li key={r.key} className={on.has(r.key) ? '' : 'off'}>
          <label className="check"><input type="checkbox" checked={on.has(r.key)} onChange={() => flip(r.key)} />{r.key === 'route' ? 'type' : r.key}</label>
          <div>
            {r.values.map(v => <label key={v.value}><input type="radio" name={'sync-' + r.key} checked={value[r.key] === v.value} onChange={() => { setValue({ ...value, [r.key]: v.value }); flip(r.key, true); }} />{r.key === 'colour' && hexOf(v.value) && <i style={{ background: hexOf(v.value) }} />}<span>{v.value}<small>{who(v.ids)}</small></span></label>)}
            {r.missing.length > 0 && <small>Not set on {who(r.missing)}</small>}
          </div>
        </li>
      ))}</ul>
    </Modal>
  );
}

function Segment({ app, route, close }: { app: App; route: number; close: () => void }) {
  const [plans] = useState(() => app.segmentPlans(route)), fits = plans.filter(p => p.ok && p.note === ''), rest = plans.filter(p => !p.ok && !/Does not meet/.test(p.note));
  const [on, setOn] = useState(() => new Set<number>());
  const legs = app.segment(route), broken = legs.some(l => l.missing) || legs.slice(1).some(l => l.gapBefore);
  const row = (id: number) => { const r = app.ds.relation(id)!; return <RouteLabel r={r} />; };
  return (
    <Modal wide title={`Apply ${count(legs.length, 'way')} to other routes`} onClose={close} foot={<><button onClick={close}>Cancel</button><button className="main" disabled={!on.size} onClick={() => app.shareSegment(route, [...on])}>Apply to {count(on.size, 'route')}</button></>}>
      {broken ? <p>This stretch has a gap. Fill it first, then apply it to other routes.</p> : <>
        <p>These loaded routes meet the stretch in the same direction. What they have between its ends is replaced; a route that only starts or ends there is extended. Stops are not changed.</p>
        {!fits.length && <p><b>No other loaded route fits.</b></p>}
        <ul className="plain">{fits.map(p => <li key={p.route}><label className="item"><input type="checkbox" checked={on.has(p.route)} onChange={() => { const s = new Set(on); s.has(p.route) ? s.delete(p.route) : s.add(p.route); setOn(s); }} />{row(p.route)}<small>{p.removed ? `${count(p.removed, 'way')} out, ${p.added} in` : `extended by ${count(p.added, 'way')}`}</small></label></li>)}</ul>
        {rest.length > 0 && <details><summary>{count(rest.length, 'route')} cannot take it</summary><ul className="plain">{rest.map(p => <li key={p.route}><div className="item">{row(p.route)}<small>{p.note}</small></div></li>)}</ul></details>}
      </>}
    </Modal>
  );
}

function Bulk({ app, close }: { app: App; close: () => void }) {
  const [kind, setKind] = useState<TagOp['kind']>('set'), [key, setKey] = useState('operator'), [a, setA] = useState(''), [b, setB] = useState(''), [flag, setFlag] = useState(false);
  const op: TagOp = kind === 'name' ? { kind, onlyMissing: flag } : kind === 'set' ? { kind, key, value: a, onlyMissing: flag } : kind === 'remove' ? { kind, key } : kind === 'rename' ? { kind, key, to: a } : { kind, key, find: a, value: b, regex: flag };
  let prev: ReturnType<App['previewTags']> = [], err = '';
  try { prev = app.previewTags(op); } catch { err = 'This pattern is not valid'; }
  const fixes = app.bulkFixes(), [on, setOn] = useState(() => new Set<string>()), ids = [...app.checked];
  const values = [...new Set(ids.map(i => app.ds.relation(i)?.tags?.[key]).filter(Boolean))].slice(0, 30) as string[];
  const alone = ids.filter(i => !app.ds.parents('relation', i).some(p => p.tags?.type === 'route_master'));
  return (
    <Modal wide title={`Edit ${count(ids.length, 'route')}`} onClose={close}>
      <h3>Tags</h3>
      <div className="fields">
        <div><label htmlFor="op">Do this</label><select id="op" value={kind} onChange={e => { setKind(e.target.value as any); setFlag(false); }}><option value="set">Set a value</option><option value="replace">Find and replace in a value</option><option value="rename">Rename a key</option><option value="remove">Remove a tag</option><option value="name">Generate the name from other fields</option></select></div>
        {kind !== 'name' && <div><label htmlFor="bk">Key</label><input id="bk" list="keys-all" value={key} onChange={e => setKey(e.target.value)} /><datalist id="keys-all">{[...new Set(ids.flatMap(i => Object.keys(app.ds.relation(i)?.tags ?? {})))].sort().map(k => <option key={k} value={k} />)}</datalist></div>}
        {kind !== 'remove' && kind !== 'name' && <div><label htmlFor="ba">{kind === 'set' ? 'New value' : kind === 'rename' ? 'New key' : 'Find'}</label><input id="ba" list="vals" value={a} onChange={e => setA(e.target.value)} />{kind !== 'rename' && <datalist id="vals">{values.map(v => <option key={v} value={v} />)}</datalist>}</div>}
        {kind === 'replace' && <div><label htmlFor="bb">Replace with</label><input id="bb" value={b} onChange={e => setB(e.target.value)} /></div>}
      </div>
      {kind === 'name' && <small>The wording is set under Settings, Routes. Routes without From and To are left as they are.</small>}
      {(kind === 'set' || kind === 'replace' || kind === 'name') && <label className="check"><input type="checkbox" checked={flag} onChange={e => setFlag(e.target.checked)} />{kind === 'set' ? 'Only where the tag is missing' : kind === 'name' ? 'Only where the name is missing' : 'Use a regular expression'}</label>}
      <div className="preview">{err || (prev.length ? <table><tbody>{prev.slice(0, 100).map(p => { const r = app.ds.relation(p.id)!; return <tr key={p.id}><td><div className="item"><RouteLabel r={r} /></div></td><td><ul>{diffTags(p.before, p.after)}</ul></td></tr>; })}</tbody></table> : 'Nothing would change yet')}</div>
      <button className="main" disabled={!prev.length} onClick={() => app.bulkTags(op)}>Change {count(prev.length, 'route')}</button>
      <h3>Safe fixes</h3>
      {fixes.size ? <><ul className="plain">{[...fixes].map(([c, f]) => <li key={c}><label><input type="checkbox" checked={on.has(c)} onChange={() => { const s = new Set(on); s.has(c) ? s.delete(c) : s.add(c); setOn(s); }} />{f.title}<small>{count(f.routes, 'route')}</small></label></li>)}</ul><button className="main" disabled={![...on].some(c => fixes.has(c))} onClick={() => app.applyBulkFixes(on)}>Apply fixes</button></> : <p>Nothing to fix automatically in these routes.</p>}
      {ids.length > 1 && alone.length === ids.length && <><h3>Line</h3><button onClick={() => { app.newMaster(ids); close(); }}>Put these routes in one new route_master</button></>}
    </Modal>
  );
}

