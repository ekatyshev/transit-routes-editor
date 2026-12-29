import '@fontsource-variable/overpass';
import { signedFetch, signIn, whoAmI } from '../osm/auth';
import { SERVERS, type Settings } from '../osm/backend';
import { listArea, plan, run, type ClearList, type CopyFile, type Part } from './copy';
import { openStore } from './store';

// This page only ever talks to the practice server.
const settings: Settings = { server: 'sandbox', overpass: [], clientId: { live: '', sandbox: import.meta.env.VITE_OSM_SANDBOX_CLIENT_ID ?? '' } };
const API = SERVERS.sandbox.api + '/api/0.6';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (t: string, bad = false) => { $('status').textContent = t; $('status').className = bad ? 'bad' : ''; };
const num = (n: number) => n.toLocaleString('en');

let user: string | null = null, file: CopyFile | null = null, hash = '', parts: Part[] = [], done = 0, stop: (() => void) | null = null, clear: ClearList | undefined, busy = false;

function show() {
  $('who').textContent = user ? `Signed in as ${user}` : 'Not signed in';
  $('signin').hidden = !!user;
  $<HTMLButtonElement>('go').disabled = !user || !file || busy || (parts.length > 0 && done === parts.length);
  $('go').textContent = stop ? 'Pause' : done ? 'Continue' : file?.clear && !clear ? 'Check the area' : clear?.users.length ? `Delete ${num(clear.first.length + clear.last.length)} objects and upload` : 'Start upload';
  $<HTMLInputElement>('file').disabled = !!stop;
  const size = (l: Part[]) => l.reduce((a, p) => a + (p.remove ?? p.items).length, 0);
  const rows = [...(clear?.users.length ? [{ name: 'Emptying the area (the last part of this runs at the end)', i: -1 }] : []), ...(file?.stages ?? []).map((s, i) => ({ name: s.name, i }))];
  $('stages').replaceChildren(...rows.map(({ name, i }) => {
    const all = size(parts.filter(p => p.stage === i)), got = size(parts.slice(0, done).filter(p => p.stage === i));
    const li = document.createElement('li'), bar = document.createElement('progress');
    bar.max = all; bar.value = got; bar.setAttribute('aria-label', name);
    li.append(name, bar, `${num(got)} of ${num(all)} objects`);
    return li;
  }));
}
const store = () => openStore(`${hash}:${user}`);
async function refresh() {
  done = 0; clear = undefined;
  if (user && file) {
    const s = await store();
    done = (await s.done()).length;
    // Before anything has been sent, the area is listed afresh. An unsettled first part counts as sent.
    if (done || (await s.pending())) clear = await s.clear();
    parts = plan(file, clear);
  }
  show();
}
async function check() {
  busy = true; say('Listing what is in the area now…'); show();
  try {
    const c = await listArea(file!.clear!, async path => { const r = await fetch(API + path); return { status: r.status, text: await r.text() }; });
    await (await store()).setClear(c);
    clear = c; parts = plan(file!, c);
    say(c.users.length ? `The practice server has ${num(c.first.length + c.last.length)} objects in this area, last edited by ${c.users.map(([u, n]) => `${u} (${num(n)})`).join(', ')}. They will be deleted, including other people's.` : 'The area is empty.');
  } finally { busy = false; show(); }
}
const guard = (f: () => Promise<void>) => () => { f().catch(e => { say((e as Error).message, true); show(); }); };

$('signin').onclick = guard(async () => { user = await signIn(settings); say(''); await refresh(); });
$('file').onchange = guard(async () => {
  file = null; parts = []; done = 0; show();
  const f = $<HTMLInputElement>('file').files?.[0];
  if (!f) return;
  const raw = await f.arrayBuffer(), h = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  // Some browsers unpack .gz downloads by themselves.
  const text = h[0] === 0x1f && h[1] === 0x8b ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(raw);
  let j: CopyFile;
  try { j = JSON.parse(text); } catch { throw new Error('This file cannot be read'); }
  parts = plan(j); file = j;
  hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  await refresh();
  say(done === parts.length ? 'This file has already been uploaded.' : done ? 'Part of this file has already been uploaded. It will continue from there.' : '');
});

class Paused extends Error {}
$('go').onclick = guard(async () => {
  if (stop) { stop(); say('Pausing after the current part…'); return; }
  if (file!.clear && !clear) { await check(); return; }
  // One tab at a time, or the same part could be sent twice.
  await navigator.locks.request('sandbox-copy', { ifAvailable: true }, async lock => {
    if (!lock) throw new Error('The upload is already running in another tab');
    let stopped = false, wake = () => {};
    stop = () => { stopped = true; wake(); };
    let screen: WakeLockSentinel | undefined;
    const awake = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then(l => { screen = l; }, () => {}); };
    awake(); document.addEventListener('visibilitychange', awake);
    const leave = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', leave);
    const signed = signedFetch(settings);
    try {
      say('Uploading…'); show();
      await run(parts, {
        comment: `Copy of ${file!.title} for testing`, store: await store(), now: Date.now,
        async send(path, method, body) {
          const r = await signed(API + path, { method, body });
          return { status: r.status, text: await r.text() };
        },
        async wait(ms, why) {
          if (stopped) throw new Paused();
          if (ms) {
            const till = new Date(Date.now() + ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            say(why === 'limit' ? `The practice server's hourly limit is reached. Trying again at ${till}. Leave this tab open.` : `The practice server did not answer. Trying again at ${till}.`);
            await new Promise<void>(yes => { const t = setTimeout(yes, ms); wake = () => { clearTimeout(t); yes(); }; });
            if (stopped) throw new Paused();
          }
          say('Uploading…');
        },
        progress(n) { done = n; show(); },
      });
      say('Everything is uploaded.');
    } catch (e) {
      if (!(e instanceof Paused)) throw e;
      say('Paused. Press Continue to go on, now or later, in this browser.');
    } finally {
      stop = null; removeEventListener('beforeunload', leave); document.removeEventListener('visibilitychange', awake); screen?.release().catch(() => {});
      show();
    }
  });
});

show();
guard(async () => { user = await whoAmI(settings); await refresh(); })();
