/** Runtime access to levels: fixed 1-100 (JSON), then infinite seeded levels, and the daily challenge. */
import type { LevelDef } from '../engine/types.ts';
import { buildLevel } from '../engine/generator.ts';
import { hashString, Rng } from '../engine/rng.ts';
import { unpackLevel, type PackedLevel } from './levelCodec.ts';
import { decodeImage, pickSize, type ImageFile } from './imageData.ts';
import { FIXED_LEVELS, paramAttempts, sizeFor, tierFor } from './progression.ts';
import levelsJson from './levels.json';

const data = levelsJson as unknown as { levels: PackedLevel[]; reserve: PackedLevel[] };

export const fixedLevelCount = data.levels.length;

let imagesPromise: Promise<ImageFile> | null = null;
/** Lazily loads the picture library (separate chunk). */
export function loadImages(): Promise<ImageFile> {
  if (!imagesPromise) imagesPromise = import('./images.json').then((m) => m.default as unknown as ImageFile);
  return imagesPromise;
}

export function fixedLevel(n: number): LevelDef {
  return unpackLevel(data.levels[n - 1]);
}

/** Tier of any level number (fixed or infinite). */
export function levelTier(n: number) {
  if (n <= FIXED_LEVELS) return data.levels[n - 1]?.t ?? tierFor(n);
  return tierFor(n);
}

function reserveLevel(n: number, id: string): LevelDef {
  const l = unpackLevel(data.reserve[n % data.reserve.length]);
  l.id = id;
  return l;
}

/** Generates a level from a picture with a time budget; returns null when too slow / failed. */
function generateTimed(imgs: ImageFile, n: number, seed: number, id: string, budgetMs: number, keyFilter?: (k: string) => boolean): LevelDef | null {
  const t0 = performance.now();
  const rng = new Rng(seed);
  const tier = tierFor(n);
  const size = sizeFor(n, tier);
  const pool = imgs.images.filter((e) => (!keyFilter || keyFilter(e.key)) && pickSize(e, size));
  if (!pool.length) return null;
  const attempts = paramAttempts(n, tier, seed);
  for (let i = 0; i < 6; i++) {
    if (performance.now() - t0 > budgetMs) return null;
    const e = pool[rng.int(pool.length)];
    const img = decodeImage(e.key, pickSize(e, size)!);
    // Runtime: medium-strength parameters, no expensive measurement.
    const p = attempts[Math.min(attempts.length - 1, Math.floor(attempts.length / 3) + i)];
    const lv = buildLevel(img, id, { ...p, seed: seed + i * 977, maxNodes: 1500, measure: false });
    if (lv && performance.now() - t0 <= budgetMs) return lv;
  }
  return null;
}

/** Any level by number (1-based). Levels > 100 are generated (seed = level number). */
export async function getLevel(n: number): Promise<LevelDef> {
  if (n <= fixedLevelCount) return fixedLevel(n);
  const imgs = await loadImages();
  return generateTimed(imgs, n, n * 2654435761, `I${n}`, 200) ?? reserveLevel(n, `I${n}`);
}

export function todayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Daily challenge level (seed = date). Medium difficulty, picture from the whole library. */
export async function dailyLevel(date: string): Promise<LevelDef> {
  const imgs = await loadImages();
  const seed = hashString(`daily:${date}`);
  // pretend to be a medium level in the 30s-60s for parameters
  const n = 33 + (seed % 30);
  const lv = generateTimed(imgs, n, seed, `D${date}`, 200);
  return lv ?? reserveLevel(seed, `D${date}`);
}
