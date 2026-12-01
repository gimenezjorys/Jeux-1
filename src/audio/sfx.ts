import type { Sfx } from './types.ts';

/** Everything a sound effect needs to render itself into the audio graph. */
export interface SfxEnv {
  ctx: BaseAudioContext;
  /** Dry destination (the SFX bus). */
  out: AudioNode;
  /** Reverb send input (wet path). */
  reverb: AudioNode;
  /** Shared white-noise buffer (mono, >= 1 s). */
  noise: AudioBuffer;
  /** MIDI root of the current musical key, so melodic SFX sit in tune with the music. */
  rootMidi: number;
}

/** All sound effects, in a stable order (handy for tests and previews). */
export const ALL_SFX: readonly Sfx[] = [
  'click',
  'tap',
  'launch',
  'paint',
  'empty',
  'dock',
  'error',
  'reveal',
  'colorDone',
  'win',
  'lose',
  'coin',
  'booster',
  'unlock',
  'whoosh',
];

/** Approximate length in seconds of each effect (used for polyphony bookkeeping). */
export const SFX_DURATION: Record<Sfx, number> = {
  click: 0.08,
  tap: 0.12,
  launch: 0.55,
  paint: 0.5,
  empty: 0.45,
  dock: 0.2,
  error: 0.4,
  reveal: 1.6,
  colorDone: 0.8,
  win: 1.8,
  lose: 1.2,
  coin: 0.5,
  booster: 0.8,
  unlock: 1.1,
  whoosh: 0.45,
};

const PENTATONIC = [0, 2, 4, 7, 9];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Base MIDI note of the paint scale for a musical root: the root's pitch class placed around C5. */
export function paintBaseMidi(rootMidi: number): number {
  const pc = ((Math.round(rootMidi) % 12) + 12) % 12;
  return 72 + (pc > 6 ? pc - 12 : pc);
}

/**
 * Note of the rising major pentatonic scale for a paint combo step.
 * Step 0 is the lowest; the scale wraps every 2 octaves (10 steps).
 */
export function pentatonicMidi(step: number, baseMidi = 72): number {
  const s = Number.isFinite(step) ? Math.max(0, Math.floor(step)) : 0;
  const i = s % 10;
  return baseMidi + 12 * Math.floor(i / 5) + PENTATONIC[i % 5];
}

// ---------------------------------------------------------------------------
// Building blocks

interface ToneOpts {
  type?: OscillatorType;
  freq: number;
  /** Optional pitch glide target (exponential). */
  freqEnd?: number;
  glide?: number;
  t: number;
  attack?: number;
  decay: number;
  gain: number;
  dest: AudioNode;
  detune?: number;
  /** Optional lowpass cutoff. */
  lowpass?: number;
  /** Optional vibrato (depth in cents, rate in Hz). */
  vibrato?: { cents: number; rate: number; delay?: number };
}

function tone(env: SfxEnv, o: ToneOpts): void {
  const { ctx } = env;
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, o.t);
  if (o.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.freqEnd), o.t + (o.glide ?? o.decay));
  }
  if (o.detune) osc.detune.setValueAtTime(o.detune, o.t);
  const attack = o.attack ?? 0.004;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, o.t);
  g.gain.linearRampToValueAtTime(o.gain, o.t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, o.t + attack + o.decay);
  let head: AudioNode = osc;
  if (o.lowpass !== undefined) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(o.lowpass, o.t);
    f.Q.setValueAtTime(0.5, o.t);
    osc.connect(f);
    head = f;
  }
  head.connect(g);
  g.connect(o.dest);
  const end = o.t + attack + o.decay + 0.05;
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(o.vibrato.rate, o.t);
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, o.t);
    depth.gain.linearRampToValueAtTime(o.vibrato.cents, o.t + (o.vibrato.delay ?? 0) + 0.05);
    lfo.connect(depth);
    depth.connect(osc.detune);
    lfo.start(o.t);
    lfo.stop(end);
  }
  osc.start(o.t);
  osc.stop(end);
}

interface NoiseOpts {
  t: number;
  dur: number;
  gain: number;
  dest: AudioNode;
  filter: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
}

