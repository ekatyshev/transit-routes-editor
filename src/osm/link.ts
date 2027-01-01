/** What a link to the editor asks for: a route or line to open, and the server it is on. */
export interface Link { relation?: number; server?: 'live' | 'sandbox' }

export function readLink(search: string): Link {
  const q = new URLSearchParams(search), id = Number(q.get('relation')), server = q.get('server');
  const relation = Number.isSafeInteger(id) && id > 0 ? id : undefined;
  // The same number is another route on the practice server, so without a word about the server the main one is meant.
  return { relation, server: server === 'practice' ? 'sandbox' : server === 'live' || relation ? 'live' : undefined };
}
/** `page` is the address of the editor. */
export const linkTo = (page: string, relation: number, on: 'live' | 'sandbox' | 'demo') =>
  `${page}?${on === 'demo' ? 'demo&' : on === 'sandbox' ? 'server=practice&' : ''}relation=${relation}`;
/** The rest of the address once the link was followed. */
export function withoutLink(search: string): string {
  const rest = search.replace(/^\?/, '').split('&').filter(p => p && !/^(relation|server)(=|$)/.test(p));
  return rest.length ? '?' + rest.join('&') : '';
}
