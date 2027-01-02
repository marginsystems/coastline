import type { PlayerMode } from '../../sim/player.ts';
import { createHudIcon, type HudIconName } from './icons.ts';

export const TOUCH_TUNE = {
  stickDead: 0.24,
  stickSlice: 0.38,
  stickSprint: 0.96,
  lookScale: 1.6,
} as const;

export type TouchMode = 'drive' | 'fly' | 'foot' | 'phone' | 'off';
export type TouchCluster = 'steer' | 'drive' | 'foot' | 'system';

export interface TouchScene {
  readonly modeKind: PlayerMode['kind'];
  readonly alive: boolean;
  readonly flying: boolean;
  readonly phoneOpen: boolean;
  readonly covered: boolean;
}

export function touchMode(scene: TouchScene): TouchMode {
  if (!scene.alive || scene.covered) return 'off';
  if (scene.phoneOpen) return 'phone';
  if (scene.modeKind !== 'driving') return 'foot';
  return scene.flying ? 'fly' : 'drive';
}

export interface TouchButton {
  readonly label: string;
  readonly code: string;
  readonly action: 'hold' | 'tap' | 'toggle';
  readonly cluster: TouchCluster;
  readonly modes: readonly TouchMode[];
  readonly big?: boolean;
  readonly icon?: HudIconName;
}

const WHEELS: readonly TouchMode[] = ['drive', 'fly'];
const FOOT: readonly TouchMode[] = ['foot'];

export const TOUCH_BUTTONS: readonly TouchButton[] = [
  { label: 'Steer left', code: 'KeyA', action: 'hold', cluster: 'steer', modes: WHEELS, big: true, icon: 'left' },
  { label: 'Steer right', code: 'KeyD', action: 'hold', cluster: 'steer', modes: WHEELS, big: true, icon: 'right' },
  { label: 'Nitro', code: 'ShiftLeft', action: 'hold', cluster: 'drive', modes: WHEELS },
  { label: 'Drift', code: 'Space', action: 'hold', cluster: 'drive', modes: ['drive'] },
  { label: 'Climb', code: 'Space', action: 'hold', cluster: 'drive', modes: ['fly'] },
  { label: 'Dive', code: 'KeyC', action: 'hold', cluster: 'drive', modes: ['fly'] },
  { label: 'Brake', code: 'KeyS', action: 'hold', cluster: 'drive', modes: WHEELS },
  { label: 'Gas', code: 'KeyW', action: 'hold', cluster: 'drive', modes: WHEELS, big: true },
  { label: 'Heal', code: 'KeyU', action: 'tap', cluster: 'foot', modes: FOOT },
  { label: 'Swap', code: 'KeyQ', action: 'tap', cluster: 'foot', modes: FOOT },
  { label: 'Reload', code: 'KeyR', action: 'tap', cluster: 'foot', modes: FOOT },
  { label: 'Aim', code: 'Mouse2', action: 'toggle', cluster: 'foot', modes: FOOT },
  { label: 'Jump', code: 'Space', action: 'hold', cluster: 'foot', modes: FOOT },
  { label: 'Use', code: 'KeyF', action: 'hold', cluster: 'foot', modes: FOOT },
  { label: 'Fire', code: 'Mouse0', action: 'hold', cluster: 'foot', modes: FOOT, big: true },
  { label: 'Street race', code: 'KeyJ', action: 'tap', cluster: 'system', modes: ['drive'], icon: 'lap' },
  { label: 'Put the car back on the road', code: 'KeyR', action: 'tap', cluster: 'system', modes: WHEELS, icon: 'reset' },
  { label: 'Camera', code: 'KeyV', action: 'tap', cluster: 'system', modes: WHEELS, icon: 'camera' },
  { label: 'Phone', code: 'KeyN', action: 'tap', cluster: 'system', modes: ['drive', 'fly', 'foot', 'phone'], icon: 'phone' },
  { label: 'Get out', code: 'KeyF', action: 'hold', cluster: 'system', modes: WHEELS, icon: 'exit' },
];

