import { DIRECT } from "../../sim/world/direct-driver.ts";
import { Vector3, type PerspectiveCamera } from 'three';
import { createDrivingLab, readLabMemory, type DrivingLab } from '../../sim/world/driving-lab.ts';
import type { CitizenSim } from '../../sim/world/citizen-state.ts';
import { isDrivingPhase } from '../../sim/world/citizen-spawn.ts';
import { formatSpeed, type SpeedUnit } from './speed-units.ts';
import type { GameMenu } from './game-menu.ts';

const LAB = {
  key: 'coastline.drivingLab.v1',
  checkpoint: 2,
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

export function labModeUrl(url: string, enabled: boolean, direct = false): string {
  const next = new URL(url);
  if (enabled) next.searchParams.set('aiLab', '1');
  else next.searchParams.delete('aiLab');
  if (enabled && direct) next.searchParams.set('policy', 'direct');
  else if (next.searchParams.get('policy') === 'direct') next.searchParams.delete('policy');
  return next.href;
}

export function loadDrivingLab(direct = false): DrivingLab {
  if (direct) return createDrivingLab(null, true);
  try { return createDrivingLab(readLabMemory(sessionStorage.getItem(LAB.key))); }
  catch { return createDrivingLab(); }
}

export function mountLabMenu(menu: GameMenu, lab: DrivingLab | undefined, disconnect: () => void): void {
  const section = node('section', 'lab-menu game-menu-section');
  const copy = node('span', 'lab-copy', lab?.direct
    ? 'Offline RL checkpoint. Commuters control steering, throttle and brakes directly. Parking stays scripted. Local play only.'
    : lab
    ? 'Drivers earn reward for smooth progress and lose it for impacts, drifting off course and stalling. Block a lane to see them explore new paths. Pause learning to test what they remember.'
    : 'Train Malibu commuters by blocking their lane. Starts a local drive and leaves multiplayer.');
  const actions = node('div', 'lab-actions');
  const add = (label: string, run: () => void) => {
    const button = node('button', 'game-menu-resume', label);
    button.type = 'button';
    button.onclick = run;
    actions.append(button);
    return button;
  };
  if (!lab?.direct) add('Drive with RL policy', () => {
    disconnect();
    window.location.assign(labModeUrl(window.location.href, true, true));
  });
  if (lab && !lab.direct) {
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
  const controls = node('div', 'lab-controls');
  const training = node('div', 'lab-stats');
  const reward = node('div', 'lab-reward');
  const stats = node('div', 'lab-stats');
  const last = node('div', 'lab-last');
  const trail = node('div', 'lab-trail');
  const pin = node('div', 'lab-pin');
  panel.append(title, reading, controls, reward, training, stats, last, trail);
  root.append(panel, pin);
  let revision = -1, next = 0;
  let stored = true, saveAt = 0, savedSamples = -1;
  const network = lab.memory.controller;
  const save = () => {
    try {
      sessionStorage.setItem(LAB.key, JSON.stringify(lab.memory));
      savedSamples = network.samples;
      stored = true;
    } catch { stored = false; }
  };
  if (!lab.direct) window.addEventListener('pagehide', save);
  const point = new Vector3();
  return (sim: CitizenSim, x: number, z: number, elapsed: number, driving: boolean, speedUnit: SpeedUnit = 'km/h') => {
    let distance: number = LAB.reach;
    let focus;
    for (const a of sim.active.values()) {
      if (!a.inVehicle || a.wrecked || !isDrivingPhase(a.phase)) continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if (d > LAB.reach) continue;
      const active = lab.trials.has(a.id) || a.pass?.entry !== undefined;
      if (focus) {
        const tracking = lab.trials.has(focus.id) || focus.pass?.entry !== undefined;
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
    if (lab.direct) {
      if (elapsed < next) return;
      next = elapsed + LAB.updateInterval;
      title.textContent = 'AI LAB  /  DIRECT RL';
      reading.textContent = focus ? '#' + focus.id + ' · ' + Math.round(distance) + ' m · ' + formatSpeed(focus.speed * 3.6, speedUnit)
        : 'Find a commuter and block their lane';
      const cmd = focus && lab.commands.get(focus.id);
      controls.hidden = !cmd;
      if (cmd) controls.textContent = 'Steer ' + Math.round(cmd.steer * 180 / Math.PI) + '° · Gas ' +
        Math.round(cmd.throttle * 100) + '% · Brake ' + Math.round(cmd.brake * 100) + '%';
      training.textContent = 'Frozen checkpoint' + (focus ? ' · Patience ' + Math.max(0, Math.round(100 - 100 * focus.blockedSeconds / DIRECT.patience)) + '%' : ' · Local traffic');
      reward.hidden = stats.hidden = last.hidden = trail.hidden = true;
      return;
    }
    if (revision === lab.revision && elapsed < next) return;
    if (revision !== lab.revision || (elapsed >= saveAt && savedSamples !== network.samples)) {
      save();
      saveAt = elapsed + LAB.checkpoint;
    }
    next = elapsed + LAB.updateInterval;
    if (revision !== lab.revision) {
      revision = lab.revision;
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
        ? (trial.choice.perturbation.length ? 'Exploring ' : 'Reusing ') + Math.abs(trial.choice.entry).toFixed(2) +
          ' → ' + Math.abs(trial.choice.side).toFixed(2) + ' m'
        : focus.pass?.entry !== undefined ? 'Passing · ' + Math.abs(focus.pass.side).toFixed(2) + ' m'
        : focus.blockedSeconds > 0 ? 'Waiting for space' : 'Driving');
    const live = focus && lab.controller.reading(focus);
    controls.hidden = !live;
    if (live) {
      const { steer, throttle, brake, gear } = live.cmd;
      controls.textContent = 'Steer ' + Math.round(steer * 180 / Math.PI) + '° · Gas ' + Math.round(throttle * 100) +
        '% · Brake ' + Math.round(brake * 100) + '%' + (gear < 0 ? ' · R' : '') + (live.limited ? ' · Safety' : '');
    }
    const rl = lab.memory.rewards;
    reward.textContent = rl.steps.toLocaleString() + ' RL steps · Avg reward ' +
      (rl.steps ? (rl.mean > 0 ? '+' : '') + rl.mean.toFixed(2) : '—');
    training.textContent = network.samples.toLocaleString() + ' samples · Teacher error ' +
      (network.samples ? (network.error * 100).toFixed(1) + '%' : '—');
    const updates = lab.updates;
    stats.textContent = updates + (updates === 1 ? ' trial · ' : ' trials · ') + lab.memory.passed + ' passed · ' +
      lab.memory.contacts + (lab.memory.contacts === 1 ? ' contact' : ' contacts');
    const result = lab.history[0];
    last.textContent = result ? '#' + result.id + ' ' + result.outcome + ' in ' + result.seconds.toFixed(1) + 's · ' +
      Math.abs(result.side).toFixed(2) + ' m' : 'Hold still for a pass · Esc for controls';
  };
}
