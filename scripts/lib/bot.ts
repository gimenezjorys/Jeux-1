/**
 * A bot that plays a level through the real engine with several wagons on the
 * rails at once (like a person would), deciding every half second.
 */
import { Game } from '../../src/engine/game.ts';
import type { LevelDef } from '../../src/engine/types.ts';
import { solve, replay } from '../../src/engine/solver.ts';

export interface BotResult {
  won: boolean;
  /** Seconds of game time (rail movement). */
  gameSeconds: number;
  launches: number;
  /** Estimated duration for a human (game time + thinking time per launch). */
  humanSeconds: number;
  usedFallback: boolean;
}

const LAP_SECONDS = 5.6;

export function stepSeconds(level: LevelDef): number {
  const P = 2 * level.w + 2 * level.h;
  return Math.min(0.12, Math.max(0.038, LAP_SECONDS / P));
}

type Cand = { kind: 'file' | 'dock'; index: number };

function candidates(g: Game): Cand[] {
  const out: Cand[] = [];
  for (let f = 0; f < g.files.length; f++) if (g.canLaunchFile(f) === 'ok') out.push({ kind: 'file', index: f });
  for (let d = 0; d < g.docks.length; d++) if (g.canLaunchDock(d) === 'ok') out.push({ kind: 'dock', index: d });
  return out;
}

function apply(g: Game, c: Cand): void {
  if (c.kind === 'file') g.launchFile(c.index);
  else g.launchDock(c.index);
}

export function playBot(level: LevelDef, thinkSeconds = 1.0): BotResult {
  const g = new Game(level);
  g.record = false;
  const dt = stepSeconds(level);
  const decisionEvery = Math.max(1, Math.round(0.5 / dt));
  let steps = 0;
  let launches = 0;
  while (g.status === 'playing' && steps < 20000) {
    if (steps % decisionEvery === 0) {
      // evaluate each candidate together with the wagons already running
      const base = g.clone();
      base.runUntilIdle();
      const baseGain = g.remainingCoats - base.remainingCoats;
      let best: Cand | null = null;
      let bestScore = 0;
      for (const c of candidates(g)) {
        const sim = g.clone();
        apply(sim, c);
        sim.runUntilIdle();
        if (sim.status === 'lost') continue;
        const gain = g.remainingCoats - sim.remainingCoats - baseGain;
        const w = c.kind === 'file' ? g.head(c.index)! : g.wagons[g.docks[c.index]];
        const emptied = sim.freeDocks() >= base.freeDocks();
        let score = gain * 2 + (emptied ? 6 : -4);
        if (sim.status === 'won') score += 1000;
        if (gain === 0) score = g.isIdle() ? 0.5 : -1; // only when nothing else moves
        if (gain > 0 && gain < Math.min(3, w.drops)) score -= 3;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (best) {
        apply(g, best);
        launches++;
      } else if (g.isIdle()) {
        // stuck: nothing helps without losing
        break;
      }
    }
    g.step();
    steps++;
  }
  if (g.status === 'won') {
    const gameSeconds = steps * dt;
    return { won: true, gameSeconds, launches, humanSeconds: gameSeconds + launches * thinkSeconds, usedFallback: false };
  }
  // Fallback: sequential proof (always valid in the real game).
  const r = solve(level, { maxNodes: 60000 });
  if (!r.solvable) return { won: false, gameSeconds: steps * dt, launches, humanSeconds: 0, usedFallback: true };
  const fin = replay(level, r.moves);
  const P = 2 * level.w + 2 * level.h;
  const seqSeconds = r.moves.length * (P + 1) * dt;
  return { won: fin.status === 'won', gameSeconds: seqSeconds, launches: r.moves.length, humanSeconds: seqSeconds * 0.55, usedFallback: true };
}