const CLUSTERS: readonly TouchCluster[] = ['steer', 'drive', 'foot', 'system'];
const MODES: readonly TouchMode[] = ['drive', 'fly', 'foot', 'phone', 'off'];

export function stickCodes(dx: number, dy: number, radius: number): readonly string[] {
  const reach = Math.hypot(dx, dy);
  if (radius <= 0 || reach < radius * TOUCH_TUNE.stickDead) return [];
  const x = dx / reach;
  const y = dy / reach;
  const codes: string[] = [];
  if (y < -TOUCH_TUNE.stickSlice) codes.push('KeyW');
  if (y > TOUCH_TUNE.stickSlice) codes.push('KeyS');
  if (x < -TOUCH_TUNE.stickSlice) codes.push('KeyA');
  if (x > TOUCH_TUNE.stickSlice) codes.push('KeyD');
  if (reach >= radius * TOUCH_TUNE.stickSprint) codes.push('ShiftLeft');
  return codes;
}

export interface TouchTarget {
  press(code: string): void;
  release(code: string): void;
  look(dx: number, dy: number): void;
}

export function createTouchTarget(win: Window, canvas: HTMLElement, look: TouchTarget['look']): TouchTarget {
  const send = (kind: 'down' | 'up', code: string): void => {
    if (code.startsWith('Mouse')) {
      const at = kind === 'down' ? canvas : win;
      at.dispatchEvent(new MouseEvent(`mouse${kind}`, { button: Number(code.slice('Mouse'.length)), bubbles: true, cancelable: true }));
    } else {
      win.dispatchEvent(new KeyboardEvent(`key${kind}`, { code, bubbles: true, cancelable: true }));
    }
  };
  return { press: (code) => send('down', code), release: (code) => send('up', code), look };
}

export interface TouchHolds {
  press(code: string): void;
  release(code: string): void;
  releaseAll(): void;
}

export function createTouchHolds(target: Pick<TouchTarget, 'press' | 'release'>): TouchHolds {
  const held = new Map<string, number>();
  return {
    press(code) {
      const fingers = held.get(code) ?? 0;
      held.set(code, fingers + 1);
      if (fingers === 0) target.press(code);
    },
    release(code) {
      const fingers = held.get(code);
      if (fingers === undefined) return;
      if (fingers > 1) {
        held.set(code, fingers - 1);
        return;
      }
      held.delete(code);
      target.release(code);
    },
    releaseAll() {
      const codes = [...held.keys()];
      held.clear();
      for (const code of codes) target.release(code);
    },
  };
}

export interface TouchControls {
  readonly element: HTMLElement;
  setMode(mode: TouchMode): void;
}

const div = (className: string): HTMLDivElement => {
  const node = document.createElement('div');
  node.className = className;
  return node;
};

