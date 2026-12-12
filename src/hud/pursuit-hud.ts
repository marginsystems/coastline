import type * as THREE from 'three';
import { PURSUIT_TACTICS, type PursuitDispatchTone, type PursuitTacticsState } from '../../sim/world/pursuit-tactics.ts';
import { createPursuitTacticsFx } from '../fx/pursuit-tactics-fx.ts';
import '../styles/pursuit-hud.css';

const PURSUIT_HUD = {
  wheelCount: 4,
  flatPressureThreshold: 0.45,
  criticalFlatCount: 2,
  defaultChannel: 'DISPATCH',
} as const;

export interface TyreStatusSample {
  readonly punctured: boolean;
  readonly pressure: number;
}

export interface PursuitOverlay {
  showDispatch(line: string, tone: PursuitDispatchTone): void;
  update(
    tactics: PursuitTacticsState,
    heatLevel: number,
    groundAt: (x: number, z: number) => number,
    wheels: readonly TyreStatusSample[] | null,
    driving: boolean,
    elapsed: number,
    dt: number,
  ): void;
}

function splitDispatchLine(line: string): { readonly channel: string; readonly body: string } {
  const sep = line.indexOf('·');
  if (sep > 0) {
    const channel = line.slice(0, sep).trim();
    const body = line.slice(sep + 1).trim();
    if (channel.length > 0 && body.length > 0) return { channel, body };
  }
  return { channel: PURSUIT_HUD.defaultChannel, body: line };
}

export function createPursuitOverlay(scene: THREE.Scene, hudRoot: HTMLElement): PursuitOverlay {
  const fx = createPursuitTacticsFx();
  scene.add(fx.group);

  const banner = document.createElement('div');
  banner.className = 'police-dispatch-banner';
  const channelEl = document.createElement('span');
  channelEl.className = 'dispatch-channel';
  const textEl = document.createElement('span');
  textEl.className = 'dispatch-text';
  banner.append(channelEl, textEl);

  const stealthPill = document.createElement('div');
  stealthPill.className = 'stealth-evade-pill';
  const stealthLabel = document.createElement('span');
  stealthLabel.textContent = 'RUNNING DARK';
  const stealthMult = document.createElement('span');
  stealthMult.className = 'stealth-mult';
  stealthPill.append(stealthLabel, stealthMult);

  const flatBadge = document.createElement('div');
  flatBadge.className = 'flat-tyre-badge';
  const tyreGrid = document.createElement('span');
  tyreGrid.className = 'tyre-grid';
  const pips: HTMLSpanElement[] = [];
  for (let i = 0; i < PURSUIT_HUD.wheelCount; i++) {
    const pip = document.createElement('span');
    pip.className = 'tyre-pip';
    tyreGrid.append(pip);
    pips.push(pip);
  }
  const flatLabel = document.createElement('span');
  flatBadge.append(tyreGrid, flatLabel);

  hudRoot.append(banner, stealthPill, flatBadge);

  let dispatchRemaining = 0;
  let lastBannerVisible = false;
  let lastStealthVisible = false;
  let lastStealthText = '';
  let lastFlatVisible = false;
  let lastFlatCritical = false;
  let lastFlatText = '';
  const lastPipFlat = [false, false, false, false];

  return {
    showDispatch(line, tone) {
      const parsed = splitDispatchLine(line);
      channelEl.textContent = parsed.channel;
      textEl.textContent = parsed.body;
      banner.dataset['tone'] = tone;
      dispatchRemaining = PURSUIT_TACTICS.dispatchHoldSeconds;
      if (!lastBannerVisible) {
        lastBannerVisible = true;
        banner.classList.add('active');
        banner.dataset['visible'] = 'true';
      }
    },
    update(tactics, heatLevel, groundAt, wheels, driving, elapsed, dt) {
      fx.sync(tactics, groundAt, elapsed);

      if (dispatchRemaining > 0) {
        dispatchRemaining = heatLevel > 0 ? Math.max(0, dispatchRemaining - dt) : 0;
      }
      const showBanner = dispatchRemaining > 0 && heatLevel > 0;
      if (showBanner !== lastBannerVisible) {
        lastBannerVisible = showBanner;
        banner.classList.toggle('active', showBanner);
        banner.dataset['visible'] = showBanner ? 'true' : 'false';
      }

      const showStealth = heatLevel > 0 && tactics.stealthActive;
      if (showStealth !== lastStealthVisible) {
        lastStealthVisible = showStealth;
        stealthPill.classList.toggle('active', showStealth);
        stealthPill.dataset['active'] = showStealth ? 'true' : 'false';
      }
      if (showStealth) {
        const multText = `${tactics.stealthEvadeScale.toFixed(1)}× EVADE`;
        if (multText !== lastStealthText) {
          lastStealthText = multText;
          stealthMult.textContent = multText;
        }
      }

      let flatCount = 0;
      for (let i = 0; i < PURSUIT_HUD.wheelCount; i++) {
        const w = wheels?.[i];
        const isFlat = Boolean(w && (w.punctured || w.pressure < PURSUIT_HUD.flatPressureThreshold));
        if (isFlat) flatCount++;
        if (isFlat !== lastPipFlat[i]) {
          lastPipFlat[i] = isFlat;
          pips[i]?.classList.toggle('punctured', isFlat);
        }
      }
      const showFlat = driving && flatCount > 0;
      if (showFlat !== lastFlatVisible) {
        lastFlatVisible = showFlat;
        flatBadge.classList.toggle('active', showFlat);
        flatBadge.dataset['active'] = showFlat ? 'true' : 'false';
      }
      const critical = flatCount >= PURSUIT_HUD.criticalFlatCount;
      if (critical !== lastFlatCritical) {
        lastFlatCritical = critical;
        flatBadge.classList.toggle('critical', critical);
        flatBadge.dataset['severity'] = critical ? 'critical' : 'warn';
      }
      if (showFlat) {
        const label = flatCount === 1 ? '1 FLAT TYRE' : `${flatCount} FLAT TYRES`;
        if (label !== lastFlatText) {
          lastFlatText = label;
          flatLabel.textContent = label;
        }
      }
    },
  };
}
