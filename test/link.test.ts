import { expect, it } from 'vitest';
import { linkTo, readLink, withoutLink } from '../src/osm/link';

it('reads back the links it makes', () => {
  const read = (on: 'live' | 'sandbox') => readLink(new URL(linkTo('https://x.org/tredi/', 42, on)).search);
  expect(read('live')).toEqual({ relation: 42, server: 'live' }); expect(read('sandbox')).toEqual({ relation: 42, server: 'sandbox' });
});
it('takes only whole numbers, and a server alone', () => {
  for (const q of ['', '?relation=', '?relation=-5', '?relation=1.5', '?relation=abc', '?server=other']) expect(readLink(q)).toEqual({ relation: undefined, server: undefined });
  expect(readLink('?server=practice')).toEqual({ relation: undefined, server: 'sandbox' });
});
it('keeps the rest of the address', () => { expect(withoutLink('?demo&relation=5')).toBe('?demo'); expect(withoutLink('?server=practice&relation=5')).toBe(''); expect(withoutLink('?demo')).toBe('?demo'); });
