import { midiToFreq } from './sfx.ts';

/** Musical character of one chapter. */
export interface Mood {
  /** MIDI root of the key (pad register). */
  root: number;
  /** Scale intervals (7 notes). */
  scale: readonly number[];
  bpm: number;
  padWave: OscillatorType;
  /** Pad lowpass cutoff in Hz (warmth). */
  padCutoff: number;
  pluckWave: OscillatorType;
  pluckDecay: number;
  /** Probability of adding a 7th to a chord (lo-fi colour). */
  seventh: number;
  hat: number;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];

/** One mood per chapter (0..9): small changes of key, scale, tempo and timbre. */
export const MOODS: readonly Mood[] = [
  { root: 60, scale: MAJOR, bpm: 76, padWave: 'triangle', padCutoff: 1300, pluckWave: 'sine', pluckDecay: 0.7, seventh: 0.35, hat: 1 },
  { root: 65, scale: MAJOR, bpm: 78, padWave: 'triangle', padCutoff: 1500, pluckWave: 'triangle', pluckDecay: 0.55, seventh: 0.4, hat: 1 },
  { root: 55, scale: MIXOLYDIAN, bpm: 80, padWave: 'sawtooth', padCutoff: 900, pluckWave: 'sine', pluckDecay: 0.6, seventh: 0.5, hat: 1.1 },
  { root: 62, scale: MAJOR, bpm: 74, padWave: 'triangle', padCutoff: 1200, pluckWave: 'sine', pluckDecay: 0.85, seventh: 0.3, hat: 0.8 },
  { root: 57, scale: MAJOR, bpm: 72, padWave: 'sawtooth', padCutoff: 800, pluckWave: 'triangle', pluckDecay: 0.6, seventh: 0.55, hat: 0.9 },
  { root: 63, scale: MAJOR, bpm: 82, padWave: 'triangle', padCutoff: 1600, pluckWave: 'sine', pluckDecay: 0.5, seventh: 0.35, hat: 1.2 },
  { root: 58, scale: MIXOLYDIAN, bpm: 75, padWave: 'triangle', padCutoff: 1100, pluckWave: 'triangle', pluckDecay: 0.65, seventh: 0.6, hat: 1 },
  { root: 64, scale: MAJOR, bpm: 84, padWave: 'sawtooth', padCutoff: 1000, pluckWave: 'sine', pluckDecay: 0.45, seventh: 0.4, hat: 1.2 },
  { root: 61, scale: MAJOR, bpm: 70, padWave: 'triangle', padCutoff: 1250, pluckWave: 'sine', pluckDecay: 0.9, seventh: 0.45, hat: 0.7 },
  { root: 59, scale: MIXOLYDIAN, bpm: 79, padWave: 'sawtooth', padCutoff: 950, pluckWave: 'triangle', pluckDecay: 0.6, seventh: 0.5, hat: 1 },
];

export function moodFor(chapter: number): Mood {
  const i = Number.isFinite(chapter) ? Math.floor(chapter) : 0;
  return MOODS[((i % MOODS.length) + MOODS.length) % MOODS.length];
}

/**
 * Chord progressions as scale degrees (0 = I). Degree 2 (iii) is avoided because it is
 * diminished in mixolydian; all others are major or minor triads in both scales.
 */
export const PROGRESSIONS: readonly (readonly number[])[] = [
  [0, 5, 3, 4], // I vi IV V
  [0, 4, 5, 3], // I V vi IV
  [5, 3, 0, 4], // vi IV I V
  [0, 5, 1, 4], // I vi ii V
  [3, 0, 4, 5], // IV I V vi
  [0, 3, 5, 4], // I IV vi V
  [3, 4, 0, 0], // IV V I I
  [0, 1, 3, 0], // I ii IV I
];

/** Small deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Scale note `degree` (may exceed 7 or be negative) as a MIDI offset from the root. */
export function scaleNote(scale: readonly number[], degree: number): number {
  const n = scale.length;
  const oct = Math.floor(degree / n);
  return oct * 12 + scale[((degree % n) + n) % n];
}

/** Chord tones (MIDI offsets from root) stacked in thirds on a scale degree. */
export function chordTones(scale: readonly number[], degree: number, seventh: boolean): number[] {
  const tones = [0, 2, 4].map((k) => scaleNote(scale, degree + k));
  if (seventh) tones.push(scaleNote(scale, degree + 6));
  return tones;
}

