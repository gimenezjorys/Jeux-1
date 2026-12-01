import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSafeStorage, createWebPlatform, getLocalStorage } from './web.ts';
import {
  MIDGAME_TIMEOUT_MS,
  MidgameLimiter,
  REWARDED_PLAY_TIMEOUT_MS,
  REWARDED_START_TIMEOUT_MS,
  SDK_LOAD_TIMEOUT_MS,
  createCrazyGamesPlatform,
  localeToLanguage,
} from './crazygames.ts';
import type { CrazyEnvironment, CrazySdk } from './crazygames.ts';
import { createPlatform } from './index.ts';
import type { KeyValueStore } from './types.ts';

class MemKV implements KeyValueStore {
  map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

const throwing: KeyValueStore = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('MidgameLimiter', () => {
  it('waits for 2 finished levels, then allows one ad every 3 minutes', () => {
    let t = 0;
    const l = new MidgameLimiter({ now: () => t });
    expect(l.canShow()).toBe(false);
    l.levelFinished();
    expect(l.canShow()).toBe(false);
    l.levelFinished();
    expect(l.levelsFinished).toBe(2);
    expect(l.canShow()).toBe(true);
    l.shown();
    t += 179_999;
    expect(l.canShow()).toBe(false);
    t += 1;
    expect(l.canShow()).toBe(true);
  });

  it('accepts custom thresholds', () => {
    let t = 1000;
    const l = new MidgameLimiter({ minLevels: 0, minIntervalMs: 10, now: () => t });
    expect(l.canShow()).toBe(true);
    l.shown();
    t += 9;
    expect(l.canShow()).toBe(false);
    t += 1;
    expect(l.canShow()).toBe(true);
  });
});

describe('localeToLanguage', () => {
  it.each([
    ['fr-FR', 'fr'],
    ['en-US', 'en'],
    ['EN_us', 'en'],
    ['de', 'de'],
    ['', null],
    ['1234', null],
    [undefined, null],
    [42, null],
  ])('%p → %p', (input, out) => {
    expect(localeToLanguage(input)).toBe(out);
  });
});

describe('web storage', () => {
  it('passes through to a working backing store', () => {
    const kv = new MemKV();
    const s = createSafeStorage(kv);
    s.setItem('a', '1');
    expect(kv.map.get('a')).toBe('1');
    expect(s.getItem('a')).toBe('1');
    kv.map.set('b', '2');
    expect(s.getItem('b')).toBe('2');
    s.removeItem('a');
    expect(kv.map.has('a')).toBe(false);
    expect(s.getItem('a')).toBeNull();
  });

  it('falls back to memory when there is no backing store', () => {
    const s = createSafeStorage(null);
    expect(s.getItem('x')).toBeNull();
    s.setItem('x', 'y');
    expect(s.getItem('x')).toBe('y');
    s.removeItem('x');
    expect(s.getItem('x')).toBeNull();
  });

  it('falls back to memory when the backing store throws (private mode, quota)', () => {
    const s = createSafeStorage(throwing);
    expect(() => s.getItem('x')).not.toThrow();
    expect(s.getItem('x')).toBeNull();
    expect(() => s.setItem('x', 'y')).not.toThrow();
    expect(s.getItem('x')).toBe('y');
    expect(() => s.removeItem('x')).not.toThrow();
    expect(s.getItem('x')).toBeNull();
  });

  it('keeps the session value when only writes fail (quota exceeded)', () => {
    const kv = new MemKV();
    kv.map.set('k', 'old');
    const s = createSafeStorage({ ...throwing, getItem: (k) => kv.getItem(k) });
    expect(s.getItem('k')).toBe('old');
    s.setItem('k', 'new');
    expect(s.getItem('k')).toBe('new');
  });

  describe('getLocalStorage', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('returns null when localStorage is missing (node)', () => {
      expect(getLocalStorage()).toBeNull();
    });

    it('returns null when accessing localStorage throws', () => {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() {
          throw new Error('SecurityError');
        },
      });
      try {
        expect(getLocalStorage()).toBeNull();
        const p = createWebPlatform('web');
        p.storage.setItem('a', 'b');
        expect(p.storage.getItem('a')).toBe('b');
      } finally {
        Reflect.deleteProperty(globalThis, 'localStorage');
      }
    });

    it('uses window.localStorage when available', () => {
      const kv = new MemKV();
      vi.stubGlobal('localStorage', kv);
      const p = createWebPlatform('itch');
      p.storage.setItem('save', '{}');
      expect(kv.map.get('save')).toBe('{}');
    });
  });
});

