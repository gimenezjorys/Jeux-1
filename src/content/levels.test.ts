import { describe, expect, it } from 'vitest';
import levelsJson from './levels.json';
import { unpackLevel, packLevel, type PackedLevel } from './levelCodec.ts';
import { solve, replay } from '../engine/solver.ts';
import { checkConservation } from '../engine/generator.ts';
import { getLevel, dailyLevel } from './levels.ts';
import { tierFor, MYSTERY_FROM, DOUBLE_FROM, LINKS_FROM } from './progression.ts';

const data = levelsJson as unknown as { levels: PackedLevel[]; reserve: PackedLevel[] };
const levels = data.levels.map(unpackLevel);
const reserve = data.reserve.map(unpackLevel);

describe('fixed levels', () => {
  it('there are exactly 100, with unique pictures', () => {
    expect(levels.length).toBe(100);
    expect(new Set(levels.map((l) => l.image)).size).toBe(100);
  });

  it('every level and reserve level is provably solvable', () => {
    for (const l of [...levels, ...reserve]) {
      const r = solve(l, { maxNodes: 60000 });
      expect(r.solvable, l.id).toBe(true);
      expect(replay(l, r.moves).status, l.id).toBe('won');
    }
  });

  it('respects the content rules', () => {
    levels.forEach((l, i) => {
      const n = i + 1;
      expect(checkConservation(l), l.id).toBe(true);
      expect(Math.max(l.w, l.h)).toBeGreaterThanOrEqual(10);
      expect(Math.max(l.w, l.h)).toBeLessThanOrEqual(32);
      expect(l.palette.length).toBeGreaterThanOrEqual(2);
      expect(l.palette.length).toBeLessThanOrEqual(8);
      expect(l.files.length).toBeGreaterThanOrEqual(2);
      expect(l.files.length).toBeLessThanOrEqual(4);
      expect(l.tier).toBe(tierFor(n));
      for (const f of l.files) for (const w of f) expect(w.drops).toBeGreaterThan(0);
      if (n === 1) expect(l.palette.length, l.id).toBe(2);
      if (n === 2 || n === 3) expect(l.stats!.minDocks, l.id).toBeGreaterThanOrEqual(1);
      const mystery = l.files.some((f) => f.some((w) => w.mystery));
      const double = !!l.coats?.some((k) => k > 1);
      const links = l.files.some((f) => f.some((w) => w.link !== undefined));
      if (n < MYSTERY_FROM) expect(mystery, l.id).toBe(false);
      if (n < DOUBLE_FROM) expect(double, l.id).toBe(false);
      if (n < LINKS_FROM) expect(links, l.id).toBe(false);
      if (n === MYSTERY_FROM) expect(mystery).toBe(true);
      if (n === DOUBLE_FROM) expect(double).toBe(true);
      if (n === LINKS_FROM) expect(links).toBe(true);
    });
  });

  it('has a hard badge every 5 levels and very hard every 10', () => {
    expect(levels[9].tier).toBe(3);
    expect(levels[14].tier).toBe(2);
    expect(levels.slice(0, 3).every((l) => l.tier === 0)).toBe(true);
  });

  it('round-trips through the codec', () => {
    for (const l of levels.slice(0, 10)) expect(unpackLevel(packLevel(l))).toEqual(l);
  });
});

describe('infinite levels and daily challenge', () => {
  it('generates solvable infinite levels quickly, deterministically', async () => {
    for (const n of [101, 102, 117, 150, 233, 999]) {
      const t = performance.now();
      const a = await getLevel(n);
      const dt = performance.now() - t;
      expect(dt, `level ${n}`).toBeLessThan(1500); // generous for CI; runtime budget is 200 ms with fallback
      expect(solve(a, { maxNodes: 60000 }).solvable, `level ${n}`).toBe(true);
      const b = await getLevel(n);
      expect(b.files).toEqual(a.files);
    }
  });

  it('daily level is the same for a date and differs between dates', async () => {
    const a = await dailyLevel('2026-12-01');
    const b = await dailyLevel('2026-12-01');
    const c = await dailyLevel('2026-12-02');
    expect(a.files).toEqual(b.files);
    expect(a.image + JSON.stringify(a.files)).not.toBe(c.image + JSON.stringify(c.files));
    expect(solve(a, { maxNodes: 60000 }).solvable).toBe(true);
  });
});
