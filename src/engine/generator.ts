/**
 * Level generator. Builds a wagon sequence that provably paints the picture
 * (each wagon empties during a solo lap), deals it into files, then adds
 * difficulty (out-of-order wagons, mystery, chains, double coats) while
 * checking with the solver that the level stays winnable.
 */
import { Game, geometryFor, simulateSoloLap } from './game.ts';
import { Rng } from './rng.ts';
import { solve, trapRate, minDocks } from './solver.ts';
import type { LevelDef, Tier, WagonDef } from './types.ts';

export interface GenImage {
  key: string;
  w: number;
  h: number;
  palette: string[];
  cells: number[];
}

export interface GenParams {
  seed: number;
  tier: Tier;
  files: number;
  docks: number;
  railCap: number;
  /** Number of out-of-order wagons to try to introduce. */
  disorder: number;
  /** Gaussian shuffle strength of the wagon order (in wagons). */
  noise: number;
  mystery: number;
  links: number;
  double: boolean;
  /** Preferred wagon sizes. */
  sizes: number[];
  /** Solver node budget. */
  maxNodes?: number;
  /** Measure min docks + trap rate (slow, build time only). */
  measure?: boolean;
}

export const DEFAULT_SIZES = [4, 5, 6, 8, 10, 12, 15, 20];

/** Picks which colour (if any) gets double-coat cells. */
function pickDoubleColor(img: GenImage, rng: Rng): number {
  const counts = img.palette.map(() => 0);
  for (const c of img.cells) if (c >= 0) counts[c]++;
  const total = counts.reduce((a, b) => a + b, 0);
  const cands = counts
    .map((n, i) => ({ n, i }))
    .filter((x) => x.n >= 4 && x.n <= total * 0.35)
    .map((x) => x.i);
  return cands.length ? rng.pick(cands) : -1;
}

/** Reference sequence: every wagon fully empties during a solo lap. */
export function referenceSequence(
  img: GenImage,
  coats: number[] | undefined,
  rng: Rng,
  sizes: number[],
): WagonDef[] {
  const geo = geometryFor(img.w, img.h);
  const n = img.w * img.h;
  const color = new Int8Array(n);
  const need = new Uint8Array(n);
  const remaining = img.palette.map(() => 0);
  for (let i = 0; i < n; i++) {
    color[i] = img.cells[i];
    if (img.cells[i] >= 0) {
      need[i] = coats ? Math.max(1, coats[i]) : 1;
      remaining[img.cells[i]] += need[i];
    }
  }
  const paint = new Uint8Array(n);
  const seq: WagonDef[] = [];
  let left = remaining.reduce((a, b) => a + b, 0);
  let lastColor = -1;
  let guard = 0;
  while (left > 0 && guard++ < 5000) {
    const caps = img.palette.map((_, c) =>
      remaining[c] > 0 ? simulateSoloLap(geo, color, need, paint.slice(), c, 1e9) : 0,
    );
    // weight: bigger exposure is more natural; avoid repeating the same colour
    const weights = caps.map((cap, c) => (cap <= 0 ? 0 : Math.pow(cap, 1.3) * (c === lastColor ? 0.35 : 1)));
    const tw = weights.reduce((a, b) => a + b, 0);
    if (tw <= 0) break;
    let r = rng.next() * tw;
    let c = 0;
    for (; c < weights.length; c++) {
      r -= weights[c];
      if (r <= 0) break;
    }
    if (c >= weights.length) c = weights.length - 1;
    const cap = caps[c];
    const rem = remaining[c];
    let d: number;
    const maxSize = sizes[sizes.length - 1];
    if (rem <= cap && rem <= maxSize && (rem >= sizes[0] || rem === cap || rng.chance(0.7))) d = rem;
    else {
      const ok = sizes.filter((s) => s <= cap && s <= rem && rem - s !== 1 && rem - s !== 2);
      if (ok.length) {
        // bias towards larger sizes
        d = ok[Math.min(ok.length - 1, Math.floor(Math.sqrt(rng.next()) * ok.length))];
      } else d = Math.min(cap, rem);
    }
    const used = simulateSoloLap(geo, color, need, paint, c, d);
    if (used !== d) throw new Error('reference sequence mismatch');
    seq.push({ color: c, drops: d });
    remaining[c] -= d;
    left -= d;
    lastColor = c;
  }
  if (left > 0) throw new Error('reference sequence incomplete');
  // merge tiny consecutive same-colour wagons when possible is not needed: solo laps verified
  return seq;
}

