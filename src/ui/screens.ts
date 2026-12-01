/** Menu, level map, settings, credits and daily challenge screens. */
import { h, button, svg, ICONS, toast } from './dom.ts';
import { show, dialog, confirmDialog } from './router.ts';
import { coinPill, refreshCoins, topBar, wagonCanvas, pictureCanvas } from './common.ts';
import { getApp, persist, applySettings } from '../app.ts';
import { t, getLang, type StringKey } from '../i18n/index.ts';
import { audio } from '../audio/audio.ts';
import { startLevel, startDaily } from './game.ts';
import { showAlbum } from './album.ts';
import { showShop } from './shop.ts';
import { todayKey, levelTier, fixedLevelCount, fixedLevel } from '../content/levels.ts';
import { mix } from '../render/colors.ts';
import { CHAPTERS } from '../content/themes.ts';
import { LEVELS_PER_CHAPTER } from '../content/progression.ts';
import { APP_VERSION } from '../platform/pwa.ts';
import { defaultSave } from '../save/schema.ts';

const TITLE_COLORS = ['#ff6b6b', '#ff9f43', '#ffc93c', '#4cc38a', '#3fa7f5', '#8f7cf0', '#ff7aa8'];

export function showMenu(): void {
  const app = getApp();
  const save = app.save;
  const current = save.unlocked;
  const title = h('h1', {});
  'Paint Train'.split('').forEach((ch, i) => {
    const s = h('span', { style: `color:${ch === ' ' ? 'transparent' : TITLE_COLORS[i % TITLE_COLORS.length]};animation-delay:${i * 0.09}s` }, ch === ' ' ? ' ' : ch);
    title.append(s);
  });
  const train = h('div', { class: 'train' });
  ['#4cc38a', '#3fa7f5', '#ff7aa8', '#ffc93c'].forEach((c, i) => train.append(wagonCanvas(c, [12, 8, 20, 5][i], 52, 52)));
  const deco = h('div', { class: 'deco' });
  for (let i = 0; i < 7; i++) {
    const size = 60 + ((i * 37) % 90);
    deco.append(
      h('div', {
        class: 'blob',
        style: `width:${size}px;height:${size}px;left:${(i * 29) % 100}%;top:${(i * 41) % 100}%;background:${TITLE_COLORS[i]}33;animation-delay:${-i}s`,
      }),
    );
  }
  const dailyDone = save.daily.last === todayKey();
  const dailyBtn = button(
    [svg(ICONS.calendar), dailyDone ? t('menu.dailyDone') : t('menu.daily')],
    () => openDaily(),
    'btn pink',
    { 'data-testid': 'daily' },
  );
  if (!dailyDone) dailyBtn.append(h('span', { class: 'dot-new' }));
  const playLabel = h('span', { style: 'display:flex;flex-direction:column;line-height:1.05' }, t('menu.play'), h('small', { style: 'font-size:0.62em;opacity:.9' }, t('menu.level', { n: current })));
  const el = h(
    'div',
    { class: 'screen menu' },
    deco,
    h('div', { class: 'corner left' }, coinPill()),
    h('div', { class: 'corner right' }, button(svg(ICONS.gear), () => showSettings(), 'btn ghost round', { 'aria-label': t('menu.settings'), 'data-testid': 'settings' })),
    h('div', { class: 'logo' }, title, h('p', {}, t('app.tagline'))),
    h('div', { class: 'track' }, h('div', { class: 'rail' }), train),
    hero(current),
    h(
      'div',
      { class: 'menu-main' },
      button([svg(ICONS.play), playLabel], () => startLevel(current), 'btn big wide', { 'data-testid': 'play' }),
      h(
        'div',
        { class: 'menu-row' },
        button([svg(ICONS.map), t('menu.map')], () => showMap(), 'btn blue', { 'data-testid': 'map' }),
        button([svg(ICONS.album), t('menu.album')], () => showAlbum(showMenu), 'btn purple', { 'data-testid': 'album' }),
        button([svg(ICONS.shop), t('menu.shop')], () => showShop(showMenu), 'btn teal', { 'data-testid': 'shop' }),
      ),
      dailyBtn,
      h('div', { class: 'streak' }, ...(save.daily.streak > 0 && save.daily.last ? [svg(ICONS.flame), t('menu.streak', { n: save.daily.streak })] : [])),
    ),
  );
  show({
    el,
    onKey: (e) => {
      if (e.key === 'Enter') startLevel(current);
    },
  });
  audio.setMusicMood(0);
}

