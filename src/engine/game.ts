/**
 * Paint Train rules engine. Pure, deterministic, no rendering / DOM / timing.
 *
 * Geometry: the rail loops clockwise around a W×H grid, starting at the
 * bottom-left corner. Stations (one per row/column side) are numbered:
 *   [0, H)            left side, bottom→top, shooting right (+x)
 *   [H, H+W)          top side, left→right, shooting down (+y)
 *   [H+W, 2H+W)       right side, top→bottom, shooting left (-x)
 *   [2H+W, 2H+2W)     bottom side, right→left, shooting up (-y)
 * One logic step moves every wagon on the rails by one station.
 */
import type { GameEvent, GameStatus, LaunchResult, LevelDef, Wagon } from './types.ts';
import { Rng } from './rng.ts';

/** Minimum distance (in stations) between two consecutive wagons on the rails. */
export const GATE_SPACING = 2;
export const RAINBOW_DROPS = 20;

export class Geometry {
  readonly w: number;
  readonly h: number;
  /** Number of stations in one lap. */
  readonly P: number;
  readonly lineStart: Int32Array;
  readonly lineStride: Int32Array;
  readonly lineLen: Int32Array;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.P = 2 * w + 2 * h;
    this.lineStart = new Int32Array(this.P);
    this.lineStride = new Int32Array(this.P);
    this.lineLen = new Int32Array(this.P);
    for (let s = 0; s < this.P; s++) {
      if (s < h) {
        const r = h - 1 - s;
        this.set(s, r * w, 1, w);
      } else if (s < h + w) {
        const c = s - h;
        this.set(s, c, w, h);
      } else if (s < 2 * h + w) {
        const r = s - h - w;
        this.set(s, r * w + w - 1, -1, w);
      } else {
        const c = w - 1 - (s - 2 * h - w);
        this.set(s, (h - 1) * w + c, -w, h);
      }
    }
  }

  private set(s: number, start: number, stride: number, len: number): void {
    this.lineStart[s] = start;
    this.lineStride[s] = stride;
    this.lineLen[s] = len;
  }

  /** Side of a station: 0 left, 1 top, 2 right, 3 bottom. */
  side(s: number): number {
    const { w, h } = this;
    if (s < h) return 0;
    if (s < h + w) return 1;
    if (s < 2 * h + w) return 2;
    return 3;
  }

  /**
   * Returns the first reachable (non-empty, not fully painted) cell from station s,
   * or -1 if the whole line is clear.
   */
  firstTarget(s: number, color: Int8Array, paint: Uint8Array, need: Uint8Array): number {
    const len = this.lineLen[s];
    const stride = this.lineStride[s];
    let c = this.lineStart[s];
    for (let k = 0; k < len; k++, c += stride) {
      if (color[c] >= 0 && paint[c] < need[c]) return c;
    }
    return -1;
  }
}

const geometryCache = new Map<string, Geometry>();
export function geometryFor(w: number, h: number): Geometry {
  const key = `${w}x${h}`;
  let g = geometryCache.get(key);
  if (!g) {
    g = new Geometry(w, h);
    geometryCache.set(key, g);
  }
  return g;
}

/**
 * Simulates one full solitary lap (no other wagon on the rails) directly on the
 * paint array. Returns the number of drops used. Used by the generator / boosters.
 */
export function simulateSoloLap(
  geo: Geometry,
  color: Int8Array,
  need: Uint8Array,
  paint: Uint8Array,
  wagonColor: number,
  drops: number,
  rainbow = false,
): number {
  let used = 0;
  for (let s = 0; s < geo.P && used < drops; s++) {
    const c = geo.firstTarget(s, color, paint, need);
    if (c >= 0 && (rainbow || color[c] === wagonColor)) {
      paint[c]++;
      used++;
    }
  }
  return used;
}

export class Game {
  readonly level: LevelDef;
  readonly geo: Geometry;
  readonly color: Int8Array;
  readonly need: Uint8Array;
  paint: Uint8Array;
  totalCoats = 0;
  remainingCoats = 0;
  colorRemaining: number[];
  wagons: Wagon[] = [];
  /** Queues of wagon ids; index 0 is the head. */
  files: number[][] = [];
  /** Dock slots: wagon id or -1. */
  docks: number[] = [];
  /** Wagons on the rails, oldest (furthest ahead) first. */
  rail: number[] = [];
  /** Wagons waiting at the gate to enter the rails (FIFO). */
  boarding: number[] = [];
  railCap: number;
  status: GameStatus = 'playing';
  stuck = -1;
  steps = 0;
  /** When false, no events are recorded (fast simulation for solver/bot). */
  record = true;
  events: GameEvent[] = [];
  private linkPartner = new Map<number, number>();

