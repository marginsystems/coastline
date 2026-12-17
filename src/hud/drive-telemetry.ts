import type { CarState } from '../../sim/car.ts';
import {
  sampleVehicleTelemetry,
  TRANSMISSION_TUNE,
  type ManualDriveState,
  type ShiftQuality,
  type TransmissionMode,
  type TyreTelemetry,
} from '../../sim/manual-drive.ts';

export const DRIVE_TELEMETRY = {
  slipShowMinDeg: 4,
  shiftLightRpm: TRANSMISSION_TUNE.shiftPromptRpm,
  launchReadyCharge: TRANSMISSION_TUNE.launchReadyCharge,
  launchVisibleMin: 0.01,
  tyreWarnPressure: TRANSMISSION_TUNE.tyreWarnPressure,
  tyreFlatPressure: TRANSMISSION_TUNE.tyreFlatPressure,
} as const;

export type TyreHealthState = 'ok' | 'low' | 'flat';

export type TelemetryCueTone = 'idle' | 'shift' | 'rev-match' | 'staging' | 'launch';

export interface TelemetryStatus {
  readonly label: string;
  readonly tone: TelemetryCueTone;
}

export interface TelemetryStatusInput {
  readonly mode: TransmissionMode;
  readonly gear: number;
  readonly rpm: number;
  readonly reversing?: boolean;
  readonly revMatchBlip: boolean;
  readonly launchStaging: boolean;
  readonly launchCharge: number;
  readonly launchBoostActive: boolean;
  readonly lastShiftQuality?: ShiftQuality;
}

export interface DriveTelemetryView extends TelemetryStatusInput {
  readonly tyres: TyreTelemetry;
}

export function buildDriveTelemetryView(
  car: Pick<CarState, 'gear' | 'rpm' | 'forwardSpeed' | 'slip' | 'speed' | 'structure'>,
  manual: ManualDriveState,
): DriveTelemetryView {
  return {
    mode: manual.mode,
    gear: car.gear,
    rpm: car.rpm,
    reversing: car.forwardSpeed < -0.5,
    revMatchBlip: manual.revMatchTimer > 0,
    launchStaging: manual.launchArmed,
    launchCharge: manual.launchCharge,
    launchBoostActive: manual.launchBoostTimer > 0,
    lastShiftQuality: manual.lastShiftQuality,
    tyres: sampleVehicleTelemetry(car),
  };
}

export interface DriveTelemetryWidget {
  readonly element: HTMLElement;
  update(view: DriveTelemetryView): void;
}

export type WheelKey = 'fl' | 'fr' | 'rl' | 'rr';

const WHEEL_SLOTS: readonly { readonly key: WheelKey; readonly label: string }[] = [
  { key: 'fl', label: 'FL' },
  { key: 'fr', label: 'FR' },
  { key: 'rl', label: 'RL' },
  { key: 'rr', label: 'RR' },
];

export function tyreStateOf(pressure: number): TyreHealthState {
  const clamped = Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 1;
  if (clamped <= DRIVE_TELEMETRY.tyreFlatPressure) return 'flat';
  if (clamped <= DRIVE_TELEMETRY.tyreWarnPressure) return 'low';
  return 'ok';
}

export function formatTransmissionLabel(mode: TransmissionMode): 'AT' | 'MT' {
  return mode === 'manual' ? 'MT' : 'AT';
}

export function formatSlipChip(slipDeg: number): string {
  if (!Number.isFinite(slipDeg) || slipDeg <= DRIVE_TELEMETRY.slipShowMinDeg) return '';
  return `${Math.round(slipDeg)}° SLIP`;
}

export function formatTelemetryStatus(view: TelemetryStatusInput): TelemetryStatus {
  if (view.launchStaging) {
    if (view.launchCharge >= DRIVE_TELEMETRY.launchReadyCharge) {
      return { label: 'LAUNCH READY', tone: 'launch' };
    }
    return { label: '2-STEP', tone: 'staging' };
  }
  if (view.launchBoostActive) {
    return { label: 'LAUNCH', tone: 'launch' };
  }
  if (view.revMatchBlip) {
    return { label: 'REV-MATCH', tone: 'rev-match' };
  }
  const canUpshift = view.mode === 'manual'
    && !view.reversing
    && view.gear < TRANSMISSION_TUNE.gearCount - 1
    && view.rpm >= DRIVE_TELEMETRY.shiftLightRpm;
  if (canUpshift) {
    return { label: 'SHIFT', tone: 'shift' };
  }
  return { label: '', tone: 'idle' };
}

