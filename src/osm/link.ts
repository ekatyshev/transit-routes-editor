import type { Kind } from './types';

/** What a link to the editor asks for: a route or line to open, a road or stop to show, and the server they are on. */
export interface Link {
  relation?: number;
  element?: { type: Kind; id: number };
  server?: 'live' | 'sandbox';
}

/** A stop can be a relation as well, which needs a name of its own beside the route. */
const NAMES: Record<Kind, string> = { way: 'way', node: 'node', relation: 'platform' };
export function readLink(search: string): Link {
  const q = new URLSearchParams(search),
    server = q.get('server');
  const number = (k: string) => {
    const id = Number(q.get(k));
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
  };
  const relation = number('relation'),
    type = (['way', 'node', 'relation'] as const).find(t => number(NAMES[t]) !== undefined),
    element = type && { type, id: number(NAMES[type])! };
  // The same number is something else on the practice server, so without a word about the server the main one is meant.
  return {
    ...(relation && { relation }),
    ...(element && { element }),
    ...(server === 'practice'
      ? { server: 'sandbox' as const }
      : (server === 'live' || relation || element) && { server: 'live' as const }),
  };
}
/** `page` is the address of the editor. */
export const linkTo = (
  page: string,
  { relation, element }: Pick<Link, 'relation' | 'element'>,
  on: 'live' | 'sandbox' | 'demo',
) =>
  `${page}?${[on === 'demo' ? 'demo' : on === 'sandbox' && 'server=practice', relation && `relation=${relation}`, element && `${NAMES[element.type]}=${element.id}`].filter(Boolean).join('&')}`;
/** The rest of the address once the link was followed. */
export function withoutLink(search: string): string {
  const rest = search
    .replace(/^\?/, '')
    .split('&')
    .filter(p => p && !/^(relation|way|node|platform|server)(=|$)/.test(p));
  return rest.length ? '?' + rest.join('&') : '';
}
