import type { Dataset } from '../osm/dataset';
import { keyOf, type LonLat, type Member, type OsmRelation, type Tags } from '../osm/types';
import { centroid } from './geo';

export type MemberClass = 'stop' | 'platform' | 'path' | 'other';

export const isPlatformTags = (t: Tags = {}) =>
  t.public_transport === 'platform' || t.highway === 'platform' || t.railway === 'platform' || t.highway === 'bus_stop';
export const isStopTags = (t: Tags = {}) =>
  t.public_transport === 'stop_position' ||
  ['tram_stop', 'halt', 'station', 'stop'].includes(t.railway ?? '') ||
  t.amenity === 'ferry_terminal';

/**
 * What a member is for, judged by role first and tags second.
 * Accepts the roles found in the wild: stop:3, forward_stop, backward:stop, platform_1, or none at all.
 */
export function classify(ds: Dataset, m: Member): MemberClass {
  const role = m.role.trim().toLowerCase(),
    tags = ds.get(keyOf(m.type, m.ref))?.tags;
  if (m.type === 'way') {
    if (isPlatformTags(tags)) return 'platform';
    if (/platform/.test(role) && !tags?.highway && !tags?.railway) return 'platform';
    return 'path';
  }
  if (m.type === 'relation') return /platform|stop/.test(role) || isPlatformTags(tags) ? 'platform' : 'other';
  if (/platform/.test(role)) return 'platform';
  if (/stop/.test(role)) return 'stop';
  if (isPlatformTags(tags)) return 'platform';
  if (isStopTags(tags)) return 'stop';
  return role ? 'other' : 'stop';
}

const SUFFIX = /_(entry|exit)_only$/;
/** The PTv2 role the member should have. Keeps *_entry_only and *_exit_only. */
export function canonicalRole(ds: Dataset, m: Member): string {
  const c = classify(ds, m),
    suffix = m.role.match(SUFFIX)?.[0] ?? '';
  if (c === 'path') return m.role === 'hail_and_ride' ? m.role : '';
  if (c === 'other') return m.role;
  // Tags win over a role that contradicts them.
  const t = ds.get(keyOf(m.type, m.ref))?.tags;
  const real = isPlatformTags(t) && !isStopTags(t) ? 'platform' : isStopTags(t) && !isPlatformTags(t) ? 'stop' : c;
  return real + suffix;
}

export type Schema = 'v2' | 'v1' | 'mixed';
export function guessSchema(ds: Dataset, r: OsmRelation): Schema {
  const v = r.tags?.['public_transport:version'];
  const directional = r.members.some(m => /^(forward|backward)/.test(m.role));
  if (directional) return v === '2' ? 'mixed' : 'v1';
  if (v === '1') return 'v1';
  if (v === '2') return 'v2';
  const cls = r.members.map(m => classify(ds, m));
  const lastStop = cls.reduce((a, c, i) => (c === 'stop' || c === 'platform' ? i : a), -1),
    firstPath = cls.indexOf('path');
  return cls.includes('platform') && (firstPath < 0 || lastStop < firstPath) ? 'v2' : 'mixed';
}

export function memberPoint(ds: Dataset, m: Member): LonLat | undefined {
  if (m.type === 'node') return ds.coord(m.ref);
  if (m.type === 'way') {
    const c = (ds.way(m.ref)?.nodes ?? []).map(n => ds.coord(n)).filter(Boolean) as LonLat[];
    return c.length ? centroid(c) : undefined;
  }
  const r = ds.relation(m.ref);
  return r?.center && [r.center.lon, r.center.lat];
}
export const wayCoords = (ds: Dataset, id: number): LonLat[] =>
  (ds.way(id)?.nodes ?? []).map(n => ds.coord(n)).filter(Boolean) as LonLat[];
export function memberName(ds: Dataset, m: Member): string {
  const t = ds.get(keyOf(m.type, m.ref))?.tags ?? {};
  return t.name ?? t['name:en'] ?? t.ref ?? t.local_ref ?? '';
}

export interface StopEntry {
  index: number;
  member: Member;
  cls: 'stop' | 'platform';
  name: string;
  at?: LonLat;
}
export const stopEntries = (ds: Dataset, r: OsmRelation): StopEntry[] =>
  r.members.flatMap((member, index) => {
    const cls = classify(ds, member);
    return cls === 'stop' || cls === 'platform'
      ? [{ index, member, cls, name: memberName(ds, member), at: memberPoint(ds, member) }]
      : [];
  });

/** A stop_position and its platform count as one served stop: they sit next to each other in the list. */
export interface ServedStop {
  name: string;
  at?: LonLat;
  entries: StopEntry[];
}
export function servedStops(ds: Dataset, r: OsmRelation): ServedStop[] {
  const out: ServedStop[] = [];
  for (const e of stopEntries(ds, r)) {
    const last = out[out.length - 1];
    const pair =
      last &&
      last.entries.length === 1 &&
      last.entries[0].cls !== e.cls &&
      near(last.at, e.at) &&
      (!last.name || !e.name || last.name === e.name);
    if (pair) {
      last.entries.push(e);
      last.name ||= e.name;
      if (e.cls === 'platform') last.at = e.at ?? last.at;
    } else out.push({ name: e.name, at: e.at, entries: [e] });
  }
  return out;
}
/** The route ends at the stop it starts from: the same object, or one of the same name close by, such as the platform across the street. */
export function isCircular(ds: Dataset, r: OsmRelation): boolean {
  const s = servedStops(ds, r),
    a = s[0],
    b = s[s.length - 1];
  if (s.length < 3) return false;
  return (
    a.entries.some(x => b.entries.some(y => x.member.type === y.member.type && x.member.ref === y.member.ref)) ||
    (!!a.name && a.name === b.name && near(a.at, b.at))
  );
}
const near = (a?: LonLat, b?: LonLat) =>
  !!a && !!b && Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111320 < 120;
export const pathIndexes = (ds: Dataset, r: OsmRelation) =>
  r.members.flatMap((m, i) => (classify(ds, m) === 'path' ? [i] : []));
