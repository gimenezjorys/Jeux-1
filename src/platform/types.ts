/** Platform abstraction (web / itch / crazygames). Implementations never throw. */

export type PlatformId = 'web' | 'itch' | 'crazygames';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Platform {
  readonly id: PlatformId;
  /** True when rewarded / midgame ads exist on this platform. */
  readonly hasAds: boolean;
  /** Initialise SDKs. Resolves even if the SDK fails or is blocked. */
  init(): Promise<void>;
  loadingStart(): void;
  loadingStop(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  /** Celebrate a big moment (level win). */
  happytime(): void;
  /** Ad between levels (rate-limited by the implementation). Resolves when done or failed. */
  showMidgame(): Promise<void>;
  /** Rewarded ad. Resolves true only if the reward must be granted. */
  showRewarded(): Promise<boolean>;
  /** Persistent storage (platform data module or localStorage). */
  storage: KeyValueStore;
  /** Called with true when an ad starts (game must mute audio) and false when it ends. */
  onAdAudio: (muted: boolean) => void;
  /** Preferred language reported by the platform, if any (e.g. 'fr'). */
  language(): string | null;
}
