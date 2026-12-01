/** Application-wide singletons: save data, platform, settings helpers. */
import type { Platform } from './platform/types.ts';
import { SaveStore } from './save/save.ts';
import type { BoosterId, SaveData } from './save/schema.ts';
import { audio } from './audio/audio.ts';
import { detectLang, setLang } from './i18n/index.ts';
import { BOOSTER_GIFT, BOOSTER_UNLOCK, BOOSTERS } from './content/economy.ts';

export interface App {
  platform: Platform;
  store: SaveStore;
  save: SaveData;
}

let app: App | null = null;

export function initApp(platform: Platform): App {
  const store = new SaveStore(platform.storage);
  const save = store.load();
  app = { platform, store, save };
  applySettings();
  return app;
}

export function getApp(): App {
  if (!app) throw new Error('app not initialised');
  return app;
}

export function persist(): void {
  const a = getApp();
  a.store.save(a.save);
}

/** Platform-level mute (CrazyGames 'muteAudio' setting) overrides the in-game toggles. */
export function siteMuted(): boolean {
  const p = getApp().platform as Platform & { siteMuted?: () => boolean };
  return typeof p.siteMuted === 'function' ? p.siteMuted() : false;
}

/** True when rewarded ads can be offered; false on platforms without ads or with an adblocker. */
export function rewardedAvailable(): boolean {
  const p = getApp().platform as Platform & { adblocked?: () => boolean };
  return p.hasAds && !(typeof p.adblocked === 'function' && p.adblocked());
}

/** True when the platform has ads but an adblocker prevents them (a notice must be shown). */
export function adsBlocked(): boolean {
  const p = getApp().platform as Platform & { adblocked?: () => boolean };
  return p.hasAds && typeof p.adblocked === 'function' && p.adblocked();
}

export function applySettings(): void {
  const a = getApp();
  const s = a.save.settings;
  const muted = siteMuted();
  audio.setSfxEnabled(s.sfx && !muted);
  audio.setMusicEnabled(s.music && !muted);
  const nav = typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language ?? ''] : [];
  setLang(detectLang(s.lang, a.platform.language(), nav));
  document.documentElement.classList.toggle('colorblind', s.colorblind);
}

export function vibrate(ms: number | number[]): void {
  const a = getApp();
  if (!a.save.settings.haptics) return;
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
  } catch {
    // vibration is optional
  }
}

export function addCoins(n: number): void {
  const a = getApp();
  a.save.coins = Math.max(0, Math.floor(a.save.coins + n));
  persist();
}

export function spendCoins(n: number): boolean {
  const a = getApp();
  if (a.save.coins < n) return false;
  a.save.coins -= n;
  persist();
  return true;
}

export function boosterUnlocked(id: BoosterId, level: number): boolean {
  return Math.max(level, getApp().save.unlocked) >= BOOSTER_UNLOCK[id];
}

/** Grants the free boosters of newly unlocked boosters; returns which ones were just gifted. */
export function grantBoosterGifts(level: number): BoosterId[] {
  const a = getApp();
  const out: BoosterId[] = [];
  for (const id of BOOSTERS) {
    if (level >= BOOSTER_UNLOCK[id] && !a.save.boosterGifts.includes(id)) {
      a.save.boosterGifts.push(id);
      a.save.boosters[id] += BOOSTER_GIFT;
      out.push(id);
    }
  }
  if (out.length) persist();
  return out;
}

export function markSeen(key: string): boolean {
  const a = getApp();
  if (a.save.seen.includes(key)) return false;
  a.save.seen.push(key);
  persist();
  return true;
}
