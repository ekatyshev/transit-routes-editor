import type { Tags } from '../osm/types';
import { hexOf } from './colours';
export interface Mode {
  id: string;
  label: string;
  rail: boolean;
}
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
  for (const p of v.split(';')) {
    const m = byId.get(p.trim());
    if (m) return m;
  }
  return FALLBACK;
}
/** For a route without a colour of its own. Its type is told by the icon, not by a made-up colour. Light on badges, so that they don't draw attention, and darker on the map, where it has to stand out from other routes. The same as --route-neutral and --map-route-neutral in tokens.css. */
export const NEUTRAL = '#cbd5e3',
  NEUTRAL_LINE = '#7b8ca6';
export const colorOf = (t: Tags = {}) => hexOf(t.colour ?? t.color) ?? NEUTRAL;
export const lineColorOf = (t: Tags = {}) => hexOf(t.colour ?? t.color) ?? NEUTRAL_LINE;
/** The type whose roads a route can use. One of an unknown type is taken for a bus. */
export const roadMode = (t?: Tags) => {
  const { id } = modeOf(t);
  return id === FALLBACK.id ? 'bus' : id;
};
export const isRoute = (t: Tags = {}) => t.type === 'route' && modeOf(t) !== FALLBACK;
export const isMaster = (t: Tags = {}) => t.type === 'route_master';
