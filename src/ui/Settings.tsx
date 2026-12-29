import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { App } from '../app';
import { MODES } from '../model/modes';
import { fillTemplate, ruleFor, STYLES, type NameRule } from '../model/names';
import { masterOf } from '../model/create';
import { redirectUri } from '../osm/auth';
import { canSave, DEFAULT_OVERPASS, type Settings } from '../osm/backend';
import type { Tags } from '../osm/types';
import { Modal } from './parts';

type Set = (s: Settings) => void;
export function SettingsForm({ app, close }: { app: App; close: () => void }) {
  const [s, set] = useState<Settings>(app.settings), [left, setLeft] = useState(app.leftHand), [tab, setTab] = useState<'general' | 'routes'>('general');
  const save = () => { app.set({ leftHand: left }); app.saveSettings({ ...s, overpass: s.overpass.map(x => x.trim()).filter(Boolean), names: s.names?.filter(r => r.template.trim()) ?? null }); };
  return (
    <Modal wide title="Settings" onClose={close} foot={<><button onClick={close}>Cancel</button><button className="main" onClick={save}>Save settings</button></>}>
      <div className="tabs" role="tablist">{([['general', 'General'], ['routes', 'Routes']] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
      <div className="tab-body" role="tabpanel">{tab === 'general' ? <General app={app} s={s} set={set} /> : <Routes app={app} s={s} set={set} left={left} setLeft={setLeft} />}</div>
    </Modal>
  );
}

function General({ app, s, set }: { app: App; s: Settings; set: Set }) {
  if (app.backend.name === 'demo') return <p>The sample town works without a server. In the full editor, the OpenStreetMap and Overpass servers are chosen here.</p>;
  const web = s.server === 'live' ? 'https://www.openstreetmap.org' : 'https://master.apis.dev.openstreetmap.org';
  return <>
    <label htmlFor="server">Server</label>
    <select id="server" value={s.server} onChange={e => set({ ...s, server: e.target.value as any })}><option value="live">OpenStreetMap{canSave('live') ? '' : ' (saving is off for now)'}</option><option value="sandbox">Practice server (separate test data)</option></select>
    {canSave(s.server) && <><label htmlFor="cid">OAuth client ID for this server</label>
    <input id="cid" value={s.clientId[s.server]} onChange={e => set({ ...s, clientId: { ...s.clientId, [s.server]: e.target.value.trim() } })} />
    <p><small>Register an application at <a href={`${web}/oauth2/applications/new`} target="_blank" rel="noreferrer">{web.replace('https://', '')}</a> with redirect address <code>{redirectUri()}</code>, the permissions “Read user preferences” and “Modify the map”, and “Confidential application” unticked. Without it you can still edit and download the change file.</small></p></>}
    <label htmlFor="ovp">Overpass servers, tried in order</label>
    <textarea id="ovp" rows={3} value={s.overpass.join('\n')} onChange={e => set({ ...s, overpass: e.target.value.split('\n') })} />
    <p><button className="link" onClick={() => set({ ...s, overpass: DEFAULT_OVERPASS })}>Use the default servers</button></p>
  </>;
}

const FIELDS = [['ref', 'Number'], ['from', 'From'], ['via', 'Via'], ['to', 'To'], ['line', 'Line name'], ['operator', 'Operator'], ['network', 'Network']];
function Routes({ app, s, set, left, setLeft }: { app: App; s: Settings; set: Set; left: boolean; setLeft: (v: boolean) => void }) {
  const rules = s.names ?? null, style = rules && STYLES.find(x => JSON.stringify(x.rules) === JSON.stringify(rules)), at = useRef<{ i: number; el: HTMLInputElement } | null>(null);
  const [example, setExample] = useState(style ?? STYLES[0]), own = useRef<NameRule[] | null>(style ? null : rules);
  const put = (r: NameRule[]) => { own.current = r; set({ ...s, names: r }); };
  const edit = (i: number, p: Partial<NameRule>) => put(rules!.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const insert = (k: string) => {
    const { i, el } = at.current ?? {};
    if (i === undefined || !el || !rules?.[i]) return;
    const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a, v = `${el.value.slice(0, a)}{${k}}${el.value.slice(b)}`, c = a + k.length + 2;
    flushSync(() => edit(i, { template: v })); // at once, so that typing goes on right after the field
    el.focus(); el.setSelectionRange(c, c);
  };
  // Shown with a route from the list that this line would name; with made-up fields when there is none.
  const preview = (r: NameRule): string => {
    for (const id of [app.selected, ...app.listed]) {
      const t = id === null ? undefined : app.ds.relation(id)?.tags;
      if (t?.from && t.to && ruleFor(rules!, t) === r) { const n = fillTemplate(r.template, t, masterOf(app.ds, id!)?.tags?.name); if (n) return n; }
    }
    const [k, v] = r.tag.split('='), t: Tags = { ...example.example, ...(k && v && { [k.trim()]: v.trim().replace(/\*$/, '1') }) };
    return fillTemplate(r.template, t, example.example.line || 'Line');
  };
  return <>
    <h3 id="side">Traffic drives on the</h3>
    <div className="seg" role="group" aria-labelledby="side"><button aria-pressed={!left} onClick={() => setLeft(false)}>Right</button><button aria-pressed={left} onClick={() => setLeft(true)}>Left</button></div>
    <h3 id="names">Names of routes</h3>
    <small>For the suggested name of a new route, for “Generate” on the Info tab, and for many routes at once with “Edit selected”.</small>
    <div className="seg" role="group" aria-labelledby="names">
      <button aria-pressed={!rules} onClick={() => set({ ...s, names: null })}>Like similar routes</button>
      {STYLES.map(x => <button key={x.id} aria-pressed={style === x} onClick={() => { setExample(x); set({ ...s, names: x.rules }); }}>{x.label}</button>)}
      {(own.current || (rules && !style)) && <button aria-pressed={!!rules && !style} onClick={() => set({ ...s, names: own.current })}>Own</button>}
    </div>
    {!rules ? <small>A name copies the wording of another route of the same line or type nearby. Choose a city to start from its templates and change them as you like.</small> : <>
      <div className="fields-in"><span>Add a field</span>{FIELDS.map(([k, t]) => <button key={k} title={`{${k}}`} onMouseDown={e => e.preventDefault()} onClick={() => insert(k)}>{t}</button>)}</div>
      <ol className="rules">{rules.map((r, i) => (
        <li key={i}>
          <select aria-label="Route type" value={r.route} onChange={e => edit(i, { route: e.target.value })}><option value="">Any type</option>{MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
          <input aria-label="Only with this tag" value={r.tag} placeholder="any tags" title="Only for routes with this tag, such as colour=blue" onChange={e => edit(i, { tag: e.target.value })} />
          <input aria-label="Template" value={r.template} placeholder="Bus {ref}: {from} => {to}" onFocus={e => { at.current = { i, el: e.currentTarget }; }} onChange={e => edit(i, { template: e.target.value })} />
          <button className="quiet" aria-label="Remove this line" onClick={() => put(rules.filter((_, k) => k !== i))}>✕</button>
          <small>{r.template.trim() ? preview(r) : 'Not used while empty'}</small>
        </li>
      ))}</ol>
      <div className="row"><button onClick={() => put([...rules, { route: '', tag: '', template: '{ref}: {from} => {to}' }])}>Add a template</button><small>The first one that fits a route is used. An empty field disappears together with the text before it.</small></div>
    </>}
  </>;
}
