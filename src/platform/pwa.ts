/**
 * Progressive Web App support: service worker registration and build metadata.
 * `__APP_VERSION__` and `__BUILD_TIME__` are injected by `vite.config.ts` (`define`).
 */

declare global {
  const __APP_VERSION__: string;
  const __BUILD_TIME__: string;
}

/** Game version from package.json ("0.0.0" when not built by Vite, e.g. in unit tests). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';

/** ISO build timestamp ("dev" on the dev server and outside Vite). */
export const BUILD_TIME: string = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : 'dev';

/**
 * Register `./sw.js` (written by `scripts/postbuild.ts`) for offline play.
 * Only for the production web build: CrazyGames ships no service worker and itch.io serves the
 * game inside an iframe on a CDN where a worker brings nothing.
 */
export function registerServiceWorker(): void {
  if (import.meta.env.MODE !== 'web' || !import.meta.env.PROD) return;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  const register = (): void => {
    try {
      navigator.serviceWorker.register('./sw.js').catch((err: unknown) => {
        console.warn('Service worker registration failed', err);
      });
    } catch (err) {
      console.warn('Service worker registration failed', err);
    }
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
