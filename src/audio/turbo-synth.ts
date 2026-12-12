import { clamp } from '../../sim/math.ts';

export const TURBO_SYNTH = {
  spoolRiseRate: 2.8,
  spoolFallRate: 5.4,
  spoolMinRise: 0.35,
  upgradedSpoolMult: 1.28,
  boostMinSpool: 0.82,
  minRpm: 0.32,
  minThrottle: 0.15,
  baseFreqHz: 1280,
  freqSpanHz: 2850,
  boostFreqBonusHz: 520,
  whineQ: 4.2,
  filterFreqMult: 1.05,
  maxGain: 0.068,
  upgradedGainBonus: 0.022,
  gainExponent: 1.35,
  minAudibleSpool: 0.04,
  maxPsiStock: 14,
  maxPsiUpgraded: 21,
  displayMinPsi: 3,
  redlineRpm: 0.955,
  redlineMinThrottle: 0.55,
  redlineHz: 17,
  redlineGain: 0.042,
  limiterOscHz: 115,
  limiterFilterHz: 420,
  limiterSmoothing: 0.015,
  smoothing: 0.045,
} as const;

export interface TurboFrameInput {
  readonly active: boolean;
  readonly rpm: number;
  readonly throttle: number;
  readonly boosting: boolean;
  readonly reversing: boolean;
  readonly upgraded: boolean;
  readonly dt: number;
}

export interface TurboState {
  readonly spool: number;
  readonly psi: number;
  readonly freqHz: number;
  readonly gain: number;
  readonly redline: boolean;
}

export interface TurboSynth {
  unlock(): void;
  setVolume(volume: number, muted: boolean): void;
  update(input: TurboFrameInput, elapsed: number): TurboState;
}

export function stepTurboState(prevSpool: number, input: TurboFrameInput): TurboState {
  const dt = Math.max(0, Math.min(0.1, input.dt));
  if (!input.active || input.reversing) {
    const next = Math.max(0, prevSpool - TURBO_SYNTH.spoolFallRate * dt);
    return { spool: next, psi: 0, freqHz: TURBO_SYNTH.baseFreqHz, gain: 0, redline: false };
  }
  const rpmNorm = clamp((input.rpm - TURBO_SYNTH.minRpm) / (1 - TURBO_SYNTH.minRpm), 0, 1);
  const load = input.throttle >= TURBO_SYNTH.minThrottle ? clamp(input.throttle, 0, 1) * rpmNorm : 0;
  const target = input.boosting ? Math.max(TURBO_SYNTH.boostMinSpool, load) : load;
  const riseRate = TURBO_SYNTH.spoolRiseRate * (input.upgraded ? TURBO_SYNTH.upgradedSpoolMult : 1);
  const spool = target > prevSpool
    ? Math.min(target, prevSpool + (target - prevSpool) * Math.min(1, riseRate * dt) + TURBO_SYNTH.spoolMinRise * dt * target)
    : Math.max(target, prevSpool - TURBO_SYNTH.spoolFallRate * dt);
  const clampedSpool = clamp(spool, 0, 1);
  const maxPsi = input.upgraded ? TURBO_SYNTH.maxPsiUpgraded : TURBO_SYNTH.maxPsiStock;
  const psi = clampedSpool * maxPsi;
  const freqHz = TURBO_SYNTH.baseFreqHz
    + clampedSpool * TURBO_SYNTH.freqSpanHz
    + (input.boosting ? TURBO_SYNTH.boostFreqBonusHz : 0);
  const peakGain = TURBO_SYNTH.maxGain + (input.upgraded ? TURBO_SYNTH.upgradedGainBonus : 0);
  const gain = clampedSpool > TURBO_SYNTH.minAudibleSpool ? (clampedSpool ** TURBO_SYNTH.gainExponent) * peakGain : 0;
  const redline = input.rpm >= TURBO_SYNTH.redlineRpm && input.throttle > TURBO_SYNTH.redlineMinThrottle;
  return { spool: clampedSpool, psi, freqHz, gain, redline };
}

export function formatTurboPsi(psi: number): string {
  if (!Number.isFinite(psi) || psi < TURBO_SYNTH.displayMinPsi) return '';
  return `+${Math.round(psi)} PSI`;
}

export function createTurboSynth(): TurboSynth {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let whineOsc: OscillatorNode | null = null;
  let whineGain: GainNode | null = null;
  let whineFilter: BiquadFilterNode | null = null;
  let limiterOsc: OscillatorNode | null = null;
  let limiterGain: GainNode | null = null;
  let volume = 1;
  let muted = false;
  let spool = 0;

  const applyMaster = (): void => {
    if (!ctx || !master) return;
    master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, TURBO_SYNTH.smoothing);
  };

  const settleContext = (): void => {
    if (!ctx) return;
    if (typeof document !== 'undefined' && document.hidden) void ctx.suspend();
    else if (ctx.state === 'suspended') void ctx.resume();
  };

  return {
    unlock() {
      if (ctx) {
        settleContext();
        return;
      }
      if (typeof AudioContext === 'undefined') return;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      master.connect(ctx.destination);

      whineOsc = ctx.createOscillator();
      whineOsc.type = 'triangle';
      whineOsc.frequency.value = TURBO_SYNTH.baseFreqHz;
      whineFilter = ctx.createBiquadFilter();
      whineFilter.type = 'bandpass';
      whineFilter.frequency.value = TURBO_SYNTH.baseFreqHz;
      whineFilter.Q.value = TURBO_SYNTH.whineQ;
      whineGain = ctx.createGain();
      whineGain.gain.value = 0;
      whineOsc.connect(whineFilter).connect(whineGain).connect(master);
      whineOsc.start();

      limiterOsc = ctx.createOscillator();
      limiterOsc.type = 'sawtooth';
      limiterOsc.frequency.value = TURBO_SYNTH.limiterOscHz;
      const limFilter = ctx.createBiquadFilter();
      limFilter.type = 'lowpass';
      limFilter.frequency.value = TURBO_SYNTH.limiterFilterHz;
      limiterGain = ctx.createGain();
      limiterGain.gain.value = 0;
      limiterOsc.connect(limFilter).connect(limiterGain).connect(master);
      limiterOsc.start();

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', settleContext);
      }
      settleContext();
    },
    setVolume(nextVolume, nextMuted) {
      volume = clamp(nextVolume, 0, 1);
      muted = nextMuted;
      applyMaster();
    },
    update(input, elapsed) {
      const state = stepTurboState(spool, input);
      spool = state.spool;
      if (ctx && whineOsc && whineFilter && whineGain && limiterGain) {
        const now = ctx.currentTime;
        whineOsc.frequency.setTargetAtTime(state.freqHz, now, TURBO_SYNTH.smoothing);
        whineFilter.frequency.setTargetAtTime(state.freqHz * TURBO_SYNTH.filterFreqMult, now, TURBO_SYNTH.smoothing);
        whineGain.gain.setTargetAtTime(state.gain, now, TURBO_SYNTH.smoothing);
        const pulse = state.redline && Math.floor(elapsed * TURBO_SYNTH.redlineHz) % 2 === 0
          ? TURBO_SYNTH.redlineGain
          : 0;
        limiterGain.gain.setTargetAtTime(pulse, now, TURBO_SYNTH.limiterSmoothing);
      }
      return state;
    },
  };
}