describe('web platform', () => {
  it('has no ads and resolves immediately', async () => {
    const p = createWebPlatform('web');
    expect(p.id).toBe('web');
    expect(p.hasAds).toBe(false);
    await expect(p.init()).resolves.toBeUndefined();
    await expect(p.showMidgame()).resolves.toBeUndefined();
    await expect(p.showRewarded()).resolves.toBe(false);
    expect(p.language()).toBeNull();
    expect(() => {
      p.loadingStart();
      p.loadingStop();
      p.gameplayStart();
      p.gameplayStop();
      p.happytime();
    }).not.toThrow();
  });
});

interface FakeSdk extends CrazySdk {
  calls: string[];
  lastAd: { type: string; cb: { adStarted?: () => void; adFinished?: () => void; adError?: (e: unknown) => void } } | null;
  settingsListener: ((s: { muteAudio?: boolean }) => void) | null;
}

function fakeSdk(env: CrazyEnvironment = 'crazygames', opts: { adblock?: boolean; initFails?: boolean } = {}): FakeSdk {
  const calls: string[] = [];
  const sdk: FakeSdk = {
    calls,
    lastAd: null,
    settingsListener: null,
    environment: env,
    init: () => (opts.initFails ? Promise.reject(new Error('init failed')) : Promise.resolve()),
    game: {
      loadingStart: () => calls.push('loadingStart'),
      loadingStop: () => calls.push('loadingStop'),
      gameplayStart: () => calls.push('gameplayStart'),
      gameplayStop: () => calls.push('gameplayStop'),
      happytime: () => calls.push('happytime'),
      settings: { muteAudio: false },
      addSettingsChangeListener: (l) => {
        sdk.settingsListener = l;
      },
    },
    ad: {
      requestAd: (type, cb) => {
        calls.push(`ad:${type}`);
        sdk.lastAd = { type, cb };
      },
      hasAdblock: () => Promise.resolve(opts.adblock === true),
    },
    data: new MemKV(),
    user: { systemInfo: { locale: 'fr-FR' } },
  };
  return sdk;
}

function clearAd(sdk: FakeSdk): void {
  sdk.lastAd = null;
}

