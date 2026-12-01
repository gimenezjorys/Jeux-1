/** Shared UI bits: top bar, coin pill, preview canvases. */
import { h, button, svg, ICONS, coinBadge } from './dom.ts';
import { getApp } from '../app.ts';
import { drawWagon } from '../render/shapes.ts';
import { wagonSkin, type WagonSkin, type RailSkin } from '../content/themes.ts';
import { BoardRenderer } from '../render/board.ts';
import { shade } from '../render/colors.ts';

const coinListeners = new Set<() => void>();

export function coinPill(): HTMLElement {
  const pill = h('div', { class: 'pill coins', 'aria-label': 'Coins' });
  const render = () => {
    pill.replaceChildren(coinBadge(getApp().save.coins));
  };
  render();
  coinListeners.add(render);
  return pill;
}

/** Refresh every coin counter on screen. */
export function refreshCoins(): void {
  for (const f of coinListeners) {
    try {
      f();
    } catch {
      coinListeners.delete(f);
    }
  }
}

export function topBar(title: string, onBack: () => void, right?: HTMLElement): HTMLElement {
  return h(
    'div',
    { class: 'topbar' },
    button(svg(ICONS.back), onBack, 'btn ghost round', { 'aria-label': 'Back' }),
    h('div', { class: 'title' }, title),
    right ?? coinPill(),
  );
}

/** Small canvas with a wagon drawn on it (DPR aware). */
export function wagonCanvas(color: string, drops: number, w: number, hgt: number, skin?: WagonSkin): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * dpr;
  c.height = hgt * dpr;
  c.style.width = `${w}px`;
  c.style.height = `${hgt}px`;
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  drawWagon(ctx, w / 2, hgt / 2, Math.min(w, hgt) * 0.8, {
    color,
    drops,
    skin: skin ?? wagonSkin(getApp().save.wagonSkin),
  });
  return c;
}

/** Preview of a rail skin with a wagon on it. */
export function railCanvas(skin: RailSkin, w: number, hgt: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * dpr;
  c.height = hgt * dpr;
  c.style.width = `${w}px`;
  c.style.height = `${hgt}px`;
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const rail = skin.rail ?? '#8a7f78';
  const sleeper = skin.sleeper ?? '#c99a6b';
  const y = hgt * 0.62;
  for (let i = 0; i < 9; i++) {
    let col = sleeper;
    if (skin.style === 'stripes') col = i % 2 ? '#ffffff' : '#ff6f91';
    if (skin.style === 'ice') col = i % 2 ? '#e6f6ff' : '#cfeaf8';
    ctx.fillStyle = col;
    ctx.fillRect(8 + i * ((w - 16) / 8) - 3, y - 9, 6, 18);
    if (skin.style === 'flowers' && i % 3 === 0) {
      ctx.fillStyle = ['#ff8fab', '#ffd166', '#ffffff'][i % 3 === 0 ? (i / 3) % 3 : 0];
      ctx.beginPath();
      ctx.arc(8 + i * ((w - 16) / 8), y + 13, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const off of [-5, 5]) {
    if (skin.glow) {
      ctx.shadowColor = skin.glow;
      ctx.shadowBlur = 8;
    }
    ctx.strokeStyle = shade(rail, -0.15);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(4, y + off);
    ctx.lineTo(w - 4, y + off);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  drawWagon(ctx, w / 2, y - hgt * 0.22, hgt * 0.5, { color: '#ff8a5b', drops: 12, skin: wagonSkin(getApp().save.wagonSkin), glow: skin.glow ?? null });
  return c;
}

/** Canvas of a picture, scaled to fit a box. */
export function pictureCanvas(palette: string[], cells: number[], w: number, hgt: number, box: number, silhouette = false): HTMLCanvasElement {
  const px = Math.max(2, Math.floor((box * Math.min(2, window.devicePixelRatio || 1)) / Math.max(w, hgt)));
  const pal = silhouette ? palette.map(() => '#e6d5bf') : palette;
  const c = BoardRenderer.pictureCanvas(pal, cells, w, hgt, px);
  const scale = box / Math.max(w, hgt) / px;
  c.style.width = `${c.width * scale}px`;
  c.style.height = `${c.height * scale}px`;
  return c;
}
