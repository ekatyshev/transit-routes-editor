import type { Tags } from '../osm/types';
import { hexOf } from './colours';
export interface Mode { id: string; label: string; rail: boolean }
export const MODES: Mode[] = [
  { id: 'bus', label: 'Bus', rail: false },
  { id: 'trolleybus', label: 'Trolleybus', rail: false },
  { id: 'share_taxi', label: 'Share taxi', rail: false },
  { id: 'minibus', label: 'Minibus', rail: false },
  { id: 'coach', label: 'Coach', rail: false },
  { id: 'tram', label: 'Tram', rail: true },
  { id: 'light_rail', label: 'Light rail', rail: true },
  { id: 'subway', label: 'Metro', rail: true },
  { id: 'train', label: 'Train', rail: true },
  { id: 'monorail', label: 'Monorail', rail: true },
  { id: 'funicular', label: 'Funicular', rail: true },
  { id: 'aerialway', label: 'Aerial lift', rail: true },
  { id: 'ferry', label: 'Ferry', rail: true },
];
const byId = new Map(MODES.map(m => [m.id, m]));
export const FALLBACK: Mode = { id: 'other', label: 'Other', rail: false };
/** Tolerant: accepts route=bus;trolleybus and masters. */
export function modeOf(tags: Tags = {}): Mode {
  const v = tags.route ?? tags.route_master ?? '';
  for (const p of v.split(';')) { const m = byId.get(p.trim()); if (m) return m; }
  return FALLBACK;
}
/** For a route without a colour of its own. Its type is told by the icon, not by a made-up colour. The same as --route-neutral in tokens.css. */
export const NEUTRAL = '#46546a';
export const colorOf = (t: Tags = {}) => hexOf(t.colour ?? t.color) ?? NEUTRAL;
export const isRoute = (t: Tags = {}) => t.type === 'route' && modeOf(t) !== FALLBACK;
export const isMaster = (t: Tags = {}) => t.type === 'route_master';
