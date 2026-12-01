/** In-game screen: HUD, booster bar, tutorial tips and end-of-level dialogs. */
import { h, button, svg, ICONS, BOOSTER_SVG, COIN_SVG, toast } from './dom.ts';
import { show, dialog, closeAllDialogs, dialogOpen, confirmDialog, type Screen } from './router.ts';
import { coinPill, refreshCoins, pictureCanvas, wagonCanvas } from './common.ts';
import { Session, type SessionKind } from '../game/session.ts';
import type { BoardRenderer } from '../render/board.ts';
import type { LevelDef } from '../engine/types.ts';
import { getApp, persist, addCoins, spendCoins, boosterUnlocked, grantBoosterGifts, markSeen, vibrate, rewardedAvailable, adsBlocked, applySettings } from '../app.ts';
import { t, getLang, type StringKey } from '../i18n/index.ts';
import { audio } from '../audio/audio.ts';
import {
  BOOSTERS,
  BOOSTER_PRICE,
  BOOSTER_UNLOCK,
  BOOSTER_GIFT,
  CONTINUE_COST,
  COLLECTION_REWARD,
  DAILY_REWARD,
  NO_BOOSTER_BONUS,
  winCoins,
} from '../content/economy.ts';
import { CATALOG } from '../content/catalog.ts';
import { chapterOf, CHAPTERS } from '../content/themes.ts';
import { getLevel, dailyLevel, todayKey, levelTier } from '../content/levels.ts';
import type { BoosterId } from '../save/schema.ts';
import { MYSTERY_FROM, DOUBLE_FROM, LINKS_FROM } from '../content/progression.ts';
import { HUD_H } from '../render/layout.ts';

export interface GameDeps {
  renderer: BoardRenderer;
  goMenu: () => void;
}

let deps: GameDeps;
export function initGameScreen(d: GameDeps): void {
  deps = d;
}

/** Currently running session (for tests / debugging). */
export let activeSession: Session | null = null;

export function imageName(key: string): string {
  const e = CATALOG.find((c) => c.icon === key);
  if (!e) return key;
  return getLang() === 'fr' ? e.fr : e.en;
}

export async function startLevel(n: number): Promise<void> {
  const level = await getLevel(n);
  launch(level, { kind: 'level', n });
}

export async function startDaily(): Promise<void> {
  const date = todayKey();
  const level = await dailyLevel(date);
  launch(level, { kind: 'daily', date, n: 35 });
}

/** Starts an arbitrary level definition (used by automated tests). */
export function startCustom(level: LevelDef, n = 1): void {
  launch(level, { kind: 'level', n });
}