  constructor(level: LevelDef, clone?: Game) {
    this.level = level;
    this.geo = geometryFor(level.w, level.h);
    this.railCap = level.railCap;
    if (clone) {
      this.color = clone.color;
      this.need = clone.need;
      this.paint = clone.paint.slice();
      this.totalCoats = clone.totalCoats;
      this.remainingCoats = clone.remainingCoats;
      this.colorRemaining = clone.colorRemaining.slice();
      this.wagons = clone.wagons.map((w) => ({ ...w }));
      this.files = clone.files.map((f) => f.slice());
      this.docks = clone.docks.slice();
      this.rail = clone.rail.slice();
      this.boarding = clone.boarding.slice();
      this.railCap = clone.railCap;
      this.status = clone.status;
      this.stuck = clone.stuck;
      this.steps = clone.steps;
      this.record = clone.record;
      this.linkPartner = clone.linkPartner;
      return;
    }
    const n = level.w * level.h;
    this.color = new Int8Array(n);
    this.need = new Uint8Array(n);
    this.paint = new Uint8Array(n);
    this.colorRemaining = level.palette.map(() => 0);
    for (let i = 0; i < n; i++) {
      const c = level.cells[i];
      this.color[i] = c;
      if (c >= 0) {
        const k = level.coats ? Math.max(1, level.coats[i] | 0) : 1;
        this.need[i] = k;
        this.totalCoats += k;
        this.colorRemaining[c] += k;
      }
    }
    this.remainingCoats = this.totalCoats;
    const links = new Map<number, number>();
    level.files.forEach((file, fi) => {
      const ids: number[] = [];
      for (const def of file) {
        const id = this.wagons.length;
        const link = def.link ?? -1;
        this.wagons.push({
          id,
          color: def.color,
          drops: def.drops,
          maxDrops: def.drops,
          mystery: !!def.mystery,
          link,
          rainbow: false,
          state: 'queue',
          pos: -1,
          file: fi,
          dock: -1,
        });
        if (link >= 0) {
          const other = links.get(link);
          if (other !== undefined) {
            this.linkPartner.set(id, other);
            this.linkPartner.set(other, id);
          } else links.set(link, id);
        }
        ids.push(id);
      }
      this.files.push(ids);
    });
    this.docks = new Array(level.docks).fill(-1);
  }

  clone(): Game {
    return new Game(this.level, this);
  }

