/** Album: collections of painted pictures. */
import { h, button, svg, COIN_SVG } from './dom.ts';
import { show, dialog } from './router.ts';
import { topBar, pictureCanvas } from './common.ts';
import { getApp } from '../app.ts';
import { t, getLang, type StringKey } from '../i18n/index.ts';
import { CATALOG, COLLECTIONS, type CollectionId } from '../content/catalog.ts';
import { loadImages } from '../content/levels.ts';
import { decodeImage, type ImageEntry } from '../content/imageData.ts';
import { COLLECTION_REWARD } from '../content/economy.ts';

let tab: CollectionId = 'fruits';

function largest(e: ImageEntry) {
  const sizes = Object.keys(e.sizes).map(Number).sort((a, b) => b - a);
  return decodeImage(e.key, e.sizes[String(sizes[0])]);
}

export async function showAlbum(back: () => void): Promise<void> {
  const app = getApp();
  const imgs = await loadImages();
  const byKey = new Map(imgs.images.map((i) => [i.key, i]));
  const save = app.save;
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const content = h('div', {});
  const total = imgs.images.length;
  const owned = imgs.images.filter((i) => save.album.includes(i.key)).length;

  const render = () => {
    tabs.replaceChildren();
    for (const col of COLLECTIONS) {
      const items = imgs.images.filter((i) => i.col === col);
      if (!items.length) continue;
      const have = items.filter((i) => save.album.includes(i.key)).length;
      const b = h('button', { type: 'button', 'aria-pressed': String(tab === col), role: 'tab' }, `${t(`collection.${col}` as StringKey)} ${have}/${items.length}`);
      b.addEventListener('click', () => {
        tab = col;
        render();
      });
      tabs.append(b);
    }
    const items = imgs.images.filter((i) => i.col === tab);
    const have = items.filter((i) => save.album.includes(i.key)).length;
    const grid = h('div', { class: 'thumbs' });
    for (const e of items) {
      const known = save.album.includes(e.key);
      const img = largest(e);
      const cat = CATALOG.find((c) => c.icon === e.key)!;
      const name = getLang() === 'fr' ? cat.fr : cat.en;
      const th = h(
        'button',
        { class: `thumb${known ? '' : ' unknown'}`, type: 'button', 'aria-label': known ? name : t('album.unknown') },
        pictureCanvas(img.palette, img.cells, img.w, img.h, 72, !known),
      );
      if (!known) th.append(h('span', { class: 'q' }, '?'));
      if (known)
        th.addEventListener('click', () => {
          const big = Math.min(window.innerWidth - 80, window.innerHeight * 0.5, 340);
          const d = dialog({
            title: name,
            body: [h('div', { class: 'picture-frame' }, pictureCanvas(img.palette, img.cells, img.w, img.h, big))],
            closable: true,
            actions: [button(t('common.close'), () => d.close(), 'btn ghost')],
          });
        });
      grid.append(th);
    }
    const claimed = save.albumRewards.includes(tab);
    content.replaceChildren(
      h(
        'div',
        { class: 'card' },
        h(
          'div',
          { class: 'section-title', style: 'margin-top:0' },
          t(`collection.${tab}` as StringKey),
          h('span', { class: 'small-note' }, `${have}/${items.length}`),
        ),
        h('div', { class: 'collection-bar' }, h('div', { style: `width:${(have / items.length) * 100}%` })),
        h(
          'p',
          { class: 'small-note', style: 'display:flex;align-items:center;gap:6px;margin-top:-6px' },
          claimed ? t('album.claimed') : [t('album.reward', { n: COLLECTION_REWARD })].join(''),
          claimed ? '' : svg(COIN_SVG, 'coin'),
        ),
        grid,
      ),
    );
  };
  render();
  const inner = h('div', { class: 'inner' }, h('p', { class: 'small-note', style: 'text-align:center;margin:0 0 8px' }, t('album.progress', { a: owned, b: total })), tabs, content);
  const el = h('div', { class: 'screen page' }, topBar(t('album.title'), back), h('div', { class: 'scroll' }, inner));
  show({ el });
  void byKey;
}
