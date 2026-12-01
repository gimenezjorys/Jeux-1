import './style.css';
import { createPlatform } from './platform/index.ts';
import { registerServiceWorker } from './platform/pwa.ts';
import { initApp, getApp, applySettings } from './app.ts';
import { audio } from './audio/audio.ts';
import { BoardRenderer } from './render/board.ts';
import { initGameScreen, setAlbumKeys, activeSession, startCustom, startLevel } from './ui/game.ts';
import { Session } from './game/session.ts';
import { expand } from './engine/solver.ts';
import { showMenu } from './ui/screens.ts';
import { currentScreen, dialogOpen, closeTopDialog } from './ui/router.ts';
import { loadImages } from './content/levels.ts';

async function boot(): Promise<void> {
  const platform = await createPlatform();
  platform.loadingStart();
  await platform.init();
  const app = initApp(platform);
  platform.onAdAudio = (muted) => audio.setSuspended(muted || document.hidden);
  const cg = platform as typeof platform & { onSiteMute?: (m: boolean) => void };
  if ('onSiteMute' in cg) cg.onSiteMute = () => applySettings();

  const canvas = document.getElementById('board') as HTMLCanvasElement;
  const renderer = new BoardRenderer(canvas);
  initGameScreen({ renderer, goMenu: showMenu });

  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.resize(w, h, window.devicePixelRatio || 1);
    currentScreen()?.resize?.();
  };
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  resize();

  // Audio: unlock on the first gesture, mute when hidden.
  const unlock = () => {
    audio.unlock();
    if (app.save.settings.music) audio.startMusic();
  };
  // pointerup / touchend / keydown carry the browser's user activation (pointerdown does not on touch)
  window.addEventListener('pointerup', unlock, { capture: true });
  window.addEventListener('touchend', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
  document.addEventListener('visibilitychange', () => {
    audio.setSuspended(document.hidden);
    const s = activeSession;
    // show the pause dialog: the player resumes when ready
    if (document.hidden && s && s.status === 'playing' && !dialogOpen()) currentScreen()?.onHide?.();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (closeTopDialog()) return;
      if (!dialogOpen()) currentScreen()?.onHide?.();
      return;
    }
    currentScreen()?.onKey?.(e);
  });
  // no context menu / pinch zoom
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // Album completion needs the list of existing pictures (lazy chunk).
  loadImages()
    .then((imgs) => setAlbumKeys(imgs.images.map((i) => i.key)))
    .catch(() => setAlbumKeys([]));

  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    currentScreen()?.tick?.(dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  await document.fonts?.ready.catch(() => undefined);
  showMenu();
  platform.loadingStop();
  const bootEl = document.getElementById('boot');
  bootEl?.classList.add('hide');
  setTimeout(() => bootEl?.remove(), 400);
  registerServiceWorker();
  // expose a tiny debug/test hook (no secrets, read-only state)
  (window as unknown as { __pt: unknown }).__pt = {
    app: getApp,
    session: () => activeSession,
    setSpeed: (n: number) => (Session.speed = n),
    startCustom,
    startLevel,
    bestMove: () => {
      const s = activeSession;
      return s ? (expand(s.game)[0]?.move ?? null) : null;
    },
  };
}

boot().catch((e) => {
  console.error(e);
});