function noise(env: SfxEnv, o: NoiseOpts): void {
  const { ctx } = env;
  const src = ctx.createBufferSource();
  src.buffer = env.noise;
  const f = ctx.createBiquadFilter();
  f.type = o.filter;
  f.frequency.setValueAtTime(o.freq, o.t);
  if (o.freqEnd !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), o.t + o.dur);
  f.Q.setValueAtTime(o.q ?? 0.8, o.t);
  const g = ctx.createGain();
  const attack = o.attack ?? 0.003;
  g.gain.setValueAtTime(0.0001, o.t);
  g.gain.linearRampToValueAtTime(o.gain, o.t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, o.t + Math.max(attack + 0.005, o.dur));
  src.connect(f);
  f.connect(g);
  g.connect(o.dest);
  const offset = Math.random() * Math.max(0, env.noise.duration - o.dur - 0.05);
  src.start(o.t, offset);
  src.stop(o.t + o.dur + 0.05);
}

/** Soft mallet note (marimba / kalimba-like): fundamental plus a quickly decaying 4th partial. */
function mallet(env: SfxEnv, dest: AudioNode, t: number, midi: number, gain: number, decay = 0.45): void {
  const f = midiToFreq(midi);
  tone(env, { freq: f, t, attack: 0.003, decay, gain, dest });
  tone(env, { freq: f * 3.98, t, attack: 0.002, decay: decay * 0.18, gain: gain * 0.22, dest });
  tone(env, { type: 'triangle', freq: f * 2, t, attack: 0.002, decay: decay * 0.35, gain: gain * 0.12, dest });
}

/** Small bell partial used by sparkles and chimes. */
function bell(env: SfxEnv, dest: AudioNode, t: number, freq: number, gain: number, decay: number): void {
  tone(env, { freq, t, attack: 0.002, decay, gain, dest });
  tone(env, { freq: freq * 2.76, t, attack: 0.002, decay: decay * 0.4, gain: gain * 0.18, dest });
}

function sparkle(env: SfxEnv, dest: AudioNode, t: number, base: number, count: number, spacing: number, gain: number): void {
  for (let i = 0; i < count; i++) {
    const midi = pentatonicMidi(i * 2 + 3, base);
    bell(env, dest, t + i * spacing, midiToFreq(midi), gain * (1 - i * 0.12), 0.22);
  }
}

// ---------------------------------------------------------------------------
// Voice routing

/** Per-call voice: volume + optional stereo pan, dry + reverb send. Returns the input node. */
function voice(env: SfxEnv, t: number, volume: number, pan: number, wet: number): AudioNode {
  const { ctx } = env;
  const input = ctx.createGain();
  input.gain.setValueAtTime(volume, t);
  let tail: AudioNode = input;
  if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
    input.connect(p);
    tail = p;
  }
  tail.connect(env.out);
  if (wet > 0) {
    const send = ctx.createGain();
    send.gain.setValueAtTime(wet, t);
    tail.connect(send);
    send.connect(env.reverb);
  }
  return input;
}

// ---------------------------------------------------------------------------
// Sound effects

export interface RenderOpts {
  step: number;
  pan: number;
  volume: number;
}

const WET: Record<Sfx, number> = {
  click: 0.05,
  tap: 0.1,
  launch: 0.25,
  paint: 0.2,
  empty: 0.45,
  dock: 0.12,
  error: 0.12,
  reveal: 0.6,
  colorDone: 0.35,
  win: 0.4,
  lose: 0.3,
  coin: 0.3,
  booster: 0.4,
  unlock: 0.4,
  whoosh: 0.2,
};

