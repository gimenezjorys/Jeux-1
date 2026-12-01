/**
 * Canvas renderer for a game session. Reads the engine state, never mutates it.
 * Static layers (background, board panel, rails, pale cells) are cached; painted
 * cells are drawn incrementally into their own layer when a paint drop lands.
 */
import type { Game } from '../engine/game.ts';
import type { GameEvent, Wagon } from '../engine/types.ts';
import { CHAPTERS, type ChapterTheme, type RailSkin, type WagonSkin } from '../content/themes.ts';
import { computeLayout, loopPoint, stationPoint, type Layout, type Pt } from './layout.ts';
import { mix, shade, luminance } from './colors.ts';
import { drawWagonCached, rr, symbolPath } from './shapes.ts';

export type Hit = { kind: 'file'; index: number } | { kind: 'dock'; index: number };

interface WagonVis {
  x: number;
  y: number;
  s: number; // scale 0..1+
  a: number; // alpha
  shake: number; // remaining shake time
  vanish: number; // >0 when vanishing (time left)
  bob: number; // phase
  init: boolean;
  lastState: string;
}

interface Projectile {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t: number;
  dur: number;
  color: string;
  cell: number;
  coat: number;
  wagon: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: string;
  size: number;
  kind: 'drop' | 'spark' | 'confetti' | 'ring';
  rot: number;
  vr: number;
}

export interface RenderOptions {
  colorblind: boolean;
  railSkin: RailSkin;
  wagonSkin: WagonSkin;
  chapter: number;
}

const DPR_MAX = 2;

