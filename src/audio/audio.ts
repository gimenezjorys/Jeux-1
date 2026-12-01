import type { PlayOptions, Sfx } from './types.ts';
import { renderSfx, SFX_DURATION, type SfxEnv } from './sfx.ts';
import { MusicEngine, moodFor, mulberry32 } from './music.ts';

export type { PlayOptions, Sfx } from './types.ts';

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

function findAudioContext(): AudioContextCtor | null {
  const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/** Minimum spacing between two 'paint' sounds (max ~30 per second). */
const PAINT_MIN_INTERVAL = 1 / 30;
/** Maximum simultaneous 'paint' voices. */
const PAINT_MAX_VOICES = 6;
/** Maximum simultaneous SFX voices overall. */
const MAX_VOICES = 24;

const MASTER_LEVEL = 0.85;
const SFX_LEVEL = 0.6;
const MUSIC_LEVEL = 0.2;

function swallow(p: unknown): void {
  if (p && typeof (p as Promise<unknown>).catch === 'function') (p as Promise<unknown>).catch(() => undefined);
}

/** Deterministic stereo impulse response for a soft room/plate reverb. */
function makeImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    const r = mulberry32(0xa11ce + ch * 977);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      // Lowpassed noise: darker, warmer tail.
      lp += ((r() * 2 - 1) - lp) * 0.35;
      const fadeIn = Math.min(1, i / (rate * 0.01));
      data[i] = lp * Math.pow(1 - x, decay) * fadeIn;
    }
  }
  return buf;
}

function makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  const r = mulberry32(0xb0b);
  for (let i = 0; i < len; i++) data[i] = r() * 2 - 1;
  return buf;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  sfx: GainNode;
  music: GainNode;
  sfxWet: GainNode;
  musicWet: GainNode;
  noise: AudioBuffer;
}

/**
 * Synthesised audio (Web Audio API only). Every method is a safe no-op when no
 * AudioContext exists (SSR, tests, very old browsers) and never throws.
 */
export class AudioManager {
  private graph: Graph | null = null;
  private failed = false;
  private sfxOn = true;
  private musicOn = true;
  private suspended = false;
  private musicWanted = false;
  private chapter = 0;
  private engine: MusicEngine | null = null;
  private lastPaint = -1;
  private paintEnds: number[] = [];
  private voiceEnds: number[] = [];

  /** True once an AudioContext exists. */
  get ready(): boolean {
    return this.graph !== null;
  }

  get sfxEnabled(): boolean {
    return this.sfxOn;
  }

  get musicEnabled(): boolean {
    return this.musicOn;
  }

  /** Create / resume the AudioContext. Call from a user gesture; safe to call many times. */
  unlock(): void {
    try {
      const g = this.ensureGraph();
      if (!g) return;
      if (!this.suspended && g.ctx.state !== 'running') swallow(g.ctx.resume());
      this.syncMusic();
    } catch {
      // Audio is optional.
    }
  }

  setSfxEnabled(on: boolean): void {
    this.sfxOn = !!on;
    this.rampBus('sfx');
  }

  setMusicEnabled(on: boolean): void {
    this.musicOn = !!on;
    this.rampBus('music');
    this.syncMusic();
  }

  /** Hard mute of everything (ad playing, hidden tab). Suspends the context to save CPU. */
  setSuspended(on: boolean): void {
    this.suspended = !!on;
    const g = this.graph;
    if (!g) return;
    try {
      const now = g.ctx.currentTime;
      const p = g.master.gain;
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      if (this.suspended) {
        p.linearRampToValueAtTime(0, now + 0.05);
        const ctx = g.ctx;
        setTimeout(() => {
          if (this.suspended && ctx.state === 'running') swallow(ctx.suspend());
        }, 80);
      } else {
        p.linearRampToValueAtTime(MASTER_LEVEL, now + 0.3);
        if (g.ctx.state !== 'running') swallow(g.ctx.resume());
      }
    } catch {
      // ignore
    }
  }

  play(s: Sfx, opts?: PlayOptions): void {
    if (!this.sfxOn || this.suspended) return;
    const g = this.graph;
    if (!g || g.ctx.state !== 'running') return;
    try {
      const now = g.ctx.currentTime;
      this.voiceEnds = this.voiceEnds.filter((e) => e > now);
      if (this.voiceEnds.length >= MAX_VOICES) return;
      if (s === 'paint') {
        if (now - this.lastPaint < PAINT_MIN_INTERVAL) return;
        this.paintEnds = this.paintEnds.filter((e) => e > now);
        if (this.paintEnds.length >= PAINT_MAX_VOICES) return;
        this.lastPaint = now;
        this.paintEnds.push(now + SFX_DURATION.paint);
      }
      this.voiceEnds.push(now + SFX_DURATION[s]);
      const volume = clamp(opts?.volume ?? 1, 0, 1);
      const pan = clamp(opts?.pan ?? 0, -1, 1);
      const step = opts?.step ?? 0;
      const env: SfxEnv = { ctx: g.ctx, out: g.sfx, reverb: g.sfxWet, noise: g.noise, rootMidi: moodFor(this.chapter).root };
      renderSfx(env, s, now + 0.005, { step, pan, volume });
    } catch {
      // Never let a sound break the game.
    }
  }