function launch(level: LevelDef, kind: SessionKind): void {
  const app = getApp();
  const r = deps.renderer;
  // eslint-disable-next-line prefer-const
  let session!: Session;
  let tipEl: HTMLElement | null = null;
  let boosterEls: Partial<Record<BoosterId, HTMLButtonElement>> = {};
  let adContinues = 0;
  const boosterLevel = kind.kind === 'daily' ? 0 : kind.n;
  let tipTimer = 0;

  const hud = h('div', { class: 'hud' });
  hud.style.setProperty('--hud-ink', CHAPTERS[chapterOf(kind.n)].ink);
  const bar = h('div', { class: 'boosters' });
  const el = h('div', { class: 'screen game-screen' }, hud, bar);

  const title =
    kind.kind === 'daily'
      ? t('game.daily', { date: new Date(kind.date + 'T12:00:00').toLocaleDateString(document.documentElement.lang, { day: 'numeric', month: 'short' }) })
      : t('game.level', { n: kind.n });
  const badge =
    level.tier === 3
      ? h('span', { class: 'badge vhard' }, t('game.veryHard'))
      : level.tier === 2
        ? h('span', { class: 'badge' }, t('game.hard'))
        : null;
  hud.append(
    button(svg(ICONS.pause), () => pause(), 'btn ghost round', { 'aria-label': t('game.pause'), 'data-testid': 'pause' }),
    h('div', { class: 'lvl-title', 'data-testid': 'level-title' }, title, badge),
    coinPill(),
  );

  const setTip = (key: StringKey | null) => {
    tipEl?.remove();
    tipEl = null;
    if (!key) return;
    const params = key === 'tuto.rails' ? { n: level.railCap } : undefined;
    tipEl = h('div', { class: 'tip', 'data-testid': 'tip' }, t(key, params));
    positionTip();
    el.append(tipEl);
    clearTimeout(tipTimer);
    const mine = tipEl;
    tipTimer = window.setTimeout(() => {
      mine.classList.add('fade');
      setTimeout(() => mine.remove(), 400);
      if (tipEl === mine) tipEl = null;
    }, 7000);
  };
  const positionTip = () => {
    if (!tipEl || !r.L) return;
    const L = r.L;
    // just below the board, over the dock tray (never over the picture)
    tipEl.style.top = `${L.board.y + L.board.h + 2}px`;
    tipEl.style.left = L.landscape ? `${L.board.x + L.board.w / 2}px` : '50%';
    void HUD_H;
  };

  const renderBoosters = () => {
    bar.replaceChildren();
    boosterEls = {};
    const anyUnlocked = BOOSTERS.some((id) => boosterUnlocked(id, boosterLevel));
    bar.style.display = anyUnlocked ? '' : 'none';
    for (const id of BOOSTERS) {
      const unlocked = boosterUnlocked(id, boosterLevel);
      const count = app.save.boosters[id];
      const b = h(
        'button',
        {
          class: `booster${unlocked ? '' : ' locked'}`,
          type: 'button',
          'aria-label': t(`booster.${id}.name` as StringKey),
          title: unlocked ? t(`booster.${id}.name` as StringKey) : `${t(`booster.${id}.name` as StringKey)} · ${t('shop.unlockAt', { n: BOOSTER_UNLOCK[id] })}`,
          'data-testid': `booster-${id}`,
        },
        svg(BOOSTER_SVG[id], 'bicon'),
      );
      if (!unlocked) b.append(svg(ICONS.lock, 'lock'));
      else if (count > 0) b.append(h('span', { class: 'count' }, String(count)));
      else b.append(h('span', { class: 'count price', html: `<span class="coin">${COIN_SVG}</span>${BOOSTER_PRICE[id]}` }));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        audio.unlock();
        useBooster(id);
      });
      boosterEls[id] = b;
      bar.append(b);
    }
  };

  const positionBar = () => {
    if (!r.L) return;
    const B = r.L.boosterBar;
    bar.style.left = `${B.x}px`;
    bar.style.top = `${B.y}px`;
    bar.style.width = `${B.w}px`;
    bar.style.height = `${B.h}px`;
  };

  const useBooster = (id: BoosterId) => {
    if (!boosterUnlocked(id, boosterLevel)) {
      audio.play('error');
      toast(t('shop.unlockAt', { n: BOOSTER_UNLOCK[id] }));
      return;
    }
    if (!session.canUseBooster(id)) {
      audio.play('error');
      toast(t('booster.cantUse'));
      return;
    }
    if (app.save.boosters[id] > 0) {
      if (session.useBooster(id)) {
        app.save.boosters[id]--;
        persist();
      }
    } else {
      // offer to buy
      const d = dialog({
        title: t(`booster.${id}.name` as StringKey),
        body: [h('div', { class: 'intro-art', html: BOOSTER_SVG[id] }), t(`booster.${id}.text` as StringKey)],
        closable: true,
        onClose: () => session.setPaused(false),
        actions: [
          button(
            [t('booster.buy', { n: BOOSTER_PRICE[id] })],
            () => {
              if (!spendCoins(BOOSTER_PRICE[id])) {
                toast(t('booster.notEnough'));
                audio.play('error');
                return;
              }
              audio.play('coin');
              refreshCoins();
              d.close();
              session.setPaused(false);
              session.useBooster(id);
            },
            'btn teal',
            { disabled: app.save.coins < BOOSTER_PRICE[id] },
          ),
        ],
      });
      session.setPaused(true);
    }
    renderBoosters();
  };

  const pause = () => {
    if (session.status !== 'playing' || dialogOpen()) return;
    session.setPaused(true);
    app.platform.gameplayStop();
    const s = app.save.settings;
    const tog = (key: 'sfx' | 'music', label: string) => {
      const b = h('button', { class: 'toggle', role: 'switch', 'aria-checked': String(s[key]), 'aria-label': label });
      b.addEventListener('click', () => {
        s[key] = !s[key];
        b.setAttribute('aria-checked', String(s[key]));
        persist();
        applySettings();
        if (key === 'music' && s.music) audio.startMusic();
        audio.play('click');
      });
      return h('div', { class: 'setting' }, h('span', {}, label), b);
    };
    const d = dialog({
      title: t('pause.title'),
      body: [h('div', { class: 'card', style: 'padding:4px 14px;text-align:left' }, tog('sfx', t('settings.sfx')), tog('music', t('settings.music')))],
      closable: true,
      onClose: () => {
        session.setPaused(false);
        app.platform.gameplayStart();
      },
      actions: [
        button([svg(ICONS.play), t('pause.resume')], () => d.close(), 'btn teal big', { 'data-testid': 'resume' }),
        h(
          'div',
          { class: 'row' },
          button([svg(ICONS.restart), t('pause.restart')], async () => {
            if (session.game.wagons.some((w) => w.state !== 'queue') && !(await confirmDialog(t('pause.restartConfirm'), t('pause.restart'), t('common.cancel')))) return;
            closeAllDialogs();
            restart();
          }, 'btn ghost'),
          button([svg(ICONS.home), t('pause.quit')], async () => {
            if (session.game.wagons.some((w) => w.state !== 'queue') && !(await confirmDialog(t('pause.quitConfirm'), t('pause.quit'), t('common.cancel')))) return;
            closeAllDialogs();
            quit();
          }, 'btn ghost', { 'data-testid': 'quit' }),
        ),
      ],
    });
  };

  const restart = () => {
    app.platform.gameplayStop();
    launch(level, kind);
  };

  const quit = () => {
    app.platform.gameplayStop();
    deps.goMenu();
  };

  const onWin = () => {
    app.platform.gameplayStop();
    const save = app.save;
    let coins = winCoins(level.tier);
    const bonus = session.boostersUsed ? 0 : NO_BOOSTER_BONUS;
    coins += bonus;
    const extra: HTMLElement[] = [];
    if (kind.kind === 'level') {
      const prev = save.done[kind.n] ?? 0;
      save.done[kind.n] = Math.max(prev, session.boostersUsed ? 1 : 2);
      save.unlocked = Math.max(save.unlocked, kind.n + 1);
    } else {
      coins += DAILY_REWARD;
      const y = new Date(kind.date + 'T12:00:00');
      y.setDate(y.getDate() - 1);
      const yesterday = todayKey(y);
      if (save.daily.last !== kind.date) {
        save.daily.streak = save.daily.last === yesterday ? save.daily.streak + 1 : 1;
        save.daily.last = kind.date;
        save.daily.best = Math.max(save.daily.best, save.daily.streak);
      }
      extra.push(h('p', { class: 'small-note' }, t('win.daily', { n: save.daily.streak })));
    }
    save.stats.wins++;
    save.stats.playSeconds += Math.round(session.playSeconds);
    save.stats.painted += session.game.totalCoats;
    // album
    const isNew = !save.album.includes(level.image);
    if (isNew) save.album.push(level.image);
    const entry = CATALOG.find((c) => c.icon === level.image);
    if (entry && isNew) {
      const col = entry.col;
      const all = CATALOG.filter((c) => c.col === col).map((c) => c.icon);
      const avail = new Set(albumKeys);
      const need = all.filter((k) => avail.has(k));
      if (need.length && need.every((k) => save.album.includes(k)) && !save.albumRewards.includes(col)) {
        save.albumRewards.push(col);
        coins += COLLECTION_REWARD;
        extra.push(h('p', { class: 'small-note' }, t('win.collection', { name: t(`collection.${col}` as StringKey), n: COLLECTION_REWARD })));
        app.platform.happytime();
      }
    }
    save.coins += coins;
    persist();
    refreshCoins();
    audio.play('coin');

    const pic = pictureCanvas(level.palette, level.cells, level.w, level.h, Math.min(200, window.innerHeight * 0.26));
    let doubled = false;
    const reward = h('div', { class: 'reward', 'data-testid': 'win-coins' }, svg(COIN_SVG, 'coin'), t('win.coins', { n: coins }));
    const actions: HTMLElement[] = [];
    const next = button(kind.kind === 'level' ? [t('win.next'), svg(ICONS.play)] : [svg(ICONS.home), t('win.menu')], async () => {
      d.close();
      if (kind.kind === 'level') {
        if (!doubled) await app.platform.showMidgame();
        startLevel(kind.n + 1);
      } else deps.goMenu();
    }, 'btn teal big', { 'data-testid': 'next' });
    actions.push(next);
    if (adsBlocked()) actions.push(h('p', { class: 'small-note' }, t('toast.adblock')));
    if (rewardedAvailable()) {
      const dbl = button([svg(ICONS.film), t('win.double')], async () => {
        dbl.disabled = true;
        const ok = await app.platform.showRewarded();
        if (ok) {
          doubled = true;
          addCoins(coins);
          refreshCoins();
          audio.play('coin');
          reward.replaceChildren(svg(COIN_SVG, 'coin'), t('win.coins', { n: coins * 2 }));
          dbl.remove();
        } else {
          dbl.disabled = false;
          toast(t('toast.adFailed'));
        }
      }, 'btn purple');
      actions.push(dbl);
    }
    if (kind.kind === 'level') actions.push(button([svg(ICONS.home), t('win.menu')], () => {
      d.close();
      deps.goMenu();
    }, 'btn ghost'));
    const d = dialog({
      title: t('win.title'),
      body: [
        h('div', { class: 'picture-frame' }, pic),
        h('p', { class: 'small-note' }, t('win.album', { name: imageName(level.image) })),
        reward,
        bonus ? h('p', { class: 'small-note' }, t('win.breakdown', { a: winCoins(level.tier), b: bonus })) : '',
        ...extra,
      ],
      actions,
    });
  };

  const onLose = () => {
    app.platform.gameplayStop();
    app.save.stats.losses++;
    persist();
    const actions: HTMLElement[] = [];
    const cont = () => {
      d.close();
      session.continueAfterLoss();
      app.platform.gameplayStart();
    };
    actions.push(
      button([t('lose.continueCoins', { n: CONTINUE_COST })], () => {
        if (!spendCoins(CONTINUE_COST)) {
          toast(t('booster.notEnough'));
          audio.play('error');
          return;
        }
        refreshCoins();
        audio.play('coin');
        cont();
      }, 'btn teal', { disabled: app.save.coins < CONTINUE_COST, 'data-testid': 'continue-coins' }),
    );
    if (app.save.coins < CONTINUE_COST) actions.push(h('p', { class: 'small-note', style: 'margin:-6px 0 0' }, t('lose.needCoins', { n: CONTINUE_COST })));
    if (adsBlocked()) actions.push(h('p', { class: 'small-note' }, t('toast.adblock')));
    if (rewardedAvailable() && adContinues < 2) {
      actions.push(
        button([svg(ICONS.film), t('lose.continueAd')], async () => {
          const ok = await app.platform.showRewarded();
          if (ok) {
            adContinues++;
            cont();
          } else toast(t('toast.adFailed'));
        }, 'btn purple'),
      );
    }
    actions.push(
      h(
        'div',
        { class: 'row' },
        button([svg(ICONS.restart), t('lose.restart')], () => {
          d.close();
          restart();
        }, 'btn pink', { 'data-testid': 'retry' }),
        button([svg(ICONS.home), t('lose.menu')], () => {
          d.close();
          quit();
        }, 'btn ghost'),
      ),
    );
    const stuck = session.game.wagons[session.game.stuck];
    const d = dialog({
      title: t('lose.title'),
      body: [
        stuck ? h('div', { class: 'intro-art' }, wagonCanvas(level.palette[stuck.color] ?? '#999', stuck.drops, 90, 70)) : '',
        t('lose.text'),
      ],
      actions,
      className: 'lose',
    });
  };

  session = new Session(r, level, kind, {
    onWin,
    onLose,
    onChange: () => renderBoosters(),
    onTip: setTip,
    onToast: (k) => toast(t(k)),
  });
  activeSession = session;
  audio.setMusicMood(chapterOf(kind.n));

  const onPointer = (e: PointerEvent) => {
    if (dialogOpen()) return;
    if (e.target !== document.getElementById('board') && e.target !== el) return;
    session.tap(e.clientX, e.clientY);
  };
  window.addEventListener('pointerdown', onPointer);
  // desktop: pointer cursor over tappable wagons
  const canvasEl = document.getElementById('board') as HTMLCanvasElement;
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const hit = dialogOpen() ? null : r.hit(e.clientX, e.clientY);
    let ok = false;
    if (hit && session.status === 'playing') {
      ok = hit.kind === 'file' ? session.game.canLaunchFile(hit.index) === 'ok' : session.game.docks[hit.index] >= 0;
    }
    r.hover = ok ? hit : null;
    canvasEl.style.cursor = ok ? 'pointer' : 'default';
  };
  window.addEventListener('pointermove', onMove);

  const screen: Screen = {
    el,
    usesBoard: true,
    resize: () => {
      positionBar();
      positionTip();
    },
    tick: (dt) => {
      session.update(dt);
    },
    destroy: () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('pointermove', onMove);
      canvasEl.style.cursor = 'default';
      clearTimeout(tipTimer);
      if (activeSession === session) activeSession = null;
    },
    onKey: (e) => {
      if (dialogOpen()) return;
      const k = e.key;
      if (k >= '1' && k <= '4') session.act({ kind: 'file', index: Number(k) - 1 });
      else if (k === 'p' || k === 'P' || k === ' ') {
        e.preventDefault();
        pause();
      }
    },
    onHide: () => pause(),
  };
  renderBoosters();
  show(screen);
  positionBar();
  app.platform.gameplayStart();
  // intros (mechanics + boosters) before playing
  queueIntros(level, kind, session);
}