export class BoardRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private base: HTMLCanvasElement;
  private paintLayer: HTMLCanvasElement;
  private game!: Game;
  private opts!: RenderOptions;
  private theme: ChapterTheme = CHAPTERS[0];
  L!: Layout;
  private dpr = 1;
  private cssW = 0;
  private cssH = 0;
  private vis = new Map<number, WagonVis>();
  private visCoat!: Uint8Array;
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private pops = new Map<number, number>();
  private shakeT = 0;
  private shakeAmp = 0;
  private counterFlash = 0;
  private dockFlash = 0;
  private time = 0;
  /** Tutorial hint target. */
  hint: Hit | null = null;
  /** Mouse hover target (desktop). */
  hover: Hit | null = null;
  /** 0..1 progress of the final reveal shimmer, or -1. */
  reveal = -1;
  /** Callback when a paint drop lands (sound/haptics). */
  onLand: (cell: number, color: number) => void = () => {};
  private dockCount = 0;


  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.base = document.createElement('canvas');
    this.paintLayer = document.createElement('canvas');
  }

  setGame(game: Game, opts: RenderOptions): void {
    this.game = game;
    this.opts = opts;
    this.theme = CHAPTERS[opts.chapter % CHAPTERS.length];
    this.vis.clear();
    this.projectiles = [];
    this.particles = [];
    this.pops.clear();
    this.reveal = -1;
    this.hint = null;
    this.visCoat = game.paint.slice();
    this.dockCount = game.docks.length;
    this.relayout();
  }

  setOptions(opts: Partial<RenderOptions>): void {
    this.opts = { ...this.opts, ...opts };
    if (opts.chapter !== undefined) this.theme = CHAPTERS[opts.chapter % CHAPTERS.length];
    this.relayout();
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = Math.min(DPR_MAX, Math.max(1, dpr));
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    if (this.game) this.relayout();
  }

  relayout(): void {
    if (!this.game || !this.cssW) return;
    const lv = this.game.level;
    this.dockCount = this.game.docks.length;
    this.L = computeLayout(this.cssW, this.cssH, lv.w, lv.h, this.game.files.length, this.dockCount);

    for (const c of [this.base, this.paintLayer]) {
      c.width = this.canvas.width;
      c.height = this.canvas.height;
    }
    this.drawBase();
    this.redrawPaint();
    for (const v of this.vis.values()) v.init = false;
  }

  // ------------------------------------------------------------------ static layers

  private drawBase(): void {
    const ctx = this.base.getContext('2d')!;
    const { dpr, L, theme } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    this.drawBackground(ctx);
    // board panel
    const b = L.board;
    ctx.save();
    ctx.shadowColor = 'rgba(80,50,30,0.18)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = theme.board;
    rr(ctx, b.x, b.y, b.w, b.h, b.r);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = theme.boardEdge;
    ctx.lineWidth = 3;
    rr(ctx, b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3, b.r);
    ctx.stroke();
    // grid backdrop
    ctx.fillStyle = mix(theme.board, theme.boardEdge, 0.25);
    rr(ctx, L.gx - L.cs * 0.25, L.gy - L.cs * 0.25, L.gw + L.cs * 0.5, L.gh + L.cs * 0.5, L.cs * 0.6);
    ctx.fill();
    this.drawRails(ctx);
    // pale cells
    const g = this.game;
    const lv = g.level;
    for (let i = 0; i < lv.cells.length; i++) {
      const c = lv.cells[i];
      if (c < 0) continue;
      this.drawPaleCell(ctx, i);
    }
    this.drawSidePanels(ctx);
  }

  private drawBackground(ctx: CanvasRenderingContext2D): void {
    const { theme } = this;
    const W = this.cssW;
    const H = this.cssH;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, theme.bg[0]);
    grad.addColorStop(1, theme.bg[1]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // soft motif
    ctx.save();
    ctx.globalAlpha = theme.motif === 'stars' || theme.motif === 'lanterns' ? 0.5 : 0.35;
    ctx.fillStyle = theme.deco;
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const n = Math.round((W * H) / 26000);
    for (let i = 0; i < n; i++) {
      const x = rnd() * W;
      const y = rnd() * H;
      const r = 4 + rnd() * 10;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rnd() * Math.PI);
      this.motifShape(ctx, r);
      ctx.restore();
    }
    ctx.restore();
  }

  private motifShape(ctx: CanvasRenderingContext2D, r: number): void {
    ctx.beginPath();
    switch (this.theme.motif) {
      case 'hearts':
        symbolPath(ctx, 6, 0, 0, r);
        break;
      case 'stars':
        symbolPath(ctx, 4, 0, 0, r * 0.6);
        break;
      case 'snow':
        for (let k = 0; k < 3; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.rect(-r, -r * 0.08, r * 2, r * 0.16);
        }
        break;
      case 'leaves':
      case 'maple':
        ctx.ellipse(0, 0, r, r * 0.45, 0, 0, Math.PI * 2);
        break;
      case 'waves':
        ctx.arc(0, 0, r, Math.PI, 0);
        ctx.arc(r * 2, 0, r, Math.PI, 0, true);
        ctx.lineWidth = r * 0.3;
        ctx.strokeStyle = this.theme.deco;
        ctx.stroke();
        return;
      case 'flowers':
        for (let k = 0; k < 5; k++) {
          const a = (k * Math.PI * 2) / 5;
          ctx.moveTo(Math.cos(a) * r * 0.6 + r * 0.4, Math.sin(a) * r * 0.6);
          ctx.arc(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.4, 0, Math.PI * 2);
        }
        break;
      case 'lanterns':
        rr(ctx, -r * 0.5, -r * 0.7, r, r * 1.4, r * 0.4);
        break;
      case 'sun':
        ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
        break;
      default:
        ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  private railColors(): { rail: string; sleeper: string } {
    const s = this.opts.railSkin;
    return { rail: s.rail ?? this.theme.rail, sleeper: s.sleeper ?? this.theme.sleeper };
  }

  private drawRails(ctx: CanvasRenderingContext2D): void {
    const { L } = this;
    const lv = this.game.level;
    const P = 2 * lv.w + 2 * lv.h;
    const { rail, sleeper } = this.railColors();
    const skin = this.opts.railSkin;
    const gauge = Math.max(5, Math.min(12, L.cs * 0.55));
    // sleepers along the loop
    const steps = P * 2;
    for (let i = 0; i < steps; i++) {
      const u = i / 2;
      const p = loopPoint(L, lv.w, lv.h, u);
      const q = loopPoint(L, lv.w, lv.h, u + 0.05);
      const ang = Math.atan2(q.y - p.y, q.x - p.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      let col = sleeper;
      if (skin.style === 'stripes') col = i % 2 ? '#ffffff' : '#ff6f91';
      if (skin.style === 'ice') col = i % 2 ? '#e6f6ff' : '#cfeaf8';
      ctx.fillStyle = col;
      rr(ctx, -Math.max(1.5, L.cs * 0.12), -gauge * 0.95, Math.max(3, L.cs * 0.24), gauge * 1.9, 2);
      ctx.fill();
      if (skin.style === 'flowers' && i % 6 === 0) {
        ctx.fillStyle = ['#ff8fab', '#ffd166', '#ffffff'][i % 3];
        ctx.beginPath();
        ctx.arc(0, gauge * 1.35, Math.max(1.5, gauge * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // two rails
    const pathAt = (offset: number) => {
      ctx.beginPath();
      const n = P * 6;
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * P;
        const p = loopPoint(L, lv.w, lv.h, u);
        const q = loopPoint(L, lv.w, lv.h, u + 0.01);
        const ang = Math.atan2(q.y - p.y, q.x - p.x);
        const x = p.x - Math.sin(ang) * offset;
        const y = p.y + Math.cos(ang) * offset;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const off of [-gauge * 0.62, gauge * 0.62]) {
      if (skin.glow) {
        ctx.save();
        ctx.shadowColor = skin.glow;
        ctx.shadowBlur = 8;
        pathAt(off);
        ctx.strokeStyle = rail;
        ctx.lineWidth = Math.max(2, gauge * 0.32);
        ctx.stroke();
        ctx.restore();
      }
      pathAt(off);
      ctx.strokeStyle = shade(rail, -0.2);
      ctx.lineWidth = Math.max(2, gauge * 0.32);
      ctx.stroke();
      pathAt(off - gauge * 0.06);
      ctx.strokeStyle = shade(rail, 0.35);
      ctx.lineWidth = Math.max(1, gauge * 0.12);
      ctx.stroke();
    }
    // gate: little station house at the bottom-left corner
    ctx.save();
    ctx.translate(L.gx - L.ro, L.gy + L.gh + L.ro);
    const a = Math.max(14, L.railWagon * 0.7);
    ctx.fillStyle = 'rgba(80,50,30,0.15)';
    ctx.beginPath();
    ctx.ellipse(0, a * 0.62, a * 0.8, a * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fffaf1';
    ctx.strokeStyle = shade(this.theme.accent, -0.3);
    ctx.lineWidth = 2;
    rr(ctx, -a * 0.55, -a * 0.1, a * 1.1, a * 0.7, a * 0.12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = this.theme.accent;
    ctx.beginPath();
    ctx.moveTo(-a * 0.72, -a * 0.05);
    ctx.lineTo(0, -a * 0.62);
    ctx.lineTo(a * 0.72, -a * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = shade(this.theme.accent, -0.25);
    rr(ctx, -a * 0.16, a * 0.15, a * 0.32, a * 0.45, a * 0.1);
    ctx.fill();
    ctx.restore();
  }

  private cellRect(i: number): { x: number; y: number; s: number } {
    const { L } = this;
    const w = this.game.level.w;
    const x = L.gx + (i % w) * L.cs;
    const y = L.gy + Math.floor(i / w) * L.cs;
    return { x, y, s: L.cs };
  }

  private drawPaleCell(ctx: CanvasRenderingContext2D, i: number): void {
    const lv = this.game.level;
    const col = lv.palette[lv.cells[i]];
    const { x, y, s } = this.cellRect(i);
    const inset = s * 0.06;
    const need = this.game.need[i];
    const inset2 = s * 0.1;
    const light = luminance(col) > 0.7;
    ctx.fillStyle = light ? mix(col, '#d9cfc4', 0.35) : mix(col, this.theme.board, 0.56);
    rr(ctx, x + inset2, y + inset2, s - inset2 * 2, s - inset2 * 2, s * 0.24);
    ctx.fill();
    if (s >= 8) {
      ctx.strokeStyle = 'rgba(90,60,40,0.10)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    void inset;
    if (need > 1) {
      // double coat: diagonal stripes
      ctx.save();
      rr(ctx, x + inset2, y + inset2, s - inset2 * 2, s - inset2 * 2, s * 0.24);
      ctx.clip();
      ctx.strokeStyle = mix(col, this.theme.board, 0.3);
      ctx.lineWidth = Math.max(1, s * 0.12);
      for (let k = -1; k <= 2; k++) {
        ctx.beginPath();
        ctx.moveTo(x + k * s * 0.5, y + s);
        ctx.lineTo(x + k * s * 0.5 + s, y);
        ctx.stroke();
      }
      ctx.restore();
    } else if (s >= 10) {
      // subtle paper texture dot
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(x + s * 0.66, y + s * 0.34, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.opts.colorblind && s >= 9) {
      ctx.fillStyle = mix(col, '#000000', 0.15);
      ctx.globalAlpha = 0.55;
      symbolPath(ctx, lv.cells[i], x + s / 2, y + s / 2, s * 0.26);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawPaintedCell(ctx: CanvasRenderingContext2D, i: number, coat: number, scale = 1): void {
    const lv = this.game.level;
    const col = lv.palette[lv.cells[i]];
    const need = this.game.need[i];
    const { x, y, s } = this.cellRect(i);
    const full = coat >= need;
    const base = full ? col : mix(col, this.theme.board, 0.38);
    const inset = s * 0.04;
    const cs = (s - inset * 2) * scale;
    const cx = x + s / 2;
    const cy = y + s / 2;
    ctx.fillStyle = base;
    rr(ctx, cx - cs / 2, cy - cs / 2, cs, cs, cs * 0.24);
    ctx.fill();
    if (s >= 7) {
      // relief: highlight + bottom shade
      ctx.fillStyle = full ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.18)';
      rr(ctx, cx - cs * 0.38, cy - cs * 0.4, cs * 0.5, cs * 0.18, cs * 0.09);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      rr(ctx, cx - cs / 2, cy + cs * 0.26, cs, cs * 0.24, cs * 0.2);
      ctx.fill();
    }
    if (!full && need > 1) {
      ctx.save();
      rr(ctx, cx - cs / 2, cy - cs / 2, cs, cs, cs * 0.24);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = Math.max(1, s * 0.1);
      for (let k = -1; k <= 2; k++) {
        ctx.beginPath();
        ctx.moveTo(x + k * s * 0.5, y + s);
        ctx.lineTo(x + k * s * 0.5 + s, y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private redrawPaint(): void {
    const ctx = this.paintLayer.getContext('2d')!;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    for (let i = 0; i < this.visCoat.length; i++) if (this.visCoat[i] > 0) this.paintCellNow(i);
  }

  private paintCellNow(i: number): void {
    const ctx = this.paintLayer.getContext('2d')!;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { x, y, s } = this.cellRect(i);
    // clear the cell area (base layer below shows the pale version)
    ctx.clearRect(x, y, s, s);
    ctx.fillStyle = this.theme.board;
    // cover the pale cell completely
    ctx.fillStyle = mix(this.theme.board, this.theme.boardEdge, 0.25);
    ctx.fillRect(x, y, s, s);
    this.drawPaintedCell(ctx, i, this.visCoat[i]);
  }

  private drawSidePanels(ctx: CanvasRenderingContext2D): void {
    const { L, theme } = this;
    // docks tray
    const d = L.docksPanel;
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    rr(ctx, d.x, d.y, d.w, d.h, 18);
    ctx.fill();
    for (let i = 0; i < L.docks.length; i++) {
      const p = L.docks[i];
      const s = L.dockSize;
      ctx.fillStyle = mix(theme.boardEdge, '#ffffff', 0.35);
      rr(ctx, p.x - s / 2 - 3, p.y - s / 2 - 3, s + 6, s + 6, s * 0.3);
      ctx.fill();
      ctx.strokeStyle = shade(theme.boardEdge, -0.08);
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      rr(ctx, p.x - s / 2 - 3, p.y - s / 2 - 3, s + 6, s + 6, s * 0.3);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // depot tray with lanes
    const dp = L.depotPanel;
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    rr(ctx, dp.x, dp.y - L.depotWagon * 0.1, dp.w, dp.h + L.depotWagon * 0.1, 22);
    ctx.fill();
    const n = L.files.length;
    for (let f = 0; f < n; f++) {
      const p = L.files[f];
      const laneW = Math.min(dp.w / n - 10, L.depotWagon * 1.3);
      ctx.fillStyle = mix(theme.boardEdge, '#ffffff', 0.55);
      rr(ctx, p.x - laneW / 2, dp.y + 4, laneW, dp.h - 8, laneW * 0.3);
      ctx.fill();
    }
  }

  // ------------------------------------------------------------------ events

  onEvent(e: GameEvent): void {
    const g = this.game;
    switch (e.t) {
      case 'paint': {
        const w = g.wagons[e.wagon];
        const from = this.vis.get(e.wagon);
        const st = stationPoint(this.L, g.level.w, g.level.h, e.station);
        const { x, y, s } = this.cellRect(e.cell);
        const color = g.level.palette[g.color[e.cell]];
        this.projectiles.push({
          x0: from && from.init ? from.x : st.x,
          y0: from && from.init ? from.y : st.y,
          x1: x + s / 2,
          y1: y + s / 2,
          t: 0,
          dur: 0.1 + Math.min(0.12, Math.hypot(x - st.x, y - st.y) / 2400),
          color: w.rainbow ? color : g.level.palette[w.color],
          cell: e.cell,
          coat: e.coat,
          wagon: e.wagon,
        });
        break;
      }
      case 'empty': {
        const v = this.vis.get(e.wagon);
        if (v) {
          v.vanish = 0.45;
          const w = g.wagons[e.wagon];
          const col = w.rainbow ? '#ffd166' : g.level.palette[w.color];
          for (let k = 0; k < 10; k++) this.spark(v.x, v.y, k % 2 ? col : '#ffffff', 'spark');
        }
        break;
      }
      case 'colorDone':
        this.shake(5, 0.35);
        break;
      case 'won':
        for (const id of g.rail) {
          const v = this.vis.get(id);
          if (v) v.vanish = 0.45;
        }
        break;
      case 'stuck':
        this.dockFlash = 1.2;
        this.shake(6, 0.4);
        break;
      case 'dock':
        break;
    }
  }

  shake(amp: number, dur: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amp);
    this.shakeT = Math.max(this.shakeT, dur);
  }

  shakeWagon(id: number): void {
    const v = this.vis.get(id);
    if (v) v.shake = 0.4;
  }

  flashCounter(): void {
    this.counterFlash = 0.8;
  }

  private spark(x: number, y: number, color: string, kind: Particle['kind'], speed = 1): void {
    const a = Math.random() * Math.PI * 2;
    const sp = (40 + Math.random() * 120) * speed;
    this.particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 30,
      life: 0,
      max: 0.35 + Math.random() * 0.35,
      color,
      size: 1.5 + Math.random() * 2.5,
      kind,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 10,
    });
  }

  confetti(): void {
    const cols = ['#ff6b6b', '#ffd166', '#06d6a0', '#4cc9f0', '#b388ff', '#ff9f1c', '#f15bb5'];
    const { W, H } = this.L;
    for (let i = 0; i < 140; i++) {
      this.particles.push({
        x: W * (0.1 + Math.random() * 0.8),
        y: -20 - Math.random() * H * 0.3,
        vx: (Math.random() - 0.5) * 80,
        vy: 80 + Math.random() * 160,
        life: 0,
        max: 2.4 + Math.random() * 1.6,
        color: cols[i % cols.length],
        size: 4 + Math.random() * 5,
        kind: 'confetti',
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 12,
      });
    }
  }

  /** Puts every cell to its final painted state (used when the reveal starts). */
  syncAllPaint(): void {
    let changed = false;
    for (let i = 0; i < this.visCoat.length; i++)
      if (this.visCoat[i] !== this.game.paint[i]) {
        this.visCoat[i] = this.game.paint[i];
        changed = true;
      }
    if (changed) this.redrawPaint();
  }

  // ------------------------------------------------------------------ frame

  /**
   * Draws one frame. `frac` is the fraction (0..1) of the current logic step
   * elapsed, used to interpolate wagons along the rail.
   */
  frame(dt: number, frac: number): void {
    if (!this.game || !this.L) return;
    if (this.game.docks.length !== this.dockCount) this.relayout();
    this.time += dt;
    const ctx = this.ctx;
    const { dpr, L } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    let ox = 0;
    let oy = 0;
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const a = this.shakeAmp * Math.max(0, this.shakeT) * 2.5;
      ox = (Math.random() - 0.5) * a;
      oy = (Math.random() - 0.5) * a;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    ctx.drawImage(this.base, 0, 0, this.cssW, this.cssH);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.drawImage(this.paintLayer, 0, 0, this.cssW, this.cssH);
    this.updateProjectiles(ctx, dt);
    this.drawPops(ctx, dt);
    if (this.reveal >= 0) this.drawReveal(ctx);
    ctx.restore();
    this.drawCounter(ctx, dt);
    this.drawDockFlash(ctx, dt);
    this.drawWagons(ctx, dt, frac, ox, oy);
    this.drawParticles(ctx, dt);
    if (this.hint) this.drawHint(ctx);
    void L;
  }

  private updateProjectiles(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      const e = k * k * (3 - 2 * k);
      const x = p.x0 + (p.x1 - p.x0) * e;
      const y = p.y0 + (p.y1 - p.y0) * e - Math.sin(k * Math.PI) * this.L.cs * 0.6;
      // stream trail
      ctx.strokeStyle = p.color;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2, this.L.cs * 0.32);
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      const k0 = Math.max(0, k - 0.35);
      const e0 = k0 * k0 * (3 - 2 * k0);
      ctx.moveTo(p.x0 + (p.x1 - p.x0) * e0, p.y0 + (p.y1 - p.y0) * e0 - Math.sin(k0 * Math.PI) * this.L.cs * 0.6);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(2, this.L.cs * 0.26), 0, Math.PI * 2);
      ctx.fill();
      if (k >= 1) {
        this.projectiles.splice(i, 1);
        i--;
        this.land(p);
      }
    }
  }

  private land(p: Projectile): void {
    this.visCoat[p.cell] = Math.max(this.visCoat[p.cell], p.coat);
    this.paintCellNow(p.cell);
    this.pops.set(p.cell, 0);
    const n = this.L.cs >= 10 ? 5 : 3;
    for (let k = 0; k < n; k++) this.spark(p.x1, p.y1, p.color, 'drop', 0.6);
    this.onLand(p.cell, this.game.color[p.cell]);
  }

  private drawPops(ctx: CanvasRenderingContext2D, dt: number): void {
    for (const [cell, t] of this.pops) {
      const nt = t + dt;
      if (nt > 0.28) {
        this.pops.delete(cell);
        continue;
      }
      this.pops.set(cell, nt);
      const k = nt / 0.28;
      const scale = 1 + Math.sin(k * Math.PI) * 0.35;
      this.drawPaintedCell(ctx, cell, this.visCoat[cell], scale);
      // splash ring
      const { x, y, s } = this.cellRect(cell);
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
      ctx.lineWidth = Math.max(1, s * 0.12);
      ctx.beginPath();
      ctx.arc(x + s / 2, y + s / 2, s * (0.4 + k * 0.7), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawReveal(ctx: CanvasRenderingContext2D): void {
    const lv = this.game.level;
    const { L } = this;
    const t = this.reveal;
    const diag = lv.w + lv.h;
    ctx.save();
    for (let i = 0; i < lv.cells.length; i++) {
      if (lv.cells[i] < 0) continue;
      const cx = i % lv.w;
      const cy = Math.floor(i / lv.w);
      const d = (cx + cy) / diag;
      const k = 1 - Math.min(1, Math.abs(t * 1.4 - 0.2 - d) * 6);
      if (k <= 0) continue;
      ctx.fillStyle = `rgba(255,255,255,${0.65 * k})`;
      rr(ctx, L.gx + cx * L.cs, L.gy + cy * L.cs, L.cs, L.cs, L.cs * 0.25);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCounter(ctx: CanvasRenderingContext2D, dt: number): void {
    const { L } = this;
    const g = this.game;
    const n = g.railCount();
    const cap = g.railCap;
    if (this.counterFlash > 0) this.counterFlash -= dt;
    const flash = this.counterFlash > 0 && Math.floor(this.counterFlash * 8) % 2 === 0;
    const h = 26;
    const dotsW = cap * 13;
    const w = dotsW + 74;
    const x0 = L.counter.x - w / 2;
    ctx.fillStyle = flash ? '#ff6b6b' : n >= cap ? '#ffd2b8' : 'rgba(255,255,255,0.9)';
    rr(ctx, x0, L.counter.y - h / 2, w, h, h / 2);
    ctx.fill();
    // little rail icon: two rails + sleepers
    const ix = x0 + 16;
    const iy = L.counter.y;
    ctx.strokeStyle = flash ? '#ffffff' : '#8a7364';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ix - 8, iy - 3);
    ctx.lineTo(ix + 8, iy - 3);
    ctx.moveTo(ix - 8, iy + 3);
    ctx.lineTo(ix + 8, iy + 3);
    for (let k = -6; k <= 6; k += 4) {
      ctx.moveTo(ix + k, iy - 6);
      ctx.lineTo(ix + k, iy + 6);
    }
    ctx.stroke();
    for (let i = 0; i < cap; i++) {
      const x = x0 + 34 + i * 13;
      ctx.beginPath();
      ctx.arc(x, iy, 4.6, 0, Math.PI * 2);
      ctx.fillStyle = i < n ? (flash ? '#ffffff' : this.theme.accent) : 'rgba(120,100,90,0.22)';
      ctx.fill();
    }
    ctx.fillStyle = flash ? '#ffffff' : '#5b4636';
    ctx.font = '700 13px Fredoka Variable, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${n}/${cap}`, x0 + w - 10, iy + 1);
  }

  private drawDockFlash(ctx: CanvasRenderingContext2D, dt: number): void {
    if (this.dockFlash <= 0) return;
    this.dockFlash -= dt;
    const d = this.L.docksPanel;
    const a = Math.max(0, Math.sin(this.dockFlash * 12)) * 0.6;
    ctx.strokeStyle = `rgba(255,90,90,${a})`;
    ctx.lineWidth = 4;
    rr(ctx, d.x + 2, d.y + 2, d.w - 4, d.h - 4, 18);
    ctx.stroke();
  }

  private targetFor(w: Wagon, frac: number): { p: Pt; size: number; rail: boolean; facing: number } | null {
    const g = this.game;
    const L = this.L;
    const lv = g.level;
    switch (w.state) {
      case 'queue': {
        const f = g.files[w.file];
        const idx = f.indexOf(w.id);
        const slot = Math.min(idx, L.visibleSlots - 1);
        const base = L.files[w.file];
        return { p: { x: base.x, y: base.y + slot * L.slotStep }, size: L.depotWagon, rail: false, facing: -1 };
      }
      case 'dock': {
        const p = L.docks[w.dock];
        if (!p) return null;
        return { p, size: L.dockSize * 0.92, rail: false, facing: -1 };
      }
      case 'boarding': {
        const i = g.boarding.indexOf(w.id);
        return {
          p: { x: L.gateWait.x - i * L.railWagon * 0.5, y: L.gateWait.y + i * L.railWagon * 0.25 },
          size: L.railWagon,
          rail: false,
          facing: -1,
        };
      }
      case 'rail': {
        const u = w.pos + frac;
        const p = loopPoint(L, lv.w, lv.h, u);
        return { p, size: L.railWagon, rail: true, facing: p.side };
      }
      case 'stuck': {
        const p = stationPoint(L, lv.w, lv.h, 0);
        return { p: { x: p.x, y: p.y + L.cs }, size: L.railWagon * 1.15, rail: false, facing: -1 };
      }
      default:
        return null;
    }
  }

  private drawWagons(ctx: CanvasRenderingContext2D, dt: number, frac: number, ox: number, oy: number): void {
    const g = this.game;
    const L = this.L;
    const k = 1 - Math.exp(-dt * 14);
    const order: { w: Wagon; v: WagonVis; size: number; facing: number; head: boolean; depth: number }[] = [];
    const counts = g.files.map((f) => f.length);
    for (const w of g.wagons) {
      let v = this.vis.get(w.id);
      if (w.state === 'gone' || (g.status === 'won' && w.state === 'rail' && v && v.vanish > 0)) {
        if (v && v.vanish > 0) {
          v.vanish -= dt;
          order.push({ w, v, size: L.railWagon, facing: -1, head: false, depth: 3 });
        }
        continue;
      }
      // queued wagons beyond the visible slots are hidden behind the last one
      if (w.state === 'queue') {
        const idx = g.files[w.file].indexOf(w.id);
        if (idx >= L.visibleSlots) continue;
      }
      const tgt = this.targetFor(w, frac);
      if (!tgt) continue;
      if (!v) {
        v = { x: tgt.p.x, y: tgt.p.y, s: 1, a: 1, shake: 0, vanish: 0, bob: Math.random() * 6, init: true, lastState: w.state };
        if (w.rainbow) {
          v.x = L.gateWait.x;
          v.y = L.gateWait.y + 40;
        }
        this.vis.set(w.id, v);
      }
      if (!v.init) {
        v.x = tgt.p.x;
        v.y = tgt.p.y;
        v.init = true;
      }
      if (tgt.rail && v.lastState === 'rail') {
        v.x = tgt.p.x;
        v.y = tgt.p.y;
      } else {
        v.x += (tgt.p.x - v.x) * k;
        v.y += (tgt.p.y - v.y) * k;
        if (tgt.rail && Math.hypot(tgt.p.x - v.x, tgt.p.y - v.y) < 2) v.lastState = 'rail';
      }
      if (!tgt.rail) v.lastState = w.state;
      const head = w.state === 'queue' && g.files[w.file][0] === w.id;
      const depth = w.state === 'rail' || w.state === 'boarding' ? 2 : w.state === 'stuck' ? 4 : 1;
      order.push({ w, v, size: tgt.size, facing: tgt.facing, head, depth });
    }
    order.sort((a, b) => a.depth - b.depth || b.v.y - a.v.y);
    // chains between linked queued wagons
    this.drawChains(ctx);
    for (const o of order) {
      const { w, v } = o;
      let x = v.x;
      let y = v.y;
      if (o.depth >= 2) {
        x += ox;
        y += oy;
      }
      let tilt = 0;
      if (v.shake > 0) {
        v.shake -= dt;
        tilt = Math.sin(v.shake * 60) * 0.18 * (v.shake / 0.4);
        x += Math.sin(v.shake * 70) * 3;
      }
      if (w.state === 'rail') {
        v.bob += dt * 9;
        tilt += Math.sin(v.bob) * 0.06;
        y += Math.sin(v.bob * 1.3) * 0.8;
      }
      let scale = 1;
      let alpha = 1;
      if (w.state === 'gone' || (g.status === 'won' && w.state === 'rail')) {
        const t = Math.max(0, v.vanish) / 0.45;
        scale = 1 + (1 - t) * 0.5;
        alpha = t;
      }
      if (w.state === 'stuck') {
        scale = 1 + Math.sin(this.time * 10) * 0.05;
        tilt += Math.sin(this.time * 14) * 0.08;
      }
      ctx.globalAlpha = alpha;
      if (this.hover && ((this.hover.kind === 'file' && o.head && w.file === this.hover.index) || (this.hover.kind === 'dock' && w.state === 'dock' && w.dock === this.hover.index))) {
        y -= 4;
        scale *= 1.06;
      }
      if (o.head && g.status === 'playing') {
        const ok = g.canLaunchFile(w.file) === 'ok';
        ctx.fillStyle = ok ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.ellipse(x, y + o.size * 0.42, o.size * 0.58, o.size * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      const hidden = g.isHidden(w.id);
      drawWagonCached(ctx, x, y, o.size * scale, {
        color: w.rainbow ? '#ffffff' : g.level.palette[w.color] ?? '#999',
        drops: w.drops,
        hidden,
        rainbow: w.rainbow,
        symbol: this.opts.colorblind && !w.rainbow ? w.color : -1,
        skin: this.opts.wagonSkin,
        facing: o.facing,
        tilt,
        dim: w.state === 'queue' && !o.head,
        glow: this.opts.railSkin.glow && w.state === 'rail' ? this.opts.railSkin.glow : null,
      });
      if (w.state === 'stuck') {
        ctx.fillStyle = '#ff5a5f';
        ctx.beginPath();
        ctx.arc(x + o.size * 0.45, y - o.size * 0.45, o.size * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${o.size * 0.3}px Fredoka Variable, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('!', x + o.size * 0.45, y - o.size * 0.44);
      }
      ctx.globalAlpha = 1;
    }
    // overflow counters for files
    ctx.font = `700 ${Math.max(12, L.depotWagon * 0.3)}px Fredoka Variable, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    counts.forEach((c, f) => {
      const extra = c - L.visibleSlots;
      if (extra > 0) {
        const p = L.files[f];
        const y = p.y + (L.visibleSlots - 1) * L.slotStep + L.depotWagon * 0.62;
        ctx.fillStyle = 'rgba(90,70,60,0.75)';
        ctx.fillText(`+${extra}`, p.x, Math.min(y, L.depotPanel.y + L.depotPanel.h - 8));
      }
    });
  }

  private drawChains(ctx: CanvasRenderingContext2D): void {
    const g = this.game;
    const seen = new Set<number>();
    for (const f of g.files)
      for (const id of f) {
        const p = g.partnerOf(id);
        if (p < 0 || seen.has(p)) continue;
        seen.add(id);
        const a = this.vis.get(id);
        const b = this.vis.get(p);
        if (!a || !b) continue;
        ctx.save();
        ctx.strokeStyle = '#7a6a60';
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        // little padlock links
        const n = 3;
        for (let i = 1; i <= n; i++) {
          const t = i / (n + 1);
          ctx.fillStyle = '#9b8b80';
          ctx.beginPath();
          ctx.ellipse(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 4.5, 3, Math.atan2(b.y - a.y, b.x - a.x), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        this.particles.splice(i, 1);
        i--;
        continue;
      }
      const k = p.life / p.max;
      if (p.kind === 'confetti') {
        p.vy += 30 * dt;
        p.vx += Math.sin(p.life * 3 + p.rot) * 20 * dt;
      } else p.vy += 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      ctx.globalAlpha = p.kind === 'confetti' ? Math.min(1, (1 - k) * 3) : 1 - k;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, (p.size / 2) * Math.abs(Math.cos(p.life * 6)));
        ctx.restore();
      } else if (p.kind === 'spark') {
        symbolPath(ctx, 4, p.x, p.y, p.size * 1.4);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - k * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawHint(ctx: CanvasRenderingContext2D): void {
    const h = this.hint!;
    const L = this.L;
    let p: Pt | null = null;
    if (h.kind === 'file') p = L.files[h.index];
    else p = L.docks[h.index];
    if (!p) return;
    const t = this.time * 2.2;
    const press = (Math.sin(t * Math.PI) + 1) / 2;
    const x = p.x + 10;
    const y = p.y + 14 + press * 8;
    // pulse ring
    ctx.strokeStyle = `rgba(255,255,255,${0.9 - press * 0.6})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, L.depotWagon * (0.55 + press * 0.25), 0, Math.PI * 2);
    ctx.stroke();
    // hand (pointing finger)
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.35);
    const s = Math.max(26, L.depotWagon * 0.7);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#5b4636';
    ctx.lineWidth = 2.5;
    // finger
    rr(ctx, -s * 0.12, -s * 0.1, s * 0.24, s * 0.6, s * 0.12);
    ctx.fill();
    ctx.stroke();
    // palm
    rr(ctx, -s * 0.3, s * 0.3, s * 0.62, s * 0.5, s * 0.2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------------ input

  hit(x: number, y: number): Hit | null {
    const g = this.game;
    const L = this.L;
    if (!g || !L) return null;
    // docks
    for (let i = 0; i < L.docks.length; i++) {
      const p = L.docks[i];
      if (Math.abs(x - p.x) <= L.dockSize * 0.65 && Math.abs(y - p.y) <= L.dockSize * 0.65) return { kind: 'dock', index: i };
    }
    // depot: anywhere in the file column near the head counts as the head
    const colW = L.depotPanel.w / L.files.length;
    for (let f = 0; f < L.files.length; f++) {
      const p = L.files[f];
      if (
        Math.abs(x - p.x) <= Math.max(colW / 2, L.depotWagon * 0.6) &&
        y >= p.y - L.depotWagon * 0.75 &&
        y <= L.depotPanel.y + L.depotPanel.h
      )
        return { kind: 'file', index: f };
    }
    return null;
  }

  /** Snapshot of the finished picture (for dialogs / album). */
  static pictureCanvas(palette: string[], cells: number[], w: number, h: number, px: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w * px;
    c.height = h * px;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < cells.length; i++) {
      const v = cells[i];
      if (v < 0) continue;
      const x = (i % w) * px;
      const y = Math.floor(i / w) * px;
      ctx.fillStyle = palette[v];
      rr(ctx, x + px * 0.04, y + px * 0.04, px * 0.92, px * 0.92, px * 0.22);
      ctx.fill();
      if (px >= 6) {
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        rr(ctx, x + px * 0.14, y + px * 0.12, px * 0.46, px * 0.16, px * 0.08);
        ctx.fill();
      }
    }
    return c;
  }
}
