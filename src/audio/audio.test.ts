import { describe, expect, it } from 'vitest';
import { AudioManager, audio } from './audio.ts';
import { ALL_SFX, paintBaseMidi, pentatonicMidi } from './sfx.ts';
import { MOODS, PROGRESSIONS, chordTones, moodFor, mulberry32 } from './music.ts';
import type { Sfx } from './types.ts';

describe('audio without AudioContext', () => {
  it('has no AudioContext in the Node test environment', () => {
    expect((globalThis as { AudioContext?: unknown }).AudioContext).toBeUndefined();
  });

  it('plays every sfx without throwing', () => {
    const a = new AudioManager();
    expect(() => a.unlock()).not.toThrow();
    for (const s of ALL_SFX) {
      expect(() => a.play(s)).not.toThrow();
      expect(() => a.play(s, { step: 7, pan: -0.5, volume: 0.5 })).not.toThrow();
      expect(() => audio.play(s, { step: Number.NaN, pan: 9, volume: -1 })).not.toThrow();
    }
    expect(a.ready).toBe(false);
  });

  it('lists every Sfx exactly once', () => {
    const expected: Record<Sfx, true> = {
      click: true, tap: true, launch: true, paint: true, empty: true, dock: true, error: true, reveal: true,
      colorDone: true, win: true, lose: true, coin: true, booster: true, unlock: true, whoosh: true,
    };
    expect([...ALL_SFX].sort()).toEqual(Object.keys(expected).sort());
  });

  it('all other methods are safe no-ops', () => {
    const a = new AudioManager();
    expect(() => {
      a.setSfxEnabled(false);
      a.setMusicEnabled(false);
      a.setSuspended(true);
      a.startMusic();
      a.setMusicMood(3);
      a.setMusicMood(42);
      a.stopMusic();
      a.setSuspended(false);
      a.setMusicEnabled(true);
      a.setSfxEnabled(true);
      for (let i = 0; i < 100; i++) a.play('paint', { step: i });
      a.unlock();
      a.unlock();
    }).not.toThrow();
  });
});

describe('music & scales', () => {
  it('paint steps rise through a pentatonic scale and wrap every 2 octaves', () => {
    const notes = Array.from({ length: 10 }, (_, i) => pentatonicMidi(i, 72));
    expect(notes).toEqual([72, 74, 76, 79, 81, 84, 86, 88, 91, 93]);
    expect(pentatonicMidi(10, 72)).toBe(72);
    expect(pentatonicMidi(-3, 72)).toBe(72);
    expect(paintBaseMidi(60)).toBe(72);
    expect(paintBaseMidi(67)).toBe(67);
  });

  it('has 10 moods within tempo range and only consonant chords', () => {
    expect(MOODS).toHaveLength(10);
    for (const m of MOODS) {
      expect(m.bpm).toBeGreaterThanOrEqual(70);
      expect(m.bpm).toBeLessThanOrEqual(85);
      for (const p of PROGRESSIONS) {
        for (const deg of p) {
          const [r, third, fifth] = chordTones(m.scale, deg, false);
          expect(fifth - r).toBe(7);
          expect([3, 4]).toContain(third - r);
        }
      }
    }
    expect(moodFor(12)).toBe(MOODS[2]);
  });

  it('seeded rng is deterministic', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
  });
});
