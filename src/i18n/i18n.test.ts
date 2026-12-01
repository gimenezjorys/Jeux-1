import { describe, expect, it } from 'vitest';
import { en } from './en.ts';
import { fr } from './fr.ts';
import { detectLang, setLang, t } from './index.ts';
import { CATALOG } from '../content/catalog.ts';

describe('i18n', () => {
  it('fr has exactly the same keys as en, all non-empty', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
    for (const v of [...Object.values(en), ...Object.values(fr)]) expect(v.trim().length).toBeGreaterThan(0);
  });
  it('placeholders match between languages', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(ph(fr[k]), k).toBe(ph(en[k]));
  });
  it('detects language with English as default', () => {
    expect(detectLang('auto', null, ['de-DE'])).toBe('en');
    expect(detectLang('auto', null, ['fr-CA', 'en'])).toBe('fr');
    expect(detectLang('auto', 'fr', [])).toBe('fr');
    expect(detectLang('en', 'fr', ['fr'])).toBe('en');
  });
  it('interpolates', () => {
    setLang('fr');
    expect(t('game.level', { n: 3 })).toBe('Niveau 3');
    setLang('en');
    expect(t('game.level', { n: 3 })).toBe('Level 3');
  });
  it('every picture has both names', () => {
    for (const e of CATALOG) {
      expect(e.en.length).toBeGreaterThan(0);
      expect(e.fr.length).toBeGreaterThan(0);
    }
  });
  it('contains no placeholder words', () => {
    const all = [...Object.values(en), ...Object.values(fr)].join(' ').toLowerCase();
    for (const w of ['todo', 'lorem', 'tbd', 'xxx', 'placeholder']) expect(all.includes(w), w).toBe(false);
  });
});
