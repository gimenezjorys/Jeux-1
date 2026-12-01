/** Web / itch.io platform: no ads, no SDK, localStorage with an in-memory fallback. */

import type { KeyValueStore, Platform } from './types.ts';

/** window.localStorage, or null when absent or blocked (accessing it can throw a SecurityError). */
export function getLocalStorage(): KeyValueStore | null {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    return ls ?? null;
  } catch {
    return null;
  }
}

/**
 * Wrap a backing store so that no call ever throws.
 * Values written during the session are also kept in memory, so the game keeps working
 * (for the session) when the backing store is missing, blocked (private mode) or full (quota).
 */
export function createSafeStorage(backing: KeyValueStore | null): KeyValueStore {
  /** Session overlay: string = value written this session, null = removed this session. */
  const mem = new Map<string, string | null>();
  return {
    getItem(key: string): string | null {
      if (mem.has(key)) return mem.get(key) ?? null;
      if (!backing) return null;
      try {
        return backing.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      mem.set(key, value);
      try {
        backing?.setItem(key, value);
      } catch {
        // Quota exceeded / storage blocked: the in-memory copy keeps the session going.
      }
    },
    removeItem(key: string): void {
      mem.set(key, null);
      try {
        backing?.removeItem(key);
      } catch {
        // Ignored: the in-memory overlay already reports the key as removed.
      }
    },
  };
}

export function createWebPlatform(id: 'web' | 'itch'): Platform {
  return {
    id,
    hasAds: false,
    init: () => Promise.resolve(),
    loadingStart() {},
    loadingStop() {},
    gameplayStart() {},
    gameplayStop() {},
    happytime() {},
    showMidgame: () => Promise.resolve(),
    showRewarded: () => Promise.resolve(false),
    storage: createSafeStorage(getLocalStorage()),
    onAdAudio: () => {},
    language: () => null,
  };
}
