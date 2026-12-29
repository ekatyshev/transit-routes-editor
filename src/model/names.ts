import type { Tags } from '../osm/types';
import { modeOf } from './modes';

/** How routes of one type are named. Rules are tried in order and the first that fits is used. */
export interface NameRule {
  /** Route type, or '' for all. */
  route: string;
  /** Only for routes with this tag: "colour=blue", "by_night=only", "ref=N*", or just a key. */
  tag: string;
  /** Text with fields in braces, each the key of a tag; {line} is the name of the route_master. */
  template: string;
}
export interface NameStyle { id: string; label: string; rules: NameRule[]; example: Tags & { line: string } }

const rule = (route: string, template: string, tag = ''): NameRule => ({ route, tag, template });
/** The wording most routes of these cities have in OSM (looked up in December 2026). */
export const STYLES: NameStyle[] = [
  { id: 'tbilisi', label: 'Tbilisi', example: { ref: '337', from: 'სადგურის მოედანი', to: 'აეროპორტი', via: '', operator: 'თბილისის სატრანსპორტო კომპანია', line: 'საბურთალოს ხაზი' }, rules: [
    rule('bus', 'მიკროავტობუსი #{ref}: {from} → {to}', 'colour=blue'),
    rule('bus', 'ავტობუსი #{ref}: {from} → {to}', 'ref'),
    rule('bus', 'საქალაქთაშორისო ავტობუსი: {from} → {to}'), // intercity ones have no number
    rule('subway', '{line}: {from} → {to}'),
    rule('train', 'მატარებელი #{ref}: {from} → {to}'),
  ] },
  { id: 'moscow', label: 'Moscow', example: { ref: '14', from: 'Метро «Университет»', to: 'Метро «Октябрьская»', via: '', operator: 'Мосгортранс', line: 'Филёвская линия' }, rules: [
    rule('bus', 'Ночной автобус {ref}: {from} => {to}', 'by_night=only'),
    rule('bus', 'Автобус {ref}: {from} => {to}'),
    rule('tram', 'Трамвай {ref}: {from} => {to}'),
    rule('trolleybus', 'Троллейбус {ref}: {from} => {to}'),
    rule('subway', '{line}: {from} → {to}'),
    rule('train', 'Скорый поезд {ref}: {from} → {to}', 'service=long_distance'),
    rule('train', 'Пригородный электропоезд: {from} => {to}', 'service=regional'),
  ] },
  { id: 'munich', label: 'Munich', example: { ref: '55', from: 'Ostbahnhof', to: 'Putzbrunn', via: 'Waldperlach', operator: 'Münchner Verkehrsgesellschaft', line: '' }, rules: [
    rule('bus', '{network} {ref}: {from} => {via} => {to}', 'network=Flixbus'),
    rule('bus', 'Bus {ref}: {from} => {via} => {to}'),
    rule('tram', 'Tram {ref}: {from} => {via} => {to}'),
    rule('subway', 'U-Bahn {ref}: {from} => {via} => {to}'),
    rule('train', 'S-Bahn {ref}: {from} => {via} => {to}', 'service=commuter'),
    rule('train', '{ref}: {from} => {via} => {to}'),
  ] },
];

const fits = (r: NameRule, t: Tags) => {
  if (!r.template.trim() || (r.route && r.route !== modeOf(t).id)) return false;
  const [, k, v] = r.tag.trim().match(/^([^=]+?)\s*(?:=\s*(.*))?$/) ?? [];
  if (!k) return true;
  const have = t[k];
  return have !== undefined && (!v || (v.endsWith('*') ? have.toLowerCase().startsWith(v.slice(0, -1).toLowerCase()) : have === v));
};
export const ruleFor = (rules: NameRule[], t: Tags) => rules.find(r => fits(r, t));
/**
 * Fill a template in. An empty field takes the text before it along, so "{from} → {via} → {to}" becomes "A → B"
 * for a route without via. Several via stops are joined by that same text. No name without both ends.
 */
export function fillTemplate(template: string, t: Tags, line = ''): string {
  const parts = template.split(/\{([^{}]+)\}/), value = (k: string) => (k === 'line' ? line : t[k] ?? '').trim();
  for (const k of ['from', 'to']) if (template.includes(`{${k}}`) && !value(k)) return '';
  let out = '', open = true; // `open`: no field has been written yet
  for (let i = 1; i < parts.length; i += 2) {
    const before = parts[i - 1], k = parts[i].trim(), v = value(k);
    if (v) { out += (open && i > 1 && !out ? '' : before) + (k === 'via' ? v.split(/\s*;\s*/).filter(Boolean).join(before.trim() ? before : ', ') : v); open = false; }
    else if (i === 1) out += before.replace(/[\s#№(]+$/, ''); // "Bus #{ref}: …" without a number is "Bus: …"
  }
  return (out + parts.at(-1)!).trim();
}

/** The rules chosen in Settings; null means that names follow those of similar routes. */
let rules: NameRule[] | null = null;
export const setNameRules = (r: NameRule[] | null) => { rules = r; };
export function nameByRule(t: Tags, line?: string): string | undefined {
  const r = rules && ruleFor(rules, t);
  return (r && fillTemplate(r.template, t, line)) || undefined;
}
