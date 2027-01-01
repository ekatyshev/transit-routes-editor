import { isRest } from '../model/reroute';
import type { Dataset } from './dataset';
import { elKey, type Key, type Kind, keyOf, type OsmElement, parseKey } from './types';

// Control characters are not allowed in XML at all, so they are dropped.
const x = (s: string | number) =>
  String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"'\n\r\t]/g, c => `&#${c.charCodeAt(0)};`);
const attrs = (o: Record<string, string | number | undefined>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${x(v!)}"`)
    .join('');

function xml(e: OsmElement, changeset?: number, bare = false): string {
  const a = attrs({
    id: e.id,
    version: e.version ?? 0,
    changeset,
    ...(e.type === 'node' ? { lat: +e.lat.toFixed(7), lon: +e.lon.toFixed(7) } : {}),
  });
  const body = bare
    ? ''
    : [
        ...(e.type === 'way' ? e.nodes.map(ref => `<nd${attrs({ ref })}/>`) : []),
        ...(e.type === 'relation'
          ? e.members.map(m => `<member${attrs({ type: m.type, ref: m.ref, role: m.role })}/>`)
          : []),
        ...Object.entries(e.tags ?? {}).map(([k, v]) => `<tag${attrs({ k, v })}/>`),
      ].join('');
  return `<${e.type}${a}>${body}</${e.type}>`;
}

export interface ChangeSummary {
  created: OsmElement[];
  modified: OsmElement[];
  deleted: OsmElement[];
}
export function summarise(ds: Dataset): ChangeSummary {
  const out: ChangeSummary = { created: [], modified: [], deleted: [] };
  for (const [k, e] of ds.edits) {
    if (isRest(e)) continue; // only a note of this editor
    if (!e) {
      const b = ds.base.get(k);
      if (b) out.deleted.push(b);
    } else (e.id < 0 ? out.created : out.modified).push(e);
  }
  const order: Record<Kind, number> = { node: 0, way: 1, relation: 2 };
  const newRefs = (e: OsmElement) =>
    e.type === 'relation' ? e.members.filter(m => m.type === 'relation' && m.ref < 0).length : 0;
  // New relations that point at other new relations have to come after them.
  out.created.sort((a, b) => order[a.type] - order[b.type] || newRefs(a) - newRefs(b) || b.id - a.id);
  out.modified.sort((a, b) => order[a.type] - order[b.type]);
  const parentOf = (e: OsmElement) => (e.type === 'relation' && e.members.some(m => m.type === 'relation') ? 0 : 1);
  out.deleted.sort((a, b) => order[b.type] - order[a.type] || parentOf(a) - parentOf(b));
  return out;
}
export function toOsc(ds: Dataset, changeset?: number): string {
  const s = summarise(ds);
  const block = (tag: string, els: OsmElement[], bare = false) =>
    els.length ? `<${tag}>${els.map(e => xml(e, changeset, bare)).join('')}</${tag}>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<osmChange version="0.6" generator="TREdi">${block('create', s.created)}${block('modify', s.modified)}${block('delete', s.deleted, true)}</osmChange>`;
}
export const changesetXml = (tags: Record<string, string>) =>
  `<osm><changeset>${Object.entries(tags)
    .filter(([, v]) => v)
    .map(([k, v]) => `<tag${attrs({ k, v: [...v].slice(0, 255).join('') })}/>`)
    .join('')}</changeset></osm>`;

export interface DiffRow {
  type: Kind;
  old: number;
  id?: number;
  version?: number;
}
export function parseDiff(text: string): DiffRow[] {
  return [...text.matchAll(/<(node|way|relation)\s([^>]*)\/?>/g)].map(m => {
    const n = (k: string) => {
      const v = m[2].match(new RegExp(`(?:^|\\s)${k}="(-?\\d+)"`));
      return v ? Number(v[1]) : undefined;
    };
    return { type: m[1] as Kind, old: n('old_id')!, id: n('new_id'), version: n('new_version') };
  });
}
/** After an upload: the edits become the downloaded state, with the ids and versions OSM assigned. */
export function commitUpload(ds: Dataset, rows: DiffRow[]): Map<Key, number> {
  const ids = new Map<Key, number>();
  for (const r of rows) if (r.id !== undefined && r.id !== r.old) ids.set(keyOf(r.type, r.old), r.id);
  const real = (type: Kind, id: number) => ids.get(keyOf(type, id)) ?? id;
  for (const r of rows) {
    const k = keyOf(r.type, r.old),
      e = ds.edits.get(k);
    if (r.id === undefined || !e) {
      const b = ds.base.get(k);
      if (b) ds.base.set(k, { ...b, visible: false });
      continue;
    }
    const n = { ...e, id: r.id, version: r.version } as OsmElement;
    if (n.type === 'way') n.nodes = n.nodes.map(i => real('node', i));
    if (n.type === 'relation') n.members = n.members.map(m => ({ ...m, ref: real(m.type, m.ref) }));
    ds.base.set(elKey(n), n);
    ds.fresh.add(elKey(n));
  }
  ds.edits = new Map();
  ds.origins.clear();
  ds.splitSeen.clear();
  ds.parentsKnown.clear();
  ds.clearHistory();
  ds.geoRev++;
  ds.touch();
  return ids;
}
export { parseKey };