export function createTouchControls(target: TouchTarget): TouchControls {
  const element = div('touch');
  const holds = createTouchHolds(target);
  const resets: (() => void)[] = [];

  const lookPad = div('touch-look');
  let lookFinger = -1;
  let lookX = 0;
  let lookY = 0;
  lookPad.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (lookFinger !== -1) return;
    lookFinger = event.pointerId;
    lookX = event.clientX;
    lookY = event.clientY;
    lookPad.setPointerCapture(event.pointerId);
  });
  lookPad.addEventListener('pointermove', (event) => {
    if (event.pointerId !== lookFinger) return;
    target.look((event.clientX - lookX) * TOUCH_TUNE.lookScale, (event.clientY - lookY) * TOUCH_TUNE.lookScale);
    lookX = event.clientX;
    lookY = event.clientY;
  });
  const endLook = (event: PointerEvent): void => {
    if (event.pointerId === lookFinger) lookFinger = -1;
  };
  lookPad.addEventListener('pointerup', endLook);
  lookPad.addEventListener('pointercancel', endLook);
  lookPad.addEventListener('lostpointercapture', endLook);
  resets.push(() => {
    lookFinger = -1;
  });

  const stick = div('touch-stick');
  stick.setAttribute('role', 'group');
  stick.setAttribute('aria-label', 'Walk');
  const knob = div('touch-knob');
  stick.append(knob);
  let stickFinger = -1;
  let walking: readonly string[] = [];
  const walk = (dx: number, dy: number): void => {
    const radius = stick.clientWidth / 2;
    const next = stickCodes(dx, dy, radius);
    for (const code of walking) if (!next.includes(code)) holds.release(code);
    for (const code of next) if (!walking.includes(code)) holds.press(code);
    walking = next;
    const share = Math.min(1, radius / Math.max(1, Math.hypot(dx, dy)));
    knob.style.transform = `translate(${(dx * share).toFixed(1)}px, ${(dy * share).toFixed(1)}px)`;
    stick.classList.toggle('sprint', next.includes('ShiftLeft'));
  };
  const walkTo = (event: PointerEvent): void => {
    const box = stick.getBoundingClientRect();
    walk(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2);
  };
  const endWalk = (event: PointerEvent): void => {
    if (event.pointerId !== stickFinger) return;
    stickFinger = -1;
    walk(0, 0);
  };
  stick.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (stickFinger !== -1) return;
    stickFinger = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    walkTo(event);
  });
  stick.addEventListener('pointermove', (event) => {
    if (event.pointerId === stickFinger) walkTo(event);
  });
  stick.addEventListener('pointerup', endWalk);
  stick.addEventListener('pointercancel', endWalk);
  stick.addEventListener('lostpointercapture', endWalk);
  resets.push(() => {
    stickFinger = -1;
    walk(0, 0);
  });

  const clusters = new Map<TouchCluster, HTMLElement>();
  for (const name of CLUSTERS) {
    const cluster = div(`touch-cluster ${name}`);
    clusters.set(name, cluster);
  }

  for (const spec of TOUCH_BUTTONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = spec.big ? 'touch-button big' : 'touch-button';
    button.dataset['modes'] = spec.modes.join(' ');
    button.setAttribute('aria-label', spec.label);
    if (spec.icon) button.append(createHudIcon(spec.icon));
    else button.textContent = spec.label;
    const fingers = new Set<number>();
    let on = false;
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      fingers.add(event.pointerId);
      if (fingers.size > 1) return;
      if (spec.action === 'toggle') {
        on = !on;
        if (on) holds.press(spec.code);
        else holds.release(spec.code);
        button.classList.toggle('down', on);
        return;
      }
      button.classList.add('down');
      holds.press(spec.code);
      if (spec.action === 'tap') holds.release(spec.code);
    });
    const lift = (event: PointerEvent): void => {
      if (!fingers.delete(event.pointerId) || fingers.size > 0 || spec.action === 'toggle') return;
      button.classList.remove('down');
      if (spec.action === 'hold') holds.release(spec.code);
    };
    button.addEventListener('pointerup', lift);
    button.addEventListener('pointercancel', lift);
    button.addEventListener('lostpointercapture', lift);
    resets.push(() => {
      fingers.clear();
      on = false;
      button.classList.remove('down');
    });
    clusters.get(spec.cluster)?.append(button);
  }

  element.addEventListener('contextmenu', (event) => event.preventDefault());
  element.append(lookPad, stick, ...clusters.values());

  let mode: TouchMode | null = null;
  const setMode = (next: TouchMode): void => {
    if (mode === next) return;
    mode = next;
    for (const reset of resets) reset();
    holds.releaseAll();
    for (const name of MODES) element.classList.toggle(`mode-${name}`, name === next);
  };
  setMode('off');
  return { element, setMode };
}
