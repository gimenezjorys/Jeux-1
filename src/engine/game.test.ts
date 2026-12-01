import { describe, expect, it } from 'vitest';
import { Game, Geometry, GATE_SPACING, simulateSoloLap } from './game.ts';
import { solve, minDocks, replay, trapRate } from './solver.ts';
import type { LevelDef, WagonDef } from './types.ts';
import { Rng, hashString } from './rng.ts';

/** Builds a level from an ASCII picture: '.' empty, digits = colour index, uppercase A-H = double coat of colour 0-7. */
function lvl(rows: string[], files: WagonDef[][], extra: Partial<LevelDef> = {}): LevelDef {
  const h = rows.length;
  const w = rows[0].length;
  const cells: number[] = [];
  const coats: number[] = [];
  for (const r of rows)
    for (const ch of r) {
      if (ch === '.') {
        cells.push(-1);
        coats.push(0);
      } else if (ch >= 'A' && ch <= 'H') {
        cells.push(ch.charCodeAt(0) - 65);
        coats.push(2);
      } else {
        cells.push(Number(ch));
        coats.push(1);
      }
    }
  return {
    id: 't',
    image: 't',
    w,
    h,
    palette: ['#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f', '#888', '#000'],
    cells,
    coats,
    files,
    docks: 5,
    railCap: 5,
    tier: 0,
    ...extra,
  };
}

const W = (color: number, drops: number, more: Partial<WagonDef> = {}): WagonDef => ({ color, drops, ...more });

