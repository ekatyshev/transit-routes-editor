import type { Tags } from '../osm/types';
import { MODES, modeOf } from './modes';

/** How routes of one type are named. Rules are tried in order and the first that fits is used. */
export interface NameRule {
  /** Route type, or '' for all. */
  route: string;
  /** Only for routes with this tag: "colour=blue", "by_night=only", "ref=N*", or just a key. */
  tag: string;
  /** Text with fields in braces, each the key of a tag; {line} is the name of the route_master. */
  template: string;
}
export interface NameStyle {
  id: string;
  label: string;
  rules: NameRule[];
  example: Tags & { line: string };
}

const rule = (route: string, template: string, tag = ''): NameRule => ({ route, tag, template });
/** Ready to fill in: the wording most routes of these cities have in OSM (looked up in December 2026). */
export const STYLES: NameStyle[] = [
  {
    id: 'tbilisi',
    label: 'Tbilisi',
    example: {
      ref: '337',
      from: 'სადგურის მოედანი',
      to: 'აეროპორტი',
      via: '',
      operator: 'თბილისის სატრანსპორტო კომპანია',
      line: 'საბურთალოს ხაზი',
    },
    rules: [
      rule('bus', 'მიკროავტობუსი #{ref}: {from} → {to}', 'colour=blue'),
      rule('bus', 'ავტობუსი #{ref}: {from} → {to}', 'ref'),
      rule('bus', 'საქალაქთაშორისო ავტობუსი: {from} → {to}'), // intercity ones have no number
      rule('subway', '{line}: {from} → {to}'),
      rule('train', 'მატარებელი #{ref}: {from} → {to}'),
    ],
  },
  {
    id: 'moscow',
    label: 'Moscow',
    example: {
      ref: '14',
      from: 'Метро «Университет»',
      to: 'Метро «Октябрьская»',
      via: '',
      operator: 'Мосгортранс',
      line: 'Филёвская линия',
    },
    rules: [
      rule('bus', 'Ночной автобус {ref}: {from} => {to}', 'by_night=only'),
      rule('bus', 'Автобус {ref}: {from} => {to}'),
      rule('tram', 'Трамвай {ref}: {from} => {to}'),
      rule('trolleybus', 'Троллейбус {ref}: {from} => {to}'),
      rule('subway', '{line}: {from} → {to}'),
      rule('train', 'Скорый поезд {ref}: {from} → {to}', 'service=long_distance'),
      rule('train', 'Пригородный электропоезд: {from} => {to}', 'service=regional'),
    ],
  },
  {
    id: 'munich',
    label: 'Munich',
    example: {
      ref: '55',
      from: 'Ostbahnhof',
      to: 'Putzbrunn',
      via: 'Waldperlach',
      operator: 'Münchner Verkehrsgesellschaft',
      line: '',
    },
    rules: [
      rule('bus', '{network} {ref}: {from} => {via} => {to}', 'network=Flixbus'),
      rule('bus', 'Bus {ref}: {from} => {via} => {to}'),
      rule('tram', 'Tram {ref}: {from} => {via} => {to}'),
      rule('subway', 'U-Bahn {ref}: {from} => {via} => {to}'),
      rule('train', 'S-Bahn {ref}: {from} => {via} => {to}', 'service=commuter'),
      rule('train', '{ref}: {from} => {via} => {to}'),
    ],
  },
];

const fits = (r: NameRule, t: Tags) => {
  if (!r.template.trim() || (r.route && r.route !== modeOf(t).id)) return false;
  const [, k, v] = r.tag.trim().match(/^([^=]+?)\s*(?:=\s*(.*))?$/) ?? [];
  if (!k) return true;
  const have = t[k];
  return (
    have !== undefined &&
    (!v || (v.endsWith('*') ? have.toLowerCase().startsWith(v.slice(0, -1).toLowerCase()) : have === v))
  );
};
export const ruleFor = (rules: NameRule[], t: Tags) => rules.find(r => fits(r, t));
/**
 * Fill a template in. An empty field takes the text before it along, so "{from} → {via} → {to}" becomes "A → B"
 * for a route without via. Several via stops are joined by that same text. No name without both ends.
 */
