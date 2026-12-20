import { Vector3, type PerspectiveCamera } from 'three';
import { createDrivingLab, readLabMemory, type DrivingLab } from '../../sim/world/driving-lab.ts';
import type { CitizenSim } from '../../sim/world/citizen-state.ts';
import { isDrivingPhase } from '../../sim/world/citizen-spawn.ts';
import type { GameMenu } from './game-menu.ts';

const LAB = {
  key: 'coastline.drivingLab.v1',
  markerHeight: 2.4,
  reach: 70,
  updateInterval: 0.15,
} as const;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export function labModeUrl(url: string, enabled: boolean): string {
  const next = new URL(url);
  if (enabled) next.searchParams.set('aiLab', '1');
  else next.searchParams.delete('aiLab');
  return next.href;
}

export function loadDrivingLab(): DrivingLab {
  try { return createDrivingLab(readLabMemory(sessionStorage.getItem(LAB.key))); }
  catch { return createDrivingLab(); }
}

export function mountLabMenu(menu: GameMenu, lab: DrivingLab | undefined, disconnect: () => void): void {
  const section = node('section', 'lab-menu game-menu-section');
  const copy = node('span', 'lab-copy', lab
    ? 'Block a moving commuter and hold still while they pass. Drivers share what they learn in this tab.'
    : 'Train Malibu commuters by blocking their lane. Starts a local drive and leaves multiplayer.');
  const actions = node('div', 'lab-actions');
  const add = (label: string, run: () => void) => {
    const button = node('button', 'game-menu-resume', label);
    button.type = 'button';
    button.onclick = run;
    actions.append(button);
    return button;
  };
  if (lab) {
    const freeze = add('Pause learning', () => {
      lab.freeze(lab.learning);
      freeze.textContent = lab.learning ? 'Pause learning' : 'Resume learning';
    });
    const reset = add('Reset learning', () => {
      if (reset.dataset['confirm'] !== 'yes') {
        reset.dataset['confirm'] = 'yes';
        reset.textContent = 'Confirm reset';
        return;
      }
      lab.reset();
      try { sessionStorage.removeItem(LAB.key); } catch { copy.textContent = 'Reset for this drive. Tab storage unavailable.'; }
      cancel();
    });
    const cancel = () => {
      reset.dataset['confirm'] = 'no';
      reset.textContent = 'Reset learning';
    };
    menu.onClose(cancel);
    add('Repeat drive', () => window.location.reload());
  }
  add(lab ? 'Leave AI Lab' : 'Start AI Lab', () => {
    disconnect();
    window.location.assign(labModeUrl(window.location.href, !lab));
  });
  section.append(node('div', 'game-menu-heading', 'AI Lab · Driving'), copy, actions);
  menu.element.querySelector('.game-menu-body')?.prepend(section);
}

export function createLabHud(root: HTMLElement, lab: DrivingLab, camera: PerspectiveCamera) {
  const panel = node('div', 'lab-panel');
  const title = node('strong', 'lab-title');
  const reading = node('div', 'lab-reading');
  const stats = node('div', 'lab-stats');
  const last = node('div', 'lab-last');
  const trail = node('div', 'lab-trail');
  const pin = node('div', 'lab-pin');
  panel.append(title, reading, stats, last, trail);
  root.append(panel, pin);
  let revision = -1, next = 0;
  let stored = true;
  const point = new Vector3();
  return (sim: CitizenSim, x: number, z: number, elapsed: number, driving: boolean) => {
    let distance: number = LAB.reach;
    let focus;
    for (const a of sim.active.values()) {
      if (!a.inVehicle || a.wrecked || !isDrivingPhase(a.phase)) continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if (d > LAB.reach) continue;
      const active = lab.trials.has(a.id);
      if (focus) {
        const tracking = lab.trials.has(focus.id);
        if (active === tracking ? d >= distance : tracking) continue;
      }
      focus = a;
      distance = d;
    }
    pin.hidden = true;
    if (focus) {
      point.set(focus.x, LAB.markerHeight, focus.z).project(camera);
      if (point.z > -1 && point.z < 1 && Math.abs(point.x) < 0.94 && Math.abs(point.y) < 0.95) {
        pin.hidden = false;
        pin.style.left = (50 + point.x * 50) + '%';
        pin.style.top = (50 - point.y * 50) + '%';
        pin.textContent = '#' + focus.id;
      }
    }
    if (revision === lab.revision && elapsed < next) return;
    next = elapsed + LAB.updateInterval;
    if (revision !== lab.revision) {
      revision = lab.revision;
      try {
        sessionStorage.setItem(LAB.key, JSON.stringify(lab.memory));
        stored = true;
      } catch { stored = false; }
      trail.replaceChildren(...lab.history.slice().reverse().map(item => {
        const mark = node('i', item.outcome === 'Passed' ? 'passed' : 'missed');
        mark.title = '#' + item.id + ' · ' + item.outcome;
        return mark;
      }));
    }
    const trial = focus && lab.trials.get(focus.id);
    title.textContent = 'AI LAB  /  ' + (lab.learning ? 'LEARNING' : 'FROZEN') + (stored ? '' : ' · Unsaved');
    reading.textContent = !driving ? 'Enter a car to block traffic' : !focus ? 'Find a commuter and block their lane'
      : '#' + focus.id + ' · ' + Math.round(distance) + ' m · ' + (trial
        ? 'Passing · ' + Math.abs(trial.choice.side).toFixed(2) + ' m · ' + Math.round(focus.speed * 3.6) + ' km/h'
        : focus.blockedSeconds > 0 ? 'Waiting for space' : 'Driving');
    const updates = lab.updates;
    stats.textContent = updates + (updates === 1 ? ' update · ' : ' updates · ') + lab.memory.passed + ' passed · ' +
      lab.memory.contacts + (lab.memory.contacts === 1 ? ' contact' : ' contacts');
    const result = lab.history[0];
    last.textContent = result ? '#' + result.id + ' ' + result.outcome + ' in ' + result.seconds.toFixed(1) + 's · score ' +
      (result.change >= 0 ? '+' : '') + result.change.toFixed(2) : 'Hold still for a pass · Esc for controls';
  };
}
