/** Dev helper: screenshot a URL. node scripts/shot.ts <url> <out.png> [w] [h] [fullPage 1|0] */
import { chromium } from '@playwright/test';

const [, , url, out, w = '1600', h = '1200', full = '1'] = process.argv;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: +h } });
await p.goto(url);
await p.waitForTimeout(300);
await p.screenshot({ path: out, fullPage: full === '1' });
await b.close();
