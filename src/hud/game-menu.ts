import { SPEED_UNITS } from './speed-units.ts';
import { createSwapText } from './swap-text.ts';
import { DEFAULT_SETTINGS, formatFovOffset, formatLighting, formatRenderScale, formatSensitivity, formatWeather, parseSettings, serializeSettings, SETTINGS_STORAGE_KEY, stepFovOffset, stepLighting, stepRenderScale, stepSensitivity, stepWeather, type GameSettings } from './game-settings.ts';

const CONTROLS: readonly (readonly [string, string])[] = [
  ['W A S D', 'Drive · Move'],
  ['Mouse', 'Aim · Look'],
  ['F', 'Enter · Exit car'],
  ['Enter', 'Talk to a nearby resident'],
  ['Space', 'Handbrake · Jump'],
  ['Shift', 'Nitro · Sprint'],
  ['V', 'Hold zoom · Car camera'],
  ['Z', 'Build · Q stairs · R wall · E floor'],
  ['↑ / N', 'Phone · Vehicles, Jet, Repair & Insurance'],
  ['Q / E', 'Radio'],
  ['J', 'Sprint race'],
  ['H', 'Horn · Recall car'],
  ['P', 'Lobby'],
  ['O', 'Malibu map & GPS'],
  ['M', 'Mute'],
];

export interface GameMenu {
  readonly element: HTMLElement;
  readonly settings: GameSettings;
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  toggle(): void;
  onChange(handler: (settings: GameSettings) => void): void;
  onClose(handler: () => void): void;
  appendSection(title: string, body: HTMLElement): void;
}

