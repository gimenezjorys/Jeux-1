/**
 * A play session: binds the rules engine to the renderer, audio and input with
 * a fixed logic timestep (one rail station per step).
 */
import { Game } from '../engine/game.ts';
import type { GameEvent, LevelDef } from '../engine/types.ts';
import { expand } from '../engine/solver.ts';
import { Rng } from '../engine/rng.ts';
import { BoardRenderer, type Hit } from '../render/board.ts';
import { audio } from '../audio/audio.ts';
import { getApp, vibrate } from '../app.ts';
import { chapterOf, railSkin, wagonSkin } from '../content/themes.ts';
import type { BoosterId } from '../save/schema.ts';
import type { StringKey } from '../i18n/index.ts';

export type SessionKind = { kind: 'level'; n: number } | { kind: 'daily'; date: string; n: number };

export interface SessionHooks {
  onWin: () => void;
  onLose: () => void;
  onChange: () => void;
  onTip: (key: StringKey | null) => void;
  onToast: (key: StringKey) => void;
}

/** Seconds per lap, whatever the picture size. */
const LAP_SECONDS = 5.6;

export class Session {
  /** Time multiplier (used by automated tests only). */
  static speed = 1;
  game: Game;
  readonly level: LevelDef;
  readonly kind: SessionKind;
  readonly renderer: BoardRenderer;
  private hooks: SessionHooks;
  private stepDur: number;
  private acc = 0;
  paused = false;
  boostersUsed = false;
  continues = 0;
  private ended = false;
  private winTimer = -1;
  private combo = 0;
  private lastPaintT = -1;
  private clock = 0;
  private tutorial: number;
  private tipStage = 0;
  private hintDirty = true;
  private idleT = 0;
  playSeconds = 0;

  constructor(renderer: BoardRenderer, level: LevelDef, kind: SessionKind, hooks: SessionHooks) {
    this.renderer = renderer;
    this.level = level;
    this.kind = kind;
    this.hooks = hooks;
    this.game = new Game(level);
    const P = 2 * level.w + 2 * level.h;
    this.stepDur = Math.min(0.12, Math.max(0.038, LAP_SECONDS / P));
    this.tutorial = kind.kind === 'level' && kind.n <= 3 ? kind.n : 0;
    this.applyLook();
    renderer.onLand = (_cell, _color) => this.onLand();
    if (this.tutorial === 1) this.hooks.onTip('tuto.tap');
    if (this.tutorial === 3) this.hooks.onTip('tuto.rails');
  }

  applyLook(): void {
    const s = getApp().save;
    this.renderer.setGame(this.game, {
      colorblind: s.settings.colorblind,
      railSkin: railSkin(s.railSkin),
      wagonSkin: wagonSkin(s.wagonSkin),
      chapter: chapterOf(this.kind.n),
    });
  }

  get status() {
    return this.game.status;
  }

  // ---------------------------------------------------------------- loop

  update(dt: number): void {
    dt = Math.min(dt, 0.1) * Session.speed;
    this.clock += dt;
    if (!this.paused && this.game.status === 'playing') {
      this.playSeconds += dt;
      this.acc += dt;
      let guard = 0;
      while (this.acc >= this.stepDur && guard++ < 8) {
        this.acc -= this.stepDur;
        this.game.step();
        this.handleEvents(this.game.drainEvents());
        if (this.game.status !== 'playing') {
          this.acc = 0;
          break;
        }
      }
    }
    if (this.winTimer >= 0 && !this.paused) {
      this.winTimer += dt;
      const r = this.renderer;
      if (this.winTimer > 0.45 && r.reveal < 0) {
        r.syncAllPaint();
        r.reveal = 0;
        audio.play('reveal');
      }
      if (r.reveal >= 0) r.reveal = Math.min(1, (this.winTimer - 0.45) / 1.3);
      if (this.winTimer > 1.1 && this.winTimer - dt <= 1.1) {
        r.confetti();
        audio.play('win');
        vibrate([20, 40, 30]);
      }
      if (this.winTimer > 2.4 && !this.ended) {
        this.ended = true;
        this.hooks.onWin();
      }
    }
    this.updateHint(dt);
    const frac = this.game.status === 'playing' && !this.paused ? this.acc / this.stepDur : 0;
    this.renderer.frame(this.paused ? 0 : dt, frac);
  }

  private onLand(): void {
    const now = this.clock;
    if (now - this.lastPaintT < 0.32) this.combo++;
    else this.combo = 0;
    this.lastPaintT = now;
    audio.play('paint', { step: this.combo });
    if (this.tutorial === 1 && this.tipStage === 0) {
      this.tipStage = 1;
      this.hooks.onTip('tuto.paint');
    }
  }

