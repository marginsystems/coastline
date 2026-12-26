import { CAR } from '../../sim/car.ts';
import type { CarTuneId } from '../../sim/tuning.ts';
import type { VehicleKind } from '../../sim/world/vehicle-contact.ts';
import { formatTurboPsi } from '../audio/turbo-synth.ts';
import { springEasing, springSeconds, stepSpring, UI_SPRINGS, type SpringState } from '../ui-spring.ts';
import { createAudioControl, type AudioSetting } from './audio-control.ts';
import { createDriveTelemetry, type DriveTelemetryView } from './drive-telemetry.ts';
import { DRIVE_HUD_HINTS, driveHudPresentation, type DriveHudMode } from './flight-hud.ts';
import { createHudIcon, type HudIconName } from './icons.ts';
import { createGameMenu, type GameMenu } from './game-menu.ts';
import { createRadioControl } from './radio-control.ts';
import { displaySpeed } from './speed-units.ts';
import { createSwapText } from './swap-text.ts';
import { createTuneControl } from './tune-control.ts';
import '../styles/drive-telemetry.css';

export type ToastTone = 'good' | 'best' | 'bad';

export interface RainlineHudView {
  readonly speedKmh: number;
  readonly gear: number;
  readonly reversing: boolean;
  readonly rpm: number;
  readonly boost: number;
  readonly boosting: boolean;
  readonly boostCooldown?: number;
  readonly damage: number;
  readonly driftPoints: number;
  readonly driftMultiplier: number;
  readonly driftActive: boolean;
  readonly total: number;
  readonly bestDrift: number;
  readonly cash?: number;
  readonly draft?: number;
  readonly turboPsi?: number;
  readonly vehicleKind?: VehicleKind;
  readonly altitudeMetres?: number;
  readonly airborne?: boolean;
  readonly onWater?: boolean;
  readonly telemetry?: DriveTelemetryView;
}

export interface RainlineHud {
  setOnFoot(onFoot: boolean): void;
  onRadioStation(handler: () => void): void;
  onRadioNext(handler: () => void): void;
  setRadio(station: string, track: string, hasNext: boolean): void;
  update(view: RainlineHudView, dt: number): void;
  toast(text: string, tone?: ToastTone): void;
  driftBanked(): void;
  driftFailed(): void;
  readonly audio: AudioSetting;
  onAudio(handler: (setting: AudioSetting) => void): void;
  toggleMute(): AudioSetting;
  readonly menu: GameMenu;
  readonly tune: CarTuneId;
  setTune(tune: CarTuneId): void;
  onTune(handler: (tune: CarTuneId) => void): void;
  perf(fps: number, width: number, height: number): void;
}

