/**
 * CrazyGames platform (HTML5 SDK v3, https://docs.crazygames.com/sdk/intro/).
 *
 * - The SDK script is loaded dynamically in init() (6 s timeout), then `await SDK.init()`.
 *   If loading/initialising fails, or the environment is 'disabled', everything falls back to
 *   plain web behaviour (no ads, localStorage). Nothing here ever throws.
 * - Storage: SDK.data (synchronous, localStorage-like API, synced to the CrazyGames account) when the
 *   environment is 'crazygames'; localStorage otherwise. Keys missing from SDK.data are read through
 *   from localStorage once and copied in (keeps progress made before the data module was used).
 * - Midgame ads are rate-limited here too (MidgameLimiter), on top of the SDK's own limits.
 */

import type { KeyValueStore, Platform } from './types.ts';
import { createSafeStorage, getLocalStorage } from './web.ts';

export const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
export const SDK_LOAD_TIMEOUT_MS = 6000;
/** Midgame: whole request (auction + video) must settle within this delay. */
export const MIDGAME_TIMEOUT_MS = 60_000;
/** Rewarded: the video must start within this delay... */
export const REWARDED_START_TIMEOUT_MS = 60_000;
/** ...and finish within this delay once started (rewarded videos can be long). */
export const REWARDED_PLAY_TIMEOUT_MS = 180_000;

export type CrazyEnvironment = 'local' | 'crazygames' | 'disabled';

interface AdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: unknown) => void;
}

/** Subset of the CrazyGames HTML5 SDK v3 used by the game. */
export interface CrazySdk {
  init(): Promise<void>;
  environment: CrazyEnvironment;
  game: {
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?(listener: (settings: { muteAudio?: boolean }) => void): void;
  };
  ad: {
    requestAd(type: 'midgame' | 'rewarded', callbacks: AdCallbacks): void;
    hasAdblock(): Promise<boolean>;
  };
  data: KeyValueStore;
  user?: { systemInfo?: { locale?: string } };
}

/**
 * Midgame ad policy: never before `minLevels` levels finished in the session, and at most one ad
 * every `minIntervalMs`. Call `levelFinished()` at each level end, `canShow()` before requesting,
 * and `shown()` once an ad actually started.
 */
export class MidgameLimiter {
  readonly minIntervalMs: number;
  readonly minLevels: number;
  private readonly now: () => number;
  private levels = 0;
  private lastShownAt: number | null = null;

  constructor(opts: { minIntervalMs?: number; minLevels?: number; now?: () => number } = {}) {
    this.minIntervalMs = opts.minIntervalMs ?? 180_000;
    this.minLevels = opts.minLevels ?? 2;
    this.now = opts.now ?? (() => Date.now());
  }

  get levelsFinished(): number {
    return this.levels;
  }

  levelFinished(): void {
    this.levels += 1;
  }

  canShow(): boolean {
    if (this.levels < this.minLevels) return false;
    return this.lastShownAt === null || this.now() - this.lastShownAt >= this.minIntervalMs;
  }

  shown(): void {
    this.lastShownAt = this.now();
  }
}