describe('Geometry', () => {
  it('numbers stations clockwise from the bottom-left corner', () => {
    const g = new Geometry(3, 2);
    expect(g.P).toBe(10);
    // station 0: left side, bottom row (r=1), shooting right from col 0
    expect([g.lineStart[0], g.lineStride[0], g.lineLen[0]]).toEqual([3, 1, 3]);
    // station 1: left side, top row
    expect([g.lineStart[1], g.lineStride[1]]).toEqual([0, 1]);
    // station 2: top side col 0 shooting down
    expect([g.lineStart[2], g.lineStride[2], g.lineLen[2]]).toEqual([0, 3, 2]);
    // station 5: right side row 0 shooting left from col 2
    expect([g.lineStart[5], g.lineStride[5]]).toEqual([2, -1]);
    // station 7: bottom side col 2 shooting up from bottom row
    expect([g.lineStart[7], g.lineStride[7]]).toEqual([5, -3]);
    expect([g.lineStart[9], g.lineStride[9]]).toEqual([3, -3]);
    expect([0, 1, 2, 4, 5, 6, 7, 9].map((s) => g.side(s))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
});

describe('painting rules', () => {
  it('paints only the first unpainted cell of a line, and only its own colour', () => {
    // one row: red, green. A red wagon shooting from the left paints red; from the right it sees green (blocked).
    const g = new Game(lvl(['01'], [[W(0, 1)], [W(1, 1)]]));
    expect(g.launchFile(0)).toBe('ok');
    g.runUntilIdle();
    expect(g.paint[0]).toBe(1);
    expect(g.paint[1]).toBe(0);
  });

  it('a blocking cell of another colour stops the shot', () => {
    // column: 1 above 0 ; red wagon from top sees green first -> nothing; from bottom it sees red -> paints
    const level = lvl(['1', '0', '1'], [[W(0, 1)], [W(1, 2)]]);
    const g = new Game(level);
    g.launchFile(0);
    g.runUntilIdle();
    // the middle red cell is only reachable from left/right sides (row of width 1)
    expect(g.paint[1]).toBe(1);
    const g2 = new Game(lvl(['101'], [[W(0, 1)], [W(1, 2)]]));
    g2.launchFile(0);
    g2.runUntilIdle();
    // red in the middle of a row blocked from left/right; from top/bottom reachable (height 1)
    expect(g2.paint[1]).toBe(1);
  });

  it('painted and empty cells let shots through', () => {
    const g = new Game(lvl(['.0.0'], [[W(0, 2)]]));
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
  });

  it('one cell per line per pass', () => {
    // a single row of 4 red cells. Lap: left shoots once (cell0), top 4 columns paint the rest
    const g = new Game(lvl(['0000'], [[W(0, 4)]]));
    g.launchFile(0);
    g.step(); // enter
    g.step(); // station 0 -> left side shoot
    expect(g.paint[0]).toBe(1);
    expect(g.paint[1]).toBe(0);
  });

  it('a wagon that empties vanishes immediately', () => {
    const g = new Game(lvl(['00', '00'], [[W(0, 1), W(0, 3)]]));
    g.launchFile(0);
    g.step();
    g.step();
    expect(g.rail.length).toBe(0);
    const ev = g.drainEvents();
    expect(ev.some((e) => e.t === 'empty')).toBe(true);
  });

  it('a wagon with drops left after its lap goes to a dock', () => {
    const g = new Game(lvl(['01'], [[W(1, 1)], [W(0, 1)]]));
    // green from the right paints green first (station on right side)
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.paint[1]).toBe(1);
    const g2 = new Game(lvl(['0', '1', '0'], [[W(1, 1)], [W(0, 2)]]));
    // green blocked from top and bottom, reachable from left/right -> paints
    g2.launchFile(0);
    g2.runUntilIdle();
    expect(g2.paint[1]).toBe(1);
    // a wagon whose colour is fully hidden docks
    const g3 = new Game(
      lvl(
        ['000', '010', '000'],
        [[W(1, 1)], [W(0, 8)]],
      ),
    );
    g3.launchFile(0);
    g3.runUntilIdle();
    expect(g3.wagons[0].state).toBe('dock');
    expect(g3.docks[0]).toBe(0);
    expect(g3.wagons[0].drops).toBe(1);
  });

  it('double-coat cells need two drops and keep blocking after the first', () => {
    const g = new Game(lvl(['A0'], [[W(0, 3)]]));
    expect(g.totalCoats).toBe(3);
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
    const g2 = new Game(lvl(['A'], [[W(0, 1)], [W(0, 1)]]));
    g2.launchFile(0);
    g2.runUntilIdle();
    expect(g2.paint[0]).toBe(1);
    expect(g2.status).toBe('playing');
    g2.launchFile(1);
    g2.runUntilIdle();
    expect(g2.status).toBe('won');
  });
});

describe('depot, rails and docks', () => {
  it('only file heads are playable and files advance', () => {
    const g = new Game(lvl(['01'], [[W(0, 1), W(1, 1)]]));
    expect(g.head(0)!.color).toBe(0);
    g.launchFile(0);
    expect(g.head(0)!.color).toBe(1);
  });

  it('respects the rail capacity (including wagons waiting at the gate)', () => {
    const g = new Game(lvl(['0000'], [[W(0, 1), W(0, 1), W(0, 1)], [W(0, 1)]], { railCap: 2 }));
    expect(g.launchFile(0)).toBe('ok');
    expect(g.launchFile(0)).toBe('ok');
    expect(g.launchFile(1)).toBe('railFull');
    expect(g.railCount()).toBe(2);
  });

  it('keeps a minimum spacing between wagons entering the rails', () => {
    const g = new Game(lvl(['...0', '....', '....', '....'], [[W(0, 1), W(0, 1)]]));
    // only one cell but two wagons of 1: second will dock; we only test spacing
    g.launchFile(0);
    g.launchFile(0);
    g.step();
    expect(g.rail.length).toBe(1);
    g.step();
    expect(g.rail.length).toBe(1);
    g.step();
    expect(g.rail.length).toBe(2);
    const [a, b] = g.rail.map((id) => g.wagons[id].pos);
    expect(a - b).toBe(GATE_SPACING);
  });

  it('loses when a wagon finishes with drops and every dock is full, and can continue with an extra dock', () => {
    const level = lvl(['000', '010', '000'], [[W(1, 1)], [W(0, 8)]], { docks: 0 });
    const g = new Game(level);
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.status).toBe('lost');
    expect(g.stuck).toBe(0);
    g.continueWithExtraDock();
    expect(g.status).toBe('playing');
    expect(g.docks).toEqual([0, -1]);
    g.launchFile(1);
    g.runUntilIdle();
    g.launchDock(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
  });

  it('relaunches docked wagons', () => {
    const g = new Game(lvl(['000', '010', '000'], [[W(1, 1)], [W(0, 8)]]));
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.canLaunchDock(0)).toBe('ok');
    expect(g.canLaunchDock(1)).toBe('empty');
    g.launchFile(1);
    g.runUntilIdle();
    g.launchDock(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
    expect(g.freeDocks()).toBe(5);
  });

  it('hides mystery wagons until they reach the head of their file', () => {
    const g = new Game(lvl(['01'], [[W(0, 1), W(1, 1, { mystery: true })]]));
    expect(g.isHidden(1)).toBe(true);
    g.launchFile(0);
    expect(g.isHidden(1)).toBe(false);
    expect(g.drainEvents().some((e) => e.t === 'reveal' && e.wagon === 1)).toBe(true);
  });

  it('linked wagons depart together and are locked until both are heads', () => {
    const level = lvl(['0011'], [[W(0, 1), W(0, 1, { link: 7 })], [W(1, 2, { link: 7 })]]);
    const g = new Game(level);
    expect(g.canLaunchFile(1)).toBe('locked');
    expect(g.launchFile(0)).toBe('ok');
    expect(g.canLaunchFile(1)).toBe('ok');
    expect(g.launchFile(1)).toBe('ok');
    expect(g.railCount()).toBe(3);
    expect(g.depotCount()).toBe(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
  });

  it('linked pair needs two rail slots', () => {
    const level = lvl(['0011'], [[W(0, 2, { link: 1 })], [W(1, 2, { link: 1 })]], { railCap: 1 });
    expect(new Game(level).canLaunchFile(0)).toBe('railFull');
  });

  it('rainbow booster paints any colour and vanishes after its lap', () => {
    const g = new Game(lvl(['012'], [[W(0, 1)], [W(1, 1)], [W(2, 1)]]));
    expect(g.launchRainbow(2)).toBe('ok');
    g.runUntilIdle();
    expect(g.remainingCoats).toBe(1);
    expect(g.wagons[3].state).toBe('gone');
    expect(g.freeDocks()).toBe(5);
  });

  it('shuffle keeps every wagon and removes links', () => {
    const level = lvl(['0011', '2233'], [[W(3, 2), W(2, 2, { link: 1 })], [W(1, 2, { link: 1 }), W(0, 2)]]);
    const g = new Game(level);
    g.shuffleDepot(new Rng(3));
    const ids = g.files.flat().sort();
    expect(ids).toEqual([0, 1, 2, 3]);
    expect(g.wagons.every((w) => w.link === -1)).toBe(true);
    g.files.forEach((f, fi) => f.forEach((id) => expect(g.wagons[id].file).toBe(fi)));
  });

  it('a wagon that empties on the winning drop leaves the rails', () => {
    const g = new Game(lvl(['0'], [[W(0, 1)]]));
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
    expect(g.rail.length).toBe(0);
    expect(g.wagons[0].state).toBe('gone');
  });

  it('emits colorDone and won', () => {
    const g = new Game(lvl(['01'], [[W(0, 1)], [W(1, 1)]]));
    g.launchFile(0);
    g.launchFile(1);
    g.runUntilIdle();
    const ev = g.drainEvents();
    expect(ev.filter((e) => e.t === 'colorDone').length).toBe(2);
    expect(ev[ev.length - 1].t).toBe('won');
  });

  it('is deterministic', () => {
    const level = lvl(['0120', '1201', '2012'], [[W(0, 2), W(1, 2)], [W(2, 3), W(0, 2)], [W(1, 2), W(2, 1)]]);
    const run = () => {
      const g = new Game(level);
      const log: string[] = [];
      for (let i = 0; i < 200; i++) {
        if (i % 7 === 0) g.launchFile(i % 3);
        if (i % 11 === 0) g.launchDock(0);
        g.step();
        log.push(g.stateKey());
      }
      return log.join(';');
    };
    expect(run()).toBe(run());
  });

  it('clone is independent', () => {
    const g = new Game(lvl(['01'], [[W(0, 1)], [W(1, 1)]]));
    const c = g.clone();
    c.launchFile(0);
    c.runUntilIdle();
    expect(g.paint[0]).toBe(0);
    expect(g.files[0].length).toBe(1);
  });

  it('ignores actions after the game ended', () => {
    const g = new Game(lvl(['0'], [[W(0, 1)], [W(0, 0)]]));
    g.launchFile(0);
    g.runUntilIdle();
    expect(g.status).toBe('won');
    expect(g.launchFile(1)).toBe('notPlaying');
    expect(g.launchRainbow()).toBe('notPlaying');
  });
});

describe('solo lap simulation', () => {
  it('matches the engine for a single wagon', () => {
    const level = lvl(['...0', '....', '....', '....'], [[W(1, 6)], [W(0, 8)]]);
    const g = new Game(level);
    g.launchFile(0);
    g.runUntilIdle();
    const g2 = new Game(level);
    const paint = new Uint8Array(16);
    const used = simulateSoloLap(g2.geo, g2.color, g2.need, paint, 1, 6);
    expect(Array.from(paint)).toEqual(Array.from(g.paint));
    expect(used).toBe(6 - g.wagons[0].drops);
  });
});

describe('solver', () => {
  it('solves a simple level and its solution replays to a win', () => {
    const level = lvl(['...0', '....', '....', '....'], [[W(1, 8)], [W(0, 8)]]);
    const r = solve(level);
    expect(r.solvable).toBe(true);
    expect(replay(level, r.moves).status).toBe('won');
  });

  it('detects an impossible level (needs a dock but has none)', () => {
    // inner green hidden by a red ring; green is first in the only file
    const level = lvl(['000', '010', '000'], [[W(1, 1), W(0, 8)]], { docks: 0 });
    expect(solve(level).solvable).toBe(false);
    expect(minDocks({ ...level, docks: 3 })).toBe(1);
  });

  it('trap rate is 0 for a trivially safe level', () => {
    const level = lvl(['01'], [[W(0, 1)], [W(1, 1)]]);
    expect(trapRate(level, 10)).toBe(0);
  });
});

describe('rng', () => {
  it('is deterministic and hashes strings', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
  });
});
