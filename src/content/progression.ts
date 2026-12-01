/**
 * Level progression rules shared by the build script (fixed levels 1-100) and
 * the runtime generator (infinite levels, daily challenge).
 */
import type { Tier } from '../engine/types.ts';
import { DEFAULT_SIZES, type GenParams } from '../engine/generator.ts';

export const FIXED_LEVELS = 100;
export const LEVELS_PER_CHAPTER = 10;
export const MYSTERY_FROM = 12;
export const DOUBLE_FROM = 25;
export const LINKS_FROM = 40;

export function tierFor(n: number): Tier {
  if (n <= 3) return 0;
  if (n < 10 && n % 5 === 0) return 1; // no "Hard" badge before level 10
  if (n % 10 === 0) return 3;
  if (n % 5 === 0) return 2;
  const r = n % 5;
  if (n > 60) return r === 1 ? 0 : 1;
  if (n > 25) return r === 3 || r === 2 ? 1 : 0;
  return r === 3 ? 1 : 0;
}

/** Target picture size (longest side) for a level. */
export function sizeFor(n: number, tier: Tier): number {
  if (n <= 1) return 12;
  if (n <= 6) return 16;
  let s: number;
  if (n <= 20) s = 16;
  else if (n <= 40) s = 20;
  else if (n <= 60) s = 24;
  else if (n <= 80) s = 24 + (n % 3 === 0 ? 4 : 0);
  else s = 28;
  if (n > FIXED_LEVELS) s = [20, 24, 24, 28, 28, 32][n % 6];
  if (tier >= 2 && s < 32) s += 4;
  return Math.min(32, s);
}

export function filesFor(n: number, tier: Tier): number {
  if (n <= 5) return 2;
  if (n <= 30) return 3;
  return tier >= 2 || n % 4 === 0 ? 4 : 3;
}

/** Target band for the random-play loss rate. */
export function trapBand(tier: Tier, n: number): [number, number] {
  if (n <= 3) return [0, 0];
  switch (tier) {
    case 0:
      return [0, 0.12];
    case 1:
      return [0.12, 0.4];
    case 2:
      return n <= 20 ? [0.25, 0.5] : [0.4, 0.7];
    default:
      return n <= 20 ? [0.45, 0.75] : [0.65, 0.93];
  }
}

/** Ordered list of parameter attempts for a level (easiest first). */
export function paramAttempts(n: number, tier: Tier, seed: number): GenParams[] {
  const files = filesFor(n, tier);
  const mysteryOn = n >= MYSTERY_FROM && (n === MYSTERY_FROM || n % 3 !== 1);
  const doubleOn = n >= DOUBLE_FROM && (n === DOUBLE_FROM || n % 4 === 1 || (tier >= 2 && n % 2 === 0));
  const linksOn = n >= LINKS_FROM && (n === LINKS_FROM || n % 3 === 2 || tier === 3);
  const sizes = n <= 3 ? [3, 4, 5, 6, 8, 10] : n > 50 ? [...DEFAULT_SIZES, 25] : DEFAULT_SIZES;
  const base = {
    tier,
    files,
    railCap: 5,
    mystery: mysteryOn ? (n === MYSTERY_FROM ? 2 : 2 + (n % 4)) : 0,
    links: linksOn ? (n === LINKS_FROM ? 1 : 1 + (tier >= 2 ? 1 : 0)) : 0,
    double: doubleOn,
    sizes,
  };
  const grid: { noise: number; disorder: number; docks: number }[] = [];
  if (tier === 0) {
    for (const noise of n <= 3 ? [2, 4, 6, 8] : [0, 1, 2, 3]) grid.push({ noise, disorder: n <= 3 ? 3 : noise, docks: 5 });
  } else if (tier === 1) {
    for (const docks of [5, 4]) for (const noise of [3, 5, 8, 12]) grid.push({ noise, disorder: 4, docks });
  } else if (tier === 2) {
    for (const docks of [4, 3]) for (const noise of [6, 10, 16, 24]) grid.push({ noise, disorder: 6, docks });
  } else {
    for (const docks of [4, 3]) for (const noise of [10, 16, 24, 40]) grid.push({ noise, disorder: 8, docks });
  }
  const out: GenParams[] = [];
  for (let rep = 0; rep < 3; rep++)
    for (const g of grid) out.push({ ...base, ...g, seed: (seed * 7919 + out.length * 104729 + rep) >>> 0 });
  return out;
}
