/**
 * Versioned save with migrations.
 *
 * Loading pipeline: raw JSON value → `migrate()` → valid `SaveData`.
 *   1. Detect the stored version (`version` field; missing / invalid = 0, the legacy unversioned save).
 *   2. Apply every migration step from that version up to `SAVE_VERSION` (table below).
 *   3. Normalise: deep-merge with `defaultSave()`, coerce wrong types to defaults, clamp numbers.
 *
 * `migrate()` accepts anything (null, garbage, partial or older objects) and never throws.
 *
 * ## Adding a new save version (example: v2)
 *   1. In `schema.ts`: change the `SaveData` shape, update `defaultSave()`, set `SAVE_VERSION = 2`.
 *   2. Here: add `1: (d) => { ...turn a v1 object into a v2 object...; return d; }` to `MIGRATIONS`
 *      (key = version you migrate FROM), and teach `normalize()` about any new field.
 *   3. Add a test in `save.test.ts` feeding a v1 object and checking the v2 result.
 */

import { SAVE_VERSION, defaultSave } from './schema.ts';
import type { BoosterId, SaveData, Settings } from './schema.ts';
import type { KeyValueStore } from '../platform/types.ts';

type Obj = Record<string, unknown>;

/**
 * Migration table. `MIGRATIONS[n]` upgrades a raw save object from version n to version n + 1.
 * Steps work on loose objects (fields may be missing or of the wrong type); `normalize()` runs afterwards.
 *
 * | from | to | change                                                                    |
 * |------|----|---------------------------------------------------------------------------|
 * | 0    | 1  | legacy unversioned save: stamp the version; if `unlocked` is missing,     |
 * |      |    | derive it from the highest completed level in `done` (progress kept).      |
 */
export const MIGRATIONS: Readonly<Record<number, (d: Obj) => Obj>> = {
  0: (d) => {
    const out: Obj = { ...d, version: 1 };
    if (typeof out.unlocked !== 'number') {
      const done = isObj(out.done) ? out.done : {};
      out.unlocked = highestDone(done) + 1;
    }
    return out;
  },
};

const BOOSTERS: readonly BoosterId[] = ['dock', 'shuffle', 'rainbow'];
const LANGS: readonly Settings['lang'][] = ['auto', 'en', 'fr'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Finite number (or numeric string) → number, else null. */
function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Integer ≥ min (floored); default when not a number. */
function intAtLeast(v: unknown, min: number, def: number): number {
  const n = toNumber(v);
  if (n === null) return def;
  return Math.max(min, Math.floor(n));
}

function bool(v: unknown, def: boolean): boolean {
  return typeof v === 'boolean' ? v : def;
}

function str(v: unknown, def: string): string {
  return typeof v === 'string' ? v : def;
}

/** Array of unique strings (non-strings dropped); default when not an array. */
function strList(v: unknown, def: string[]): string[] {
  if (!Array.isArray(v)) return def;
  return [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))];
}

function isLevelKey(k: string): boolean {
  return /^[1-9]\d*$/.test(k);
}

function highestDone(done: Obj): number {
  let max = 0;
  for (const k of Object.keys(done)) {
    if (isLevelKey(k)) max = Math.max(max, Number(k));
  }
  return max;
}

function readVersion(d: Obj): number {
  const n = toNumber(d.version);
  return n === null || n < 0 ? 0 : Math.floor(n);
}