/** Pale preview of the next picture to paint. */
function hero(n: number): HTMLElement | null {
  if (n > fixedLevelCount) return null;
  const lv = fixedLevel(n);
  const pale = lv.palette.map((c) => mix(c, '#ffffff', 0.5));
  const c = pictureCanvas(pale, lv.cells, lv.w, lv.h, 120);
  return h('div', { class: 'hero', 'aria-hidden': 'true' }, c, h('span', { class: 'pill hero-tag' }, t('menu.level', { n })));
}

function openDaily(): void {
  const save = getApp().save;
  const done = save.daily.last === todayKey();
  const d = dialog({
    title: t('daily.title'),
    body: [
      h('div', { class: 'daily-icon' }, svg(ICONS.calendar)),
      done ? t('daily.done') : t('daily.text'),
      h('p', { class: 'small-note' }, t('daily.streak', { n: save.daily.streak, b: save.daily.best })),
    ],
    closable: true,
    actions: done
      ? [button(t('common.ok'), () => d.close(), 'btn ghost')]
      : [button([svg(ICONS.play), t('daily.play')], () => {
          d.close();
          startDaily();
        }, 'btn pink big', { 'data-testid': 'daily-play' })],
  });
}

// ------------------------------------------------------------------ map

export function showMap(): void {
  const save = getApp().save;
  const inner = h('div', { class: 'inner' });
  const chapters = Math.ceil(fixedLevelCount / LEVELS_PER_CHAPTER);
  let currentEl: HTMLElement | null = null;
  for (let c = 0; c < chapters; c++) {
    const th = CHAPTERS[c % CHAPTERS.length];
    const grid = h('div', { class: 'levels' });
    for (let i = 1; i <= LEVELS_PER_CHAPTER; i++) {
      const n = c * LEVELS_PER_CHAPTER + i;
      if (n > fixedLevelCount) break;
      const done = !!save.done[n];
      const locked = n > save.unlocked;
      const tier = levelTier(n);
      const cls = `lvl${done ? ' done' : ''}${locked ? ' locked' : ''}${n === save.unlocked ? ' current' : ''}`;
      const b = h('button', { class: cls, type: 'button', 'aria-label': t('menu.level', { n }), 'data-level': n }, locked ? svg(ICONS.lock) : String(n));
      if (tier >= 2) b.append(h('span', { class: `tag${tier === 3 ? ' vh' : ''}`, title: tier === 3 ? t('map.veryHard') : t('map.hard') }));
      if (done) b.append(h('span', { class: 'done-mark' }, svg(ICONS.check)));
      b.addEventListener('click', () => {
        audio.unlock();
        if (locked) {
          audio.play('error');
          b.classList.remove('shake');
          void b.offsetWidth;
          b.classList.add('shake');
          toast(t('map.lockedTip', { n: save.unlocked }));
          return;
        }
        audio.play('click');
        startLevel(n);
      });
      if (n === save.unlocked) currentEl = b;
      grid.append(b);
    }
    const doneCount = Array.from({ length: LEVELS_PER_CHAPTER }, (_, i) => c * LEVELS_PER_CHAPTER + i + 1).filter((n) => save.done[n]).length;
    inner.append(
      h(
        'div',
        { class: 'card chapter' },
        h(
          'header',
          { style: `background:linear-gradient(135deg, ${th.bg[0]}, ${th.bg[1]});color:${th.ink}` },
          h('div', {}, h('small', {}, t('map.chapter', { n: c + 1 })), t(`chapter.${c % 10}` as StringKey)),
          h('span', { class: 'pill' }, `${doneCount}/${LEVELS_PER_CHAPTER}`),
        ),
        grid,
      ),
    );
  }
  if (save.unlocked > fixedLevelCount) {
    inner.append(
      h(
        'div',
        { class: 'card', style: 'text-align:center;margin-bottom:16px' },
        h('h3', { style: 'margin:4px 0 6px' }, t('map.endless')),
        h('p', { class: 'small-note' }, t('map.endlessText')),
        button([svg(ICONS.play), t('menu.level', { n: save.unlocked })], () => startLevel(save.unlocked), 'btn big', { 'data-testid': 'endless' }),
      ),
    );
  }
  inner.prepend(
    h('div', { class: 'legend' }, h('span', { class: 'ldot' }), t('map.legend'), h('span', { class: 'ldot vh' }), t('map.legendVh')),
  );
  const scroll = h('div', { class: 'scroll' }, inner);
  const el = h('div', { class: 'screen page' }, topBar(t('map.title'), showMenu), scroll);
  show({ el });
  requestAnimationFrame(() => currentEl?.scrollIntoView({ block: 'center' }));
}

