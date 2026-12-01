/**
 * Image pipeline: Fluent Emoji Flat (MIT) SVG → pixel grids at several sizes,
 * reduced to 2-8 well separated colours. Output: src/content/images.json
 *
 *   node scripts/build-images.ts            build everything
 *   node scripts/build-images.ts --sheet    also write review contact sheets to shots/images/
 */
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { CATALOG } from '../src/content/catalog.ts';
import { quantize, toHex, type RGB } from './lib/quantize.ts';

const require = createRequire(import.meta.url);
const icons = require('@iconify-json/fluent-emoji-flat/icons.json') as {
  icons: Record<string, { body: string; width?: number; height?: number }>;
  width: number;
  height: number;
};

export const SIZES = [12, 16, 20, 24, 28, 32];
const REJECT_FILE = new URL('../src/content/rejected.json', import.meta.url);
const OUT = new URL('../src/content/images.json', import.meta.url);

interface SizedImage {
  w: number;
  h: number;
  p: string[];
  c: string;
}

function svgFor(icon: string): string {
  const def = icons.icons[icon];
  if (!def) throw new Error(`missing icon ${icon}`);
  const w = def.width ?? icons.width;
  const h = def.height ?? icons.height;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${def.body}</svg>`;
}

const renderCache = new Map<string, { pixels: Uint8Array; width: number; height: number }>();
function renderIcon(icon: string) {
  let r = renderCache.get(icon);
  if (!r) {
    const img = new Resvg(svgFor(icon), { fitTo: { mode: 'width', value: 512 }, background: 'rgba(0,0,0,0)' }).render();
    r = { pixels: new Uint8Array(img.pixels), width: img.width, height: img.height };
    renderCache.clear();
    renderCache.set(icon, r);
  }
  return r;
}

function rasterize(icon: string, size: number): SizedImage | null {
  const img = renderIcon(icon);
  const px = img.pixels;
  const W = img.width;
  const H = img.height;
  // bounding box of visible content
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (px[(y * W + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const scale = size / Math.max(bw, bh);
  const gw = Math.max(1, Math.round(bw * scale));
  const gh = Math.max(1, Math.round(bh * scale));
  const cellW = bw / gw;
  const cellH = bh / gh;
  const colors: (RGB | null)[] = [];
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      const sx0 = Math.floor(x0 + gx * cellW);
      const sx1 = Math.max(sx0 + 1, Math.floor(x0 + (gx + 1) * cellW));
      const sy0 = Math.floor(y0 + gy * cellH);
      const sy1 = Math.max(sy0 + 1, Math.floor(y0 + (gy + 1) * cellH));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let y = sy0; y < sy1; y++)
        for (let x = sx0; x < sx1; x++) {
          const i = (y * W + x) * 4;
          const al = px[i + 3] / 255;
          r += px[i] * al;
          g += px[i + 1] * al;
          b += px[i + 2] * al;
          a += al;
          n++;
        }
      if (a / n < 0.5) colors.push(null);
      else colors.push([r / a, g / a, b / a]);
    }
  const filled = colors.filter((c): c is RGB => c !== null);
  if (filled.length < 20) return null;
  const { palette, index } = quantize(filled, 8, { minDelta: 22, minCount: size <= 16 ? 2 : 3 });
  if (palette.length < 2) return null;
  // order palette by frequency (most used first)
  const counts = palette.map(() => 0);
  index.forEach((i) => counts[i]++);
  const order = palette.map((_, i) => i).sort((a, b) => counts[b] - counts[a]);
  const remap = new Array(palette.length);
  order.forEach((old, nu) => (remap[old] = nu));
  let k = 0;
  let c = '';
  for (const col of colors) {
    if (!col) c += '.';
    else c += String.fromCharCode(97 + remap[index[k++]]);
  }
  return { w: gw, h: gh, p: order.map((i) => toHex(palette[i])), c };
}

function main() {
  const sheet = process.argv.includes('--sheet');
  const rejected: Record<string, number[] | true> = existsSync(REJECT_FILE)
    ? JSON.parse(readFileSync(REJECT_FILE, 'utf8'))
    : {};
  const out: { key: string; col: string; sizes: Record<string, SizedImage> }[] = [];
  for (const e of CATALOG) {
    const rej = rejected[e.icon];
    if (rej === true) continue;
    const sizes: Record<string, SizedImage> = {};
    for (const s of SIZES) {
      if (Array.isArray(rej) && rej.includes(s)) continue;
      const r = rasterize(e.icon, s);
      if (r) sizes[s] = r;
    }
    if (Object.keys(sizes).length) out.push({ key: e.icon, col: e.col, sizes });
  }
  writeFileSync(OUT, JSON.stringify({ source: 'Microsoft Fluent Emoji (Flat), MIT licence', images: out }));
  console.info(`images: ${out.length}`);
  if (sheet) writeSheets(out);
}

/** Writes simple HTML contact sheets (rendered later by Playwright for review). */
function writeSheets(out: { key: string; sizes: Record<string, SizedImage> }[]) {
  mkdirSync('shots/images', { recursive: true });
  const cellPx = 6;
  const per = 24;
  for (let page = 0; page * per < out.length; page++) writeSheet(out.slice(page * per, page * per + per), page, cellPx);
}

function writeSheet(out: { key: string; sizes: Record<string, SizedImage> }[], page: number, cellPx: number) {
  let html = `<html><body style="margin:0;background:#f4efe6;font:11px sans-serif"><div style="display:flex;flex-wrap:wrap;gap:6px;padding:6px">`;
  for (const img of out) {
    html += `<div style="background:#fff;padding:4px;border-radius:6px"><div>${img.key}</div><div style="display:flex;gap:6px;align-items:flex-end">`;
    for (const [s, im] of Object.entries(img.sizes)) {
      html += `<div><canvas data-s='${JSON.stringify(im)}' width=${im.w * cellPx} height=${im.h * cellPx}></canvas><div>${s} · ${im.p.length}c</div></div>`;
    }
    html += `</div></div>`;
  }
  html += `</div><script>for(const cv of document.querySelectorAll('canvas')){const im=JSON.parse(cv.dataset.s);const x=cv.getContext('2d');for(let i=0;i<im.c.length;i++){const ch=im.c[i];if(ch==='.')continue;x.fillStyle=im.p[ch.charCodeAt(0)-97];x.fillRect((i%im.w)*${cellPx},Math.floor(i/im.w)*${cellPx},${cellPx}-1,${cellPx}-1);}}</script></body></html>`;
  writeFileSync(`shots/images/sheet${page}.html`, html);
}

main();
