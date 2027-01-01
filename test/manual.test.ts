import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { HOTKEYS } from '../src/ui/keys';

// Keeps docs/manual in step with the editor. When one of these fails, correct the page; for the hotkeys run `npm run manual:hotkeys`.
const DIR = 'docs/manual',
  pages = readdirSync(DIR).filter(f => f.endsWith('.md')),
  text = (f: string) => readFileSync(join(DIR, f), 'utf8');
const files = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : [],
  );
const source = files('src')
  .map(f =>
    readFileSync(f, 'utf8')
      .replace(/\/\*[^]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, ''),
  )
  .join('\n');
const anchor = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

it('lists the hotkeys of the editor', async () => {
  const table = HOTKEYS.map(
    ([group, keys]) =>
      `## ${group}\n\n| Key | What it does |\n| --- | --- |\n${keys.map(([k, name]) => `| \`${k}\` | ${name} |`).join('\n')}\n`,
  ).join('\n');
  await expect(
    `# Hotkeys\n\n<!-- Made from src/ui/keys.ts by \`npm run manual:hotkeys\`. Do not edit by hand. -->\n\n\`?\` shows this list in the editor. Letters go by their place on the keyboard, so they work with any layout. On a Mac, use \`⌘\` for \`Ctrl\` and \`⌥\` for \`Alt\`.\n\nDeleting a route, discarding all changes and converting to PTv2 have no hotkeys on purpose.\n\n${table}`,
  ).toMatchFileSnapshot(`../${DIR}/hotkeys.md`);
});

it('names only what the editor has', () => {
  // Bold is kept for the words on buttons, tabs and fields, so each of them has to be somewhere in the code.
  const gone = pages.flatMap(f =>
    [...text(f).matchAll(/\*\*(.+?)\*\*/g)]
      .map(m => m[1].replace(/[.:]$/, ''))
      .filter(l => !new RegExp(`(?<!\\p{L})${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u').test(source))
      .map(l => `${f}: ${l}`),
  );
  expect(gone).toEqual([]);
});

it('describes every fix the checks offer', () => {
  const code = readFileSync('src/model/validate.ts', 'utf8') + readFileSync('src/model/paths.ts', 'utf8'),
    labels = [...code.matchAll(/label: '([^']+)'/g)].map(m => m[1]),
    page = text('problems.md');
  expect(labels.length).toBeGreaterThan(8);
  expect(labels.filter(l => !page.includes(`**${l}**`))).toEqual([]);
});

it('has working links and pictures, and every page in the contents', () => {
  const bad = pages.flatMap(f =>
    [...text(f).matchAll(/\]\(([^)]+)\)/g)]
      .map(m => m[1])
      .filter(l => !/^https:/.test(l))
      .filter(l => {
        const [path, at] = l.split('#'),
          to = path || f;
        return (
          !existsSync(join(DIR, to)) ||
          (at !== undefined && ![...text(to).matchAll(/^#+ (.+)$/gm)].some(h => anchor(h[1]) === at))
        );
      })
      .map(l => `${f}: ${l}`),
  );
  expect(bad).toEqual([]);
  expect(pages.filter(f => f !== 'README.md' && !text('README.md').includes(`](${f})`))).toEqual([]);
  const used = pages.map(text).join('\n');
  expect(readdirSync(join(DIR, 'images')).filter(i => !used.includes(`images/${i}`))).toEqual([]);
});
