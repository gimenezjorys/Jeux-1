/** Shop: rail skins, wagon skins and boosters (coins only, no real money). */
import { h, button, BOOSTER_SVG, COIN_SVG, toast, svg } from './dom.ts';
import { show } from './router.ts';
import { topBar, refreshCoins, railCanvas, wagonCanvas } from './common.ts';
import { getApp, persist, spendCoins } from '../app.ts';
import { t, type StringKey } from '../i18n/index.ts';
import { audio } from '../audio/audio.ts';
import { RAIL_SKINS, WAGON_SKINS } from '../content/themes.ts';
import { BOOSTERS, BOOSTER_PRICE, BOOSTER_UNLOCK } from '../content/economy.ts';

type Tab = 'rails' | 'wagons' | 'boosters';
let tab: Tab = 'rails';

export function showShop(back: () => void): void {
  const app = getApp();
  const save = app.save;
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const grid = h('div', { class: 'shop-grid' });

  const priceLabel = (n: number) => [svg(COIN_SVG, 'coin'), t('shop.buy', { n })];

  const buy = (price: number, then: () => void) => {
    if (!spendCoins(price)) {
      audio.play('error');
      toast(t('booster.notEnough'));
      return;
    }
    audio.play('coin');
    then();
    persist();
    refreshCoins();
    render();
  };

  const render = () => {
    tabs.replaceChildren();
    for (const id of ['rails', 'wagons', 'boosters'] as Tab[]) {
      const b = h('button', { type: 'button', 'aria-pressed': String(tab === id), role: 'tab', 'data-testid': `shop-tab-${id}` }, t(`shop.${id}` as StringKey));
      b.addEventListener('click', () => {
        tab = id;
        audio.play('click');
        render();
      });
      tabs.append(b);
    }
    grid.replaceChildren();
    if (tab === 'rails' || tab === 'wagons') {
      const list = tab === 'rails' ? RAIL_SKINS : WAGON_SKINS;
      for (const skin of list) {
        const owned = save.owned.includes(skin.id);
        const equipped = tab === 'rails' ? save.railSkin === skin.id : save.wagonSkin === skin.id;
        const preview =
          tab === 'rails'
            ? railCanvas(RAIL_SKINS.find((s) => s.id === skin.id)!, 150, 96)
            : wagonCanvas(['#4fb3f6', '#ff8a5b', '#4cc38a', '#b388ff', '#ff7aa8', '#ffc93c'][list.indexOf(skin as never) % 6], 10, 150, 96, WAGON_SKINS.find((s) => s.id === skin.id)!);
        let action: HTMLElement;
        if (equipped) action = h('span', { class: 'pill' }, t('shop.equipped'));
        else if (owned)
          action = button(t('shop.equip'), () => {
            if (tab === 'rails') save.railSkin = skin.id;
            else save.wagonSkin = skin.id;
            persist();
            render();
          }, 'btn small teal');
        else
          action = button(priceLabel(skin.price), () => buy(skin.price, () => {
            save.owned.push(skin.id);
            if (tab === 'rails') save.railSkin = skin.id;
            else save.wagonSkin = skin.id;
          }), `btn small${save.coins < skin.price ? ' poor' : ''}`);
        grid.append(h('div', { class: `item${equipped ? ' equipped' : ''}` }, preview, h('div', {}, t(`skin.${skin.id}` as StringKey)), action));
      }
    } else {
      for (const id of BOOSTERS) {
        grid.append(
          h(
            'div',
            { class: 'item' },
            h('div', { class: 'intro-art', html: BOOSTER_SVG[id], style: 'height:80px' }),
            h('div', {}, t(`booster.${id}.name` as StringKey)),
            h('div', { class: 'small-note', style: 'font-weight:500' }, t(`booster.${id}.text` as StringKey)),
            h('div', { class: 'small-note' }, t('shop.have', { n: save.boosters[id] })),
            save.unlocked >= BOOSTER_UNLOCK[id]
              ? button(priceLabel(BOOSTER_PRICE[id]), () => buy(BOOSTER_PRICE[id], () => (save.boosters[id] += 1)), `btn small${save.coins < BOOSTER_PRICE[id] ? ' poor' : ''}`)
              : h('span', { class: 'pill' }, t('shop.unlockAt', { n: BOOSTER_UNLOCK[id] })),
          ),
        );
      }
    }
  };
  render();
  const inner = h('div', { class: 'inner' }, tabs, grid);
  const el = h('div', { class: 'screen page' }, topBar(t('shop.title'), back), h('div', { class: 'scroll' }, inner));
  show({ el });
}
