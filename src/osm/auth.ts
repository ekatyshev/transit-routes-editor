import { type OSMAuthError, osmAuth } from 'osm-auth';
import { SERVERS, type Settings, type SignedFetch } from './backend';

const cache = new Map<string, osmAuth>();
export const redirectUri = () => new URL('land.html', location.href.split(/[?#]/)[0]).href;
function auth(s: Settings, singlepage = false): osmAuth {
  const id = s.clientId[s.server],
    k = s.server + id + singlepage;
  let a = cache.get(k);
  if (!a)
    cache.set(
      k,
      (a = new osmAuth({
        url: SERVERS[s.server].web,
        apiUrl: SERVERS[s.server].api,
        client_id: id,
        redirect_uri: redirectUri(),
        scope: 'read_prefs write_api',
        singlepage,
      })),
    );
  return a;
}
export interface User {
  name: string;
  picture?: string;
}
export async function whoAmI(s: Settings): Promise<User | null> {
  if (!s.clientId[s.server] || !auth(s).authenticated()) return null;
  const r = await auth(s).fetch(SERVERS[s.server].api + '/api/0.6/user/details.json', {});
  if (!r.ok) return null;
  const { user } = await r.json();
  return { name: user.display_name, picture: user.img?.href };
}
/** Turns what went wrong into words for the person. */
function explain(e: unknown): Error {
  const { code, status } = e as OSMAuthError;
  if (code === 'http-error' && status === 401)
    return new Error(
      'OSM does not accept this client ID. In the OAuth application, “Confidential application” must be unticked, and the ID must belong to the chosen server',
    );
  if (code === 'popup-blocked')
    return new Error('The browser blocked the sign-in window. Allow pop-ups for this site and try again');
  if (code === 'access_denied') return new Error('Sign-in was cancelled');
  if (code === 'invalid-state') return new Error('The sign-in was started again meanwhile. Sign in once more');
  return e as Error;
}
export async function signIn(s: Settings): Promise<User | null> {
  try {
    await auth(s).authenticateAsync();
  } catch (e) {
    throw explain(e);
  }
  return whoAmI(s);
}
/**
 * Phones open the sign-in window as another tab. The tab of the editor may be stopped behind it, and then nobody receives
 * the result. So there the sign-in takes place in the editor's own tab. The page is left, and `finishSignIn` goes on after the return.
 */
export const inOwnTab = () => matchMedia('(hover: none), (pointer: coarse)').matches;
export async function leaveToSignIn(s: Settings): Promise<void> {
  try {
    await auth(s, true).authenticateAsync();
  } catch (e) {
    throw explain(e);
  }
}
/** After the return from OSM. Null when the page was opened in the usual way. */
export function finishSignIn(s: Settings): Promise<User | null> | null {
  const q = new URLSearchParams(location.search),
    code = q.get('code'),
    error = q.get('error');
  if (!code && !error) return null;
  // The code works once, so it must not stay in the address for a reload.
  history.replaceState(null, '', location.pathname + location.hash);
  if (error)
    return Promise.reject(explain(Object.assign(new Error(q.get('error_description') ?? error), { code: error })));
  return new Promise<void>((yes, no) =>
    auth(s, true).bootstrapToken(code!, e => (e ? no(explain(e)) : yes()), q.get('state') ?? ''),
  ).then(() => whoAmI(s));
}
export const signOut = (s: Settings) => {
  if (s.clientId[s.server]) auth(s).logout();
};
export const signedFetch =
  (s: Settings): SignedFetch =>
  (path, init) =>
    auth(s).fetch(path, { ...init, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
