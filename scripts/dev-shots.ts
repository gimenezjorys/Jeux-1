/** Dev helper: screenshots of the main screens in portrait + landscape. node scripts/dev-shots.ts [url] */
import { chromium, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:4173/';
const out = 'shots/dev';
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const errors: string[] = [];

async function run(name: string, w: number, h: number, mobile: boolean) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const p: Page = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await p.goto(url);
  await p.waitForSelector('[data-testid=play]');
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${out}/${name}-menu.png` });
  await p.click('[data-testid=play]');
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}/${name}-game-start.png` });
  // play by tapping file heads several times
  for (let i = 0; i < 6; i++) {
    const pos = await p.evaluate(() => {
      const s = (window as unknown as { __pt: { session: () => { renderer: { L: { files: { x: number; y: number }[] }; hint: { kind: string; index: number } | null } } } }).__pt.session();
      const L = s.renderer.L;
      const h = s.renderer.hint;
      const f = h && h.kind === 'file' ? L.files[h.index] : L.files[0];
      return { x: f.x, y: f.y };
    });
    await p.mouse.click(pos.x, pos.y);
    await p.waitForTimeout(900);
    if (i === 1) await p.screenshot({ path: `${out}/${name}-game-mid.png` });
  }
  await p.waitForTimeout(6000);
  await p.screenshot({ path: `${out}/${name}-game-end.png` });
  await ctx.close();
}

await run('portrait', 390, 844, true);
await run('landscape', 1280, 720, false);
await b.close();
console.info(errors.length ? errors.join('\n') : 'no console errors');