function deal(seq: WagonDef[], nFiles: number, rng: Rng, noise: number): WagonDef[][] {
  const files: WagonDef[][] = Array.from({ length: nFiles }, () => []);
  // Noisy order: each wagon is shifted by a gaussian amount (in wagons).
  const keyed = seq.map((w, i) => {
    const g = Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
    return { w, k: i + g * noise };
  });
  keyed.sort((a, b) => a.k - b.k);
  for (const { w } of keyed) {
    const minLen = Math.min(...files.map((f) => f.length));
    const short = files.map((f, i) => ({ f, i })).filter((x) => x.f.length <= minLen + 1);
    const pick = rng.chance(0.75) ? rng.pick(short).i : rng.int(nFiles);
    files[pick].push({ ...w });
  }
  return files;
}

function cloneFiles(files: WagonDef[][]): WagonDef[][] {
  return files.map((f) => f.map((w) => ({ ...w })));
}

export function buildLevel(img: GenImage, id: string, p: GenParams): LevelDef | null {
  const rng = new Rng(p.seed);
  let coats: number[] | undefined;
  if (p.double) {
    const dc = pickDoubleColor(img, rng);
    if (dc >= 0) coats = img.cells.map((c) => (c < 0 ? 0 : c === dc ? 2 : 1));
  }
  const seq = referenceSequence(img, coats, rng, p.sizes);
  const base: LevelDef = {
    id,
    image: img.key,
    w: img.w,
    h: img.h,
    palette: img.palette.slice(),
    cells: img.cells.slice(),
    coats,
    files: deal(seq, p.files, rng, p.noise),
    docks: p.docks,
    railCap: p.railCap,
    tier: p.tier,
  };
  const maxNodes = p.maxNodes ?? 4000;
  const solvable = (lv: LevelDef) => solve(lv, { maxNodes }).solvable;
  const solvableTight = (lv: LevelDef) =>
    // keep a safety margin: still solvable with one dock less (except when docks are few)
    solve({ ...lv, docks: Math.max(1, lv.docks - Math.max(0, 2 - p.tier)) }, { maxNodes }).solvable;

  // Disorder: move later wagons forward in their file.
  let level = base;
  let attempts = 0;
  let added = 0;
  while (added < p.disorder && attempts < p.disorder * 4 + 4) {
    attempts++;
    const files = cloneFiles(level.files);
    const fi = rng.int(files.length);
    const f = files[fi];
    if (f.length < 3) continue;
    const from = rng.range(2, f.length - 1);
    const to = rng.range(0, Math.min(from - 1, 3));
    const [w] = f.splice(from, 1);
    f.splice(to, 0, w);
    const cand = { ...level, files };
    if (solvableTight(cand)) {
      level = cand;
      added++;
    }
  }

  // Chains between wagons of adjacent files at similar depth.
  let linkId = 1;
  let tries = 0;
  let linked = 0;
  while (linked < p.links && tries++ < p.links * 6 + 4 && level.files.length > 1) {
    const files = cloneFiles(level.files);
    const a = rng.int(files.length - 1);
    const b = a + 1;
    const ia = rng.range(1, Math.max(1, Math.min(files[a].length - 1, 5)));
    const ib = Math.max(0, Math.min(files[b].length - 1, ia + rng.range(-1, 1)));
    const wa = files[a][ia];
    const wb = files[b][ib];
    if (!wa || !wb || wa.link !== undefined || wb.link !== undefined) continue;
    wa.link = linkId;
    wb.link = linkId;
    const cand = { ...level, files };
    if (solvable(cand)) {
      level = cand;
      linkId++;
      linked++;
    }
  }

  // Mystery wagons (never the initial heads).
  if (p.mystery > 0) {
    const files = cloneFiles(level.files);
    const spots: WagonDef[] = [];
    files.forEach((f) => f.forEach((w, i) => i > 0 && w.link === undefined && spots.push(w)));
    rng.shuffle(spots);
    spots.slice(0, p.mystery).forEach((w) => (w.mystery = true));
    level = { ...level, files };
  }

  const final = solve(level, { maxNodes: maxNodes * 2 });
  if (!final.solvable) return null;
  if (p.noise > 0 && !solvableTight(level)) return null;
  const cells = level.cells.filter((c) => c >= 0).length;
  const wagons = level.files.reduce((s, f) => s + f.length, 0);
  if (p.measure) {
    const md = minDocks(level, maxNodes);
    const tr = trapRate(level, 30, p.seed);
    const score = tr * 60 + (md / Math.max(1, level.docks)) * 25 + Math.min(15, wagons / 4);
    level.stats = { wagons, cells, minDocks: md, trapRate: Math.round(tr * 100) / 100, score: Math.round(score) };
  } else {
    level.stats = { wagons, cells, minDocks: -1, trapRate: -1, score: -1 };
  }
  return level;
}

/** Sanity check used by tests: totals per colour equal the coats per colour. */
export function checkConservation(level: LevelDef): boolean {
  const g = new Game(level);
  const drops = level.palette.map(() => 0);
  for (const f of level.files) for (const w of f) drops[w.color] += w.drops;
  return drops.every((d, c) => d === g.colorRemaining[c]);
}