const LOOKAHEAD_MS = 100;
const SCHEDULE_AHEAD = 0.3;
const STEPS_PER_BAR = 16;

/** Gentle generative lo-fi loop driven by a lookahead scheduler. */
export class MusicEngine {
  private readonly ctx: AudioContext;
  private readonly noise: AudioBuffer;
  private readonly out: GainNode;
  private readonly delayIn: GainNode;
  private readonly delay: DelayNode;
  private bus: GainNode;
  private mood: Mood;
  private chapter: number;
  private rng: () => number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private nextTime = 0;
  private step = 0;
  private bar = 0;
  private progression: readonly number[] = PROGRESSIONS[0];
  private chord: number[] = [];
  private density = 0.5;
  private arpIndex = 2;
  private sparseBar = false;
  private playing = false;

  constructor(ctx: AudioContext, dest: AudioNode, reverb: AudioNode, noise: AudioBuffer, chapter: number) {
    this.ctx = ctx;
    this.noise = noise;
    this.chapter = chapter;
    this.mood = moodFor(chapter);
    this.rng = mulberry32(0x5eed + chapter * 7919);

    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    const send = ctx.createGain();
    send.gain.value = 0.45;
    this.out.connect(send);
    send.connect(reverb);

    // Feedback delay (dotted eighth) for the plucks.
    this.delayIn = ctx.createGain();
    this.delayIn.gain.value = 0.35;
    const delay = ctx.createDelay(2);
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1800;
    this.delayIn.connect(delay);
    delay.connect(tone);
    tone.connect(fb);
    fb.connect(delay);
    tone.connect(this.out);
    this.delay = delay;
    this.setDelayTime();

    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.bus.connect(this.out);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  start(): void {
    const now = this.ctx.currentTime;
    if (this.stopTimer !== null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(1, now + 3);
    if (this.timer === null) {
      this.nextTime = now + 0.1;
      this.timer = setInterval(() => this.tick(), LOOKAHEAD_MS);
      this.tick();
    }
    this.playing = true;
  }

  stop(fade = 1.5): void {
    if (!this.playing) return;
    this.playing = false;
    const now = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + fade);
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => {
      this.stopTimer = null;
      if (this.timer !== null) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }, fade * 1000 + 200);
  }

  /** Change chapter mood with a crossfade (no-op if it is the same mood). */
  setMood(chapter: number, fade = 3): void {
    if (moodFor(chapter) === this.mood) return;
    this.chapter = chapter;
    this.mood = moodFor(chapter);
    this.rng = mulberry32(0x5eed + chapter * 7919 + this.bar);
    this.setDelayTime();
    const now = this.ctx.currentTime;
    const old = this.bus;
    old.gain.cancelScheduledValues(now);
    old.gain.setValueAtTime(old.gain.value, now);
    old.gain.linearRampToValueAtTime(0, now + fade);
    setTimeout(() => old.disconnect(), (fade + 6) * 1000);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(1, now + fade);
    bus.connect(this.out);
    this.bus = bus;
    // Start a fresh phrase on the next bar in the new key.
    this.step = 0;
    this.bar = 0;
  }

  get currentChapter(): number {
    return this.chapter;
  }

  dispose(): void {
    if (this.timer !== null) clearInterval(this.timer);
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    this.timer = null;
    this.stopTimer = null;
    this.playing = false;
    this.out.disconnect();
  }

  private setDelayTime(): void {
    const beat = 60 / this.mood.bpm;
    this.delay.delayTime.setValueAtTime(beat * 0.75, this.ctx.currentTime);
  }

  private tick(): void {
    try {
      const now = this.ctx.currentTime;
      // After a stall (throttled tab, suspended context), skip ahead instead of bursting.
      if (this.nextTime < now - 0.2) this.nextTime = now + 0.05;
      while (this.nextTime < now + SCHEDULE_AHEAD) {
        this.scheduleStep(this.nextTime);
        this.nextTime += 60 / this.mood.bpm / 4;
      }
    } catch {
      // Never let a scheduling error escape the timer.
    }
  }

