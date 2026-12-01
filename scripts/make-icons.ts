/**
 * Render the Paint Train app icons from an SVG logo drawn in code.
 * Usage: node scripts/make-icons.ts
 * Outputs (public/icons/): icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png (180),
 * favicon-32.png, favicon.svg.
 *
 * Palette: cream #fbf3e4 (manifest background), apricot #f7b267 (manifest theme), coral #f4845f,
 * berry #e05780, sky #4cc9f0, leaf #80c977, sun #ffd166, cocoa #5b3a29 (outlines and wheels).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

interface LogoOptions {
  /** Full-bleed square background, artwork shrunk into the maskable safe zone. */
  maskable: boolean;
}

/** The wagon artwork, drawn in a 512 x 512 box centred on (256, 256). */
function wagon(): string {
  const ink = '#5b3a29';
  return `
  <g stroke="${ink}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round">
    <!-- rail -->
    <path d="M70 420 H442" fill="none" stroke-width="12"/>
    <g stroke-width="10">
      <path d="M110 420 v22"/><path d="M180 420 v22"/><path d="M256 420 v22"/>
      <path d="M332 420 v22"/><path d="M402 420 v22"/>
    </g>
    <!-- paint surface spilling over the rim -->
    <path d="M128 238 C150 214 196 222 220 232 C248 244 282 214 316 226 C344 236 372 222 386 238 Z" fill="#4cc9f0"/>
    <!-- bucket body -->
    <path d="M112 236 H400 L378 368 Q374 386 356 386 H156 Q138 386 134 368 Z" fill="url(#body)"/>
    <!-- drip on the body -->
    <path d="M292 236 V286 Q292 304 306 304 Q320 304 320 286 V236" fill="#4cc9f0"/>
    <!-- rim -->
    <rect x="98" y="222" width="316" height="30" rx="15" fill="#ffd166"/>
    <!-- wheels -->
    <circle cx="178" cy="392" r="34" fill="${ink}"/>
    <circle cx="334" cy="392" r="34" fill="${ink}"/>
  </g>
  <circle cx="178" cy="392" r="12" fill="#ffd166"/>
  <circle cx="334" cy="392" r="12" fill="#ffd166"/>
  <!-- cheeky face -->
  <g fill="${ink}">
    <ellipse cx="206" cy="318" rx="11" ry="14"/>
    <ellipse cx="300" cy="318" rx="11" ry="14"/>
  </g>
  <circle cx="210" cy="312" r="4" fill="#fff"/>
  <circle cx="304" cy="312" r="4" fill="#fff"/>
  <path d="M236 340 Q253 356 270 340" fill="none" stroke="${ink}" stroke-width="9" stroke-linecap="round"/>
  <ellipse cx="174" cy="342" rx="16" ry="9" fill="#e05780" opacity="0.45"/>
  <ellipse cx="332" cy="342" rx="16" ry="9" fill="#e05780" opacity="0.45"/>
  <!-- highlight on the body -->
  <path d="M138 266 L150 352" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity="0.45"/>
  <!-- paint drop -->
  <path d="M256 54 C256 54 196 124 196 160 C196 194 223 216 256 216 C289 216 316 194 316 160 C316 124 256 54 256 54 Z"
        fill="url(#drop)" stroke="${ink}" stroke-width="14" stroke-linejoin="round"/>
  <path d="M232 150 Q228 176 248 190" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" opacity="0.7"/>
  <!-- sparkles -->
  <g fill="#fff" stroke="${ink}" stroke-width="6" stroke-linejoin="round">
    <path d="M118 128 l9 20 20 9 -20 9 -9 20 -9 -20 -20 -9 20 -9 Z"/>
    <path d="M394 102 l7 15 15 7 -15 7 -7 15 -7 -15 -15 -7 15 -7 Z"/>
  </g>`;
}

function logoSvg({ maskable }: LogoOptions): string {
  // Maskable icons may be cropped to a circle of radius 40%: shrink the art to stay inside it.
  const scale = maskable ? 0.74 : 0.92;
  const offset = 256 * (1 - scale);
  const background = maskable
    ? '<rect width="512" height="512" fill="url(#bg)"/>'
    : '<rect x="8" y="8" width="496" height="496" rx="112" fill="url(#bg)"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fde8c8"/>
      <stop offset="1" stop-color="#f7b267"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f79d7a"/>
      <stop offset="1" stop-color="#f4845f"/>
    </linearGradient>
    <linearGradient id="drop" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffd166"/>
      <stop offset="0.5" stop-color="#e05780"/>
      <stop offset="1" stop-color="#9b5de5"/>
    </linearGradient>
  </defs>
  ${background}
  <circle cx="256" cy="300" r="190" fill="#fbf3e4" opacity="0.55" transform="translate(${offset} ${offset}) scale(${scale})"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">${wagon()}
  </g>
</svg>
`;
}

function renderPng(svg: string, size: number): Buffer {
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(0,0,0,0)' });
  return resvg.render().asPng();
}

function main(): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const rounded = logoSvg({ maskable: false });
  const full = logoSvg({ maskable: true });
  const outputs: [string, Buffer | string][] = [
    ['favicon.svg', rounded],
    ['favicon-32.png', renderPng(rounded, 32)],
    ['icon-192.png', renderPng(rounded, 192)],
    ['icon-512.png', renderPng(rounded, 512)],
    // iOS applies its own rounded mask and shows transparency as black: use the full-bleed art.
    ['apple-touch-icon.png', renderPng(full, 180)],
    ['maskable-512.png', renderPng(full, 512)],
  ];
  for (const [name, data] of outputs) {
    writeFileSync(join(OUT_DIR, name), data);
    console.info(`icons: ${name} (${data.length} bytes)`);
  }
}

main();
