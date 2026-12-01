import { test, expect, type Page } from '@playwright/test';

type Hint = { kind: 'file' | 'dock'; index: number } | null;
interface PT {
  session: () => {
    renderer: { L: { files: { x: number; y: number }[]; docks: { x: number; y: number }[] }; hint: Hint };
    game: { status: string; isIdle: () => boolean; files: number[][]; docks: number[]; canLaunchFile: (f: number) => string };
    level: { id: string };
  } | null;
  setSpeed: (n: number) => void;
  startCustom: (level: unknown, n?: number) => void;
  app: () => { save: { unlocked: number; coins: number; settings: { lang: string; music: boolean } } };
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function boot(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('play')).toBeVisible({ timeout: 20_000 });
}

async function tapAt(page: Page, x: number, y: number) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Plays the current level following the tutorial / best-move hint. */
async function playCurrent(page: Page, maxMs = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    if (await page.getByTestId('next').isVisible()) return;
    const target = await page.evaluate(() => {
      const pt = (window as unknown as { __pt: PT }).__pt;
      const s = pt.session();
      if (!s || s.game.status !== 'playing') return null;
      const h = s.renderer.hint;
      const L = s.renderer.L;
      if (h) return h.kind === 'file' ? L.files[h.index] : L.docks[h.index];
      // no hint: launch any launchable head
      for (let f = 0; f < s.game.files.length; f++) if (s.game.canLaunchFile(f) === 'ok') return L.files[f];
      return null;
    });
    if (target) await tapAt(page, target.x, target.y);
    await page.waitForTimeout(250);
  }
  throw new Error('level not finished in time');
}

test('boots to the menu without console errors', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page);
  await expect(page.locator('.logo h1')).toBeVisible();
  await expect(page.getByTestId('daily')).toBeVisible();
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
});

test('tutorial: level 1 shows a tip and a pointing hand, and can be won', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page);
  await page.getByTestId('play').click();
  await expect(page.getByTestId('level-title')).toContainText('1');
  await expect(page.getByTestId('tip')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!(window as unknown as { __pt: PT }).__pt.session()?.renderer.hint))
    .toBe(true);
  await page.evaluate(() => (window as unknown as { __pt: PT }).__pt.setSpeed(4));
  await playCurrent(page);
  await expect(page.getByTestId('win-coins')).toBeVisible();
  const coins = await page.evaluate(() => (window as unknown as { __pt: PT }).__pt.app().save.coins);
  expect(coins).toBeGreaterThan(0);
  await page.getByTestId('next').click();
  await expect(page.getByTestId('level-title')).toContainText('2');
  expect(errors).toEqual([]);
});

test('losing a level shows the "station full" dialog and retry works', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page);
  // green cell hidden inside a red ring; the only green wagon is first and there is no dock
  const level = {
    id: 'e2e-lose',
    image: 'cherries',
    w: 3,
    h: 3,
    palette: ['#f25c54', '#6bbf59'],
    cells: [0, 0, 0, 0, 1, 0, 0, 0, 0],
    files: [[{ color: 1, drops: 1 }], [{ color: 0, drops: 8 }]],
    docks: 0,
    railCap: 5,
    tier: 0,
  };
  await page.evaluate((lv) => {
    const pt = (window as unknown as { __pt: PT }).__pt;
    pt.setSpeed(3);
    pt.startCustom(lv, 2);
  }, level);
  await page.waitForTimeout(400);
  const head = await page.evaluate(() => (window as unknown as { __pt: PT }).__pt.session()!.renderer.L.files[0]);
  await tapAt(page, head.x, head.y);
  await expect(page.getByTestId('retry')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.dialog h2')).toBeVisible();
  await page.getByTestId('retry').click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __pt: PT }).__pt.session()?.game.status))
    .toBe('playing');
  expect(errors).toEqual([]);
});

test('menus: map, album, shop, settings, credits', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page);
  await page.getByTestId('map').click();
  await expect(page.locator('.chapter').first()).toBeVisible();
  await expect(page.locator('.lvl')).toHaveCount(100);
  await page.locator('.topbar .btn').first().click();
  await page.getByTestId('album').click();
  await expect(page.locator('.thumb').first()).toBeVisible();
  await page.locator('.topbar .btn').first().click();
  await page.getByTestId('shop').click();
  await page.getByTestId('shop-tab-wagons').click();
  await expect(page.locator('.item')).toHaveCount(6);
  await page.getByTestId('shop-tab-boosters').click();
  await expect(page.locator('.item')).toHaveCount(3);
  await page.locator('.topbar .btn').first().click();
  await page.getByTestId('settings').click();
  await page.getByTestId('credits').click();
  await expect(page.locator('.credits-body')).toContainText('Fluent');
  await page.locator('.topbar .btn').first().click();
  await expect(page.getByTestId('toggle-music')).toBeVisible();
  expect(errors).toEqual([]);
});

test('settings and progress survive a reload', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page);
  await page.getByTestId('settings').click();
  await page.getByTestId('lang-fr').click();
  await expect(page.locator('.topbar .title')).toHaveText('Réglages');
  await page.getByTestId('toggle-music').click();
  await page.locator('.topbar .btn').first().click();
  await page.getByTestId('play').click();
  await page.evaluate(() => (window as unknown as { __pt: PT }).__pt.setSpeed(4));
  await playCurrent(page);
  await page.reload();
  await expect(page.getByTestId('play')).toContainText('Niveau 2');
  const s = await page.evaluate(() => (window as unknown as { __pt: PT }).__pt.app().save);
  expect(s.unlocked).toBe(2);
  expect(s.settings.lang).toBe('fr');
  expect(s.settings.music).toBe(false);
  expect(errors).toEqual([]);
});

test('pause dialog pauses and resumes', async ({ page }) => {
  await boot(page);
  await page.getByTestId('play').click();
  await page.getByTestId('pause').click();
  await expect(page.getByTestId('resume')).toBeVisible();
  await page.getByTestId('resume').click();
  await page.getByTestId('pause').click();
  await page.getByTestId('quit').click();
  await expect(page.getByTestId('play')).toBeVisible();
});

test('daily challenge starts', async ({ page }) => {
  const errors = collectErrors(page);
  await boot(page);
  await page.getByTestId('daily').click();
  await page.getByTestId('daily-play').click();
  await expect(page.getByTestId('level-title')).toBeVisible();
  expect(errors).toEqual([]);
});

test('keyboard: P pauses, Escape closes the dialog', async ({ page }) => {
  await boot(page);
  await page.getByTestId('play').click();
  await expect(page.getByTestId('level-title')).toBeVisible();
  await page.keyboard.press('p');
  await expect(page.getByTestId('resume')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('resume')).toHaveCount(0);
});

test('locked levels give feedback on the map', async ({ page }) => {
  await boot(page);
  await page.getByTestId('map').click();
  await page.locator('[data-level="5"]').click();
  await expect(page.locator('#toast')).toHaveClass(/show/);
});
