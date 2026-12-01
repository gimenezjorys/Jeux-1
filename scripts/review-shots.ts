/** Captures every screen in portrait and landscape for visual review: node scripts/review-shots.ts [outDir] */
import { chromium, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'shots/review';
mkdirSync(out, { recursive: true });
const url = 'http://localhost:4173/';
const b = await chromium.launch();
const errors: string[] = [];
type W = { __pt: { setSpeed(n: number): void; startLevel(n: number): Promise<void>; app(): { save: Record<string, unknown> & { coins: number; album: string[]; unlocked: number; done: Record<string, number> } }; session(): { game: { status: string } } | null } };

async function shot(p: Page, name: string) {
  await p.waitForTimeout(450);
  await p.screenshot({ path: `${out}/${name}.png` });
}
async function back(p: Page) {
  await p.locator('.screen:not(.leaving) .topbar .btn').first().click();
}

async function run(tag: string, w: number, h: number, mobile: boolean) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && errors.push(`${tag}: ${m.text()}`));
  p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
  await p.goto(url);
  await p.waitForSelector('[data-testid=play]');
  // give the player some progress so meta screens are not empty
  await p.evaluate(() => {
    const s = (window as unknown as W).__pt.app().save;
    s.coins = 640;
    s.unlocked = 43;
    for (let i = 1; i < 43; i++) s.done[i] = i % 3 ? 2 : 1;
    s.album.push('cherries', 'tangerine', 'red-apple', 'lemon', 'strawberry', 'banana', 'pear', 'peach', 'cat-face', 'dog-face');
    (window as unknown as { __pt: { app(): { store: { save(x: unknown): void } } } }).__pt.app().store.save(s);
  });
  await p.reload();
  await p.waitForSelector('[data-testid=play]');
  await shot(p, `${tag}-01-menu`);
  await p.getByTestId('map').click();
  await shot(p, `${tag}-02-map`);
  await back(p);
  await p.getByTestId('album').click();
  await shot(p, `${tag}-03-album`);
  await back(p);
  await p.getByTestId('shop').click();
  await shot(p, `${tag}-04-shop`);
  await p.getByTestId('shop-tab-wagons').click();
  await shot(p, `${tag}-05-shop-wagons`);
  await back(p);
  await p.getByTestId('settings').click();
  await shot(p, `${tag}-06-settings`);
  await p.getByTestId('credits').click();
  await shot(p, `${tag}-07-credits`);
  await back(p);
  await back(p);
  await p.getByTestId('daily').click();
  await shot(p, `${tag}-08-daily`);
  await p.keyboard.press('Escape');
  await p.goto(url);
  await p.waitForSelector('[data-testid=play]');
  for (const n of [12, 25, 43, 100]) {
    await p.evaluate((n) => (window as unknown as W).__pt.startLevel(n), n);
    await p.waitForTimeout(600);
    await shot(p, `${tag}-1${n}-level-intro`);
    for (let i = 0; i < 4 && (await p.getByTestId('intro-ok').count()); i++) {
      await p.getByTestId('intro-ok').first().click();
      await p.waitForTimeout(300);
    }
    await p.evaluate(() => (window as unknown as W).__pt.setSpeed(1));
    // launch a few wagons
    for (let k = 0; k < 4; k++) {
      await p.keyboard.press(String((k % 3) + 1));
      await p.waitForTimeout(250);
    }
    await p.waitForTimeout(1600);
    await shot(p, `${tag}-2${n}-level-play`);
  }
  await p.getByTestId('pause').click();
  await shot(p, `${tag}-30-pause`);
  // win dialog on a tiny level
  await p.goto(url);
  await p.waitForSelector('[data-testid=play]');
  const win = { id: 'w', image: 'cherries', w: 2, h: 1, palette: ['#f25c54', '#6bbf59'], cells: [0, 1], files: [[{ color: 0, drops: 1 }], [{ color: 1, drops: 1 }]], docks: 5, railCap: 5, tier: 0 };
  await p.evaluate((lv) => { const pt = (window as unknown as { __pt: { setSpeed(n: number): void; startCustom(l: unknown, n: number): void } }).__pt; pt.setSpeed(2); pt.startCustom(lv, 4); }, win);
  await p.waitForTimeout(300);
  await p.keyboard.press('1');
  await p.keyboard.press('2');
  await p.waitForSelector('[data-testid=next]', { timeout: 20000 });
  await shot(p, `${tag}-31-win`);
  const lose = { id: 'l', image: 'cherries', w: 3, h: 3, palette: ['#f25c54', '#6bbf59'], cells: [0, 0, 0, 0, 1, 0, 0, 0, 0], files: [[{ color: 1, drops: 1 }], [{ color: 0, drops: 8 }]], docks: 0, railCap: 5, tier: 0 };
  await p.evaluate((lv) => { const pt = (window as unknown as { __pt: { startCustom(l: unknown, n: number): void } }).__pt; pt.startCustom(lv, 4); }, lose);
  await p.waitForTimeout(300);
  await p.keyboard.press('1');
  await p.waitForSelector('[data-testid=retry]', { timeout: 20000 });
  await shot(p, `${tag}-32-lose`);
  await ctx.close();
}

await run('p', 390, 844, true);
await run('l', 1280, 720, false);
await run('xl', 1920, 1080, false);
await run('s', 360, 640, true);
await b.close();
console.info(errors.length ? errors.join('\n') : 'no console errors');