/** Coerce a (migrated) loose object into a valid SaveData, keeping every valid value. */
function normalize(d: Obj): SaveData {
  const def = defaultSave();

  const done: Record<string, number> = {};
  if (isObj(d.done)) {
    for (const [k, v] of Object.entries(d.done)) {
      if (!isLevelKey(k)) continue;
      if (v === true) {
        done[k] = 1;
        continue;
      }
      const n = toNumber(v);
      if (n === null || n < 1) continue;
      done[k] = Math.min(2, Math.floor(n));
    }
  }

  // A completed level always unlocks the next one: never lock the player out of earned progress.
  const unlocked = Math.max(intAtLeast(d.unlocked, 1, def.unlocked), highestDone(done) + 1);

  const rawBoosters = isObj(d.boosters) ? d.boosters : {};
  const boosters = { ...def.boosters };
  for (const id of BOOSTERS) boosters[id] = intAtLeast(rawBoosters[id], 0, def.boosters[id]);

  const boosterGifts = strList(d.boosterGifts, def.boosterGifts).filter((x): x is BoosterId =>
    (BOOSTERS as readonly string[]).includes(x),
  );

  const owned = [...new Set([...def.owned, ...strList(d.owned, [])])];
  const railSkin = str(d.railSkin, def.railSkin);
  const wagonSkin = str(d.wagonSkin, def.wagonSkin);

  const rawDaily = isObj(d.daily) ? d.daily : {};
  const last = str(rawDaily.last, def.daily.last);
  const streak = intAtLeast(rawDaily.streak, 0, def.daily.streak);
  const daily = {
    last: DATE_RE.test(last) ? last : '',
    streak,
    best: Math.max(streak, intAtLeast(rawDaily.best, 0, def.daily.best)),
  };

  const rawStats = isObj(d.stats) ? d.stats : {};
  const stats = {
    wins: intAtLeast(rawStats.wins, 0, def.stats.wins),
    losses: intAtLeast(rawStats.losses, 0, def.stats.losses),
    painted: intAtLeast(rawStats.painted, 0, def.stats.painted),
    playSeconds: intAtLeast(rawStats.playSeconds, 0, def.stats.playSeconds),
  };

  const rawSettings = isObj(d.settings) ? d.settings : {};
  const lang = LANGS.find((l) => l === rawSettings.lang) ?? def.settings.lang;
  const settings: Settings = {
    sfx: bool(rawSettings.sfx, def.settings.sfx),
    music: bool(rawSettings.music, def.settings.music),
    haptics: bool(rawSettings.haptics, def.settings.haptics),
    colorblind: bool(rawSettings.colorblind, def.settings.colorblind),
    lang,
  };

  return {
    version: SAVE_VERSION,
    unlocked,
    done,
    coins: intAtLeast(d.coins, 0, def.coins),
    boosters,
    boosterGifts,
    album: strList(d.album, def.album),
    albumRewards: strList(d.albumRewards, def.albumRewards),
    owned,
    railSkin: owned.includes(railSkin) ? railSkin : def.railSkin,
    wagonSkin: owned.includes(wagonSkin) ? wagonSkin : def.wagonSkin,
    seen: strList(d.seen, def.seen),
    daily,
    stats,
    settings,
  };
}

/**
 * Turn anything into a valid, current-version SaveData. Never throws.
 * Saves from a newer version (downgrade) are normalised best-effort: known fields are kept.
 */
export function migrate(raw: unknown): SaveData {
  try {
    if (!isObj(raw)) return defaultSave();
    let d: Obj = { ...raw };
    let v = readVersion(d);
    while (v < SAVE_VERSION) {
      const step = MIGRATIONS[v];
      if (step) d = step(d);
      v += 1;
      d.version = v;
    }
    return normalize(d);
  } catch {
    return defaultSave();
  }
}

/** Parse a stored string; null when missing, unparsable or not a JSON object. */
function parseStored(text: string | null): Obj | null {
  if (text === null || text === '') return null;
  try {
    const v: unknown = JSON.parse(text);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Synchronous save store on top of a KeyValueStore (localStorage or a platform data module).
 * Keeps a backup copy under `key + '.bak'` (the previous good save), used when the main copy is corrupt.
 */
export class SaveStore {
  private readonly kv: KeyValueStore;
  private readonly key: string;
  private readonly bakKey: string;

  constructor(kv: KeyValueStore, key = 'painttrain.save') {
    this.kv = kv;
    this.key = key;
    this.bakKey = `${key}.bak`;
  }

  private read(key: string): string | null {
    try {
      return this.kv.getItem(key);
    } catch {
      return null;
    }
  }

  /** Load the save: main copy, else backup, else a fresh default save. Never throws. */
  load(): SaveData {
    const main = parseStored(this.read(this.key));
    if (main) return migrate(main);
    const bak = parseStored(this.read(this.bakKey));
    if (bak) return migrate(bak);
    return defaultSave();
  }

  /**
   * Write the save synchronously. The current main copy (if valid) is first copied to the backup key.
   * Returns false if the write failed (quota exceeded, storage blocked); never throws.
   */
  save(data: SaveData): boolean {
    let json: string;
    try {
      json = JSON.stringify(data);
    } catch {
      return false;
    }
    const previous = this.read(this.key);
    if (previous !== null && previous !== json && parseStored(previous)) {
      try {
        this.kv.setItem(this.bakKey, previous);
      } catch {
        // Backup is best-effort: still try to write the main copy.
      }
    }
    try {
      this.kv.setItem(this.key, json);
      return true;
    } catch {
      return false;
    }
  }

  /** Replace the save with a fresh default one (the old save stays in the backup) and return it. */
  reset(): SaveData {
    const fresh = defaultSave();
    this.save(fresh);
    return fresh;
  }
}
