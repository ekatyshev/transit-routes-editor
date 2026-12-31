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
import { mustUnsplit } from '../osm/merge';
import { summarise } from '../osm/osc';
import { elKey, type OsmElement, type Tags } from '../osm/types';
import { label } from './lang';
import { HOTKEYS, keyText } from './keys';
import { Alert, count, Key, Modal, routeTitle } from './parts';
import { Field, Picker, Suggest } from './Picker';
import { RouteLabel } from './RouteItem';
import { SettingsForm } from './Settings';

export function Dialogs({ app }: { app: App }) {
  const d = app.dialog, close = () => app.set({ dialog: null });
  if (!d) return null;
  switch (d.kind) {
    case 'save': return <Save app={app} close={close} />;
    case 'settings': return <SettingsForm app={app} close={close} />;
    case 'keys': return <Keys close={close} />;
    case 'bulk': return <Bulk app={app} close={close} />;
    case 'opposite': return <Opposite app={app} d={d} close={close} />;
    case 'sync': return <Sync app={app} master={d.master} close={close} />;
    case 'segment': return <Segment app={app} route={d.route} close={close} />;
    case 'conflicts': return <Conflicts app={app} d={d} close={close} />;
    case 'split': return (
      // Beside the map, not over it: the roads are marked there.
      <Modal side title={`Split ${count(d.roads.length, 'road')}?`} onClose={() => d.answer(false)} foot={<><button onClick={() => d.answer(false)}>Cancel</button>{/* Enter goes on; Space does not, as it is pressed over and over while drawing. */}<button className="main" data-first="" onKeyUp={e => { if (e.key === ' ') e.preventDefault(); }} onClick={() => d.answer(true)}>Split and continue</button></>}>
        <ul className="plain">{d.roads.map(r => <li key={r.way}><b>{r.name}</b>{r.cuts.some(c => c.cross) && <span>at {[...new Set(r.cuts.map(c => c.cross).filter(Boolean))].join(' and ')}</span>}<small>{r.uses ? `used by ${r.uses}` : 'not used by any relation'}</small></li>)}</ul>
        {d.roads.some(r => r.unsure.length) && <Alert of="error"><b>Check afterwards</b><span>The split goes through a junction where nothing tells which part of the road a turn rule is for. It stays on one of them: {[...new Map(d.roads.flatMap(r => r.unsure).map(u => [u.id, u])).values()].map((u, i) => <span key={u.id}>{i > 0 && ', '}{u.rule} (relation {u.id})</span>)}.</span></Alert>}
        <p>{d.turns ? `The route turns on to or off ${d.roads.length === 1 ? 'this road' : 'these roads'} partway, at the yellow ${d.roads.flatMap(r => r.cuts).length === 1 ? 'point' : 'points'} on the map. Splitting there lets it use only the part it needs. ` : 'It is split at the yellow point on the map. '}Routes, areas and boundaries on the road keep both parts, and a turn restriction keeps the part at its junction.</p>
      </Modal>
    );
  }
}

const Keys = ({ close }: { close: () => void }) => (
  <Modal wide title="Hotkeys" onClose={close}>
    <div className="hotkeys">{HOTKEYS.map(([group, keys]) => <section key={group}><h3>{group}</h3><dl>{keys.map(([k, name]) => <div key={k}><dt>{name}</dt><dd><Key>{keyText(k)}</Key></dd></div>)}</dl></section>)}</div>
  </Modal>
);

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
      {demo ? <button onClick={() => setOsc(osc ? null : app.osc())}>{osc ? 'Hide' : 'Show'} change file</button> : <button className={app.canSave ? '' : 'main'} onClick={file}>Download .osc</button>}
      {!app.canSave ? null : ready ? <button className="main go" disabled={!!bad.length || !comment.trim() || !!app.busy} onClick={() => app.save(comment.trim(), source.trim())}>{app.busy ?? (demo ? 'Save to the sample' : app.backend.name === 'sandbox' ? 'Save to practice server' : 'Save to OpenStreetMap')}</button>
        : <button className="main" onClick={() => (app.canSignIn ? app.login() : app.set({ dialog: { kind: 'settings' } }))}>Sign in to save</button>}
    </>}>
      {!app.canSave && <Alert of="info">Your changes are kept in this browser. Download them as a change file to open them in JOSM.</Alert>}
      {bad.length > 0 && <Alert of="error"><b>OSM would refuse this:</b><ul>{bad.map((b, i) => <li key={i}>{b.name}: {b.text}</li>)}</ul></Alert>}
      {([['Added', s.created], ['Changed', s.modified], ['Deleted', s.deleted]] as const).map(([t, els]) => els.length > 0 && (
        <details key={t} open><summary>{t} <b>{els.length}</b></summary><ul className="changes">{els.slice(0, 200).map(e => { const b = app.ds.base.get(elKey(e)); return <li key={elKey(e)}>{title(e)}{t === 'Changed' && <ul>{diffTags(b?.tags, e.tags)}{members(e)}{e.type === 'way' && b?.type === 'way' && b.nodes.length !== e.nodes.length && <li>shortened by a split</li>}</ul>}</li>; })}</ul></details>
      ))}
      {osc && <pre>{osc.replace(/></g, '>\n<').slice(0, 20000)}</pre>}
      {app.canSave && <><Field id="comment" label="What did you change, and why?">
      <textarea id="comment" rows={3} maxLength={255} value={comment} onChange={e => setTyped(e.target.value)} placeholder="Update route 21 after the detour on Mill Lane" />
      {typed !== null && typed !== auto ? <button className="link" onClick={() => setTyped(null)}>Use the automatic description</button> : <small>Written from your changes. Add the reason if it is not obvious.</small>}</Field>
      <Field id="source" label="Source">
      <input id="source" maxLength={255} value={source} onChange={e => setSource(e.target.value)} placeholder="survey, operator website, local knowledge" /></Field></>}
    </Modal>
  );
}

