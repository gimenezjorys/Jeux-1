/** Compact JSON encoding of LevelDef (used for levels.json). */
import type { LevelDef, Tier, WagonDef } from '../engine/types.ts';

/** [color, drops, mystery(0/1)?, link?] */
export type PackedWagon = [number, number] | [number, number, number] | [number, number, number, number];

export interface PackedLevel {
  id: string;
  img: string;
  w: number;
  h: number;
  p: string[];
  c: string;
  /** Coats: string of '1'/'2' per non-empty-agnostic cell, omitted when all 1. */
  k?: string;
  f: PackedWagon[][];
  d: number;
  r: number;
  t: Tier;
  s?: [number, number, number, number, number];
}

export function packLevel(l: LevelDef): PackedLevel {
  const c = l.cells.map((v) => (v < 0 ? '.' : String.fromCharCode(97 + v))).join('');
  const out: PackedLevel = {
    id: l.id,
    img: l.image,
    w: l.w,
    h: l.h,
    p: l.palette,
    c,
    f: l.files.map((f) =>
      f.map((w): PackedWagon => {
        if (w.link !== undefined) return [w.color, w.drops, w.mystery ? 1 : 0, w.link];
        if (w.mystery) return [w.color, w.drops, 1];
        return [w.color, w.drops];
      }),
    ),
    d: l.docks,
    r: l.railCap,
    t: l.tier,
  };
  if (l.coats && l.coats.some((k) => k > 1)) out.k = l.coats.map((k) => String(Math.max(1, k))).join('');
  if (l.stats) out.s = [l.stats.wagons, l.stats.cells, l.stats.minDocks, l.stats.trapRate, l.stats.score];
  return out;
}

export function unpackLevel(p: PackedLevel): LevelDef {
  const cells: number[] = [];
  for (let i = 0; i < p.c.length; i++) {
    const ch = p.c.charCodeAt(i);
    cells.push(ch === 46 ? -1 : ch - 97);
  }
  const files: WagonDef[][] = p.f.map((f) =>
    f.map((w) => {
      const d: WagonDef = { color: w[0], drops: w[1] };
      if (w[2]) d.mystery = true;
      if (w[3] !== undefined) d.link = w[3];
      return d;
    }),
  );
  const l: LevelDef = {
    id: p.id,
    image: p.img,
    w: p.w,
    h: p.h,
    palette: p.p,
    cells,
    files,
    docks: p.d,
    railCap: p.r,
    tier: p.t,
  };
  if (p.k) l.coats = Array.from(p.k, (ch, i) => (cells[i] < 0 ? 0 : Number(ch)));
  if (p.s) l.stats = { wagons: p.s[0], cells: p.s[1], minDocks: p.s[2], trapRate: p.s[3], score: p.s[4] };
  return l;
}
