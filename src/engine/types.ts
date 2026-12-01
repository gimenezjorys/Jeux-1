/** Pure data types shared by the rules engine, generator, solver and the game. */

export interface WagonDef {
  /** Palette index of the paint carried. */
  color: number;
  /** Number of paint drops (one drop = one coat on one cell). */
  drops: number;
  /** Colour hidden until the wagon reaches the head of its file. */
  mystery?: boolean;
  /** Link group id; exactly two wagons share an id. Linked wagons depart together. */
  link?: number;
}

export type Tier = 0 | 1 | 2 | 3; // 0 tutorial/easy, 1 medium, 2 hard, 3 very hard

export interface LevelDef {
  id: string;
  /** Image key (see content/images). */
  image: string;
  w: number;
  h: number;
  /** Hex colours, index = palette id. */
  palette: string[];
  /** Row-major, length w*h. -1 = empty cell, else palette index. */
  cells: number[];
  /** Optional, row-major: number of coats required (1 or 2). Missing = all 1. */
  coats?: number[];
  /** Wagon files (queues). Index 0 = head of the file. */
  files: WagonDef[][];
  /** Number of dock slots. */
  docks: number;
  /** Max wagons on the rails (incl. waiting at the gate). */
  railCap: number;
  tier: Tier;
  /** Measured stats (optional, filled by the generator). */
  stats?: LevelStats;
}

export interface LevelStats {
  wagons: number;
  cells: number;
  minDocks: number;
  /** Fraction (0..1) of random sequential play-outs that lose. */
  trapRate: number;
  /** Difficulty score used for ranking. */
  score: number;
}

export type WagonState = 'queue' | 'boarding' | 'rail' | 'dock' | 'stuck' | 'gone';

export interface Wagon {
  id: number;
  color: number;
  drops: number;
  /** Initial drops (for display ratios). */
  maxDrops: number;
  mystery: boolean;
  link: number;
  rainbow: boolean;
  state: WagonState;
  /** Station index along the loop (-1 = at the gate). */
  pos: number;
  /** File index when queued (also original file). */
  file: number;
  /** Dock slot when docked. */
  dock: number;
}

export type GameStatus = 'playing' | 'won' | 'lost';

export type LaunchResult = 'ok' | 'railFull' | 'locked' | 'empty' | 'notPlaying';

export type GameEvent =
  | { t: 'launch'; wagon: number; from: 'file' | 'dock' | 'booster'; file?: number; dock?: number }
  | { t: 'enter'; wagon: number }
  | { t: 'paint'; wagon: number; cell: number; station: number; coat: number; done: boolean }
  | { t: 'empty'; wagon: number; station: number }
  | { t: 'dock'; wagon: number; dock: number }
  | { t: 'colorDone'; color: number }
  | { t: 'stuck'; wagon: number }
  | { t: 'won' }
  | { t: 'reveal'; wagon: number };
