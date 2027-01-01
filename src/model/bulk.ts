import type { Tags } from '../osm/types';
export type TagOp =
  | { kind: 'set'; key: string; value: string; onlyMissing: boolean }
  | { kind: 'remove'; key: string }
  | { kind: 'rename'; key: string; to: string }
  | { kind: 'name'; onlyMissing: boolean }
  | { kind: 'replace'; key: string; find: string; value: string; regex: boolean };

/** Returns new tags, or null when the operation changes nothing for this route. Throws on a bad pattern. */
export function applyTagOp(t: Tags, op: Exclude<TagOp, { kind: 'name' }>): Tags | null {
  const out = { ...t },
    key = op.key.trim();
  if (!key) return null;
  if (op.kind === 'set') {
    if (!op.value.trim() || (op.onlyMissing && key in t) || t[key] === op.value.trim()) return null;
    out[key] = op.value.trim();
  } else if (op.kind === 'remove') {
    if (!(key in t)) return null;
    delete out[key];
  } else if (op.kind === 'rename') {
    const to = op.to.trim();
    if (!(key in t) || !to || to === key || to in t) return null; // never overwrite an existing value
    out[to] = out[key];
    delete out[key];
  } else {
    if (!(key in t) || !op.find) return null;
    const v = op.regex ? t[key].replace(new RegExp(op.find, 'gu'), op.value) : t[key].split(op.find).join(op.value);
    if (v === t[key] || !v.trim()) return null;
    out[key] = v;
  }
  return out;
}