/** Keys of the pictures that exist in the game (for album completion). */
let albumKeys: string[] = [];
export function setAlbumKeys(keys: string[]): void {
  albumKeys = keys;
}

function queueIntros(level: LevelDef, kind: SessionKind, session: Session): void {
  const intros: (() => Promise<void>)[] = [];
  const hasMystery = level.files.some((f) => f.some((w) => w.mystery));
  const hasDouble = !!level.coats?.some((k) => k > 1);
  const hasLinks = level.files.some((f) => f.some((w) => w.link !== undefined));
  const app = getApp();
  const intro = (key: 'mystery' | 'double' | 'links', art: HTMLElement) => () =>
    new Promise<void>((resolve) => {
      if (!markSeen(`intro.${key}`)) return resolve();
      session.setPaused(true);
      const d = dialog({
        title: t(`intro.${key}.title` as StringKey),
        body: [art, t(`intro.${key}.text` as StringKey)],
        actions: [button(t('tuto.gotIt'), () => d.close(), 'btn teal', { 'data-testid': 'intro-ok' })],
        onClose: () => {
          session.setPaused(false);
          resolve();
        },
      });
    });
  if (hasMystery && kind.n >= MYSTERY_FROM - 1) {
    const art = h('div', { class: 'intro-art' });
    const c = wagonCanvas('#999', 0, 110, 80);
    // draw a hidden wagon
    import('../render/shapes.ts').then(({ drawWagon }) => {
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, 999, 999);
      drawWagon(ctx, 55, 40, 64, { color: '#999', drops: 0, hidden: true, skin: { id: 'x', price: 0, shape: 'tub' } });
    });
    art.append(c);
    intros.push(intro('mystery', art));
  }
  if (hasDouble && kind.n >= DOUBLE_FROM - 1) {
    const art = h('div', {
      class: 'intro-art',
      html: `<svg viewBox="0 0 120 60"><defs><pattern id="st" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="8" height="8" fill="#f7c6c6"/><rect width="4" height="8" fill="#f2a5a5"/></pattern></defs><rect x="6" y="12" width="32" height="32" rx="8" fill="url(#st)"/><path d="M44 28h8" stroke="#8a7364" stroke-width="3" stroke-linecap="round"/><rect x="58" y="12" width="32" height="32" rx="8" fill="#f28b8b"/><path d="M95 28h6" stroke="#8a7364" stroke-width="3" stroke-linecap="round"/><rect x="104" y="12" width="14" height="32" rx="5" fill="#e63946"/></svg>`,
    });
    intros.push(intro('double', art));
  }
  if (hasLinks && kind.n >= LINKS_FROM - 1) {
    const art = h('div', {
      class: 'intro-art',
      html: `<svg viewBox="0 0 120 60"><rect x="8" y="16" width="34" height="28" rx="8" fill="#4fc3f7"/><rect x="78" y="16" width="34" height="28" rx="8" fill="#ff8a65"/><path d="M42 30h36" stroke="#7a6a60" stroke-width="3" stroke-dasharray="5 4"/><ellipse cx="52" cy="30" rx="5" ry="3.5" fill="#9b8b80"/><ellipse cx="68" cy="30" rx="5" ry="3.5" fill="#9b8b80"/></svg>`,
    });
    intros.push(intro('links', art));
  }
  // booster gifts
  if (kind.kind === 'level') {
    const gifts = grantBoosterGifts(kind.n);
    for (const id of gifts) {
      intros.push(
        () =>
          new Promise<void>((resolve) => {
            session.setPaused(true);
            audio.play('unlock');
            vibrate(20);
            const d = dialog({
              title: t('intro.boosters.title'),
              body: [
                h('div', { class: 'intro-art', html: BOOSTER_SVG[id] }),
                h('h3', { style: 'margin:4px 0' }, t(`booster.${id}.name` as StringKey)),
                t(`booster.${id}.text` as StringKey),
                h('p', { class: 'small-note' }, t('booster.gift', { n: BOOSTER_GIFT })),
              ],
              actions: [button(t('tuto.gotIt'), () => d.close(), 'btn teal', { 'data-testid': 'intro-ok' })],
              onClose: () => {
                session.setPaused(false);
                resolve();
              },
            });
          }),
      );
    }
  }
  void app;
  (async () => {
    for (const f of intros) await f();
  })();
}

export function levelTitle(n: number): string {
  return t('menu.level', { n });
}

export { levelTier };