  private handleEvents(events: GameEvent[]): void {
    for (const e of events) {
      this.renderer.onEvent(e);
      switch (e.t) {
        case 'enter':
          break;
        case 'empty':
          audio.play('empty');
          this.hintDirty = true;
          break;
        case 'dock':
          audio.play('dock');
          this.hintDirty = true;
          if (this.tutorial && this.tipStage < 2) {
            this.tipStage = 2;
            this.hooks.onTip('tuto.dock');
          }
          this.hooks.onChange();
          break;
        case 'colorDone':
          audio.play('colorDone');
          vibrate(18);
          break;
        case 'reveal':
          audio.play('reveal');
          break;
        case 'stuck':
          audio.play('lose');
          vibrate([40, 60, 40]);
          setTimeout(() => {
            if (this.game.status === 'lost') this.hooks.onLose();
          }, 900);
          this.hooks.onChange();
          break;
        case 'won':
          this.winTimer = 0;
          this.renderer.hint = null;
          if (this.tutorial) this.hooks.onTip(null);
          this.hooks.onChange();
          break;
      }
    }
  }

  // ---------------------------------------------------------------- tutorial hint

  private updateHint(dt: number): void {
    const g = this.game;
    if (!this.tutorial || g.status !== 'playing') {
      this.renderer.hint = null;
      return;
    }
    const idle = g.isIdle();
    if (!idle) {
      this.idleT = 0;
      if (this.tutorial === 1 && this.tipStage >= 1) this.renderer.hint = null;
      return;
    }
    this.idleT += dt;
    const delay = this.tutorial === 1 ? 0.2 : 1.5;
    if (this.idleT < delay) {
      this.renderer.hint = null;
      return;
    }
    if (this.hintDirty || !this.renderer.hint) {
      this.hintDirty = false;
      const best = expand(g)[0];
      this.renderer.hint = best ? { kind: best.move.kind, index: best.move.index } : null;
    }
  }

  // ---------------------------------------------------------------- input

  tap(x: number, y: number): void {
    if (this.paused || this.game.status !== 'playing') return;
    const hit = this.renderer.hit(x, y);
    if (!hit) return;
    this.act(hit);
  }

  act(hit: Hit): void {
    const g = this.game;
    if (hit.kind === 'file') {
      const head = g.head(hit.index);
      const r = g.launchFile(hit.index);
      if (r === 'ok') this.launched();
      else if (head && r !== 'empty') this.refuse(head.id, r);
    } else {
      const id = g.docks[hit.index];
      const r = g.launchDock(hit.index);
      if (r === 'ok') this.launched();
      else if (id >= 0) this.refuse(id, r);
    }
  }

  private launched(): void {
    audio.play('launch');
    vibrate(8);
    this.hintDirty = true;
    this.renderer.hint = null;
    this.handleEvents(this.game.drainEvents());
    if (this.tutorial === 1 && this.tipStage === 0) this.hooks.onTip(null);
    this.hooks.onChange();
  }

  private refuse(id: number, r: string): void {
    audio.play('error');
    vibrate(25);
    this.renderer.shakeWagon(id);
    if (r === 'railFull') {
      this.renderer.flashCounter();
      this.hooks.onToast('game.railFull');
    } else if (r === 'locked') {
      const p = this.game.partnerOf(id);
      if (p >= 0) this.renderer.shakeWagon(p);
      this.hooks.onToast('game.locked');
    }
  }

  // ---------------------------------------------------------------- boosters

  canUseBooster(id: BoosterId): boolean {
    const g = this.game;
    if (g.status !== 'playing' || this.paused) return false;
    if (id === 'shuffle') return g.depotCount() >= 2;
    if (id === 'rainbow') return g.railCount() < g.railCap;
    return g.docks.length < 9;
  }

  useBooster(id: BoosterId): boolean {
    if (!this.canUseBooster(id)) return false;
    const g = this.game;
    if (id === 'dock') g.addDock();
    else if (id === 'shuffle') g.shuffleDepot(new Rng((this.clock * 1000) | 0));
    else if (id === 'rainbow') g.launchRainbow();
    this.handleEvents(g.drainEvents());
    this.boostersUsed = true;
    this.hintDirty = true;
    audio.play('booster');
    vibrate(15);
    this.hooks.onChange();
    return true;
  }

  continueAfterLoss(): void {
    this.continues++;
    this.game.continueWithExtraDock();
    this.handleEvents(this.game.drainEvents());
    this.hooks.onChange();
  }

  setPaused(p: boolean): void {
    this.paused = p;
  }
}