const SETTINGS_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
<path d="M4 7h9M19 7h1M4 12h3M13 12h7M4 17h10M20 17h0"/>
<circle cx="16" cy="7" r="2.4"/><circle cx="10" cy="12" r="2.4"/><circle cx="17" cy="17" r="2.4"/>
</svg>`;

const HUD = {
  hideHintsKmh: 36,
  restoreHintsKmh: 12,
  toastSeconds: 2.2,
  textSeconds: 1 / 30,
  redlineRpm: 0.88,
  rpmIdleK: 0.9,
  rpmMaxK: 8.5,
  damageVisible: 0.01,
  damageWarn: 0.35,
  damageCritical: 0.7,
  boostFullMark: 0.985,
  draftShowThreshold: 0.18,
} as const;

type NitroState = 'firing' | 'cooling' | 'refill' | 'ready';

const NITRO_LABELS: Record<NitroState, string> = {
  firing: 'BOOST',
  cooling: 'COOLING',
  refill: 'REFILL',
  ready: 'READY',
};

function nitroStateOf(boost: number, boosting: boolean, cooldown: number): NitroState {
  if (boosting) return 'firing';
  if (cooldown > 0) return 'cooling';
  if (boost < CAR.boostMinToFire) return 'refill';
  return 'ready';
}

function meterScaleText(value: number): string {
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return `scaleX(${clamped.toFixed(3)})`;
}

function formatPerfFps(fps: number): string {
  return Number.isFinite(fps) && fps > 0 ? `${Math.round(fps)} fps` : '-- fps';
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function makeMeter(icon: HudIconName, title: string, barClass: string, initialStatus: string): {
  readonly root: HTMLDivElement;
  readonly bar: HTMLDivElement;
  readonly fill: HTMLElement;
  readonly title: HTMLSpanElement;
  readonly status: HTMLSpanElement;
} {
  const root = make('div', `meter ${barClass}-meter`);
  const head = make('div', 'meter-head');
  const titleWrap = make('span', 'meter-title');
  const titleEl = make('span', 'label', title);
  titleWrap.append(createHudIcon(icon, 'hud-icon meter-icon'), titleEl);
  const status = make('span', 'meter-status', initialStatus);
  head.append(titleWrap, status);
  const bar = make('div', `bar ${barClass}`);
  const fill = make('i', '');
  bar.append(fill);
  root.append(head, bar);
  return { root, bar, fill, title: titleEl, status };
}

function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createRainlineHud(root: HTMLElement): RainlineHud {
  root.className = 'hud';
  root.dataset['mode'] = 'racing';
  root.dataset['world'] = 'on';

  const score = make('div', 'panel score');
  const total = make('div', 'total', '0');
  const bestDrift = createSwapText('best', 'Best drift 0');
  const cashReadout = make('div', 'cash', '$0');
  const scoreHead = make('div', 'label panel-head panel-head-right');
  scoreHead.append(make('span', '', 'Score'), createHudIcon('score', 'hud-icon panel-icon'));
  score.append(scoreHead, total, bestDrift.element, cashReadout);

  const drift = make('div', 'drift');
  const driftPoints = make('div', 'points', '0');
  const driftMulti = createSwapText('multi', '×1');
  drift.append(make('div', 'label', 'Drift'), driftPoints, driftMulti.element);

  const toast = createSwapText('toast');

  const storage = localStorageOrNull();
  const menu = createGameMenu(storage);
  const speedo = make('div', 'panel speedo');
  const draftTag = make('div', 'draft-tag');
  draftTag.append(createHudIcon('slipstream', 'hud-icon draft-icon'), make('span', '', 'SLIPSTREAM'));
  const speedRow = make('div', 'telemetry-top');
  const gearBadge = make('div', 'gear-badge');
  const gearCaption = make('span', 'gear-caption', 'GEAR');
  const gear = createSwapText('gear', '1');
  gearBadge.append(gearCaption, gear.element);
  const speedReadout = make('div', 'speed-readout');
  const speed = make('div', 'speed', '0');
  const speedUnit = createSwapText('unit', menu.settings.speedUnit.toUpperCase());
  speedReadout.append(speed, speedUnit.element);
  speedRow.append(gearBadge, speedReadout);
  const rpmMeter = makeMeter('rpm', 'RPM', 'rpm', '1.0k');
  const nitroMeter = makeMeter('nitro', 'Nitro', 'boost', 'READY');
  const damageMeter = makeMeter('chassis', 'Chassis', 'damage', 'OK');
  const telemetry = createDriveTelemetry();
  speedo.append(draftTag, speedRow, rpmMeter.root, nitroMeter.root, damageMeter.root, telemetry.element);

  const audio = createAudioControl(storage);
  const tune = createTuneControl(storage);
  menu.appendSection('Handling', tune.element);
  const settingsToggle = make('button', 'settings-toggle');
  settingsToggle.type = 'button';
  settingsToggle.setAttribute('aria-label', 'Settings');
  settingsToggle.innerHTML = SETTINGS_ICON;
  settingsToggle.addEventListener('click', () => {
    settingsToggle.blur();
    menu.toggle();
  });
  audio.element.append(settingsToggle);
  const radio = createRadioControl();
  const perf = make('div', 'perf');
  const perfFps = make('span', 'fps', '-- fps');
  const perfSize = make('span', 'size', '');
  perf.append(perfFps, perfSize);
  const showPerf = (on: boolean): void => { perf.classList.toggle('hidden', !on); };
  showPerf(menu.settings.showFps);
  menu.onChange((next) => showPerf(next.showFps));

  const exitHint = make('div', 'drive-exit-hint');
  const renderHints = (hints: readonly string[]): void => {
    exitHint.textContent = '';
    for (const hint of hints) {
      exitHint.append(make('span', 'drive-key', hint));
    }
  };
  renderHints(DRIVE_HUD_HINTS.car);

  root.append(score, drift, toast.element, speedo, radio.element, audio.element, perf, exitHint, menu.element);

  const totalSpring: SpringState = { x: 0, v: 0 };
  let toastTimer = 0;
  let textDue = 0;
  let onFoot = false;
  let lastRpmFill = '';
  let lastNitroFill = '';
  let lastDamageFill = '';
  let lastSpeedText = '0';
  let cruising = false;
  let lastRpmText = '1.0k';
  let lastNitroText = 'READY';
  let lastDamageText = 'OK';
  let lastTotalText = '0';
  let lastCash = -1;
  let lastDriftPointsText = '0';
  let lastRedline = false;
  let lastNitroState = '';
  let lastRefilling = false;
  let lastBoosting = false;
  let lastDamageSeverity = '';
  let lastDriftOn = false;
  let lastDrafting = false;
  let lastHudMode: DriveHudMode = 'car';

  const pulse = (element: HTMLElement, frames: Keyframe[]): void => {
    element.animate(frames, { duration: springSeconds(UI_SPRINGS.bouncy) * 1000, easing: springEasing(UI_SPRINGS.bouncy) });
  };

  const showToast = (text: string, tone: ToastTone = 'good'): void => {
    toast.element.dataset['tone'] = tone;
    toast.set(text);
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.set(''), HUD.toastSeconds * 1000);
  };

  return {
    setOnFoot(next) {
      if (onFoot === next) return;
      onFoot = next;
      if (next) root.dataset['onfoot'] = 'on';
      else delete root.dataset['onfoot'];
    },
    onRadioStation(handler) { radio?.onStation(handler); },
    onRadioNext(handler) { radio?.onNext(handler); },
    setRadio(station, track, hasNext) { radio?.setDisplay(station, track, hasNext); },
    update(view, dt) {
      stepSpring(totalSpring, view.total, UI_SPRINGS.smooth, dt);
      const rpmFill = meterScaleText(view.rpm);
      if (rpmFill !== lastRpmFill) { lastRpmFill = rpmFill; rpmMeter.fill.style.transform = rpmFill; }
      const nitroFill = meterScaleText(view.boost);
      if (nitroFill !== lastNitroFill) { lastNitroFill = nitroFill; nitroMeter.fill.style.transform = nitroFill; }
      const damageFill = meterScaleText(view.damage);
      if (damageFill !== lastDamageFill) { lastDamageFill = damageFill; damageMeter.fill.style.transform = damageFill; }
      if (view.telemetry) telemetry.update(view.telemetry);
      textDue -= dt;
      if (textDue > 0) return;
      textDue = HUD.textSeconds;
      const pres = driveHudPresentation(view.vehicleKind, view.gear, view.reversing, view.altitudeMetres ?? 0, Boolean(view.onWater));
      if (pres.mode !== lastHudMode) {
        lastHudMode = pres.mode;
        gearCaption.textContent = pres.badgeCaption;
        rpmMeter.title.textContent = pres.rpmTitle;
        nitroMeter.title.textContent = pres.nitroTitle;
        speedo.classList.toggle('flight-mode', pres.mode === 'jet' || pres.mode === 'ufo');
        speedo.classList.toggle('water-mode', pres.mode === 'duck-water');
        renderHints(pres.hints);
      }
      const cruise = pres.mode === 'car' && !onFoot && Math.abs(view.speedKmh) >= (cruising ? HUD.restoreHintsKmh : HUD.hideHintsKmh);
      if (cruise !== cruising) {
        cruising = cruise;
        exitHint.classList.toggle('cruising', cruise);
      }
      const unit = menu.settings.speedUnit;
      speedUnit.set(unit.toUpperCase());
      const speedText = String(displaySpeed(view.speedKmh, unit));
      if (speedText !== lastSpeedText) { lastSpeedText = speedText; speed.textContent = speedText; }
      gear.set(pres.badgeValue);
      const rpmText = pres.rpmPercent
        ? `${Math.round(view.rpm * 100)}%`
        : (() => {
            const rpmK = HUD.rpmIdleK + view.rpm * (HUD.rpmMaxK - HUD.rpmIdleK);
            const psiLabel = formatTurboPsi(view.turboPsi ?? 0);
            return psiLabel ? `${rpmK.toFixed(1)}k · ${psiLabel}` : `${rpmK.toFixed(1)}k`;
          })();
      if (rpmText !== lastRpmText) { lastRpmText = rpmText; rpmMeter.status.textContent = rpmText; }
      const nextDrafting = !onFoot && (view.draft ?? 0) >= HUD.draftShowThreshold;
      if (nextDrafting !== lastDrafting) { lastDrafting = nextDrafting; speedo.classList.toggle('drafting', nextDrafting); }
      const nextRedline = view.rpm >= HUD.redlineRpm && !view.reversing;
      if (nextRedline !== lastRedline) { lastRedline = nextRedline; speedo.classList.toggle('redline', nextRedline); }

      const cooldown = view.boostCooldown ?? 0;
      const nitroState = nitroStateOf(view.boost, view.boosting, cooldown);
      const refilling = nitroState === 'ready' && view.boost < HUD.boostFullMark;
      if (nitroState !== lastNitroState) { lastNitroState = nitroState; nitroMeter.root.dataset['state'] = nitroState; }
      if (refilling !== lastRefilling) { lastRefilling = refilling; nitroMeter.root.classList.toggle('charging', refilling); }
      if (view.boosting !== lastBoosting) { lastBoosting = view.boosting; nitroMeter.bar.classList.toggle('firing', view.boosting); }
      const nitroText = nitroState === 'cooling'
        ? `${NITRO_LABELS.cooling} ${cooldown.toFixed(1)}s`
        : nitroState === 'firing'
          ? pres.nitroFiringLabel
          : refilling
            ? `${Math.round(view.boost * 100)}%`
            : view.boost >= HUD.boostFullMark && !view.boosting
              ? 'FULL'
              : NITRO_LABELS[nitroState];
      if (nitroText !== lastNitroText) { lastNitroText = nitroText; nitroMeter.status.textContent = nitroText; }

      const damageSeverity = view.damage >= HUD.damageCritical ? 'critical' : view.damage >= HUD.damageWarn ? 'warn' : view.damage >= HUD.damageVisible ? 'scuffed' : 'clean';
      if (damageSeverity !== lastDamageSeverity) { lastDamageSeverity = damageSeverity; damageMeter.root.dataset['severity'] = damageSeverity; }
      const damageText = damageSeverity === 'clean' ? 'OK' : `${Math.round(view.damage * 100)}%`;
      if (damageText !== lastDamageText) { lastDamageText = damageText; damageMeter.status.textContent = damageText; }

      const totalText = Math.max(0, Math.round(totalSpring.x)).toLocaleString('en-US');
      if (totalText !== lastTotalText) { lastTotalText = totalText; total.textContent = totalText; }
      bestDrift.set(`Best drift ${view.bestDrift.toLocaleString('en-US')}`);
      if (view.cash !== undefined) {
        const nextCash = Math.max(0, Math.round(view.cash));
        if (nextCash !== lastCash) {
          const gained = lastCash >= 0 && nextCash > lastCash;
          const spent = lastCash >= 0 && nextCash < lastCash;
          lastCash = nextCash;
          cashReadout.textContent = `$${nextCash.toLocaleString('en-US')}`;
          if (gained) pulse(cashReadout, [{ transform: 'scale(1.22)', color: '#fef08a' }, { transform: 'scale(1)', color: '#7dffb0' }]);
          else if (spent) pulse(cashReadout, [{ transform: 'scale(0.92)', color: '#ff6b5b' }, { transform: 'scale(1)', color: '#7dffb0' }]);
        }
      }
      const nextDriftOn = view.driftActive && !onFoot;
      if (nextDriftOn !== lastDriftOn) { lastDriftOn = nextDriftOn; drift.classList.toggle('on', nextDriftOn); }
      if (view.driftActive) {
        const driftPointsText = Math.round(view.driftPoints).toLocaleString('en-US');
        if (driftPointsText !== lastDriftPointsText) { lastDriftPointsText = driftPointsText; driftPoints.textContent = driftPointsText; }
        driftMulti.set(`×${view.driftMultiplier}`);
      }
    },
    toast: showToast,
    driftBanked() {
      pulse(total, [{ transform: 'scale(1.35)', color: '#7dffb0' }, { transform: 'scale(1)', color: '#f3f6fb' }]);
    },
    driftFailed() {
      pulse(score, [{ transform: 'translateX(-12px)' }, { transform: 'translateX(0)' }]);
    },
    get audio() { return audio.setting; },
    onAudio(handler) { audio.onChange(handler); },
    toggleMute() { return audio.toggleMute(); },
    menu,
    get tune() { return tune.tune; },
    setTune(id) { tune.set(id); },
    onTune(handler) { tune.onChange(handler); },
    perf(fps, width, height) {
      perfFps.textContent = formatPerfFps(fps);
      perfSize.textContent = `${width}×${height}`;
    },
  };
}
