/**
 * Sequential solver: launches one wagon (or one linked pair) at a time and lets
 * it finish its lap before choosing the next move. Any sequential solution is
 * also a valid solution in the real game (the player can always wait), so a
 * "solvable" verdict here is a proof that the level can be won.
 */
import { Game } from './game.ts';
import type { LevelDef } from './types.ts';
import { Rng } from './rng.ts';

export type Move = { kind: 'file'; index: number } | { kind: 'dock'; index: number };

export interface SolveResult {
  solvable: boolean;
  /** True when the search hit its node budget before concluding. */
  exhausted: boolean;
  nodes: number;
  /** Winning move sequence when solvable. */
  moves: Move[];
}

export interface SolveOptions {
  /** Override the number of docks. */
  docks?: number;
  maxNodes?: number;
}

interface Candidate {
  move: Move;
  next: Game;
  gain: number;
}

/** Expands all useful sequential moves from a state, best first. */
export function expand(g: Game): Candidate[] {
  const out: Candidate[] = [];
  const before = g.remainingCoats;
  for (let f = 0; f < g.files.length; f++) {
    if (g.canLaunchFile(f) !== 'ok') continue;
    const next = g.clone();
    next.launchFile(f);
    next.runUntilIdle();
    if (next.status === 'lost') continue;
    out.push({ move: { kind: 'file', index: f }, next, gain: before - next.remainingCoats });
  }
  for (let d = 0; d < g.docks.length; d++) {
    if (g.canLaunchDock(d) !== 'ok') continue;
    const next = g.clone();
    next.launchDock(d);
    next.runUntilIdle();
    if (next.status === 'lost') continue;
    const gain = before - next.remainingCoats;
    if (gain === 0) continue; // useless: the same wagon comes straight back
    out.push({ move: { kind: 'dock', index: d }, next, gain });
  }
  // Prefer moves that paint the most; then moves that empty a wagon (fewer docks used).
  out.sort((a, b) => b.gain - a.gain || b.next.freeDocks() - a.next.freeDocks());
  return out;
}

export function solve(level: LevelDef, opts: SolveOptions = {}): SolveResult {
  const lv = opts.docks !== undefined ? { ...level, docks: opts.docks } : level;
  const maxNodes = opts.maxNodes ?? 20000;
  const root = new Game(lv);
  root.record = false;
  root.railCap = Math.max(2, root.railCap);
  const seen = new Set<string>();
  let nodes = 0;
  let exhausted = false;
  const path: Move[] = [];

  const dfs = (g: Game): boolean => {
    if (g.status === 'won') return true;
    if (nodes >= maxNodes) {
      exhausted = true;
      return false;
    }
    nodes++;
    const key = g.stateKey();
    if (seen.has(key)) return false;
    seen.add(key);
    for (const c of expand(g)) {
      path.push(c.move);
      if (dfs(c.next)) return true;
      path.pop();
      if (exhausted) return false;
    }
    return false;
  };

  const ok = dfs(root);
  return { solvable: ok, exhausted: !ok && exhausted, nodes, moves: ok ? path.slice() : [] };
}

/** Smallest number of docks with which the level is still solvable (sequentially). */
export function minDocks(level: LevelDef, maxNodes = 6000): number {
  for (let d = 0; d <= level.docks; d++) {
    const r = solve(level, { docks: d, maxNodes });
    if (r.solvable) return d;
  }
  return level.docks + 1;
}

/**
 * Fraction of random sequential play-outs that lose. A random player picks
 * uniformly among launchable file heads and useful dock wagons.
 */
export function trapRate(level: LevelDef, samples = 40, seed = 1): number {
  const rng = new Rng(seed);
  let losses = 0;
  for (let s = 0; s < samples; s++) {
    const g = new Game(level);
    g.record = false;
    let guard = 0;
    while (g.status === 'playing' && guard++ < 2000) {
      const moves: (() => void)[] = [];
      for (let f = 0; f < g.files.length; f++) if (g.canLaunchFile(f) === 'ok') moves.push(() => g.launchFile(f));
      for (let d = 0; d < g.docks.length; d++) if (g.canLaunchDock(d) === 'ok') moves.push(() => g.launchDock(d));
      if (!moves.length) break;
      rng.pick(moves)();
      g.runUntilIdle();
    }
    if (g.status !== 'won') losses++;
  }
  return losses / samples;
}

/** Replays a move list on a fresh game (sequentially); returns the final game. */
export function replay(level: LevelDef, moves: Move[]): Game {
  const g = new Game(level);
  g.record = false;
  for (const m of moves) {
    if (m.kind === 'file') g.launchFile(m.index);
    else g.launchDock(m.index);
    g.runUntilIdle();
  }
  return g;
}
