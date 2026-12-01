/**
 * Generates the 100 fixed levels + a reserve of pre-generated "infinite" levels,
 * proves each one solvable, measures difficulty and writes src/content/levels.json.
 *   node scripts/build-levels.ts [--only N]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { buildLevel } from '../src/engine/generator.ts';
import type { LevelDef } from '../src/engine/types.ts';
import { solve } from '../src/engine/solver.ts';
import { decodeImage, pickSize, type ImageFile, type ImageEntry } from '../src/content/imageData.ts';
import { FIXED_LEVELS, paramAttempts, sizeFor, tierFor, trapBand } from '../src/content/progression.ts';
import { packLevel } from '../src/content/levelCodec.ts';
import { COLLECTIONS } from '../src/content/catalog.ts';
import { Rng } from '../src/engine/rng.ts';

const RESERVE = 40;
const data = JSON.parse(readFileSync('src/content/images.json', 'utf8')) as ImageFile;
const byKey = new Map(data.images.map((i) => [i.key, i]));

/** Hand-picked simple pictures for the tutorial levels. */
const TUTORIAL = ['cherries', 'fire', 'tulip'];

function colorsAt(e: ImageEntry, size: number): number {
  return pickSize(e, size)?.p.length ?? 0;
}

/** Picture candidates for a level, cycling through collections for variety. */
const rngPick = new Rng(2026);
const pools = new Map<string, ImageEntry[]>();
for (const col of COLLECTIONS)
  pools.set(col, rngPick.shuffle(data.images.filter((i) => i.col === col && !TUTORIAL.includes(i.key))));
let colCursor = 3;

function candidatesFor(n: number, count: number): ImageEntry[] {
  const tier = tierFor(n);
  const size = sizeFor(n, tier);
  const maxColors = n <= 10 ? 4 : n <= 25 ? 5 : 8;
  const minColors = tier >= 2 ? 3 : n > 25 ? 3 : 2;
  const out: ImageEntry[] = [];
  for (let tries = 0; tries < COLLECTIONS.length * 3 && out.length < count; tries++) {
    const pool = pools.get(COLLECTIONS[(colCursor + tries) % COLLECTIONS.length])!;
    const e = pool.find(
      (e) => !out.includes(e) && e.sizes[String(size)] && colorsAt(e, size) <= maxColors && colorsAt(e, size) >= minColors,
    );
    if (e) out.push(e);
  }
  colCursor++;
  if (!out.length) for (const pool of pools.values()) if (pool.length && pickSize(pool[0], size)) out.push(pool[0]);
  return out;
}

function takeImage(key: string) {
  for (const pool of pools.values()) {
    const i = pool.findIndex((e) => e.key === key);
    if (i >= 0) pool.splice(i, 1);
  }
}

/** Distance of a level to its difficulty target (0 = on target). */
function distance(lv: LevelDef, n: number): number {
  const [lo, hi] = trapBand(lv.tier, n);
  const tr = lv.stats!.trapRate;
  let d = tr < lo ? lo - tr : tr > hi ? tr - hi : 0;
  const minW = n <= 3 ? 8 : n <= 20 ? 14 : 20;
  if (lv.stats!.wagons < minW) d += (minW - lv.stats!.wagons) * 0.05;
  // tutorial levels 2-3 must make one wagon come back to a dock (to teach docks)
  if ((n === 2 || n === 3) && lv.stats!.minDocks < 1) d += 1;
  return d;
}

export function generateLevel(n: number, imageKey: string, id: string): LevelDef {
  const tier = tierFor(n);
  const size = sizeFor(n, tier);
  const entry = byKey.get(imageKey)!;
  const sized = pickSize(entry, size)!;
  const img = decodeImage(imageKey, sized);
  let best: LevelDef | null = null;
  let bestDist = Infinity;
  for (const p of paramAttempts(n, tier, n)) {
    const lv = buildLevel(img, id, { ...p, measure: true, maxNodes: 4000 });
    if (!lv || !lv.stats) continue;
    const dist = distance(lv, n);
    if (dist < bestDist) {
      best = lv;
      bestDist = dist;
    }
    if (dist === 0) break;
  }
  if (!best) throw new Error(`level ${n} failed`);
  return best;
}

function main() {
  const only = process.argv.includes('--only') ? Number(process.argv[process.argv.indexOf('--only') + 1]) : 0;
  const images: string[] = [];
  const levels = [];
  const t0 = performance.now();
  for (let n = 1; n <= FIXED_LEVELS; n++) {
    if (only && n !== only) continue;
    const t = performance.now();
    let lv: LevelDef | null = null;
    const cands = n <= TUTORIAL.length ? [byKey.get(TUTORIAL[n - 1])!] : candidatesFor(n, 6);
    let bestD = Infinity;
    for (const e of cands) {
      const cand = generateLevel(n, e.key, `L${n}`);
      const d = distance(cand, n);
      if (d < bestD) {
        bestD = d;
        lv = cand;
      }
      if (d === 0) break;
    }
    if (!lv) throw new Error(`no level ${n}`);
    takeImage(lv.image);
    images.push(lv.image);
    const proof = solve(lv, { maxNodes: 50000 });
    if (!proof.solvable) throw new Error(`level ${n} not provably solvable`);
    levels.push(packLevel(lv));
    const s = lv.stats!;
    console.info(
      `L${n} t${lv.tier} ${lv.image} ${lv.w}x${lv.h} c${lv.palette.length} files${lv.files.length} docks${lv.docks} wagons${s.wagons} minD${s.minDocks} trap${s.trapRate} ${Math.round(performance.now() - t)}ms`,
    );
  }
  // Reserve of infinite levels (used if runtime generation is too slow or fails).
  const reserve = [];
  if (!only) {
    const fixed = new Set([...images, ...TUTORIAL]);
    const rest = data.images.filter((i) => !fixed.has(i.key));
    for (let i = 0; i < RESERVE; i++) {
      const n = FIXED_LEVELS + 1 + i;
      const tier = tierFor(n);
      const size = sizeFor(n, tier);
      const cands = rest.filter((e) => pickSize(e, size));
      const e = cands[i % cands.length];
      const lv = generateLevel(n, e.key, `R${i}`);
      reserve.push(packLevel(lv));
    }
  }
  if (!only) writeFileSync('src/content/levels.json', JSON.stringify({ levels, reserve }));
  console.info(`done in ${Math.round((performance.now() - t0) / 1000)}s`);
}

main();
