import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOTKEYS } from '../src/ui/keys';
import { ACTIONS, NOT_LISTED } from './actions';
import { controls } from './controls';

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

describe('the list of actions', () => {
  const rows = text('actions.md')
    .split('\n')
    .filter(l => /^\| (?!Action |---)/.test(l))
    .map(l =>
      l
        .slice(1, -1)
        .split('|')
        .map(c => c.trim()),
    );
  const name = (r: string[]) => r[0].replaceAll('**', ''),
    found = controls();

  it('has every action of the editor, and none that is gone', () => {
    // Something new to press gets a row in actions.md, and its name here goes to that row in test/actions.ts.
    const known = [...Object.values(ACTIONS).flat(), ...NOT_LISTED],
      there = found.map(c => c.at);
    expect(there.length).toBeGreaterThan(200);
    expect({
      'new in the editor': there.filter(c => !known.includes(c)),
      'gone from the editor': known.filter(c => !there.includes(c)),
      'in two rows': known.filter((c, i) => known.indexOf(c) !== i),
    }).toEqual({ 'new in the editor': [], 'gone from the editor': [], 'in two rows': [] });
    expect(rows.map(name)).toEqual(Object.keys(ACTIONS));
  });

  it('says for each action what it does, where it is and when', () => {
    expect(rows.filter(r => r.length !== 5 || r.slice(0, 4).some(c => !c)).map(name)).toEqual([]);
  });

  it('has the hotkey of each action', () => {
    const keys = HOTKEYS.flatMap(g => g[1].map(k => k[0])),
      shown = (r: string[]) => [...r[4].matchAll(/`([^`]+)`/g)].map(m => m[1]);
    expect(keys.filter(k => !rows.some(r => shown(r).includes(k)))).toEqual([]);
    expect(rows.flatMap(r => shown(r).filter(k => !keys.includes(k)))).toEqual([]);
    const wrong = found.filter(c => {
      const r = rows.find(r => ACTIONS[name(r)]?.includes(c.at));
      return r && c.key && keys.includes(c.key) && !shown(r).includes(c.key);
    });
    expect(wrong).toEqual([]);
  });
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
