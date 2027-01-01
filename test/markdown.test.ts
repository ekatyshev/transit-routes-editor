import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { anchor, type Block, blocks, type Inline, inline } from '../src/model/markdown';

const pages = readdirSync('docs/manual').filter(f => f.endsWith('.md'));
const words = (l: Inline[]): string =>
  l.map(x => (typeof x === 'string' ? x : 'code' in x ? '' : words('bold' in x ? x.bold : x.text))).join('');
const text = (b: Block): string =>
  b.kind === 'image'
    ? ''
    : b.kind === 'list'
      ? b.items.map(i => [words(i.text), ...i.more.map(text)].join(' ')).join(' ')
      : b.kind === 'table'
        ? [b.head, ...b.rows].flat().map(words).join(' ')
        : words(b.text);

it('reads what the manual uses', () => {
  expect(inline('Press [**Edit**](a.md#b) or `*`.')).toEqual([
    'Press ',
    { link: 'a.md#b', text: [{ bold: ['Edit'] }] },
    ' or ',
    { code: '*' },
    '.',
  ]);
  expect(blocks('# A b\n\n- one:\n  - two\n- three\n\n1. x\n\n| a | b |\n| --- | --- |\n| `c` | d |')).toEqual([
    { kind: 'heading', level: 1, id: 'a-b', text: ['A b'] },
    {
      kind: 'list',
      ordered: false,
      items: [
        { text: ['one:'], more: [{ kind: 'list', ordered: false, items: [{ text: ['two'], more: [] }] }] },
        { text: ['three'], more: [] },
      ],
    },
    { kind: 'list', ordered: true, items: [{ text: ['x'], more: [] }] },
    { kind: 'table', head: [['a'], ['b']], rows: [[[{ code: 'c' }], ['d']]] },
  ]);
  expect(anchor('Choose where, now')).toBe('choose-where-now');
});
it('leaves no marks of Markdown in the pages of the manual', () => {
  for (const f of pages)
    for (const b of blocks(readFileSync(`docs/manual/${f}`, 'utf8')))
      expect(text(b), f).not.toMatch(/\*\*|\]\(|^#|`|^\||<!--/);
});
