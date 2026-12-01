import { describe, expect, it, vi } from 'vitest';
import { ALL_SFX, renderSfx, type SfxEnv } from './sfx.ts';
import { MusicEngine } from './music.ts';
import { AudioManager } from './audio.ts';

/** Minimal strict fake of the Web Audio API: validates every scheduled value. */
class FakeParam {
  value = 0;
  private check(v: number, t: number): void {
    if (!Number.isFinite(v) || !Number.isFinite(t) || t < 0) throw new Error(`bad automation ${v} @ ${t}`);
  }
  setValueAtTime(v: number, t: number): void { this.check(v, t); this.value = v; }
  linearRampToValueAtTime(v: number, t: number): void { this.check(v, t); }
  exponentialRampToValueAtTime(v: number, t: number): void {
    this.check(v, t);
    if (v <= 0) throw new Error('exponential ramp to non-positive value');
  }
  cancelScheduledValues(t: number): void { this.check(0, t); }
}

class FakeNode {
  connections = 0;
  connect(n: unknown): unknown { if (!n) throw new Error('connect to nothing'); this.connections++; return n; }
  disconnect(): void {}
}

class FakeSource extends FakeNode {
  frequency = new FakeParam();
  detune = new FakeParam();
  type = 'sine';
  buffer: unknown = null;
  started = false;
  start(t = 0, offset = 0): void {
    if (!Number.isFinite(t) || !Number.isFinite(offset) || offset < 0) throw new Error('bad start');
    this.started = true;
  }
  stop(t = 0): void { if (!Number.isFinite(t)) throw new Error('bad stop'); }
}

class FakeBuffer {
  duration: number;
  length: number;
  sampleRate: number;
  private data: Float32Array[];
  constructor(ch: number, length: number, sampleRate: number) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this.data = Array.from({ length: ch }, () => new Float32Array(length));
  }
  getChannelData(i: number): Float32Array { return this.data[i]; }
}

class FakeContext {
  currentTime = 0;
  sampleRate = 8000;
  state = 'running';
  destination = new FakeNode();
  sources: FakeSource[] = [];
  createGain() { return Object.assign(new FakeNode(), { gain: new FakeParam() }); }
  createOscillator() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
  createBiquadFilter() { return Object.assign(new FakeNode(), { type: 'lowpass', frequency: new FakeParam(), Q: new FakeParam() }); }
  createStereoPanner() { return Object.assign(new FakeNode(), { pan: new FakeParam() }); }
  createDelay() { return Object.assign(new FakeNode(), { delayTime: new FakeParam() }); }
  createConvolver() { return Object.assign(new FakeNode(), { buffer: null as unknown }); }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam(),
    });
  }
  createBuffer(ch: number, len: number, rate: number) { return new FakeBuffer(ch, len, rate); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

function env(ctx: FakeContext): SfxEnv {
  const c = ctx as unknown as AudioContext;
  return {
    ctx: c,
    out: c.createGain(),
    reverb: c.createGain(),
    noise: c.createBuffer(1, 16000, 8000),
    rootMidi: 60,
  };
}

describe('sfx graph (fake Web Audio)', () => {
  it('renders every sfx with valid automation', () => {
    const ctx = new FakeContext();
    for (const s of ALL_SFX) {
      for (const step of [0, 4, 9, 23]) {
        expect(() => renderSfx(env(ctx), s, 0.5, { step, pan: 0.3, volume: 0.8 })).not.toThrow();
      }
    }
    expect(ctx.sources.every((s) => s.started)).toBe(true);
  });
});

describe('music engine (fake Web Audio)', () => {
  it('schedules bars across a mood change without errors', () => {
    vi.useFakeTimers();
    try {
      const ctx = new FakeContext();
      const c = ctx as unknown as AudioContext;
      const e = env(ctx);
      const m = new MusicEngine(c, c.createGain(), c.createGain(), e.noise, 0);
      // Call the scheduler directly (tick swallows errors in production).
      const tick = (m as unknown as { scheduleStep(t: number): void }).scheduleStep.bind(m);
      for (let i = 0; i < 16 * 12; i++) tick(i * 0.2);
      m.setMood(5);
      for (let i = 0; i < 16 * 12; i++) tick(40 + i * 0.2);
      m.start();
      ctx.currentTime = 2;
      vi.advanceTimersByTime(1000);
      expect(m.isPlaying).toBe(true);
      m.stop();
      vi.advanceTimersByTime(3000);
      expect(m.isPlaying).toBe(false);
      m.dispose();
      expect(ctx.sources.length).toBeGreaterThan(100);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('AudioManager with a fake context', () => {
  it('unlocks, plays, rate-limits paint and runs music', () => {
    vi.useFakeTimers();
    const g = globalThis as { AudioContext?: unknown };
    const made: FakeContext[] = [];
    g.AudioContext = class extends FakeContext {
      constructor() { super(); made.push(this); }
    };
    try {
      const a = new AudioManager();
      a.play('click');
      expect(a.ready).toBe(false);
      a.unlock();
      a.unlock();
      expect(a.ready).toBe(true);
      const ctx = made[0];
      expect(made).toHaveLength(1);
      const before = ctx.sources.length;
      a.play('click');
      expect(ctx.sources.length).toBeGreaterThan(before);
      const n0 = ctx.sources.length;
      for (let i = 0; i < 50; i++) a.play('paint', { step: i });
      const perPaint = ctx.sources.length - n0;
      // Same instant: only one paint gets through.
      expect(perPaint).toBeGreaterThan(0);
      expect(perPaint).toBeLessThan(10);
      a.setMusicMood(2);
      a.startMusic();
      vi.advanceTimersByTime(500);
      a.setMusicMood(7);
      a.setSuspended(true);
      vi.advanceTimersByTime(200);
      expect(ctx.state).toBe('suspended');
      const n1 = ctx.sources.length;
      a.play('win');
      expect(ctx.sources.length).toBe(n1);
      a.setSuspended(false);
      expect(ctx.state).toBe('running');
      a.stopMusic();
      a.setMusicEnabled(false);
      a.setSfxEnabled(false);
      a.play('coin');
      vi.advanceTimersByTime(3000);
    } finally {
      delete g.AudioContext;
      vi.useRealTimers();
    }
  });
});
