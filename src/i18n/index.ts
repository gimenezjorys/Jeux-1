/** Minimal i18n: English by default, French when the browser/platform says so. */
import { en, type StringKey } from './en.ts';
import { fr } from './fr.ts';

export type Lang = 'en' | 'fr';
export type { StringKey };
const tables: Record<Lang, Record<StringKey, string>> = { en, fr };
let current: Lang = 'en';

export function detectLang(pref: 'auto' | Lang, platformLang: string | null, nav: readonly string[] = []): Lang {
  if (pref !== 'auto') return pref;
  const cands = [platformLang ?? '', ...nav];
  for (const c of cands) {
    const l = c.toLowerCase().slice(0, 2);
    if (l === 'fr') return 'fr';
    if (l === 'en') return 'en';
  }
  return 'en';
}

export function setLang(l: Lang): void {
  current = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}

export function getLang(): Lang {
  return current;
}

export function t(key: StringKey, params?: Record<string, string | number>): string {
  let s = tables[current][key] ?? en[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Formats a number with the current locale. */
export function num(n: number): string {
  return n.toLocaleString(current === 'fr' ? 'fr-FR' : 'en-US');
}