export function fillTemplate(template: string, t: Tags, line = ''): string {
  const parts = template.split(/\{([^{}]+)\}/),
    value = (k: string) => (k === 'line' ? line : (t[k] ?? '')).trim();
  for (const k of ['from', 'to']) if (template.includes(`{${k}}`) && !value(k)) return '';
  let out = '',
    open = true; // `open`: no field has been written yet
  for (let i = 1; i < parts.length; i += 2) {
    const before = parts[i - 1],
      k = parts[i].trim(),
      v = value(k);
    if (v) {
      out +=
        (open && i > 1 && !out ? '' : before) +
        (k === 'via'
          ? v
              .split(/\s*;\s*/)
              .filter(Boolean)
              .join(before.trim() ? before : ', ')
          : v);
      open = false;
    } else if (i === 1) out += before.replace(/[\s#№(]+$/, ''); // "Bus #{ref}: …" without a number is "Bus: …"
  }
  return (out + parts.at(-1)!).trim();
}

/** The rules in use, from Settings or worked out from the loaded routes. Asked for only when a name is made. */
let rules: () => NameRule[] = () => [];
export const setNameRules = (r: () => NameRule[]) => {
  rules = r;
};
export function nameByRule(t: Tags, line?: string): string | undefined {
  const r = ruleFor(rules(), t);
  return (r && fillTemplate(r.template, t, line)) || undefined;
}

const ARROW = /\s*(?:<=>|=>|⇒|→|⟶|↔|->)\s*/;
export interface NameParts {
  prefix: string;
  stops: string[];
  arrow: string;
}
/** Take apart names such as "Bus 5: A => B" or "ავტობუსი #337: A → B". */
export function nameParts(name = ''): NameParts | null {
  const m = name.match(/^(.*?[:：]\s+)(.+)$/s),
    rest = m ? m[2] : name,
    arrow = rest.match(ARROW)?.[0];
  return arrow ? { prefix: m?.[1] ?? '', stops: rest.split(ARROW), arrow } : null;
}

/** For places where no names can be learned from. */
export const PLAIN: NameRule[] = MODES.filter(m => ['bus', 'trolleybus', 'tram', 'subway', 'train'].includes(m.id)).map(
  m => rule(m.id, `${m.label} {ref}: {from} => {to}`),
);

const WORD = /[\p{L}\p{N}]/u;
/** Puts {ref} where the number stands by itself, not inside a word or another number. */
function markRef(s: string, ref: string): string {
  for (let i = s.indexOf(ref); i >= 0; i = s.indexOf(ref, i + 1))
    if (!WORD.test(s[i - 1] ?? '') && !WORD.test(s[i + ref.length] ?? ''))
      return `${s.slice(0, i)}{ref}${s.slice(i + ref.length)}`;
  return s;
}
/** The template that would give this name, always without via; `via` tells whether the name has one. */
function templateOf(t: Tags, line?: string): { template: string; via: boolean; gap: string } | null {
  const name = t.name ?? '',
    p = nameParts(name);
  let head: string,
    gap: string,
    tail = '',
    via = false;
  // The ends as the tags have them come first: they also settle names with a plain dash.
  const a = t.from ? name.indexOf(t.from) : -1,
    b = t.to && a >= 0 ? name.indexOf(t.to, a + t.from!.length) : -1;
  if (a >= 0 && b > 0 && !(p && p.stops.length > 2)) {
    head = name.slice(0, a);
    gap = name.slice(a + t.from!.length, b);
    tail = name.slice(b + t.to!.length);
    if (!/^\s*\p{P}*\p{S}*\p{P}*\s*$/u.test(gap) || tail) {
      if (!p) return null;
      head = p.prefix;
      gap = p.arrow;
      tail = '';
    }
  } else if (p && !/<=>|↔/.test(p.arrow)) {
    head = p.prefix;
    gap = p.arrow;
    via = p.stops.length > 2;
  } else return null;
  if (t.ref) head = markRef(head, t.ref);
  const said = head.replace(/[:：]\s*$/, '');
  if (line && said === line && !head.includes('{ref}')) head = head.replace(line, () => '{line}');
  else
    for (const k of ['network', 'operator'])
      if (t[k] && t[k].length > 2 && !head.includes('{network}')) head = head.replace(t[k], () => `{${k}}`);
  if (head.replace(/\{\w+\}/g, '').match(/\d/)) return null; // some number of its own, no pattern
  return { template: `${head}{from}${gap}{to}`, via, gap };
}

/** Tags that people would name as the reason for another wording come first when several fit equally well. */
const TELLING = ['by_night', 'service', 'bus', 'colour', 'network', 'operator'];
const NOT_TELLING =
  /^(type|route|name|from|to|via|ref|official_name|alt_name|short_name|note|description|fixme|source|check_date|website|url|public_transport|wikidata|wikipedia|gtfs|interval|duration|distance|opening_hours)(:|$)|:(wikidata|wikipedia|website|guid)$/;
interface Seen {
  t: Tags;
  template: string;
}
const countTags = (seen: Seen[]) => {
  const n = new Map<string, number>();
  for (const { t } of seen)
    for (const k in t)
      if (t[k].length < 80 && !NOT_TELLING.test(k)) n.set(`${k}=${t[k]}`, (n.get(`${k}=${t[k]}`) ?? 0) + 1);
  return n;
};
/** One tag that most routes with this wording have and few others. */
function tellingTag(own: Seen[], all: Map<string, number>): string {
  let best = { tag: '', score: 0 };
  for (const [tag, has] of countTags(own)) {
    const right = has / all.get(tag)!;
    if (has < own.length * 0.7 || right < 0.6) continue;
    const at = tag.startsWith('colour=#') ? -1 : TELLING.indexOf(tag.slice(0, tag.indexOf('='))),
      score = has / own.length + right + (at < 0 ? 0 : 0.3 - at * 0.01);
    if (score > best.score) best = { tag, score };
  }
  return best.tag;
}
/**
 * Work out from existing routes how they are named: for each type the most common wording,
 * and before it other wordings that a tag tells apart, such as night buses.
 */
export function learnRules(routes: { tags: Tags; line?: string }[]): NameRule[] {
  const out: NameRule[] = [];
  for (const m of MODES) {
    const seen: Seen[] = [],
      groups = new Map<string, Seen[]>(),
      gaps = new Map<string, string>();
    let viaSaid = 0,
      viaKept = 0;
    for (const { tags: t, line } of routes) {
      const x = modeOf(t).id === m.id && t.name ? templateOf(t, line) : null;
      if (!x) continue;
      if (x.via) viaSaid++;
      else if (t.via) viaKept++;
      const s = { t, template: x.template };
      seen.push(s);
      gaps.set(x.template, x.gap);
      const g = groups.get(x.template);
      if (g) g.push(s);
      else groups.set(x.template, [s]);
    }
    if (!seen.length) continue;
    const [main, ...rest] = [...groups].sort((a, b) => b[1].length - a[1].length);
    const full = (tpl: string) =>
      viaSaid > viaKept
        ? tpl.replace(`{from}${gaps.get(tpl)!}{to}`, () => `{from}${gaps.get(tpl)!}{via}${gaps.get(tpl)!}{to}`)
        : tpl;
    const all = countTags(seen);
    let last = '';
    for (const [tpl, own] of rest) {
      if (
        own.length < (seen.length > 10 ? 3 : 2) ||
        own.length < seen.length * 0.02 ||
        out.filter(r => r.route === m.id).length >= 4
      )
        continue;
      // Routes without a number, such as intercity buses among city ones: the main wording is then for numbered routes.
      if (!last && !tpl.includes('{ref}') && main[0].includes('{ref}') && own.every(s => !s.t.ref)) {
        last = tpl;
        continue;
      }
      const tag = tellingTag(own, all);
      if (tag) out.push(rule(m.id, full(tpl), tag));
    }
    out.push(rule(m.id, full(main[0]), last && 'ref'));
    if (last) out.push(rule(m.id, full(last)));
  }
  return out;
}
