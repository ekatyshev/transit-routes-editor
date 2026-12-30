import type { Tags } from '../osm/types';
import { hexOf } from './colours';
export interface Mode { id: string; label: string; color: string; rail: boolean }
export const MODES: Mode[] = [
  { id: 'bus', label: 'Bus', color: '#0b63ce', rail: false },
  { id: 'trolleybus', label: 'Trolleybus', color: '#00857a', rail: false },
  { id: 'share_taxi', label: 'Share taxi', color: '#b25e00', rail: false },
  { id: 'minibus', label: 'Minibus', color: '#8a6d00', rail: false },
  { id: 'coach', label: 'Coach', color: '#4b5b8c', rail: false },
  { id: 'tram', label: 'Tram', color: '#c8102e', rail: true },
  { id: 'light_rail', label: 'Light rail', color: '#a3195b', rail: true },
  { id: 'subway', label: 'Metro', color: '#7a2a90', rail: true },
  { id: 'train', label: 'Train', color: '#3c4650', rail: true },
  { id: 'monorail', label: 'Monorail', color: '#5c4bb3', rail: true },
  { id: 'funicular', label: 'Funicular', color: '#6b4a2f', rail: true },
  { id: 'aerialway', label: 'Aerial lift', color: '#56707e', rail: true },
  { id: 'ferry', label: 'Ferry', color: '#00789c', rail: true },
];
const byId = new Map(MODES.map(m => [m.id, m]));
export const FALLBACK: Mode = { id: 'other', label: 'Other', color: '#606870', rail: false };
/** Tolerant: accepts route=bus;trolleybus and masters. */
export function modeOf(tags: Tags = {}): Mode {
  const v = tags.route ?? tags.route_master ?? '';
  for (const p of v.split(';')) { const m = byId.get(p.trim()); if (m) return m; }
  return FALLBACK;
}
/** For a route without a colour of its own. Its type is told by the icon, not by a made-up colour. */
export const NEUTRAL = '#46546a';
export const colorOf = (t: Tags = {}) => hexOf(t.colour ?? t.color) ?? NEUTRAL;
export const isRoute = (t: Tags = {}) => t.type === 'route' && modeOf(t) !== FALLBACK;
export const isMaster = (t: Tags = {}) => t.type === 'route_master';
