import type { Tags } from '../osm/types';

/**
 * The language names are shown in. '' is the plain `name` tag, as written on the ground.
 * This only changes what is shown: checks, suggested names and saved tags always use the plain tags.
 */
let lang = '';
export const setLang = (l: string) => { lang = l; };
export const shown = (t: Tags | undefined, key: string): string | undefined => (lang && t?.[`${key}:${lang}`]) || t?.[key];
/** What to call a stop, a road or a line. */
export const label = (t: Tags | undefined): string | undefined => shown(t, 'name') ?? t?.ref;

/** "From – To" in the chosen language. Many routes have only their full name translated, so the ends are taken from that. */
export function ends(t: Tags): string | undefined {
  if (!t.from || !t.to) return undefined;
  const whole = lang && !t[`from:${lang}`] && !t[`to:${lang}`] ? t[`name:${lang}`] : undefined;
  const m = whole?.match(/^(?:.*?[:：]\s+)?(.+?)\s*(?:<=>|=>|⇒|→|⟶|↔|->)\s*(.+)$/);
  return m ? `${m[1]} – ${m[2]}` : `${shown(t, 'from')} – ${shown(t, 'to')}`;
}

const CODE = /^(?:name|from|to|via|operator|network):([a-z]{2,3}(?:-[A-Za-z]{2,8})?)$/;
/** Languages present among these tags, most used first. */
export function languages(all: Iterable<Tags | undefined>): string[] {
  const n = new Map<string, number>();
  for (const t of all) for (const k in t) { const c = k.match(CODE)?.[1]; if (c) n.set(c, (n.get(c) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
export function languageName(code: string): string {
  try { return new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' }).of(code) ?? code; } catch { return code; }
}
