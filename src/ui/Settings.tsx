import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { App } from '../app';
import { masterOf } from '../model/create';
import { MODES } from '../model/modes';
import { fillTemplate, type NameRule, ruleFor, STYLES } from '../model/names';
import { redirectUri } from '../osm/auth';
import { canSave, DEFAULT_OVERPASS, type Settings } from '../osm/backend';
import type { Tags } from '../osm/types';
import { Field, MultiSwitch, Picker } from './Picker';
import { Alert, CROSS, count, Modal } from './parts';

type Set = (s: Settings) => void;
export function SettingsForm({ app, close }: { app: App; close: () => void }) {
  const [s, set] = useState<Settings>(app.settings),
    [left, setLeft] = useState(app.leftHand),
    [tab, setTab] = useState<'general' | 'routes' | 'validation'>('general');
  const save = () => {
    app.set({ leftHand: left });
    app.saveSettings({
      ...s,
      overpass: s.overpass.map(x => x.trim()).filter(Boolean),
      names: s.names?.some(r => r.template.trim()) ? s.names.filter(r => r.template.trim()) : null,
    });
  };
  return (
    <Modal
      wide
      title="Settings"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="main" onClick={save}>
            Save settings
          </button>
        </>
      }
    >
      <div className="tabs" role="tablist">
        {(
          [
            ['general', 'General'],
            ['routes', 'Routes'],
            ['validation', 'Validation'],
          ] as const
        ).map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {t}
          </button>
        ))}
      </div>
      <div className="tab-body" role="tabpanel">
        {tab === 'general' ? (
          <General app={app} s={s} set={set} />
        ) : tab === 'validation' ? (
          <Validation s={s} set={set} />
        ) : (
          <Routes app={app} s={s} set={set} left={left} setLeft={setLeft} />
        )}
      </div>
    </Modal>
  );
}

const Validation = ({ s, set }: { s: Settings; set: Set }) => (
  <>
    <label className="check">
      <input type="checkbox" checked={s.maybe !== false} onChange={e => set({ ...s, maybe: e.target.checked })} />
      Show possible issues
    </label>
    <p>
      <small>
        Things that may be fine as they are, such as an unusual order of stops. They count in the list of routes and in
        its filter “Only with problems”. In the panel of a route they can be shown or hidden separately.
      </small>
    </p>
  </>
);

function General({ app, s, set }: { app: App; s: Settings; set: Set }) {
  if (app.backend.name === 'demo')
    return (
      <p>
        The sample town works without a server. In the full editor, the OpenStreetMap and Overpass servers are chosen
        here.
      </p>
    );
  const mode = s.server === 'sandbox' ? 'test' : s.saving ? 'save' : 'read',
    able = s.saving || !!app.settings.clientId.live;
  const web = s.server === 'live' ? 'https://www.openstreetmap.org' : 'https://master.apis.dev.openstreetmap.org';
  return (
    <>
      <Field id="server" label="Server">
        <Picker
          id="server"
          value={mode}
          onChange={v => set({ ...s, server: v === 'test' ? 'sandbox' : 'live', saving: v === 'save' })}
          options={[
            {
              value: 'test',
              label: 'Test',
              detail: 'Practice server with data of its own, where nothing can go wrong',
            },
            { value: 'read', label: 'OSM read-only', detail: 'The real map. Changes can be downloaded, but not saved' },
            ...(able
              ? [{ value: 'save', label: 'OSM with saving', detail: 'The real map. Changes are saved to it' }]
              : []),
          ]}
        />
      </Field>
      {mode === 'save' && (
        <Alert of="maybe">
          Your changes go to the real map, which everyone uses. Save only what you know to be true on the ground. You
          need to log in before you can edit.
        </Alert>
      )}
      {canSave(s) && !app.hasOwnId(s.server) && (
        <>
          <Field id="cid" label="OAuth client ID for this server">
            <input
              id="cid"
              value={s.clientId[s.server]}
              onChange={e => set({ ...s, clientId: { ...s.clientId, [s.server]: e.target.value.trim() } })}
            />
          </Field>
          <p>
            <small>
              Register an application at{' '}
              <a href={`${web}/oauth2/applications/new`} target="_blank" rel="noreferrer">
                {web.replace('https://', '')}
              </a>{' '}
              with redirect address <code>{redirectUri()}</code>, the permissions “Read user preferences” and “Modify
              the map”, and “Confidential application” unticked. Without it you can still edit and download the change
              file.
            </small>
          </p>
        </>
      )}
      <Field id="ovp" label="Overpass servers, tried in order">
        <textarea
          id="ovp"
          rows={3}
          value={s.overpass.join('\n')}
          onChange={e => set({ ...s, overpass: e.target.value.split('\n') })}
        />
      </Field>
      <p>
        <button className="link" onClick={() => set({ ...s, overpass: DEFAULT_OVERPASS })}>
          Use the default servers
        </button>
      </p>
    </>
  );
}