describe('crazygames platform', () => {
  let t = 0;
  const now = () => t;
  beforeEach(() => {
    t = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function ready(sdk: FakeSdk, local: KeyValueStore = new MemKV()) {
    const p = createCrazyGamesPlatform({ loadSdk: () => Promise.resolve(sdk), local, now });
    const audio: boolean[] = [];
    p.onAdAudio = (m) => audio.push(m);
    await p.init();
    return { p, audio };
  }

  it('initialises the SDK and forwards game events (gameplay deduplicated)', async () => {
    const sdk = fakeSdk();
    const { p } = await ready(sdk);
    expect(p.environment()).toBe('crazygames');
    expect(p.hasAds).toBe(true);
    p.loadingStart();
    p.loadingStop();
    p.gameplayStart();
    p.gameplayStart();
    p.gameplayStop();
    p.gameplayStop();
    p.happytime();
    expect(sdk.calls).toEqual(['loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'happytime']);
    expect(p.language()).toBe('fr');
  });

  it('init is idempotent', async () => {
    const sdk = fakeSdk();
    const loadSdk = vi.fn(() => Promise.resolve(sdk as CrazySdk | null));
    const p = createCrazyGamesPlatform({ loadSdk, local: new MemKV() });
    await Promise.all([p.init(), p.init()]);
    expect(loadSdk).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['SDK not loaded', () => Promise.resolve(null)],
    ['load rejects', () => Promise.reject(new Error('blocked'))],
    ['init rejects', () => Promise.resolve(fakeSdk('crazygames', { initFails: true }))],
    ['disabled environment', () => Promise.resolve(fakeSdk('disabled'))],
  ])('falls back to web behaviour when %s', async (_name, loadSdk) => {
    const local = new MemKV();
    const p = createCrazyGamesPlatform({ loadSdk: loadSdk as () => Promise<CrazySdk | null>, local });
    await expect(p.init()).resolves.toBeUndefined();
    expect(p.hasAds).toBe(false);
    for (let i = 0; i < 3; i++) await expect(p.showMidgame()).resolves.toBeUndefined();
    await expect(p.showRewarded()).resolves.toBe(false);
    expect(p.language()).toBeNull();
    p.storage.setItem('k', 'v');
    expect(local.map.get('k')).toBe('v');
    expect(() => p.gameplayStart()).not.toThrow();
  });

  it('falls back when the SDK never loads (timeout)', async () => {
    vi.useFakeTimers();
    const p = createCrazyGamesPlatform({ loadSdk: () => new Promise(() => {}), local: new MemKV() });
    const init = p.init();
    await vi.advanceTimersByTimeAsync(SDK_LOAD_TIMEOUT_MS);
    await expect(init).resolves.toBeUndefined();
    expect(p.hasAds).toBe(false);
  });

  it('uses SDK.data on crazygames, reading legacy localStorage keys through', async () => {
    const sdk = fakeSdk('crazygames');
    const local = new MemKV();
    local.map.set('painttrain.save', '{"coins":5}');
    const { p } = await ready(sdk, local);
    expect(p.storage.getItem('painttrain.save')).toBe('{"coins":5}');
    expect((sdk.data as MemKV).map.get('painttrain.save')).toBe('{"coins":5}');
    p.storage.setItem('painttrain.save', '{"coins":6}');
    expect((sdk.data as MemKV).map.get('painttrain.save')).toBe('{"coins":6}');
    expect(local.map.get('painttrain.save')).toBe('{"coins":5}');
  });

  it('falls back to localStorage when SDK.data throws', async () => {
    const sdk = fakeSdk('crazygames');
    sdk.data = throwing;
    const local = new MemKV();
    const { p } = await ready(sdk, local);
    p.storage.setItem('a', '1');
    expect(p.storage.getItem('a')).toBe('1');
    expect(local.map.get('a')).toBe('1');
  });

  it('uses localStorage in the local environment', async () => {
    const sdk = fakeSdk('local');
    const local = new MemKV();
    const { p } = await ready(sdk, local);
    p.storage.setItem('a', '1');
    expect(local.map.get('a')).toBe('1');
    expect((sdk.data as MemKV).map.size).toBe(0);
    expect(p.hasAds).toBe(true);
  });

  it('rate-limits midgame ads: none before 2 levels, then one per 3 minutes', async () => {
    const sdk = fakeSdk();
    const { p, audio } = await ready(sdk);
    await p.showMidgame(); // level 1 finished
    expect(sdk.lastAd).toBeNull();
    const second = p.showMidgame(); // level 2 finished
    expect(sdk.lastAd?.type).toBe('midgame');
    sdk.lastAd?.cb.adStarted?.();
    expect(audio).toEqual([true]);
    sdk.lastAd?.cb.adFinished?.();
    await expect(second).resolves.toBeUndefined();
    expect(audio).toEqual([true, false]);

    clearAd(sdk);
    t += 60_000;
    await p.showMidgame();
    expect(sdk.lastAd).toBeNull();
    t += 120_000;
    const fourth = p.showMidgame();
    expect(sdk.lastAd).not.toBeNull();
    sdk.lastAd?.cb.adError?.('unfilled');
    await fourth;
  });

  it('does not count an unfilled midgame against the interval', async () => {
    const sdk = fakeSdk();
    const { p, audio } = await ready(sdk);
    await p.showMidgame();
    const a = p.showMidgame();
    sdk.lastAd?.cb.adError?.({ code: 'unfilled' });
    await a;
    expect(audio).toEqual([]);
    clearAd(sdk);
    const b = p.showMidgame();
    expect(sdk.lastAd).not.toBeNull();
    sdk.lastAd?.cb.adError?.('x');
    await b;
  });

  it('resolves a stuck midgame after the 60 s safety timeout and unmutes', async () => {
    vi.useFakeTimers();
    const sdk = fakeSdk();
    const { p, audio } = await ready(sdk);
    await p.showMidgame();
    const ad = p.showMidgame();
    sdk.lastAd?.cb.adStarted?.();
    await vi.advanceTimersByTimeAsync(MIDGAME_TIMEOUT_MS);
    await expect(ad).resolves.toBeUndefined();
    expect(audio).toEqual([true, false]);
    sdk.lastAd?.cb.adFinished?.();
    expect(audio).toEqual([true, false]);
  });

  it('rewarded resolves true only on adFinished', async () => {
    const sdk = fakeSdk();
    const { p, audio } = await ready(sdk);
    const ok = p.showRewarded();
    expect(sdk.lastAd?.type).toBe('rewarded');
    sdk.lastAd?.cb.adStarted?.();
    sdk.lastAd?.cb.adFinished?.();
    await expect(ok).resolves.toBe(true);
    expect(audio).toEqual([true, false]);

    const ko = p.showRewarded();
    sdk.lastAd?.cb.adError?.({ code: 'other' });
    await expect(ko).resolves.toBe(false);
    expect(audio).toEqual([true, false]);
  });

  it('rewarded resolves false on adblock without requesting an ad', async () => {
    const sdk = fakeSdk('crazygames', { adblock: true });
    const { p } = await ready(sdk);
    expect(p.adblocked()).toBe(true);
    await expect(p.showRewarded()).resolves.toBe(false);
    expect(sdk.lastAd).toBeNull();
  });

  it('rewarded times out when the ad never starts, or never finishes', async () => {
    vi.useFakeTimers();
    const sdk = fakeSdk();
    const { p, audio } = await ready(sdk);
    const a = p.showRewarded();
    await vi.advanceTimersByTimeAsync(REWARDED_START_TIMEOUT_MS);
    await expect(a).resolves.toBe(false);
    expect(audio).toEqual([]);

    const b = p.showRewarded();
    await vi.advanceTimersByTimeAsync(REWARDED_START_TIMEOUT_MS - 1);
    sdk.lastAd?.cb.adStarted?.();
    await vi.advanceTimersByTimeAsync(REWARDED_PLAY_TIMEOUT_MS - 1);
    sdk.lastAd?.cb.adFinished?.();
    await expect(b).resolves.toBe(true);

    const c = p.showRewarded();
    sdk.lastAd?.cb.adStarted?.();
    await vi.advanceTimersByTimeAsync(REWARDED_PLAY_TIMEOUT_MS);
    await expect(c).resolves.toBe(false);
    expect(audio).toEqual([true, false, true, false]);
  });

  it('never throws when requestAd throws', async () => {
    const sdk = fakeSdk();
    sdk.ad.requestAd = () => {
      throw new Error('boom');
    };
    const { p } = await ready(sdk);
    await expect(p.showRewarded()).resolves.toBe(false);
    await p.showMidgame();
    await expect(p.showMidgame()).resolves.toBeUndefined();
  });

  it('ignores a second ad request while one is running', async () => {
    const sdk = fakeSdk();
    const { p } = await ready(sdk);
    const first = p.showRewarded();
    await expect(p.showRewarded()).resolves.toBe(false);
    sdk.lastAd?.cb.adFinished?.();
    await expect(first).resolves.toBe(true);
  });

  it('reports the CrazyGames muteAudio setting and its changes', async () => {
    const sdk = fakeSdk();
    if (sdk.game.settings) sdk.game.settings.muteAudio = true;
    const { p } = await ready(sdk);
    expect(p.siteMuted()).toBe(true);
    const changes: boolean[] = [];
    p.onSiteMute = (m) => changes.push(m);
    sdk.settingsListener?.({ muteAudio: false });
    expect(p.siteMuted()).toBe(false);
    expect(changes).toEqual([false]);
  });
});

describe('createPlatform', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('picks the platform from the Vite mode', async () => {
    vi.stubEnv('MODE', 'itch');
    expect((await createPlatform()).id).toBe('itch');
    vi.stubEnv('MODE', 'crazygames');
    expect((await createPlatform()).id).toBe('crazygames');
    vi.stubEnv('MODE', 'production');
    expect((await createPlatform()).id).toBe('web');
  });
});
