export type ContractKind = 'high-speed' | 'drift-points' | 'near-miss' | 'speed-trap' | 'eliminations' | 'air-distance';

export interface StreetContractDef {
  readonly id: string;
  readonly kind: ContractKind;
  readonly title: string;
  readonly target: number;
  readonly reward: number;
  readonly unit: 's' | 'pts' | 'm' | '';
}

export const CONTRACT_RULES = {
  highSpeedThresholdKmh: 140,
  mpsToKmh: 3.6,
  cooldownSeconds: 6,
} as const;

export const STREET_CONTRACTS: readonly [StreetContractDef, ...StreetContractDef[]] = [
  { id: 'pch-velocity', kind: 'high-speed', title: 'PCH Velocity (140+ km/h)', target: 6, reward: 320, unit: 's' },
  { id: 'sideways-bank', kind: 'drift-points', title: 'Sideways Bank', target: 3000, reward: 360, unit: 'pts' },
  { id: 'close-calls', kind: 'near-miss', title: 'Traffic Near Misses', target: 4, reward: 300, unit: '' },
  { id: 'radar-runner', kind: 'speed-trap', title: 'Speed Trap Blitz', target: 2, reward: 380, unit: '' },
  { id: 'street-sweeper', kind: 'eliminations', title: 'Street Rivals Down', target: 2, reward: 440, unit: '' },
  { id: 'malibu-air', kind: 'air-distance', title: 'Ramp Air Distance', target: 35, reward: 340, unit: 'm' },
];

export interface ContractState {
  index: number;
  progress: number;
  cooldown: number;
  completedCount: number;
}

export interface ContractStepSample {
  readonly driving: boolean;
  readonly alive: boolean;
  readonly speedMps: number;
  readonly driftBankedPoints?: number;
  readonly nearMisses?: number;
  readonly speedTrapHits?: number;
  readonly kills?: number;
  readonly jumpMetres?: number;
}

export interface ContractCompletedEvent {
  readonly kind: 'contract-completed';
  readonly contractId: string;
  readonly title: string;
  readonly reward: number;
  readonly completedCount: number;
}

export interface ContractHudView {
  readonly title: string;
  readonly progressText: string;
  readonly ratio: number;
  readonly reward: number;
  readonly coolingDown: boolean;
}

export function createContractState(startIndex = 0): ContractState {
  const safeIdx = ((Math.floor(startIndex) % STREET_CONTRACTS.length) + STREET_CONTRACTS.length) % STREET_CONTRACTS.length;
  return { index: safeIdx, progress: 0, cooldown: 0, completedCount: 0 };
}

export function activeContract(state: Readonly<ContractState>): StreetContractDef {
  return STREET_CONTRACTS[state.index % STREET_CONTRACTS.length] ?? STREET_CONTRACTS[0];
}

export function stepContract(state: ContractState, sample: ContractStepSample, dt: number): ContractCompletedEvent | null {
  const safeDt = Math.max(0, dt);
  if (state.cooldown > 0) {
    state.cooldown = Math.max(0, state.cooldown - safeDt);
    return null;
  }
  const def = activeContract(state);
  let delta = 0;
  if (def.kind === 'high-speed') {
    if (sample.driving && sample.alive && sample.speedMps * CONTRACT_RULES.mpsToKmh >= CONTRACT_RULES.highSpeedThresholdKmh) {
      delta = safeDt;
    }
  } else if (def.kind === 'drift-points') {
    delta = Math.max(0, sample.driftBankedPoints ?? 0);
  } else if (def.kind === 'near-miss') {
    delta = Math.max(0, sample.nearMisses ?? 0);
  } else if (def.kind === 'speed-trap') {
    delta = Math.max(0, sample.speedTrapHits ?? 0);
  } else if (def.kind === 'eliminations') {
    delta = Math.max(0, sample.kills ?? 0);
  } else if (def.kind === 'air-distance') {
    delta = Math.max(0, sample.jumpMetres ?? 0);
  }
  if (delta <= 0) return null;
  state.progress = Math.min(def.target, state.progress + delta);
  if (state.progress < def.target) return null;

  state.completedCount++;
  state.progress = 0;
  state.index = (state.index + 1) % STREET_CONTRACTS.length;
  state.cooldown = CONTRACT_RULES.cooldownSeconds;
  return {
    kind: 'contract-completed',
    contractId: def.id,
    title: def.title,
    reward: def.reward,
    completedCount: state.completedCount,
  };
}

export function formatContractHud(state: Readonly<ContractState>): ContractHudView {
  const def = activeContract(state);
  const ratio = Math.min(1, Math.max(0, state.progress / Math.max(1e-4, def.target)));
  let progressText: string;
  if (def.unit === 's') {
    progressText = `${state.progress.toFixed(1)}/${def.target}s`;
  } else if (def.unit === 'pts') {
    progressText = `${Math.round(state.progress).toLocaleString('en-US')}/${def.target.toLocaleString('en-US')}`;
  } else if (def.unit === 'm') {
    progressText = `${Math.round(state.progress)}/${def.target}m`;
  } else {
    progressText = `${Math.round(state.progress)}/${def.target}`;
  }
  return {
    title: def.title,
    progressText,
    ratio,
    reward: def.reward,
    coolingDown: state.cooldown > 0,
  };
}