const FIELDS = [
  ['ref', 'Number'],
  ['from', 'From'],
  ['via', 'Via'],
  ['to', 'To'],
  ['line', 'Line name'],
  ['operator', 'Operator'],
  ['network', 'Network'],
];
const SAMPLE = {
  ref: '5',
  from: 'Harbour',
  to: 'Station',
  via: '',
  operator: 'Operator',
  network: 'Network',
  line: 'Line',
};
function Routes({
  app,
  s,
  set,
  left,
  setLeft,
}: {
  app: App;
  s: Settings;
  set: Set;
  left: boolean;
  setLeft: (v: boolean) => void;
}) {
  // The templates of the area show until something is changed; from then on they belong to the user.
  const [area] = useState(() => app.areaNames(true)),
    own = s.names ?? null,
    rules = own ?? area.rules;
  const at = useRef<{ i: number; el: HTMLInputElement } | null>(null),
    [example, setExample] = useState<Tags & { line: string }>(SAMPLE);
  const [before, setBefore] = useState<NameRule[] | null>(null);
  const put = (names: NameRule[] | null) => {
    setBefore(null);
    set({ ...s, names });
  };
  const fill = (names: NameRule[] | null, ex: typeof example) => {
    put(names);
    setExample(ex);
    at.current = null;
    if (own && !STYLES.some(x => x.rules === own)) setBefore(own);
  };
  const edit = (i: number, p: Partial<NameRule>) => put(rules.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const insert = (k: string) => {
    const { i, el } = at.current ?? {};
    if (i === undefined || !el || !rules[i]) return;
    const a = el.selectionStart ?? el.value.length,
      b = el.selectionEnd ?? a,
      v = `${el.value.slice(0, a)}{${k}}${el.value.slice(b)}`,
      c = a + k.length + 2;
    flushSync(() => edit(i, { template: v })); // at once, so that typing goes on right after the field
    el.focus();
    el.setSelectionRange(c, c);
  };
  // Shown with a route from the list that this line would name; with made-up fields when there is none.
  const preview = (r: NameRule): string => {
    for (const id of [app.selected, ...app.listed]) {
      const t = id === null ? undefined : app.ds.relation(id)?.tags;
      if (t?.from && t.to && ruleFor(rules, t) === r) {
        const n = fillTemplate(r.template, t, masterOf(app.ds, id!)?.tags?.name);
        if (n) return n;
      }
    }
    const [k, v] = r.tag.split('='),
      t: Tags = { ...example, ...(k && v && { [k.trim()]: v.trim().replace(/\*$/, '1') }) };
    return fillTemplate(r.template, t, example.line || 'Line');
  };
  return (
    <>
      <h3 id="side">Traffic drives on the</h3>
      <MultiSwitch
        labelledby="side"
        value={left ? 'left' : 'right'}
        onChange={v => setLeft(v === 'left')}
        options={[
          { value: 'left', label: 'Left' },
          { value: 'right', label: 'Right' },
        ]}
      />
      <h3>Stop positions</h3>
      <small>
        For the platforms you add from now on. A stop position is the point on the road where the vehicle stops.
      </small>
      <label className="check">
        <input
          type="checkbox"
          checked={!!s.addPositions}
          onChange={e => set({ ...s, addPositions: e.target.checked })}
        />
        Add the stop position to the route together with its platform
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={!!s.makePositions}
          onChange={e => set({ ...s, makePositions: e.target.checked })}
        />
        Create a stop position on the road when the platform has none
      </label>
      <h3>Names of routes</h3>
      <small>
        {own
          ? 'These are your templates. They stay as they are when you load another area.'
          : area.from
            ? `Worked out from the names of ${count(area.from, 'route')} in the list. They follow the area you load until you change them.`
            : 'No routes are loaded yet, so these are general ones. They will follow the area you load until you change them.'}
      </small>
      <ol className="rules">
        {rules.map((r, i) => (
          <li key={i}>
            <Picker
              label="Route type"
              value={r.route}
              onChange={route => edit(i, { route })}
              options={[{ value: '', label: 'Any type' }, ...MODES.map(m => ({ value: m.id, label: m.label }))]}
            />
            <input
              aria-label="Only with this tag"
              value={r.tag}
              placeholder="any tags"
              data-tip="Only for routes with this tag, such as colour=blue"
              onChange={e => edit(i, { tag: e.target.value })}
            />
            <input
              aria-label="Template"
              value={r.template}
              placeholder="Bus {ref}: {from} => {to}"
              onFocus={e => {
                at.current = { i, el: e.currentTarget };
              }}
              onChange={e => edit(i, { template: e.target.value })}
            />
            <button
              className="quiet icon"
              aria-label="Remove this line"
              onClick={() => put(rules.filter((_, k) => k !== i))}
            >
              {CROSS}
            </button>
            <small>{r.template.trim() ? preview(r) : 'Not used while empty'}</small>
          </li>
        ))}
      </ol>
      <div className="fields-in">
        <button onClick={() => put([...rules, { route: '', tag: '', template: '{ref}: {from} => {to}' }])}>
          Add a template
        </button>
        <span className="grow" />
        <span>Insert</span>
        {FIELDS.map(([k, t]) => (
          <button key={k} data-tip={`{${k}}`} onMouseDown={e => e.preventDefault()} onClick={() => insert(k)}>
            {t}
          </button>
        ))}
      </div>
      <div className="fields-in">
        <span>Fill in from</span>
        <button disabled={!own} onClick={() => fill(null, SAMPLE)}>
          Routes in the list
        </button>
        {STYLES.map(x => (
          <button key={x.id} onClick={() => fill(x.rules, x.example)}>
            {x.label}
          </button>
        ))}
        {before && (
          <button className="link" onClick={() => put(before)}>
            Put my templates back
          </button>
        )}
      </div>
      <small>
        The first template that fits a route is used. An empty field disappears together with the text before it.
      </small>
    </>
  );
}