/** 'fr-FR' → 'fr', 'EN_us' → 'en'; null for anything unusable. */
export function localeToLanguage(locale: unknown): string | null {
  if (typeof locale !== 'string') return null;
  const lang = locale.trim().split(/[-_]/)[0]?.toLowerCase() ?? '';
  return /^[a-z]{2,3}$/.test(lang) ? lang : null;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

function findSdk(): CrazySdk | null {
  const cg = (globalThis as { CrazyGames?: { SDK?: CrazySdk } }).CrazyGames;
  return cg?.SDK ?? null;
}

/** Inject the SDK <script> (once) and resolve with window.CrazyGames.SDK, or null on failure/timeout. */
export function loadSdkScript(timeoutMs = SDK_LOAD_TIMEOUT_MS): Promise<CrazySdk | null> {
  const existing = findSdk();
  if (existing) return Promise.resolve(existing);
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise<CrazySdk | null>((resolve) => {
    let done = false;
    const finish = (sdk: CrazySdk | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(sdk);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.onload = () => finish(findSdk());
      script.onerror = () => finish(null);
      document.head.appendChild(script);
    } catch {
      finish(null);
    }
  });
}

/**
 * SDK.data as a KeyValueStore that never throws. Reads fall back to `local` for keys absent from
 * SDK.data (and copy them in), errors fall back to `local` entirely.
 */
function createSdkDataStorage(data: KeyValueStore, local: KeyValueStore): KeyValueStore {
  return {
    getItem(key: string): string | null {
      let v: string | null;
      try {
        v = data.getItem(key);
      } catch {
        return local.getItem(key);
      }
      if (v !== null && v !== undefined) return v;
      const legacy = local.getItem(key);
      if (legacy !== null) {
        try {
          data.setItem(key, legacy);
        } catch {
          // Copy is best-effort; the legacy value is still returned.
        }
      }
      return legacy;
    },
    setItem(key: string, value: string): void {
      try {
        data.setItem(key, value);
      } catch {
        local.setItem(key, value);
      }
    },
    removeItem(key: string): void {
      try {
        data.removeItem(key);
      } catch {
        // Ignored: also removed from local below.
      }
      local.removeItem(key);
    },
  };
}

export interface CrazyGamesDeps {
  /** Resolves with the SDK object (not yet initialised) or null. Default: inject the script tag. */
  loadSdk?: () => Promise<CrazySdk | null>;
  /** Fallback / pre-init storage. Default: localStorage with an in-memory fallback. */
  local?: KeyValueStore;
  now?: () => number;
}

export interface CrazyGamesPlatform extends Platform {
  readonly id: 'crazygames';
  /** Midgame ad policy (exposed for tests and debugging). */
  readonly midgame: MidgameLimiter;
  /** SDK environment after init (null if the SDK could not be loaded). */
  environment(): CrazyEnvironment | null;
  /** True when an adblocker was detected: rewarded buttons should show a notice instead. */
  adblocked(): boolean;
  /** CrazyGames 'muteAudio' site setting: when true the game must stay silent (overrides in-game toggles). */
  siteMuted(): boolean;
  /** Called when the CrazyGames 'muteAudio' setting changes. */
  onSiteMute: (muted: boolean) => void;
}

export function createCrazyGamesPlatform(deps: CrazyGamesDeps = {}): CrazyGamesPlatform {
  const local = deps.local ?? createSafeStorage(getLocalStorage());
  const loadSdk = deps.loadSdk ?? (() => loadSdkScript());
  const midgame = new MidgameLimiter({ now: deps.now });

  let sdk: CrazySdk | null = null;
  let env: CrazyEnvironment | null = null;
  let adblock = false;
  let muted = false;
  let storage: KeyValueStore = local;
  let inGameplay = false;
  let adBusy = false;
  let initPromise: Promise<void> | null = null;

  /** SDK usable for events and ads ('local' shows demo overlays, 'crazygames' is live). */
  const live = (): CrazySdk | null => (sdk && (env === 'crazygames' || env === 'local') ? sdk : null);

  const call = (fn: (s: CrazySdk) => void): void => {
    const s = live();
    if (!s) return;
    try {
      fn(s);
    } catch {
      // SDK errors must never break the game.
    }
  };

  const platform: CrazyGamesPlatform = {
    id: 'crazygames',
    midgame,
    get hasAds() {
      return live() !== null;
    },
    storage: {
      getItem: (k) => storage.getItem(k),
      setItem: (k, v) => storage.setItem(k, v),
      removeItem: (k) => storage.removeItem(k),
    },
    onAdAudio: () => {},
    onSiteMute: () => {},

    init() {
      initPromise ??= (async () => {
        try {
          const s = await withTimeout(loadSdk(), SDK_LOAD_TIMEOUT_MS);
          if (!s) return;
          await withTimeout(s.init(), SDK_LOAD_TIMEOUT_MS);
          sdk = s;
          env = s.environment;
        } catch {
          sdk = null;
          env = null;
          return;
        }
        const s = live();
        if (!s) return;
        if (env === 'crazygames') {
          try {
            if (s.data) storage = createSdkDataStorage(s.data, local);
          } catch {
            storage = local;
          }
        }
        try {
          muted = s.game.settings?.muteAudio === true;
          s.game.addSettingsChangeListener?.((settings) => {
            const m = settings?.muteAudio === true;
            if (m === muted) return;
            muted = m;
            try {
              platform.onSiteMute(m);
            } catch {
              // Listener errors are the game's; never let them reach the SDK.
            }
          });
        } catch {
          muted = false;
        }
        try {
          adblock = (await withTimeout(s.ad.hasAdblock(), SDK_LOAD_TIMEOUT_MS)) === true;
        } catch {
          adblock = false;
        }
      })();
      return initPromise;
    },

    loadingStart: () => call((s) => s.game.loadingStart()),
    loadingStop: () => call((s) => s.game.loadingStop()),
    gameplayStart() {
      if (inGameplay) return;
      inGameplay = true;
      call((s) => s.game.gameplayStart());
    },
    gameplayStop() {
      if (!inGameplay) return;
      inGameplay = false;
      call((s) => s.game.gameplayStop());
    },
    happytime: () => call((s) => s.game.happytime()),

    showMidgame() {
      midgame.levelFinished();
      const s = live();
      if (!s || adBusy || !midgame.canShow()) return Promise.resolve();
      return runAd(s, 'midgame', MIDGAME_TIMEOUT_MS, MIDGAME_TIMEOUT_MS).then(() => undefined);
    },

    showRewarded() {
      const s = live();
      if (!s || adBusy || adblock) return Promise.resolve(false);
      return runAd(s, 'rewarded', REWARDED_START_TIMEOUT_MS, REWARDED_PLAY_TIMEOUT_MS);
    },

    language() {
      try {
        return localeToLanguage(live()?.user?.systemInfo?.locale);
      } catch {
        return null;
      }
    },
    environment: () => env,
    adblocked: () => adblock,
    siteMuted: () => muted,
  };

  /**
   * Request an ad. Resolves true only on adFinished; false on adError or timeout.
   * The start timeout runs from the request. For rewarded ads, once the video starts the play
   * timeout replaces it; midgame ads keep a single overall budget from the request.
   */
  function runAd(s: CrazySdk, type: 'midgame' | 'rewarded', startMs: number, playMs: number): Promise<boolean> {
    adBusy = true;
    return new Promise<boolean>((resolve) => {
      let started = false;
      let settled = false;
      const audio = (m: boolean) => {
        try {
          platform.onAdAudio(m);
        } catch {
          // Audio callback errors must not block the ad flow.
        }
      };
      const settle = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        adBusy = false;
        if (started) audio(false);
        resolve(ok);
      };
      let timer = setTimeout(() => settle(false), startMs);
      try {
        s.ad.requestAd(type, {
          adStarted: () => {
            if (settled || started) return;
            started = true;
            if (type === 'midgame') midgame.shown();
            audio(true);
            if (type === 'rewarded') {
              clearTimeout(timer);
              timer = setTimeout(() => settle(false), playMs);
            }
          },
          adFinished: () => settle(true),
          adError: () => settle(false),
        });
      } catch {
        settle(false);
      }
    });
  }

  return platform;
}