  startMusic(): void {
    this.musicWanted = true;
    this.syncMusic();
  }

  stopMusic(): void {
    this.musicWanted = false;
    this.syncMusic();
  }

  /** Chapter 0..9 changes key, scale, tempo and timbre a little, with a crossfade. */
  setMusicMood(chapter: number): void {
    this.chapter = Number.isFinite(chapter) ? Math.max(0, Math.floor(chapter)) : 0;
    try {
      this.engine?.setMood(this.chapter);
    } catch {
      // ignore
    }
  }

  private syncMusic(): void {
    const g = this.graph;
    if (!g) return;
    try {
      const want = this.musicWanted && this.musicOn;
      if (want) {
        if (!this.engine) this.engine = new MusicEngine(g.ctx, g.music, g.musicWet, g.noise, this.chapter);
        else this.engine.setMood(this.chapter);
        if (!this.engine.isPlaying) this.engine.start();
      } else if (this.engine?.isPlaying) {
        this.engine.stop();
      }
    } catch {
      // ignore
    }
  }

  private rampBus(which: 'sfx' | 'music'): void {
    const g = this.graph;
    if (!g) return;
    try {
      const on = which === 'sfx' ? this.sfxOn : this.musicOn;
      const level = which === 'sfx' ? SFX_LEVEL : MUSIC_LEVEL;
      const now = g.ctx.currentTime;
      const ramp = (p: AudioParam, target: number): void => {
        p.cancelScheduledValues(now);
        p.setValueAtTime(p.value, now);
        p.linearRampToValueAtTime(target, now + 0.25);
      };
      ramp((which === 'sfx' ? g.sfx : g.music).gain, on ? level : 0);
      ramp((which === 'sfx' ? g.sfxWet : g.musicWet).gain, on ? level : 0);
    } catch {
      // ignore
    }
  }

  private ensureGraph(): Graph | null {
    if (this.graph || this.failed) return this.graph;
    const Ctor = findAudioContext();
    if (!Ctor) {
      this.failed = true;
      return null;
    }
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });

      const master = ctx.createGain();
      master.gain.value = this.suspended ? 0 : MASTER_LEVEL;

      // Gentle glue compressor, then a brick-wall-ish limiter.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 12;
      comp.ratio.value = 3;
      comp.attack.value = 0.01;
      comp.release.value = 0.25;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.1;
      // Take the edge off any brightness.
      const warmth = ctx.createBiquadFilter();
      warmth.type = 'lowpass';
      warmth.frequency.value = 9000;
      warmth.Q.value = 0.5;

      master.connect(warmth);
      warmth.connect(comp);
      comp.connect(limiter);
      limiter.connect(ctx.destination);

      const convolver = ctx.createConvolver();
      convolver.buffer = makeImpulse(ctx, 2.6, 3.2);
      const reverbIn = ctx.createGain();
      reverbIn.gain.value = 1;
      const reverbOut = ctx.createGain();
      reverbOut.gain.value = 0.5;
      reverbIn.connect(convolver);
      convolver.connect(reverbOut);
      reverbOut.connect(master);

      const sfx = ctx.createGain();
      sfx.gain.value = this.sfxOn ? SFX_LEVEL : 0;
      sfx.connect(master);
      const music = ctx.createGain();
      music.gain.value = this.musicOn ? MUSIC_LEVEL : 0;
      music.connect(master);

      // Each bus has its own reverb send at the bus level, muted with it so no tail leaks.
      const sfxWet = ctx.createGain();
      sfxWet.gain.value = this.sfxOn ? SFX_LEVEL : 0;
      sfxWet.connect(reverbIn);
      const musicWet = ctx.createGain();
      musicWet.gain.value = this.musicOn ? MUSIC_LEVEL : 0;
      musicWet.connect(reverbIn);

      this.graph = { ctx, master, sfx, music, sfxWet, musicWet, noise: makeNoise(ctx, 2) };
      if (this.suspended) swallow(ctx.suspend());
      return this.graph;
    } catch {
      this.failed = true;
      this.graph = null;
      return null;
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo > 0 ? lo : hi < 0 ? hi : 0;
  return Math.max(lo, Math.min(hi, v));
}

export const audio = new AudioManager();