  private emit(e: GameEvent): void {
    if (this.record) this.events.push(e);
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------------------------------------------------------------- queries

  head(file: number): Wagon | null {
    const f = this.files[file];
    return f && f.length ? this.wagons[f[0]] : null;
  }

  /** Wagon on the rails or waiting at the gate. */
  railCount(): number {
    return this.rail.length + this.boarding.length;
  }

  freeDocks(): number {
    let n = 0;
    for (const d of this.docks) if (d < 0) n++;
    return n;
  }

  /** A mystery wagon's colour is hidden while it is queued behind another wagon. */
  isHidden(id: number): boolean {
    const w = this.wagons[id];
    if (!w.mystery || w.state !== 'queue') return false;
    return this.files[w.file][0] !== id;
  }

  /** Partner of a linked wagon still waiting in the depot, or -1. */
  partnerOf(id: number): number {
    const p = this.linkPartner.get(id);
    if (p === undefined) return -1;
    const w = this.wagons[id];
    const pw = this.wagons[p];
    if (w.link < 0 || pw.link < 0 || pw.state !== 'queue' || w.state !== 'queue') return -1;
    return p;
  }

  isIdle(): boolean {
    return this.rail.length === 0 && this.boarding.length === 0;
  }

  depotCount(): number {
    let n = 0;
    for (const f of this.files) n += f.length;
    return n;
  }

  // ---------------------------------------------------------------- actions

  /** Checks whether the head of a file could be launched right now. */
  canLaunchFile(file: number): LaunchResult {
    if (this.status !== 'playing') return 'notPlaying';
    const w = this.head(file);
    if (!w) return 'empty';
    const p = this.partnerOf(w.id);
    if (p >= 0) {
      if (this.files[this.wagons[p].file][0] !== p) return 'locked';
      if (this.railCount() + 2 > this.railCap) return 'railFull';
      return 'ok';
    }
    if (this.railCount() + 1 > this.railCap) return 'railFull';
    return 'ok';
  }

  launchFile(file: number): LaunchResult {
    const r = this.canLaunchFile(file);
    if (r !== 'ok') return r;
    const w = this.head(file)!;
    const p = this.partnerOf(w.id);
    this.departFromFile(w.id);
    if (p >= 0) this.departFromFile(p);
    return 'ok';
  }

  private departFromFile(id: number): void {
    const w = this.wagons[id];
    const f = this.files[w.file];
    f.shift();
    w.state = 'boarding';
    w.link = -1;
    this.boarding.push(id);
    this.emit({ t: 'launch', wagon: id, from: 'file', file: w.file });
    if (f.length) {
      const nh = this.wagons[f[0]];
      if (nh.mystery) this.emit({ t: 'reveal', wagon: nh.id });
    }
  }

  canLaunchDock(slot: number): LaunchResult {
    if (this.status !== 'playing') return 'notPlaying';
    if (this.docks[slot] === undefined || this.docks[slot] < 0) return 'empty';
    if (this.railCount() + 1 > this.railCap) return 'railFull';
    return 'ok';
  }

  launchDock(slot: number): LaunchResult {
    const r = this.canLaunchDock(slot);
    if (r !== 'ok') return r;
    const id = this.docks[slot];
    this.docks[slot] = -1;
    const w = this.wagons[id];
    w.state = 'boarding';
    w.dock = -1;
    this.boarding.push(id);
    this.emit({ t: 'launch', wagon: id, from: 'dock', dock: slot });
    return 'ok';
  }

  /** Booster: a rainbow wagon that paints any colour. Goes straight to the gate. */
  launchRainbow(drops = RAINBOW_DROPS): LaunchResult {
    if (this.status !== 'playing') return 'notPlaying';
    if (this.railCount() + 1 > this.railCap) return 'railFull';
    const id = this.wagons.length;
    this.wagons.push({
      id,
      color: -1,
      drops,
      maxDrops: drops,
      mystery: false,
      link: -1,
      rainbow: true,
      state: 'boarding',
      pos: -1,
      file: -1,
      dock: -1,
    });
    this.boarding.push(id);
    this.emit({ t: 'launch', wagon: id, from: 'booster' });
    return 'ok';
  }

  /** Booster / continue: one more dock slot for this level. */
  addDock(): void {
    this.docks.push(-1);
  }

  /** After a "station full" loss: park the stuck wagon on a new dock, add one free dock, resume. */
  continueWithExtraDock(): void {
    if (this.status !== 'lost' || this.stuck < 0) return;
    // one dock for the stuck wagon + one free dock, so the player really gets room
    this.addDock();
    this.addDock();
    const w = this.wagons[this.stuck];
    this.stuck = -1;
    this.status = 'playing';
    this.parkInDock(w);
  }

  /**
   * Booster: re-deals the wagons still in the depot into a helpful order.
   * Links are removed. Order = greedy solo-lap simulation from the current paint.
   */
  shuffleDepot(rng: Rng): void {
    const ids: number[] = [];
    for (const f of this.files) ids.push(...f);
    if (ids.length === 0) return;
    for (const id of ids) {
      const p = this.linkPartner.get(id);
      this.wagons[id].link = -1;
      if (p !== undefined) this.wagons[p].link = -1;
    }
    const paint = this.paint.slice();
    // Account for wagons currently on the rails/docks roughly: they will paint first.
    const order: number[] = [];
    const pool = rng.shuffle(ids.slice());
    while (pool.length) {
      let best = 0;
      let bestScore = -1;
      for (let i = 0; i < pool.length; i++) {
        const w = this.wagons[pool[i]];
        const test = paint.slice();
        const used = simulateSoloLap(this.geo, this.color, this.need, test, w.color, w.drops);
        const score = used * 2 + (used === w.drops ? 1000 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      const id = pool.splice(best, 1)[0];
      const w = this.wagons[id];
      simulateSoloLap(this.geo, this.color, this.need, paint, w.color, w.drops);
      order.push(id);
    }
    const nf = this.files.length;
    this.files = this.files.map(() => []);
    order.forEach((id, i) => {
      const f = i % nf;
      this.files[f].push(id);
      this.wagons[id].file = f;
    });
  }

  // ---------------------------------------------------------------- simulation

  /** Advances the simulation by one station. */
  step(): void {
    if (this.status !== 'playing') return;
    this.steps++;
    const geo = this.geo;
    for (let i = 0; i < this.rail.length; i++) {
      const w = this.wagons[this.rail[i]];
      w.pos++;
      if (w.pos >= geo.P) {
        this.rail.splice(i, 1);
        i--;
        this.endLap(w);
        if (this.status !== 'playing') return;
        continue;
      }
      const c = geo.firstTarget(w.pos, this.color, this.paint, this.need);
      if (c >= 0 && (w.rainbow || this.color[c] === w.color)) {
        this.paintCell(w, c);
        if (w.drops <= 0) {
          w.state = 'gone';
          this.rail.splice(i, 1);
          i--;
          this.emit({ t: 'empty', wagon: w.id, station: w.pos });
        }
        if (this.remainingCoats === 0) {
          this.status = 'won';
          this.emit({ t: 'won' });
          return;
        }
      }
    }
    // Gate: let the next waiting wagon in when there is room.
    if (this.boarding.length) {
      const last = this.rail.length ? this.wagons[this.rail[this.rail.length - 1]] : null;
      if (!last || last.pos >= GATE_SPACING - 1) {
        const id = this.boarding.shift()!;
        const w = this.wagons[id];
        w.state = 'rail';
        w.pos = -1;
        this.rail.push(id);
        this.emit({ t: 'enter', wagon: id });
      }
    }
  }

  private paintCell(w: Wagon, c: number): void {
    this.paint[c]++;
    w.drops--;
    this.remainingCoats--;
    const col = this.color[c];
    this.colorRemaining[col]--;
    const done = this.paint[c] >= this.need[c];
    this.emit({ t: 'paint', wagon: w.id, cell: c, station: w.pos, coat: this.paint[c], done });
    if (this.colorRemaining[col] === 0) this.emit({ t: 'colorDone', color: col });
  }

  private endLap(w: Wagon): void {
    if (w.rainbow || w.drops <= 0) {
      w.state = 'gone';
      this.emit({ t: 'empty', wagon: w.id, station: this.geo.P - 1 });
      return;
    }
    if (this.freeDocks() === 0) {
      w.state = 'stuck';
      this.stuck = w.id;
      this.status = 'lost';
      this.emit({ t: 'stuck', wagon: w.id });
      return;
    }
    this.parkInDock(w);
  }

  private parkInDock(w: Wagon): void {
    const slot = this.docks.indexOf(-1);
    this.docks[slot] = w.id;
    w.state = 'dock';
    w.dock = slot;
    w.pos = -1;
    this.emit({ t: 'dock', wagon: w.id, dock: slot });
  }

  /** Runs steps until nothing moves (or the game ends). Returns steps run. */
  runUntilIdle(maxSteps = 1e6): number {
    let n = 0;
    while (this.status === 'playing' && !this.isIdle() && n < maxSteps) {
      this.step();
      n++;
    }
    return n;
  }

  /** Hash of the full puzzle state (used by the solver for memoisation). */
  stateKey(): string {
    let h1 = 0x811c9dc5;
    let h2 = 0x1234567;
    const p = this.paint;
    for (let i = 0; i < p.length; i++) {
      h1 = Math.imul(h1 ^ p[i], 0x01000193);
      h2 = Math.imul(h2 ^ (p[i] + i), 0x5bd1e995);
    }
    const heads = this.files.map((f) => f.length).join(',');
    const docks = this.docks
      .filter((d) => d >= 0)
      .map((d) => d * 1000 + this.wagons[d].drops)
      .sort((a, b) => a - b)
      .join(',');
    return `${h1 >>> 0}:${h2 >>> 0}|${heads}|${docks}|${this.docks.length}`;
  }
}