function readStored(storage: Storage | null): GameSettings {
  try {
    return parseSettings(storage?.getItem(SETTINGS_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function createGameMenu(storage: Storage | null): GameMenu {
  let settings = readStored(storage);
  let isOpen = false;
  const changeHandlers: ((next: GameSettings) => void)[] = [];
  const closeHandlers: (() => void)[] = [];
  const refreshers: (() => void)[] = [];

  const element = make('div', 'game-menu');
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-label', 'Settings');
  element.setAttribute('aria-hidden', 'true');
  const panel = make('div', 'game-menu-panel');
  const header = make('div', 'game-menu-header');
  const title = make('div', 'game-menu-title', 'Settings');
  const resume = make('button', 'game-menu-resume', 'Resume');
  resume.type = 'button';
  header.append(title, resume);
  const body = make('div', 'game-menu-body');
  panel.append(header, body);
  element.append(panel);

  const commit = (next: GameSettings): void => {
    settings = next;
    try {
      storage?.setItem(SETTINGS_STORAGE_KEY, serializeSettings(next));
    } catch {
      settings = next;
    }
    for (const refresh of refreshers) refresh();
    for (const handler of changeHandlers) handler(settings);
  };

  const section = (heading: string): HTMLElement => {
    const group = make('section', 'game-menu-section');
    group.append(make('div', 'game-menu-heading', heading));
    body.append(group);
    return group;
  };

  const row = (parent: HTMLElement, label: string, control: HTMLElement): void => {
    const line = make('div', 'game-menu-row');
    line.append(make('span', 'game-menu-label', label), control);
    parent.append(line);
  };

  const stepper = <T>(read: () => T, step: (value: T, direction: -1 | 1) => T, format: (value: T) => string, write: (value: T) => GameSettings, label: string): HTMLElement => {
    const wrap = make('div', 'game-menu-stepper');
    const less = make('button', 'game-menu-step', '−');
    const more = make('button', 'game-menu-step', '+');
    less.type = 'button';
    more.type = 'button';
    less.setAttribute('aria-label', `Decrease ${label}`);
    more.setAttribute('aria-label', `Increase ${label}`);
    const value = createSwapText('game-menu-value', format(read()));
    value.element.setAttribute('aria-live', 'polite');
    less.addEventListener('click', () => commit(write(step(read(), -1))));
    more.addEventListener('click', () => commit(write(step(read(), 1))));
    refreshers.push(() => {
      value.set(format(read()));
      less.disabled = step(read(), -1) === read();
      more.disabled = step(read(), 1) === read();
    });
    wrap.append(less, value.element, more);
    return wrap;
  };

  const toggle = (read: () => boolean, write: (on: boolean) => GameSettings, label: string, labels: readonly [string, string] = ['On', 'Off']): HTMLElement => {
    const group = make('div', 'game-menu-segment');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', label);
    const thumb = make('span', 'game-menu-thumb');
    group.append(thumb);
    const options = [{ on: true, text: labels[0] }, { on: false, text: labels[1] }].map(({ on, text }) => {
      const button = make('button', 'game-menu-option', text);
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.addEventListener('click', () => commit(write(on)));
      group.append(button);
      return { on, button };
    });
    refreshers.push(() => {
      const current = read();
      group.dataset['value'] = current ? 'on' : 'off';
      for (const option of options) {
        option.button.classList.toggle('active', option.on === current);
        option.button.setAttribute('aria-checked', String(option.on === current));
        option.button.tabIndex = option.on === current ? 0 : -1;
      }
    });
    group.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      commit(write(!read()));
      options.find((option) => option.on === read())?.button.focus();
    });
    return group;
  };

  const display = section('Display');
  row(display, 'Speed units', toggle(
    () => settings.speedUnit === SPEED_UNITS[0],
    (metric) => ({ ...settings, speedUnit: metric ? SPEED_UNITS[0] : SPEED_UNITS[1] }),
    'Speed units', SPEED_UNITS,
  ));
  row(display, 'Lighting', stepper(() => settings.lighting, stepLighting, formatLighting, (lighting) => ({ ...settings, lighting }), 'lighting'));
  row(display, 'Weather', stepper(() => settings.weather, stepWeather, formatWeather, (weather) => ({ ...settings, weather }), 'weather'));
  row(display, 'Render scale', stepper(() => settings.renderScale, stepRenderScale, formatRenderScale, (renderScale) => ({ ...settings, renderScale }), 'render scale'));
  row(display, 'Auto FPS', toggle(() => settings.autoScale, (autoScale) => ({ ...settings, autoScale }), 'Auto FPS dynamic resolution'));
  row(display, 'Field of view', stepper(() => settings.fovOffset, stepFovOffset, formatFovOffset, (fovOffset) => ({ ...settings, fovOffset }), 'field of view'));
  row(display, 'Motion blur & speed lines', toggle(() => settings.motionEffects, (motionEffects) => ({ ...settings, motionEffects }), 'Motion blur and speed lines'));
  row(display, 'Camera shake', toggle(() => settings.cameraShake, (cameraShake) => ({ ...settings, cameraShake }), 'Camera shake'));
  row(display, 'FPS counter', toggle(() => settings.showFps, (showFps) => ({ ...settings, showFps }), 'FPS counter'));

  const controlsSection = section('Controls');
  row(controlsSection, 'Mouse sensitivity', stepper(() => settings.sensitivity, stepSensitivity, formatSensitivity, (sensitivity) => ({ ...settings, sensitivity }), 'mouse sensitivity'));
  const keys = make('div', 'game-menu-keys');
  for (const [key, action] of CONTROLS) {
    keys.append(make('kbd', 'game-menu-key', key), make('span', 'game-menu-action', action));
  }
  controlsSection.append(keys);

  for (const refresh of refreshers) refresh();

  const setOpen = (next: boolean): void => {
    if (next === isOpen) return;
    isOpen = next;
    element.classList.toggle('open', next);
    element.setAttribute('aria-hidden', String(!next));
    if (next) {
      if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock?.();
      resume.focus({ preventScroll: true });
    } else {
      for (const handler of closeHandlers) handler();
    }
  };

  resume.addEventListener('click', () => setOpen(false));
  element.addEventListener('pointerdown', (event) => {
    if (event.target === element) setOpen(false);
  });
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const focusable = [...element.querySelectorAll<HTMLButtonElement>('button:not([disabled])')].filter((button) => button.tabIndex >= 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  return {
    element,
    get settings() { return settings; },
    get isOpen() { return isOpen; },
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!isOpen),
    onChange(handler) { changeHandlers.push(handler); },
    onClose(handler) { closeHandlers.push(handler); },
    appendSection(heading, content) {
      section(heading).append(content);
    },
  };
}
