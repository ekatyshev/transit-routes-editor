import '@fontsource-variable/overpass';
import '../ui/tokens.css';
import '../ui/style.css';
import '../ui/copy.css';
import { signedFetch, signIn, whoAmI } from '../osm/auth';
import { SERVERS, type Settings } from '../osm/backend';
import { type CopyFile, type Part, plan, run } from './copy';
import { openStore } from './store';

// This page only ever talks to the practice server.
const settings: Settings = {
  server: 'sandbox',
  overpass: [],
  clientId: { live: '', sandbox: import.meta.env.VITE_OSM_SANDBOX_CLIENT_ID ?? '' },
};
const API = SERVERS.sandbox.api + '/api/0.6';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (t: string, bad = false) => {
  $('status').textContent = t;
  $('status').className = bad ? 'bad' : '';
};
const num = (n: number) => n.toLocaleString('en');

let user: string | null = null,
  file: CopyFile | null = null,
  hash = '',
  parts: Part[] = [],
  done = 0,
  stop: (() => void) | null = null;

function show() {
  $('who').textContent = user ? `Signed in as ${user}` : 'Not signed in';
  $('signin').hidden = !!user;
  $<HTMLButtonElement>('go').disabled = !user || !file || (parts.length > 0 && done === parts.length);
  $('go').textContent = stop ? 'Pause' : done ? 'Continue' : 'Start upload';
  $<HTMLInputElement>('file').disabled = !!stop;
  $('stages').replaceChildren(
    ...(file?.stages ?? []).map((s, i) => {
      const mine = parts.filter(p => p.stage === i),
        all = mine.reduce((a, p) => a + p.items.length, 0);
      const got = parts
        .slice(0, done)
        .filter(p => p.stage === i)
        .reduce((a, p) => a + p.items.length, 0);
      const li = document.createElement('li'),
        bar = document.createElement('progress'),
        much = document.createElement('small');
      bar.max = all;
      bar.value = got;
      bar.setAttribute('aria-label', s.name);
      much.textContent = `${num(got)} of ${num(all)} objects`;
      li.append(s.name, much, bar);
      return li;
    }),
  );
}
const store = () => openStore(`${hash}:${user}`);
async function refresh() {
  done = user && file ? (await (await store()).done()).length : 0;
  show();
}
const guard = (f: () => Promise<void>) => () => {
  f().catch(e => {
    say((e as Error).message, true);
    show();
  });
};

$('signin').onclick = guard(async () => {
  user = (await signIn(settings))?.name ?? null;
  say('');
  await refresh();
});
$('file').onchange = guard(async () => {
  file = null;
  parts = [];
  done = 0;
  show();
  const f = $<HTMLInputElement>('file').files?.[0];
  if (f) $('picked').textContent = f.name;
  if (!f) return;
  const raw = await f.arrayBuffer(),
    h = new Uint8Array(raw, 0, Math.min(2, raw.byteLength));
  // Some browsers unpack .gz downloads by themselves.
  const text =
    h[0] === 0x1f && h[1] === 0x8b
      ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
      : new TextDecoder().decode(raw);
  let j: CopyFile;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('This file cannot be read');
  }
  parts = plan(j);
  file = j;
  hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .slice(0, 12)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  await refresh();
  say(
    done === parts.length
      ? 'This file has already been uploaded.'
      : done
        ? 'Part of this file has already been uploaded. It will continue from there.'
        : '',
  );
});

for (const n of ['dragenter', 'dragover', 'dragleave', 'drop'])
  $('drop').addEventListener(n, () => $('drop').classList.toggle('over', n === 'dragenter' || n === 'dragover'));

class Paused extends Error {}
$('go').onclick = guard(async () => {
  if (stop) {
    stop();
    say('Pausing after the current part…');
    return;
  }
  // One tab at a time, or the same part could be sent twice.
  await navigator.locks.request('sandbox-copy', { ifAvailable: true }, async lock => {
    if (!lock) throw new Error('The upload is already running in another tab');
    let stopped = false,
      wake = () => {};
    stop = () => {
      stopped = true;
      wake();
    };
    let screen: WakeLockSentinel | undefined;
    const awake = () => {
      if (document.visibilityState === 'visible')
        navigator.wakeLock?.request('screen').then(
          l => {
            screen = l;
          },
          () => {},
        );
    };
    awake();
    document.addEventListener('visibilitychange', awake);
    const leave = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', leave);
    const signed = signedFetch(settings);
    try {
      say('Uploading…');
      show();
      await run(parts, {
        comment: `Copy of ${file!.title} for testing`,
        store: await store(),
        now: Date.now,
        async send(path, method, body) {
          const r = await signed(API + path, { method, body });
          return { status: r.status, text: await r.text() };
        },
        async wait(ms, why) {
          if (stopped) throw new Paused();
          if (ms) {
            const till = new Date(Date.now() + ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            say(
              why === 'limit'
                ? `The practice server's hourly limit is reached. Trying again at ${till}. Leave this tab open.`
                : `The practice server did not answer. Trying again at ${till}.`,
            );
            await new Promise<void>(yes => {
              const t = setTimeout(yes, ms);
              wake = () => {
                clearTimeout(t);
                yes();
              };
            });
            if (stopped) throw new Paused();
          }
          say('Uploading…');
        },
        progress(n) {
          done = n;
          show();
        },
      });
      say('Everything is uploaded.');
    } catch (e) {
      if (!(e instanceof Paused)) throw e;
      say('Paused. Press Continue to go on, now or later, in this browser.');
    } finally {
      stop = null;
      removeEventListener('beforeunload', leave);
      document.removeEventListener('visibilitychange', awake);
      screen?.release().catch(() => {});
      show();
    }
  });
});

show();
guard(async () => {
  user = (await whoAmI(settings))?.name ?? null;
  await refresh();
})();
