/** Tiny DOM helpers + inline SVG icons (drawn for this game). */
import { audio } from '../audio/audio.ts';

type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined | null>;
type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function svg(markup: string, cls = 'icon'): HTMLElement {
  const span = document.createElement('span');
  span.className = cls;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = markup;
  return span;
}

/** A chunky button with press feedback + click sound. */
export function button(
  label: Child | Child[],
  onClick: () => void,
  cls = 'btn',
  attrs: Attrs = {},
): HTMLButtonElement {
  const kids = Array.isArray(label) ? label : [label];
  const b = h('button', { class: cls, type: 'button', ...attrs }, ...kids);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (b.disabled) return;
    audio.unlock();
    audio.play('click');
    onClick();
  });
  return b;
}

const S = (body: string, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  pause: S('<rect x="6.5" y="5" width="3.6" height="14" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.4" fill="currentColor" stroke="none"/>'),
  play: S('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  back: S('<path d="M15 5l-7 7 7 7"/>'),
  close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  gear: S('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3L5.5 5.5"/>'),
  album: S('<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="M5 17l4.5-4.5 3 3 3-3.5 3.5 4"/>'),
  shop: S('<path d="M4 9h16l-1.2 10.2a1.5 1.5 0 0 1-1.5 1.3H6.7a1.5 1.5 0 0 1-1.5-1.3z"/><path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2"/>'),
  calendar: S('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8.5 15l2 2 4.5-4.5"/>'),
  map: S('<path d="M9 4.5L3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>'),
  restart: S('<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4 4.5v4h4"/>'),
  home: S('<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5v9.5h11V9.5"/>'),
  lock: S('<rect x="5.5" y="10.5" width="13" height="10" rx="2.5" fill="currentColor" stroke="none"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  check: S('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  star: S('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" fill="currentColor"/>'),
  film: S('<rect x="3.5" y="6" width="12" height="12" rx="2.5"/><path d="M15.5 10.5l5-3v9l-5-3z" fill="currentColor"/>'),
  flame: S('<path d="M12 21c-4 0-6.5-2.6-6.5-6 0-4 3.5-5.5 3.5-10 3 1.5 4 4 4 6 1-1 1.5-2.5 1.5-3.5 2.5 2 4 4.5 4 7.5 0 3.4-2.5 6-6.5 6z" fill="currentColor" stroke="none"/>'),
  info: S('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
};

/** Coin icon (filled, colourful). */
export const COIN_SVG = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#f7b731"/><circle cx="12" cy="12" r="7.2" fill="#ffd45c"/><path d="M12 7.5v9M9.5 9.5c0-1 1-1.8 2.5-1.8s2.5.6 2.5 1.6c0 2.4-5 1.4-5 4 0 1 1 1.9 2.5 1.9s2.5-.8 2.5-1.8" stroke="#c98a0b" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`;

/** Booster icons. */
export const BOOSTER_SVG: Record<string, string> = {
  dock: `<svg viewBox="0 0 40 40"><rect x="5" y="22" width="30" height="10" rx="4" fill="#c99a6b"/><rect x="5" y="22" width="30" height="4" rx="2" fill="#e0b88a"/><circle cx="20" cy="13" r="9" fill="#4cc38a"/><path d="M20 8.5v9M15.5 13h9" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  shuffle: `<svg viewBox="0 0 40 40"><rect x="6" y="8" width="11" height="11" rx="3" fill="#ff8a65"/><rect x="23" y="21" width="11" height="11" rx="3" fill="#4fc3f7"/><rect x="23" y="8" width="11" height="11" rx="3" fill="#ffd166"/><rect x="6" y="21" width="11" height="11" rx="3" fill="#b388ff"/><path d="M14 30c6 4 14 2 16-6M26 10c-6-4-14-2-16 6" stroke="#5b4636" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>`,
  rainbow: `<svg viewBox="0 0 40 40"><path d="M5 27a15 15 0 0 1 30 0" stroke="#ff6b6b" stroke-width="4" fill="none"/><path d="M9 27a11 11 0 0 1 22 0" stroke="#ffd166" stroke-width="4" fill="none"/><path d="M13 27a7 7 0 0 1 14 0" stroke="#4cc38a" stroke-width="4" fill="none"/><path d="M17 27a3 3 0 0 1 6 0" stroke="#4fc3f7" stroke-width="4" fill="none"/><circle cx="11" cy="32" r="3" fill="#5b4636"/><circle cx="29" cy="32" r="3" fill="#5b4636"/></svg>`,
};

export function coinBadge(n: number | string): HTMLElement {
  return h('span', { class: 'coin-badge' }, svg(COIN_SVG, 'coin'), h('span', { class: 'coin-n' }, String(n)));
}

let toastTimer = 0;
export function toast(text: string): void {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 1800);
}
