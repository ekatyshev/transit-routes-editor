import { expect, it } from 'vitest';
import { type Link, linkTo, readLink, withoutLink } from '../src/osm/link';

it('reads back the links it makes', () => {
  const back = (l: Link, on: 'live' | 'sandbox') => readLink(new URL(linkTo('https://x.org/tredi/', l, on)).search);
  for (const on of ['live', 'sandbox'] as const)
    for (const l of [
      { relation: 42 },
      { relation: 42, element: { type: 'way', id: 7 } },
      { element: { type: 'node', id: 8 } },
      { relation: 42, element: { type: 'relation', id: 9 } },
    ] as Link[])
      expect(back(l, on)).toEqual({ ...l, server: on });
  expect(linkTo('https://x.org/', { relation: 42, element: { type: 'way', id: 7 } }, 'sandbox')).toBe(
    'https://x.org/?server=practice&relation=42&way=7',
  );
});
it('takes only whole numbers, and a server alone', () => {
  for (const q of [
    '',
    '?relation=',
    '?relation=-5',
    '?relation=1.5',
    '?relation=abc',
    '?server=other',
    '?way=-1',
    '?node=x',
  ])
    expect(readLink(q)).toEqual({});
  expect(readLink('?server=practice')).toEqual({ server: 'sandbox' });
});
it('keeps the rest of the address', () => {
  expect(withoutLink('?demo&relation=5&way=3')).toBe('?demo');
  expect(withoutLink('?server=practice&relation=5&node=1')).toBe('');
  expect(withoutLink('?demo')).toBe('?demo');
});
