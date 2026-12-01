/**
 * Platform selection by Vite mode. `import.meta.env.MODE` is replaced by a literal at build time,
 * so the CrazyGames branch (and its dynamic chunk) is dropped from the web and itch builds.
 */

import type { Platform } from './types.ts';
import { createWebPlatform } from './web.ts';

export type { Platform, PlatformId, KeyValueStore } from './types.ts';

/** Create the platform for the current build. Call `await platform.init()` before loading the save. */
export async function createPlatform(): Promise<Platform> {
  if (import.meta.env.MODE === 'crazygames') {
    try {
      const { createCrazyGamesPlatform } = await import('./crazygames.ts');
      return createCrazyGamesPlatform();
    } catch {
      return createWebPlatform('web');
    }
  }
  return createWebPlatform(import.meta.env.MODE === 'itch' ? 'itch' : 'web');
}
