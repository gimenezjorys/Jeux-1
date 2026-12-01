/** Save data schema. Bump SAVE_VERSION and add a migration in save.ts when changing it. */

export const SAVE_VERSION = 1;

export type BoosterId = 'dock' | 'shuffle' | 'rainbow';

export interface Settings {
  sfx: boolean;
  music: boolean;
  haptics: boolean;
  colorblind: boolean;
  /** 'auto' = browser language (en by default, fr when the browser is French). */
  lang: 'auto' | 'en' | 'fr';
}

export interface SaveData {
  version: number;
  /** Highest level unlocked (1-based). Levels above 100 are infinite levels. */
  unlocked: number;
  /** Completed fixed/infinite levels: level number → best stars-like flag (1 = done, 2 = done without booster). */
  done: Record<string, number>;
  coins: number;
  boosters: Record<BoosterId, number>;
  /** Boosters already granted for free when first unlocked. */
  boosterGifts: BoosterId[];
  /** Picture keys completed (album). */
  album: string[];
  /** Collections whose completion reward was claimed. */
  albumRewards: string[];
  /** Cosmetics. */
  owned: string[];
  railSkin: string;
  wagonSkin: string;
  /** Tutorials / mechanic intros already shown. */
  seen: string[];
  daily: {
    /** Last completed daily date (YYYY-MM-DD) or ''. */
    last: string;
    streak: number;
    best: number;
  };
  stats: {
    wins: number;
    losses: number;
    painted: number;
    playSeconds: number;
  };
  settings: Settings;
}

export function defaultSave(): SaveData {
  return {
    version: SAVE_VERSION,
    unlocked: 1,
    done: {},
    coins: 0,
    boosters: { dock: 0, shuffle: 0, rainbow: 0 },
    boosterGifts: [],
    album: [],
    albumRewards: [],
    owned: ['rail-classic', 'wagon-classic'],
    railSkin: 'rail-classic',
    wagonSkin: 'wagon-classic',
    seen: [],
    daily: { last: '', streak: 0, best: 0 },
    stats: { wins: 0, losses: 0, painted: 0, playSeconds: 0 },
    settings: { sfx: true, music: true, haptics: true, colorblind: false, lang: 'auto' },
  };
}