/** Render one sound effect starting at time `t`. */
export function renderSfx(env: SfxEnv, s: Sfx, t: number, o: RenderOpts): void {
  const d = voice(env, t, o.volume, o.pan, WET[s]);
  const base = paintBaseMidi(env.rootMidi);
  switch (s) {
    case 'click':
      tone(env, { freq: 1250, freqEnd: 720, glide: 0.035, t, attack: 0.002, decay: 0.045, gain: 0.22, dest: d });
      noise(env, { t, dur: 0.012, gain: 0.05, dest: d, filter: 'highpass', freq: 4000 });
      break;
    case 'tap':
      tone(env, { type: 'triangle', freq: 540, freqEnd: 400, glide: 0.06, t, decay: 0.075, gain: 0.3, dest: d, lowpass: 2200 });
      tone(env, { freq: 1320, t, decay: 0.03, gain: 0.08, dest: d });
      noise(env, { t, dur: 0.03, gain: 0.12, dest: d, filter: 'bandpass', freq: 1800, q: 3 });
      break;
    case 'launch':
      noise(env, { t, dur: 0.38, gain: 0.12, dest: d, filter: 'bandpass', freq: 500, freqEnd: 2600, q: 1.4, attack: 0.08 });
      tone(env, {
        type: 'triangle',
        freq: 620,
        freqEnd: 940,
        glide: 0.28,
        t: t + 0.03,
        attack: 0.06,
        decay: 0.34,
        gain: 0.11,
        dest: d,
        lowpass: 2600,
        vibrato: { cents: 18, rate: 7, delay: 0.1 },
      });
      tone(env, { freq: 780, freqEnd: 1180, glide: 0.28, t: t + 0.03, attack: 0.06, decay: 0.3, gain: 0.06, dest: d });
      break;
    case 'paint': {
      noise(env, { t, dur: 0.05, gain: 0.1, dest: d, filter: 'bandpass', freq: 1400, freqEnd: 450, q: 2.5 });
      tone(env, { freq: 520, freqEnd: 1250, glide: 0.035, t, attack: 0.002, decay: 0.05, gain: 0.07, dest: d });
      mallet(env, d, t + 0.008, pentatonicMidi(o.step, base), 0.16, 0.42);
      break;
    }
    case 'empty':
      sparkle(env, d, t, base + 12, 4, 0.035, 0.07);
      break;
    case 'dock':
      tone(env, { freq: 190, freqEnd: 95, glide: 0.1, t, attack: 0.004, decay: 0.13, gain: 0.32, dest: d });
      noise(env, { t, dur: 0.06, gain: 0.1, dest: d, filter: 'lowpass', freq: 500 });
      tone(env, { type: 'triangle', freq: 420, t: t + 0.01, decay: 0.05, gain: 0.05, dest: d, lowpass: 900 });
      break;
    case 'error':
      tone(env, { type: 'triangle', freq: 290, freqEnd: 220, glide: 0.1, t, decay: 0.13, gain: 0.22, dest: d, lowpass: 1100 });
      tone(env, { freq: 145, t, decay: 0.12, gain: 0.12, dest: d });
      tone(env, { type: 'triangle', freq: 245, freqEnd: 175, glide: 0.12, t: t + 0.15, decay: 0.17, gain: 0.2, dest: d, lowpass: 1000 });
      tone(env, { freq: 122, t: t + 0.15, decay: 0.15, gain: 0.11, dest: d });
      break;
    case 'reveal': {
      noise(env, { t, dur: 1.1, gain: 0.03, dest: d, filter: 'bandpass', freq: 2500, freqEnd: 7500, q: 2, attack: 0.5 });
      for (let i = 0; i < 9; i++) {
        const midi = pentatonicMidi(i + 2, base);
        const at = t + i * 0.075;
        tone(env, { freq: midiToFreq(midi), t: at, attack: 0.03, decay: 0.9 - i * 0.04, gain: 0.045, dest: d, detune: (i % 2 ? 6 : -6) });
        tone(env, { freq: midiToFreq(midi + 12), t: at + 0.02, attack: 0.01, decay: 0.3, gain: 0.015, dest: d });
      }
      tone(env, { type: 'triangle', freq: midiToFreq(base - 12), t, attack: 0.35, decay: 1.1, gain: 0.07, dest: d, lowpass: 1200 });
      break;
    }
    case 'colorDone': {
      const notes = [0, 4, 7];
      notes.forEach((n, i) => mallet(env, d, t + i * 0.09, base + n, 0.15 - i * 0.01, i === 2 ? 0.6 : 0.35));
      bell(env, d, t + 0.2, midiToFreq(base + 24), 0.025, 0.4);
      break;
    }
    case 'win': {
      const melody: Array<[number, number, number]> = [
        [0, 0, 0.25],
        [0.1, 4, 0.25],
        [0.2, 7, 0.25],
        [0.32, 12, 0.35],
        [0.52, 9, 0.25],
        [0.64, 12, 0.3],
        [0.8, 16, 0.85],
      ];
      for (const [dt, n, dec] of melody) {
        mallet(env, d, t + dt, base + n, 0.13, dec);
        tone(env, { type: 'triangle', freq: midiToFreq(base + n), t: t + dt, attack: 0.01, decay: dec, gain: 0.035, dest: d, lowpass: 2400 });
      }
      for (const n of [0, 4, 7, 12]) {
        tone(env, { type: 'triangle', freq: midiToFreq(base - 12 + n), t: t + 0.78, attack: 0.08, decay: 0.85, gain: 0.04, dest: d, lowpass: 1500 });
      }
      sparkle(env, d, t + 0.9, base + 12, 5, 0.05, 0.04);
      break;
    }
    case 'lose': {
      const start = base - 5;
      const steps: Array<[number, number, number]> = [
        [0, 0, 0.2],
        [0.22, -1, 0.2],
        [0.44, -2, 0.2],
        [0.66, -3, 0.5],
      ];
      steps.forEach(([dt, n, dec], i) => {
        tone(env, {
          type: 'triangle',
          freq: midiToFreq(start + n),
          freqEnd: i === 3 ? midiToFreq(start + n - 0.6) : undefined,
          glide: dec,
          t: t + dt,
          attack: 0.03,
          decay: dec,
          gain: 0.17,
          dest: d,
          lowpass: 1300,
          vibrato: i === 3 ? { cents: 30, rate: 5.5, delay: 0.1 } : undefined,
        });
        tone(env, { freq: midiToFreq(start + n - 12), t: t + dt, attack: 0.03, decay: dec, gain: 0.06, dest: d });
      });
      break;
    }
    case 'coin':
      bell(env, d, t, midiToFreq(base + 11), 0.1, 0.12);
      bell(env, d, t + 0.07, midiToFreq(base + 16), 0.11, 0.4);
      tone(env, { type: 'triangle', freq: midiToFreq(base + 16), t: t + 0.07, decay: 0.25, gain: 0.03, dest: d });
      break;
    case 'booster':
      noise(env, { t, dur: 0.42, gain: 0.11, dest: d, filter: 'bandpass', freq: 300, freqEnd: 3200, q: 1.2, attack: 0.12 });
      sparkle(env, d, t + 0.26, base + 12, 5, 0.04, 0.06);
      break;
    case 'unlock': {
      const brass = (at: number, n: number, dur: number, g: number): void => {
        const { ctx } = env;
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(midiToFreq(n), at);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(500, at);
        f.frequency.linearRampToValueAtTime(1900, at + 0.05);
        f.frequency.exponentialRampToValueAtTime(700, at + dur);
        const gn = ctx.createGain();
        gn.gain.setValueAtTime(0.0001, at);
        gn.gain.linearRampToValueAtTime(g, at + 0.03);
        gn.gain.exponentialRampToValueAtTime(0.0001, at + dur);
        osc.connect(f);
        f.connect(gn);
        gn.connect(d);
        osc.start(at);
        osc.stop(at + dur + 0.05);
      };
      const root = base - 12;
      for (const n of [0, 4, 7]) brass(t, root + n, 0.16, 0.045);
      for (const n of [0, 4, 7]) brass(t + 0.14, root + n, 0.14, 0.045);
      for (const n of [7, 12, 16]) brass(t + 0.3, root + n, 0.7, 0.05);
      sparkle(env, d, t + 0.32, base + 12, 4, 0.05, 0.04);
      break;
    }
    case 'whoosh': {
      noise(env, { t, dur: 0.36, gain: 0.13, dest: d, filter: 'bandpass', freq: 400, freqEnd: 1900, q: 1.1, attack: 0.14 });
      noise(env, { t: t + 0.12, dur: 0.24, gain: 0.05, dest: d, filter: 'lowpass', freq: 1200, freqEnd: 400 });
      break;
    }
  }
}
