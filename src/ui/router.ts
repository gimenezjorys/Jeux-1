/** Screen switching + modal dialogs. */
import { h, button, svg, ICONS } from './dom.ts';
import { audio } from '../audio/audio.ts';

export interface Screen {
  el: HTMLElement;
  /** Called when the screen is removed. */
  destroy?: () => void;
  /** Called on window resize. */
  resize?: () => void;
  /** Called every animation frame while the screen is active. */
  tick?: (dt: number) => void;
  /** True when the board canvas must be visible. */
  usesBoard?: boolean;
  onKey?: (e: KeyboardEvent) => void;
  /** Called when the page becomes hidden (tab switch). */
  onHide?: () => void;
}

let current: Screen | null = null;
const root = () => document.getElementById('ui')!;

export function currentScreen(): Screen | null {
  return current;
}

export function show(next: Screen): void {
  const prev = current;
  current = next;
  closeAllDialogs();
  const canvas = document.getElementById('board') as HTMLCanvasElement;
  canvas.style.visibility = next.usesBoard ? 'visible' : 'hidden';
  if (prev) {
    prev.destroy?.();
    const el = prev.el;
    el.classList.add('leaving');
    el.setAttribute('aria-hidden', 'true');
    el.querySelectorAll('[data-testid]').forEach((n) => n.removeAttribute('data-testid'));
    el.querySelectorAll('.topbar .title').forEach((n) => n.classList.remove('title'));
    el.style.pointerEvents = 'none';
    setTimeout(() => el.remove(), 180);
  }
  root().append(next.el);
  next.resize?.();
}

// ------------------------------------------------------------------ dialogs

const stack: HTMLElement[] = [];

export interface DialogOptions {
  title?: string;
  body?: (Node | string)[];
  actions?: HTMLElement[];
  closable?: boolean;
  onClose?: () => void;
  className?: string;
}

export function dialog(opts: DialogOptions): { close: () => void; el: HTMLElement } {
  const card = h('div', { class: `dialog ${opts.className ?? ''}`, role: 'dialog', 'aria-modal': 'true' });
  const overlay = h('div', { class: 'overlay' }, card);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    const i = stack.indexOf(overlay);
    if (i >= 0) stack.splice(i, 1);
    overlay.style.animation = 'fade-in 0.15s ease reverse both';
    setTimeout(() => overlay.remove(), 140);
    opts.onClose?.();
  };
  if (opts.closable) {
    card.append(button(svg(ICONS.close), close, 'btn ghost round small x', { 'aria-label': 'Close' }));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        audio.play('click');
        close();
      }
    });
  }
  if (opts.title) card.append(h('h2', {}, opts.title));
  for (const b of opts.body ?? []) card.append(typeof b === 'string' ? h('p', {}, b) : b);
  if (opts.actions?.length) card.append(h('div', { class: 'actions' }, ...opts.actions));
  root().append(overlay);
  stack.push(overlay);
  document.getElementById('toast')?.classList.remove('show');
  const first = card.querySelector<HTMLButtonElement>('.actions .btn');
  first?.focus({ preventScroll: true });
  return { close, el: card };
}

/** Closes the top-most closable dialog (Escape key). Returns true if one was closed. */
export function closeTopDialog(): boolean {
  const top = stack[stack.length - 1];
  const x = top?.querySelector<HTMLButtonElement>('.dialog > .x');
  if (!x) return false;
  x.click();
  return true;
}

export function closeAllDialogs(): void {
  for (const o of stack.splice(0)) o.remove();
}

export function dialogOpen(): boolean {
  return stack.length > 0;
}

export function confirmDialog(text: string, yes: string, no: string, title?: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const d = dialog({
      title,
      body: [text],
      actions: [
        button(yes, () => {
          answered = true;
          d.close();
          resolve(true);
        }, danger ? 'btn danger' : 'btn teal'),
        button(no, () => {
          answered = true;
          d.close();
          resolve(false);
        }, 'btn ghost'),
      ],
      closable: true,
      onClose: () => {
        if (!answered) resolve(false);
      },
    });
  });
}
