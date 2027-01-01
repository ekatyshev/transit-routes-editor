/** The part of Markdown that the user manual uses. Nothing else is understood, and nothing is taken as HTML. */
export type Inline = string | { code: string } | { bold: Inline[] } | { link: string; text: Inline[] };
export type Block =
  | { kind: 'heading'; level: number; id: string; text: Inline[] }
  | { kind: 'text'; text: Inline[] }
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'list'; ordered: boolean; items: { text: Inline[]; more: Block[] }[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] };

/** The name by which a heading can be linked to, made as GitHub does. */
export const anchor = (h: string) =>
  h
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

export function inline(s: string): Inline[] {
  const out: Inline[] = [],
    re = /`([^`]+)`|\*\*(.+?)\*\*|\[((?:[^\]`]|`[^`]*`)+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > at) out.push(s.slice(at, m.index));
    out.push(
      m[1] !== undefined
        ? { code: m[1] }
        : m[2] !== undefined
          ? { bold: inline(m[2]) }
          : { link: m[4], text: inline(m[3]) },
    );
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
const ITEM = /^(-|\d+\.) +(.*)$/,
  cells = (l: string) =>
    l
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map(c => inline(c.trim()));

export function blocks(md: string): Block[] {
  const lines = md.replace(/<!--[^]*?-->/g, '').split('\n'),
    out: Block[] = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i],
      h = l.match(/^(#+) (.+)$/),
      img = l.match(/^!\[(.*)\]\((.+)\)$/),
      item = l.match(ITEM);
    if (!l.trim()) i++;
    else if (h) {
      out.push({ kind: 'heading', level: h[1].length, id: anchor(h[2]), text: inline(h[2]) });
      i++;
    } else if (img) {
      out.push({ kind: 'image', alt: img[1], src: img[2] });
      i++;
    } else if (l.startsWith('|')) {
      const rows: Inline[][][] = [];
      for (; lines[i]?.startsWith('|'); i++) if (!/^[|\s:-]+$/.test(lines[i])) rows.push(cells(lines[i]));
      out.push({ kind: 'table', head: rows[0], rows: rows.slice(1) });
    } else if (item) {
      const ordered = item[1] !== '-',
        items: { text: Inline[]; more: Block[] }[] = [];
      for (let m: RegExpMatchArray | null | undefined; (m = lines[i]?.match(ITEM)) && (m[1] !== '-') === ordered; ) {
        const inner: string[] = [];
        i++;
        // What is indented belongs to the item, also after an empty line.
        while (
          i < lines.length &&
          (/^ {2,}\S/.test(lines[i]) || (!lines[i].trim() && /^ {2,}\S/.test(lines[i + 1] ?? '')))
        )
          inner.push(lines[i++]);
        const by = Math.min(...inner.filter(x => x.trim()).map(x => x.search(/\S/)));
        items.push({ text: inline(m[2]), more: inner.length ? blocks(inner.map(x => x.slice(by)).join('\n')) : [] });
      }
      out.push({ kind: 'list', ordered, items });
    } else {
      const text: string[] = [];
      for (; lines[i]?.trim() && !/^(#+ |!\[|\||- |\d+\. )/.test(lines[i]); i++) text.push(lines[i]);
      if (!text.length) text.push(lines[i++]);
      out.push({ kind: 'text', text: inline(text.join(' ')) });
    }
  }
  return out;
}
