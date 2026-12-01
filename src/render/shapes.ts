/** Vector drawing helpers: rounded rects, colour-blind symbols, wagons. */
import { inkOn, mix, shade } from './colors.ts';
import type { WagonSkin } from '../content/themes.ts';

export function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/** 8 distinct symbols for colour-blind mode (one per palette index). */
export function symbolPath(ctx: CanvasRenderingContext2D, idx: number, x: number, y: number, r: number): void {
  ctx.beginPath();
  switch (idx % 8) {
    case 0: // circle
      ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
      break;
    case 1: // triangle
      ctx.moveTo(x, y - r * 0.9);
      ctx.lineTo(x + r * 0.9, y + r * 0.7);
      ctx.lineTo(x - r * 0.9, y + r * 0.7);
      ctx.closePath();
      break;
    case 2: // square
      ctx.rect(x - r * 0.7, y - r * 0.7, r * 1.4, r * 1.4);
      break;
    case 3: // diamond
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.8, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r * 0.8, y);
      ctx.closePath();
      break;
    case 4: {
      // star
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? r * 0.42 : r;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 5: {
      // plus
      const t = r * 0.32;
      ctx.rect(x - t, y - r * 0.85, t * 2, r * 1.7);
      ctx.rect(x - r * 0.85, y - t, r * 1.7, t * 2);
      break;
    }
    case 6: // heart
      ctx.moveTo(x, y + r * 0.85);
      ctx.bezierCurveTo(x - r * 1.3, y - r * 0.1, x - r * 0.6, y - r * 1.05, x, y - r * 0.35);
      ctx.bezierCurveTo(x + r * 0.6, y - r * 1.05, x + r * 1.3, y - r * 0.1, x, y + r * 0.85);
      ctx.closePath();
      break;
    default: {
      // hexagon ring-ish: hexagon
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = x + Math.cos(a) * r * 0.9;
        const py = y + Math.sin(a) * r * 0.9;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
    }
  }
}

export interface WagonLook {
  color: string;
  drops: number;
  hidden?: boolean;
  rainbow?: boolean;
  symbol?: number; // colour-blind symbol index, or -1
  skin: WagonSkin;
  /** 0 left,1 top,2 right,3 bottom: direction to the picture (nozzle), -1 none. */
  facing?: number;
  /** wobble angle in radians */
  tilt?: number;
  /** 0..1 fill ratio (paint level) */
  fill?: number;
  dim?: boolean;
  glow?: string | null;
}

const RAINBOW = ['#ff5a5f', '#ffb347', '#ffe66d', '#6bd968', '#4fc3f7', '#9b7bff'];

function paintFill(ctx: CanvasRenderingContext2D, look: WagonLook, x: number, y: number, w: number, h: number): void {
  if (look.hidden) {
    ctx.fillStyle = '#b9b1ab';
    return;
  }
  if (look.rainbow) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    RAINBOW.forEach((c, i) => g.addColorStop(i / (RAINBOW.length - 1), c));
    ctx.fillStyle = g;
    return;
  }
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, shade(look.color, 0.25));
  g.addColorStop(1, shade(look.color, -0.12));
  ctx.fillStyle = g;
}

/**
 * Draws a wagon centred on (x, y) with overall size s (width).
 * The body is drawn upright; the nozzle points towards the picture.
 */
