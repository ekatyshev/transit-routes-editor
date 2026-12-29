import { osmAuth, type OSMAuthError } from 'osm-auth';
import { SERVERS, type Settings, type SignedFetch } from './backend';

const cache = new Map<string, osmAuth>();
export const redirectUri = () => new URL('land.html', location.href.split(/[?#]/)[0]).href;
function auth(s: Settings): osmAuth {
  const id = s.clientId[s.server], k = s.server + id;
  let a = cache.get(k);
  if (!a) cache.set(k, (a = new osmAuth({ url: SERVERS[s.server].web, apiUrl: SERVERS[s.server].api, client_id: id, redirect_uri: redirectUri(), scope: 'read_prefs write_api' })));
  return a;
}
export async function whoAmI(s: Settings): Promise<string | null> {
  if (!s.clientId[s.server] || !auth(s).authenticated()) return null;
  const r = await auth(s).fetch(SERVERS[s.server].api + '/api/0.6/user/details.json', {});
  return r.ok ? (await r.json()).user.display_name : null;
}
export async function signIn(s: Settings): Promise<string | null> {
  try { await auth(s).authenticateAsync(); }
  catch (e) {
    const { code, status } = e as OSMAuthError;
    if (code === 'http-error' && status === 401) throw new Error('OSM does not accept this client ID. In the OAuth application, “Confidential application” must be unticked, and the ID must belong to the chosen server');
    if (code === 'popup-blocked') throw new Error('The browser blocked the sign-in window. Allow pop-ups for this site and try again');
    if (code === 'access_denied') throw new Error('Sign-in was cancelled');
    throw e;
  }
  return whoAmI(s);
}
export const signOut = (s: Settings) => { if (s.clientId[s.server]) auth(s).logout(); };
export const signedFetch = (s: Settings): SignedFetch => (path, init) =>
  auth(s).fetch(path, { ...init, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