export function formatTyreSummary(tyres: TyreTelemetry): { readonly label: string; readonly state: TyreHealthState } {
  const states: readonly TyreHealthState[] = [
    tyreStateOf(tyres.fl),
    tyreStateOf(tyres.fr),
    tyreStateOf(tyres.rl),
    tyreStateOf(tyres.rr),
  ];
  if (tyres.anyFlat || states.includes('flat')) return { label: 'FLAT', state: 'flat' };
  if (states.includes('low')) return { label: 'LOW', state: 'low' };
  return { label: 'OK', state: 'ok' };
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function barScale(value: number): string {
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return `scaleX(${clamped.toFixed(3)})`;
}

export function createDriveTelemetry(): DriveTelemetryWidget {
  const element = make('div', 'drive-telemetry-strip');

  const transRow = make('div', 'telemetry-trans-row');
  const transPill = make('div', 'trans-pill');
  const transMode = make('span', 'trans-mode', 'AT');
  const transKey = make('span', 'trans-key', '[G]');
  transPill.append(transMode, transKey);

  const shiftCue = make('span', 'shift-cue');
  shiftCue.dataset['tone'] = 'idle';

  const slipChip = make('span', 'slip-deg-chip');
  transRow.append(transPill, shiftCue, slipChip);

  const launchBar = make('div', 'launch-bar');
  launchBar.dataset['state'] = 'idle';
  const launchFill = make('i', 'launch-bar-fill');
  launchBar.append(launchFill);

  element.dataset['tyreState'] = 'ok';
  const tyreRow = make('div', 'tyre-row');
  const tyreMeta = make('div', 'tyre-meta');
  const tyreCaption = make('span', 'tyre-caption', 'TYRES');
  const tyreStatus = make('span', 'tyre-status', 'OK');
  tyreStatus.dataset['state'] = 'ok';
  tyreMeta.append(tyreCaption, tyreStatus);

  const tyreGrid = make('div', 'tyre-grid');
  const wheelEls: Record<WheelKey, HTMLSpanElement> = {
    fl: make('span', 'tyre-pill', 'FL'),
    fr: make('span', 'tyre-pill', 'FR'),
    rl: make('span', 'tyre-pill', 'RL'),
    rr: make('span', 'tyre-pill', 'RR'),
  };
  for (const slot of WHEEL_SLOTS) {
    const pill = wheelEls[slot.key];
    pill.dataset['wheel'] = slot.key;
    pill.dataset['state'] = 'ok';
    tyreGrid.append(pill);
  }
  tyreRow.append(tyreMeta, tyreGrid);

  element.append(transRow, launchBar, tyreRow);

  let lastMode: TransmissionMode = 'auto';
  let lastCueLabel = '';
  let lastCueTone: TelemetryCueTone = 'idle';
  let lastSlipText = '';
  let lastLaunchActive = false;
  let lastLaunchState = 'idle';
  let lastLaunchScale = '';
  let lastTyreSummaryLabel = 'OK';
  let lastTyreSummaryState: TyreHealthState = 'ok';
  const lastWheelStates: Record<WheelKey, TyreHealthState> = { fl: 'ok', fr: 'ok', rl: 'ok', rr: 'ok' };

  return {
    element,
    update(view) {
      if (view.mode !== lastMode) {
        lastMode = view.mode;
        transMode.textContent = formatTransmissionLabel(view.mode);
        transPill.classList.toggle('manual', view.mode === 'manual');
      }

      const cue = formatTelemetryStatus(view);
      if (cue.label !== lastCueLabel) {
        lastCueLabel = cue.label;
        shiftCue.textContent = cue.label;
      }
      if (cue.tone !== lastCueTone) {
        lastCueTone = cue.tone;
        shiftCue.dataset['tone'] = cue.tone;
      }

      const slipText = formatSlipChip(view.tyres.slipDeg);
      if (slipText !== lastSlipText) {
        lastSlipText = slipText;
        slipChip.textContent = slipText;
        slipChip.classList.toggle('active', slipText.length > 0);
      }

      const launchActive = view.launchStaging || view.launchBoostActive || view.launchCharge > DRIVE_TELEMETRY.launchVisibleMin;
      if (launchActive !== lastLaunchActive) {
        lastLaunchActive = launchActive;
        launchBar.classList.toggle('active', launchActive);
      }
      const launchState = view.launchBoostActive
        ? 'boost'
        : view.launchStaging && view.launchCharge >= DRIVE_TELEMETRY.launchReadyCharge
          ? 'ready'
          : launchActive
            ? 'staging'
            : 'idle';
      if (launchState !== lastLaunchState) {
        lastLaunchState = launchState;
        launchBar.dataset['state'] = launchState;
      }
      const nextLaunchScale = barScale(view.launchBoostActive ? 1 : view.launchCharge);
      if (nextLaunchScale !== lastLaunchScale) {
        lastLaunchScale = nextLaunchScale;
        launchFill.style.transform = nextLaunchScale;
      }

      for (const slot of WHEEL_SLOTS) {
        const nextState = tyreStateOf(view.tyres[slot.key]);
        if (nextState !== lastWheelStates[slot.key]) {
          lastWheelStates[slot.key] = nextState;
          wheelEls[slot.key].dataset['state'] = nextState;
        }
      }

      const summary = formatTyreSummary(view.tyres);
      if (summary.label !== lastTyreSummaryLabel) {
        lastTyreSummaryLabel = summary.label;
        tyreStatus.textContent = summary.label;
      }
      if (summary.state !== lastTyreSummaryState) {
        lastTyreSummaryState = summary.state;
        tyreStatus.dataset['state'] = summary.state;
        element.dataset['tyreState'] = summary.state;
      }
    },
  };
}