export function drawWagon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, look: WagonLook): void {
  ctx.save();
  ctx.translate(x, y);
  if (look.tilt) ctx.rotate(look.tilt);
  const alpha0 = ctx.globalAlpha;
  if (look.dim) ctx.globalAlpha *= 0.55;
  const w = s;
  const h = s * 0.82;
  const shape = look.skin.shape;
  const base = look.hidden ? '#a49a93' : look.rainbow ? '#8f7cf0' : look.color;
  const dark = shade(base, -0.35);
  const outline = shade(base, -0.5);
  // shadow
  ctx.fillStyle = 'rgba(60,40,30,0.18)';
  ctx.beginPath();
  ctx.ellipse(0, h * 0.5, w * 0.48, h * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  if (look.glow) {
    ctx.shadowColor = look.glow;
    ctx.shadowBlur = s * 0.4;
  }
  // wheels
  ctx.fillStyle = '#4a3f3a';
  for (const wx of [-w * 0.28, w * 0.28]) {
    ctx.beginPath();
    ctx.arc(wx, h * 0.38, w * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#d9cfc8';
  for (const wx of [-w * 0.28, w * 0.28]) {
    ctx.beginPath();
    ctx.arc(wx, h * 0.38, w * 0.05, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  // nozzle towards the picture
  if (look.facing !== undefined && look.facing >= 0 && !look.hidden) {
    ctx.save();
    const ang = [0, Math.PI / 2, Math.PI, -Math.PI / 2][look.facing];
    ctx.rotate(ang);
    ctx.fillStyle = '#6f625b';
    rr(ctx, w * 0.3, -h * 0.12, w * 0.3, h * 0.2, h * 0.06);
    ctx.fill();
    ctx.restore();
  }
  // body
  const bx = -w / 2;
  const by = -h * 0.5;
  const bw = w;
  const bh = h * 0.86;
  ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.strokeStyle = outline;
  switch (shape) {
    case 'bubble':
      ctx.beginPath();
      ctx.ellipse(0, -h * 0.05, w * 0.5, h * 0.48, 0, 0, Math.PI * 2);
      break;
    case 'crate':
      rr(ctx, bx + w * 0.02, by, bw * 0.96, bh, s * 0.08);
      break;
    case 'cloud':
      ctx.beginPath();
      ctx.arc(-w * 0.25, -h * 0.02, h * 0.32, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(-w * 0.05, -h * 0.25, h * 0.3, Math.PI, Math.PI * 1.9);
      ctx.arc(w * 0.24, -h * 0.08, h * 0.32, Math.PI * 1.3, Math.PI * 0.5);
      ctx.closePath();
      break;
    case 'rocket':
      ctx.beginPath();
      ctx.moveTo(bx, by + bh);
      ctx.lineTo(bx, by + bh * 0.3);
      ctx.quadraticCurveTo(0, by - bh * 0.25, bx + bw, by + bh * 0.3);
      ctx.lineTo(bx + bw, by + bh);
      ctx.closePath();
      break;
    case 'steam':
      rr(ctx, bx, by + bh * 0.12, bw, bh * 0.88, s * 0.16);
      break;
    default: // tub: wider top
      ctx.beginPath();
      ctx.moveTo(bx - w * 0.02, by + bh * 0.08);
      ctx.lineTo(bx + bw + w * 0.02, by + bh * 0.08);
      ctx.lineTo(bx + bw - w * 0.08, by + bh);
      ctx.lineTo(bx + w * 0.08, by + bh);
      ctx.closePath();
  }
  paintFill(ctx, look, bx, by, bw, bh);
  ctx.fill();
  ctx.stroke();
  // extras
  if (shape === 'steam') {
    ctx.fillStyle = dark;
    rr(ctx, w * 0.12, by - bh * 0.22, w * 0.18, bh * 0.36, s * 0.04);
    ctx.fill();
  }
  if (shape === 'crate') {
    ctx.strokeStyle = shade(base, -0.25);
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.beginPath();
    ctx.moveTo(bx + w * 0.1, by + bh * 0.1);
    ctx.lineTo(bx + bw - w * 0.1, by + bh * 0.9);
    ctx.stroke();
  }
  // paint surface (top band)
  if (!look.hidden && shape !== 'cloud' && shape !== 'bubble') {
    ctx.fillStyle = look.rainbow ? 'rgba(255,255,255,0.35)' : shade(base, 0.35);
    rr(ctx, bx + w * 0.04, by + bh * 0.02, bw - w * 0.08, bh * 0.16, bh * 0.08);
    ctx.fill();
  }
  // gloss
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.ellipse(-w * 0.22, by + bh * 0.38, w * 0.07, bh * 0.2, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // label: drops or "?"
  const label = look.hidden ? '?' : String(look.drops);
  const fs = Math.max(8, s * (label.length > 2 ? 0.34 : 0.42));
  ctx.font = `700 ${fs}px Fredoka Variable, Fredoka, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ty = by + bh * 0.56;
  const ink = look.hidden ? '#ffffff' : look.rainbow ? '#ffffff' : inkOn(mix(base, '#ffffff', 0.1));
  ctx.lineWidth = Math.max(1.5, fs * 0.22);
  ctx.strokeStyle = ink === '#ffffff' ? 'rgba(40,25,20,0.55)' : 'rgba(255,255,255,0.7)';
  ctx.strokeText(label, 0, ty);
  ctx.fillStyle = ink;
  ctx.fillText(label, 0, ty);
  // colour-blind symbol badge
  if (look.symbol !== undefined && look.symbol >= 0 && !look.hidden && !look.rainbow) {
    ctx.globalAlpha = alpha0;
    const r = s * 0.15;
    const sx = w * 0.36;
    const sy = by + bh * 0.02;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, r * 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.stroke();
    ctx.fillStyle = shade(base, -0.3);
    symbolPath(ctx, look.symbol, sx, sy, r * 0.8);
    ctx.fill();
  }
  ctx.restore();
}

const spriteCache = new Map<string, HTMLCanvasElement>();

/**
 * Same as drawWagon but caches the static drawing in an offscreen canvas
 * (tilt/alpha are applied when blitting). Much cheaper for many wagons.
 */
export function drawWagonCached(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, look: WagonLook): void {
  const scale = ctx.getTransform().a || 1;
  const size = Math.round(s * scale);
  if (size < 4) return;
  const key = `${size}|${look.color}|${look.drops}|${look.hidden ? 1 : 0}|${look.rainbow ? 1 : 0}|${look.symbol ?? -1}|${look.skin.shape}|${look.facing ?? -1}|${look.dim ? 1 : 0}|${look.glow ?? ''}`;
  let c = spriteCache.get(key);
  if (!c) {
    if (spriteCache.size > 600) spriteCache.clear();
    c = document.createElement('canvas');
    const pad = Math.ceil(size * 0.9);
    c.width = size + pad * 2;
    c.height = size + pad * 2;
    const g = c.getContext('2d')!;
    drawWagon(g, c.width / 2, c.height / 2, size, { ...look, tilt: 0 });
    spriteCache.set(key, c);
  }
  ctx.save();
  ctx.translate(x, y);
  if (look.tilt) ctx.rotate(look.tilt);
  const w = c.width / scale;
  ctx.drawImage(c, -w / 2, -w / 2 * (c.height / c.width), w, (c.height / scale));
  ctx.restore();
}