// ------------------------------------------------------------------ settings

export function showSettings(back: () => void = showMenu): void {
  const app = getApp();
  const s = app.save.settings;
  const toggle = (key: 'sfx' | 'music' | 'haptics' | 'colorblind', label: string, hint?: string) => {
    const b = h('button', { class: 'toggle', role: 'switch', 'aria-checked': String(s[key]), 'aria-label': label, 'data-testid': `toggle-${key}` });
    b.addEventListener('click', () => {
      s[key] = !s[key];
      b.setAttribute('aria-checked', String(s[key]));
      persist();
      applySettings();
      if (key === 'music' && s.music) audio.startMusic();
      audio.play('click');
      if (key === 'haptics' && s.haptics) navigator.vibrate?.(15);
    });
    return h('div', { class: 'setting' }, h('span', {}, label, hint ? h('small', {}, hint) : null), b);
  };
  const langSeg = h('div', { class: 'seg', role: 'group' });
  const langs: ['auto' | 'en' | 'fr', string][] = [
    ['auto', t('settings.langAuto')],
    ['en', 'English'],
    ['fr', 'Français'],
  ];
  for (const [v, label] of langs) {
    const b = h('button', { type: 'button', 'aria-pressed': String(s.lang === v), 'data-testid': `lang-${v}` }, label);
    b.addEventListener('click', () => {
      s.lang = v;
      persist();
      applySettings();
      audio.play('click');
      showSettings(back);
    });
    langSeg.append(b);
  }
  const card = h(
    'div',
    { class: 'card' },
    toggle('sfx', t('settings.sfx')),
    toggle('music', t('settings.music')),
    navigator.maxTouchPoints > 0 ? toggle('haptics', t('settings.haptics')) : null,
    toggle('colorblind', t('settings.colorblind'), t('settings.colorblindHint')),
    h('div', { class: 'setting' }, h('span', {}, t('settings.language')), langSeg),
  );
  const resetBtn = button(t('settings.reset'), async () => {
    const ok = await confirmDialog(t('settings.resetConfirm'), t('settings.resetYes'), t('common.cancel'), t('settings.reset'), true);
    if (!ok) return;
    const keep = app.save.settings;
    app.save = app.store.reset();
    app.save.settings = keep;
    persist();
    refreshCoins();
    toast(t('settings.resetDone'));
    showSettings(back);
  }, 'btn ghost wide', { 'data-testid': 'reset' });
  const inner = h(
    'div',
    { class: 'inner', style: 'max-width:520px' },
    card,
    h('div', { style: 'height:16px' }),
    button(t('settings.credits'), () => showCredits(() => showSettings(back)), 'btn blue wide', { 'data-testid': 'credits' }),
    h('div', { style: 'height:12px' }),
    resetBtn,
    h('p', { class: 'small-note', style: 'text-align:center;margin-top:18px' }, t('settings.version', { v: APP_VERSION })),
  );
  const el = h('div', { class: 'screen page' }, topBar(t('settings.title'), back), h('div', { class: 'scroll' }, inner));
  show({ el });
  void defaultSave;
  void getLang;
}

export function showCredits(back: () => void): void {
  const inner = h(
    'div',
    { class: 'inner', style: 'max-width:560px' },
    h(
      'div',
      { class: 'card', style: 'text-align:center' },
      h('div', { class: 'intro-art' }, wagonCanvas('#ff8a5b', 7, 120, 90)),
      h('p', { class: 'credits-body' }, t('credits.body')),
    ),
  );
  const el = h('div', { class: 'screen page' }, topBar(t('credits.title'), back), h('div', { class: 'scroll' }, inner));
  show({ el });
}
