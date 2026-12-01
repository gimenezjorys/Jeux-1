export type Sfx =
  | 'click'
  | 'tap'
  | 'launch'
  | 'paint'
  | 'empty'
  | 'dock'
  | 'error'
  | 'reveal'
  | 'colorDone'
  | 'win'
  | 'lose'
  | 'coin'
  | 'booster'
  | 'unlock'
  | 'whoosh';

export interface PlayOptions {
  /** For 'paint': combo index (0,1,2...) → rising notes of a pentatonic scale. */
  step?: number;
  /** Stereo pan -1..1. */
  pan?: number;
  /** 0..1 multiplier. */
  volume?: number;
}
