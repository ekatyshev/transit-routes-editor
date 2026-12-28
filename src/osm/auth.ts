import { osmAuth } from 'osm-auth';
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
  await auth(s).authenticateAsync();
  return whoAmI(s);
}
export const signOut = (s: Settings) => { if (s.clientId[s.server]) auth(s).logout(); };
export const signedFetch = (s: Settings): SignedFetch => (path, init) =>
  auth(s).fetch(path, { ...init, headers: { 'Content-Type': 'text/xml; charset=utf-8' } });