function Conflicts({ app, d, close }: { app: App; d: Extract<Dialog, { kind: 'conflicts' }>; close: () => void }) {
  return (
    <Modal wide title="Someone else changed the same things" onClose={close}>
      <p>Everything that did not overlap has been merged. Choose which version to keep for the rest.</p>
      {d.list.map(c => { const e = (c.mine ?? c.theirs)!; return (
        <div className="note" key={c.key}><b>{title(e)}</b><p>{c.reasons.join(', ')}{c.theirs?.user && `. Last edited by ${c.theirs.user}`}</p>
          <div className="row">{c.theirs && !mustUnsplit(c) && <button onClick={() => app.settle(c, 'mine')}>Keep mine</button>}<button onClick={() => app.settle(c, 'theirs')}>{!c.theirs ? 'Drop my change' : mustUnsplit(c) ? 'Undo my split' : 'Take theirs'}</button></div></div>); })}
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
        return <li key={i} className={m.platform ? '' : 'none'}><span>{m.stop.name || 'Unnamed stop'}</span><Picker label={`Platform for ${m.stop.name}`} value={cur} onChange={v => set(i, v)}
          options={[{ value: '', label: 'Skip' }, { value: own.type[0] + own.ref, label: 'Same platform' }, ...opts.map(o => ({ value: 'n' + o.n.id, label: `${label(o.n.tags) ?? 'Unnamed'}, ${Math.round(o.d)} m` }))]} /></li>;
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
  const canLine = ids.length > 1 && alone.length === ids.length, [tab, setTab] = useState<'tags' | 'fixes' | 'line'>('tags'), now = tab === 'line' && !canLine ? 'tags' : tab;
  return (
    <Modal wide title={`Edit ${count(ids.length, 'route')}`} onClose={close} foot={<><button onClick={close}>Cancel</button>
      {now === 'tags' ? <button className="main" disabled={!prev.length} onClick={() => app.bulkTags(op)}>Change {count(prev.length, 'route')}</button>
        : now === 'fixes' ? <button className="main" disabled={![...on].some(c => fixes.has(c))} onClick={() => app.applyBulkFixes(on)}>Apply fixes</button>
          : <button className="main" onClick={() => { app.newMaster(ids); close(); }}>Create route_master</button>}</>}>
      <div className="tabs" role="tablist">{([['tags', 'Tags'], ['fixes', 'Safe fixes', fixes.size], ...(canLine ? [['line', 'Line']] : [])] as ['tags' | 'fixes' | 'line', string, number?][]).map(([k, t, n]) => <button key={k} role="tab" aria-selected={now === k} onClick={() => setTab(k)}>{t}{!!n && <> <span className="count">{n}</span></>}</button>)}</div>
      <div className="tab-body" role="tabpanel">
        {now === 'tags' && <>
          <div className="fields">
            <Field id="op" label="Do this"><Picker id="op" value={kind} onChange={v => { setKind(v as TagOp['kind']); setFlag(false); }} options={[{ value: 'set', label: 'Set a value' }, { value: 'replace', label: 'Find and replace in a value' }, { value: 'rename', label: 'Rename a key' }, { value: 'remove', label: 'Remove a tag' }, { value: 'name', label: 'Generate the name from other fields' }]} /></Field>
            {kind !== 'name' && <Field id="bk" label="Key"><Suggest id="bk" options={[...new Set(ids.flatMap(i => Object.keys(app.ds.relation(i)?.tags ?? {})))].sort()} value={key} onChange={setKey} /></Field>}
            {kind !== 'remove' && kind !== 'name' && <Field id="ba" label={kind === 'set' ? 'New value' : kind === 'rename' ? 'New key' : 'Find'}><Suggest id="ba" options={kind === 'rename' ? [] : values} value={a} onChange={setA} /></Field>}
            {kind === 'replace' && <Field id="bb" label="Replace with"><input id="bb" value={b} onChange={e => setB(e.target.value)} /></Field>}
          </div>
          {kind === 'name' && <small>The wording is set under Settings, Routes. Routes without From and To are left as they are.</small>}
          {(kind === 'set' || kind === 'replace' || kind === 'name') && <label className="check"><input type="checkbox" checked={flag} onChange={e => setFlag(e.target.checked)} />{kind === 'set' ? 'Only where the tag is missing' : kind === 'name' ? 'Only where the name is missing' : 'Use a regular expression'}</label>}
          <div className="preview">{err || (prev.length ? <table><tbody>{prev.slice(0, 100).map(p => { const r = app.ds.relation(p.id)!; return <tr key={p.id}><td><div className="item"><RouteLabel r={r} /></div></td><td><ul>{diffTags(p.before, p.after)}</ul></td></tr>; })}</tbody></table> : 'Nothing would change yet')}</div>
        </>}
        {now === 'fixes' && (fixes.size ? <ul className="plain">{[...fixes].map(([c, f]) => <li key={c}><label><input type="checkbox" checked={on.has(c)} onChange={() => { const s = new Set(on); s.has(c) ? s.delete(c) : s.add(c); setOn(s); }} />{f.title}<small>{count(f.routes, 'route')}</small></label></li>)}</ul> : <p>Nothing to fix automatically in these routes.</p>)}
        {now === 'line' && <p>Puts these routes in one new route_master, as variants of one line.</p>}
      </div>
    </Modal>
  );
}
