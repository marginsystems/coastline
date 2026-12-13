import { springSeconds, UI_SPRINGS } from '../ui-spring.ts';
import { createSwapText } from './swap-text.ts';

export const NET_PILL = {
  settleMs: springSeconds(UI_SPRINGS.bouncy) * 1000 + 50,
} as const;

export interface NetPill {
  readonly element: HTMLButtonElement;
  set(text: string, online: boolean): void;
}

export function createNetPill(initial: string, onClick: () => void): NetPill {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'mp-pill';
  const label = createSwapText('mp-label', initial);
  element.append(label.element);
  element.addEventListener('click', () => {
    element.blur();
    onClick();
  });
  let shown = initial;
  let settleTimer = 0;
  return {
    element,
    set(text, online) {
      element.classList.toggle('online', online);
      if (text === shown) return;
      shown = text;
      const from = label.element.offsetWidth;
      label.set(text);
      const entering = label.element.lastElementChild;
      if (!(entering instanceof HTMLElement)) return;
      label.element.style.width = `${from}px`;
      void label.element.offsetWidth;
      label.element.style.width = `${entering.offsetWidth}px`;
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        label.element.style.width = '';
      }, NET_PILL.settleMs);
    },
  };
}