  private scheduleStep(t: number): void {
    const m = this.mood;
    const r = this.rng;
    const s = this.step;
    const sixteenth = 60 / m.bpm / 4;
    const barDur = sixteenth * STEPS_PER_BAR;

    if (s === 0) {
      if (this.bar % 4 === 0) {
        this.progression = PROGRESSIONS[Math.floor(r() * PROGRESSIONS.length)];
        this.density = 0.3 + r() * 0.4;
      }
      const degree = this.progression[this.bar % 4];
      this.chord = chordTones(m.scale, degree, r() < m.seventh);
      this.sparseBar = this.bar % 8 === 7 && r() < 0.6;
      this.pad(t, barDur + 0.6);
      this.bass(t, degree, barDur);
    }

    // Swing the off-beat eighths a little.
    const swing = s % 4 === 2 ? sixteenth * 0.28 : 0;
    const at = t + swing;

    if (s % 2 === 0) {
      const accent = s % 4 === 2 ? 1 : 0.55;
      if (r() < 0.85 * accent + 0.1) this.hat(at, accent * m.hat * (0.7 + r() * 0.3));
      const want = this.sparseBar ? this.density * 0.3 : this.density;
      if (r() < (s % 4 === 0 ? want + 0.15 : want)) this.arp(at);
    }

    this.step = (s + 1) % STEPS_PER_BAR;
    if (this.step === 0) this.bar++;
  }

  private pad(t: number, dur: number): void {
    const m = this.mood;
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.4;
    filter.frequency.setValueAtTime(m.padCutoff * 0.7, t);
    filter.frequency.linearRampToValueAtTime(m.padCutoff, t + dur * 0.5);
    filter.frequency.linearRampToValueAtTime(m.padCutoff * 0.75, t + dur);
    const g = ctx.createGain();
    const level = m.padWave === 'sawtooth' ? 0.035 : 0.05;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + 0.9);
    g.gain.setValueAtTime(level, t + dur - 1);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
    filter.connect(g);
    g.connect(this.bus);
    const lo = m.root - 7;
    for (const off of this.chord) {
      let n = m.root + off;
      while (n > lo + 14) n -= 12;
      while (n < lo) n += 12;
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = m.padWave;
        o.frequency.setValueAtTime(midiToFreq(n), t);
        o.detune.setValueAtTime(det, t);
        o.connect(filter);
        o.start(t);
        o.stop(t + dur + 0.7);
      }
    }
  }

  private bass(t: number, degree: number, dur: number): void {
    const m = this.mood;
    let n = m.root + scaleNote(m.scale, degree) - 12;
    while (n > 50) n -= 12;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(midiToFreq(n), t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.03, t + dur * 0.9);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private arp(t: number): void {
    const m = this.mood;
    const r = this.rng;
    // Gentle random walk over chord tones across two octaves.
    this.arpIndex += Math.floor(r() * 3) - 1;
    if (r() < 0.12) this.arpIndex += r() < 0.5 ? -2 : 2;
    const span = this.chord.length * 2;
    this.arpIndex = Math.max(0, Math.min(span - 1, this.arpIndex));
    const tone = this.chord[this.arpIndex % this.chord.length] + 12 * Math.floor(this.arpIndex / this.chord.length);
    let n = m.root + 12 + tone;
    if (r() < 0.15) n += scaleNote(m.scale, 1) - scaleNote(m.scale, 0); // passing note colour
    const ctx = this.ctx;
    const vel = 0.045 + r() * 0.025;
    const o = ctx.createOscillator();
    o.type = m.pluckWave;
    o.frequency.setValueAtTime(midiToFreq(n), t);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2800, t);
    f.frequency.exponentialRampToValueAtTime(900, t + m.pluckDecay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + m.pluckDecay);
    o.connect(f);
    f.connect(g);
    g.connect(this.bus);
    g.connect(this.delayIn);
    o.start(t);
    o.stop(t + m.pluckDecay + 0.05);
  }

  private hat(t: number, level: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(6500 + this.rng() * 1500, t);
    const g = ctx.createGain();
    const dur = 0.05 + this.rng() * 0.05;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.018 * level, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.bus);
    src.start(t, this.rng() * Math.max(0, this.noise.duration - 0.2));
    src.stop(t + dur + 0.02);
  }
}
