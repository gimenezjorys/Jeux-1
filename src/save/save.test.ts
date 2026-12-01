import { describe, expect, it } from 'vitest';
import { MIGRATIONS, SaveStore, migrate } from './save.ts';
import { SAVE_VERSION, defaultSave } from './schema.ts';
import type { SaveData } from './schema.ts';
import type { KeyValueStore } from '../platform/types.ts';

class MemKV implements KeyValueStore {
  map = new Map<string, string>();
  failSet: ((key: string) => boolean) | null = null;
  failGet = false;
  getItem(key: string): string | null {
    if (this.failGet) throw new Error('SecurityError');
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failSet?.(key)) throw new Error('QuotaExceededError');
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function progressed(): SaveData {
  const s = defaultSave();
  s.unlocked = 12;
  s.done = { '1': 2, '2': 1, '11': 1 };
  s.coins = 340;
  s.boosters = { dock: 2, shuffle: 1, rainbow: 3 };
  s.boosterGifts = ['dock'];
  s.album = ['cat', 'apple'];
  s.owned = ['rail-classic', 'wagon-classic', 'rail-gold'];
  s.railSkin = 'rail-gold';
  s.seen = ['intro'];
  s.daily = { last: '2026-11-30', streak: 3, best: 5 };
  s.stats = { wins: 11, losses: 4, painted: 2000, playSeconds: 1234 };
  s.settings = { sfx: false, music: true, haptics: false, colorblind: true, lang: 'fr' };
  return s;
}

describe('migrate', () => {
  it.each([null, undefined, 42, 'garbage', true, [], [1, 2], () => 1])('returns defaults for %p', (raw) => {
    expect(migrate(raw)).toEqual(defaultSave());
  });

  it('keeps a valid current save unchanged', () => {
    const s = progressed();
    expect(migrate(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('is idempotent', () => {
    const once = migrate({ coins: '12', done: { 3: 1 } });
    expect(migrate(once)).toEqual(once);
  });

  it('deep-merges partial objects with defaults', () => {
    const s = migrate({ version: 1, coins: 50, settings: { music: false }, daily: { streak: 2 } });
    expect(s.coins).toBe(50);
    expect(s.settings).toEqual({ ...defaultSave().settings, music: false });
    expect(s.daily).toEqual({ last: '', streak: 2, best: 2 });
    expect(s.boosters).toEqual(defaultSave().boosters);
    expect(s.version).toBe(SAVE_VERSION);
  });

  it('coerces wrong types and clamps numbers', () => {
    const s = migrate({
      version: 1,
      unlocked: -5,
      coins: -10.7,
      boosters: { dock: '3', shuffle: 'x', rainbow: 2.9, bogus: 9 },
      boosterGifts: ['dock', 'nope', 7, 'dock'],
      done: { '1': 5, abc: 1, '0': 1, '2': 0, '3': 'x', '4': true },
      album: 'cat',
      seen: ['a', 3, 'a', null],
      daily: { last: 'yesterday', streak: NaN, best: -1 },
      stats: { wins: Infinity, losses: '2', painted: null, playSeconds: 12.9 },
      settings: { sfx: 'yes', lang: 'de', colorblind: true },
      railSkin: 'rail-unowned',
      wagonSkin: 4,
    });
    expect(s.unlocked).toBe(5); // derived from done '4'
    expect(s.coins).toBe(0);
    expect(s.boosters).toEqual({ dock: 3, shuffle: 0, rainbow: 2 });
    expect(s.boosterGifts).toEqual(['dock']);
    expect(s.done).toEqual({ '1': 2, '4': 1 });
    expect(s.album).toEqual([]);
    expect(s.seen).toEqual(['a']);
    expect(s.daily).toEqual({ last: '', streak: 0, best: 0 });
    expect(s.stats).toEqual({ wins: 0, losses: 2, painted: 0, playSeconds: 12 });
    expect(s.settings).toEqual({ sfx: true, music: true, haptics: true, colorblind: true, lang: 'auto' });
    expect(s.railSkin).toBe('rail-classic');
    expect(s.wagonSkin).toBe('wagon-classic');
    expect(Number.isInteger(s.coins)).toBe(true);
  });

  it('always keeps default cosmetics owned', () => {
    expect(migrate({ version: 1, owned: ['rail-gold'] }).owned).toEqual([
      'rail-classic',
      'wagon-classic',
      'rail-gold',
    ]);
  });

  it('never locks completed levels', () => {
    expect(migrate({ version: 1, unlocked: 2, done: { '9': 1 } }).unlocked).toBe(10);
    expect(migrate({ version: 1, unlocked: 30, done: { '9': 1 } }).unlocked).toBe(30);
  });

  it('migrates a legacy unversioned save (v0) without losing progress', () => {
    const legacy = { done: { '1': 1, '2': 2, '7': 1 }, coins: 99, album: ['cat'], settings: { lang: 'fr' } };
    const s = migrate(legacy);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.unlocked).toBe(8);
    expect(s.done).toEqual(legacy.done);
    expect(s.coins).toBe(99);
    expect(s.album).toEqual(['cat']);
    expect(s.settings.lang).toBe('fr');
  });

  it('treats an invalid version as legacy', () => {
    expect(migrate({ version: 'old', done: { '3': 1 } }).unlocked).toBe(4);
  });

  it('keeps known fields of a save from a newer version', () => {
    const s = migrate({ ...progressed(), version: SAVE_VERSION + 1, futureField: 1 });
    expect(s).toEqual(progressed());
  });

  it('has a migration step for every version below the current one', () => {
    for (let v = 0; v < SAVE_VERSION; v++) expect(typeof MIGRATIONS[v]).toBe('function');
  });

  it('does not mutate its input', () => {
    const raw = { done: { '2': 1 } };
    migrate(raw);
    expect(raw).toEqual({ done: { '2': 1 } });
  });
});

describe('SaveStore', () => {
  it('returns defaults when nothing is stored', () => {
    expect(new SaveStore(new MemKV()).load()).toEqual(defaultSave());
  });

  it('round-trips a save', () => {
    const kv = new MemKV();
    const store = new SaveStore(kv);
    expect(store.save(progressed())).toBe(true);
    expect(new SaveStore(kv).load()).toEqual(progressed());
    expect(kv.map.has('painttrain.save')).toBe(true);
  });

  it('uses a custom key', () => {
    const kv = new MemKV();
    new SaveStore(kv, 'k').save(progressed());
    expect([...kv.map.keys()]).toEqual(['k']);
  });

  it('writes the previous save to the backup before overwriting', () => {
    const kv = new MemKV();
    const store = new SaveStore(kv);
    const first = progressed();
    store.save(first);
    expect(kv.map.has('painttrain.save.bak')).toBe(false);
    const second = { ...first, coins: 1000 };
    store.save(second);
    expect(JSON.parse(kv.map.get('painttrain.save.bak') ?? '')).toEqual(first);
    expect(JSON.parse(kv.map.get('painttrain.save') ?? '')).toEqual(second);
  });

  it('falls back to the backup when the main copy is corrupt', () => {
    const kv = new MemKV();
    const store = new SaveStore(kv);
    store.save(progressed());
    store.save({ ...progressed(), coins: 1 });
    kv.map.set('painttrain.save', '{"coins": 5, broken');
    expect(store.load()).toEqual(progressed());
  });

  it('falls back to the backup when the main copy is not an object', () => {
    const kv = new MemKV();
    kv.map.set('painttrain.save', '"just a string"');
    kv.map.set('painttrain.save.bak', JSON.stringify(progressed()));
    expect(new SaveStore(kv).load()).toEqual(progressed());
  });

  it('does not overwrite a good backup with a corrupt main copy', () => {
    const kv = new MemKV();
    kv.map.set('painttrain.save', 'not json');
    kv.map.set('painttrain.save.bak', JSON.stringify(progressed()));
    const store = new SaveStore(kv);
    store.save(defaultSave());
    expect(JSON.parse(kv.map.get('painttrain.save.bak') ?? '')).toEqual(progressed());
  });

  it('returns defaults when both copies are corrupt', () => {
    const kv = new MemKV();
    kv.map.set('painttrain.save', '{');
    kv.map.set('painttrain.save.bak', '[]');
    expect(new SaveStore(kv).load()).toEqual(defaultSave());
  });

  it('migrates a stored legacy save on load', () => {
    const kv = new MemKV();
    kv.map.set('painttrain.save', JSON.stringify({ done: { '5': 1 }, coins: 20 }));
    const s = new SaveStore(kv).load();
    expect(s.unlocked).toBe(6);
    expect(s.coins).toBe(20);
    expect(s.version).toBe(SAVE_VERSION);
  });

  it('catches quota errors and reports failure', () => {
    const kv = new MemKV();
    const store = new SaveStore(kv);
    store.save(progressed());
    kv.failSet = () => true;
    expect(() => store.save(defaultSave())).not.toThrow();
    expect(store.save(defaultSave())).toBe(false);
    expect(store.load()).toEqual(progressed());
  });

  it('still writes the main copy when the backup write fails', () => {
    const kv = new MemKV();
    const store = new SaveStore(kv);
    store.save(defaultSave());
    kv.failSet = (k) => k.endsWith('.bak');
    expect(store.save(progressed())).toBe(true);
    expect(store.load()).toEqual(progressed());
  });

  it('survives a storage that throws on read', () => {
    const kv = new MemKV();
    kv.failGet = true;
    const store = new SaveStore(kv);
    expect(store.load()).toEqual(defaultSave());
    expect(() => store.save(progressed())).not.toThrow();
  });

  it('reset stores a default save and keeps the old one as backup', () => {
    const kv = new MemKV();
    const store = new SaveStore(kv);
    store.save(progressed());
    expect(store.reset()).toEqual(defaultSave());
    expect(store.load()).toEqual(defaultSave());
    expect(JSON.parse(kv.map.get('painttrain.save.bak') ?? '')).toEqual(progressed());
  });
});
