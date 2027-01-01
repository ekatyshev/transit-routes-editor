import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { MODES, NEUTRAL, NEUTRAL_LINE } from '../src/model/modes';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const names = new Map(
  [
    ...read('src/ui/tokens.css')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .matchAll(/(--[a-z0-9-]+):([^;}]*)/g),
  ].map(m => [m[1], m[2]]),
);
const value = (k: string): string => names.get(k)!.replace(/var\((--[a-z0-9-]+)\)/g, (_, n) => value(n));
const files = readdirSync(new URL('../src/ui', import.meta.url))
  .filter(f => !f.startsWith('tokens'))
  .map(f => [f, read('src/ui/' + f)] as const);

it('the look uses colours by name only', () => {
  // Pictures in url() cannot use names, #0000 is no colour, and #888888 is what the colour field shows before one is chosen.
  for (const [f, text] of files)
    expect(
      text
        .replace(/url\("[^"]*"\)/g, '')
        .match(/#(?!0000\b|888888\b)[0-9a-f]{3,8}\b(?=[^\w-])/gi)
        ?.filter(c => /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)) ?? [],
      f,
    ).toEqual([]);
});
it('every name that is used exists', () => {
  for (const [f, text] of files)
    for (const [, n] of text.matchAll(/['(](--(?:uui|app|route|map)-[a-z0-9-]*[a-z0-9])['")]/g))
      expect(names.has(n), `${f}: ${n}`).toBe(true);
  for (const m of MODES) expect(names.has('--route-' + m.id.replace('_', '-')), m.id).toBe(true);
  expect(value('--route-neutral')).toBe(NEUTRAL);
  expect(value('--map-route-neutral')).toBe(NEUTRAL_LINE);
});
it('the list in the documentation is complete and right', () => {
  const doc = new Map(
    [...read('docs/colours.md').matchAll(/^\| `(--[a-z0-9-]+)` \| `([^`]+)`/gm)].map(m => [m[1], m[2]]),
  );
  expect(Object.fromEntries(doc)).toEqual(
    Object.fromEntries([...names.keys()].filter(k => !k.includes('shadow')).map(k => [k, value(k)])),
  );
});
