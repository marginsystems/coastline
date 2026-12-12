import { clamp } from '../../sim/math.ts';
import { computeMalibuAmbienceMix, SPATIAL_AUDIO } from './spatial-audio.ts';

export const COASTAL_AMBIENCE_TUNE = {
  noiseSeconds: 4,
  breezeCutoffHz: 620,
  breezeQ: 0.65,
  townCutoffHz: 185,
  paramSmoothSeconds: 0.14,
  duckAttackSeconds: 0.04,
  duckHoldSeconds: 0.2,
  duckFilterReleaseScale: 4,
  duckGainReleaseScale: 0.45,
} as const;

export interface CoastalAmbienceSample {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly shoreZ: number;
  readonly shelter: number;
  readonly driving: boolean;
  readonly elapsed: number;
  readonly rightX: number;
  readonly rightZ: number;
}

export interface CoastalAmbience {
  unlock(): void;
  setMuted(muted: boolean, volume: number): void;
  triggerAdrenalineDuck(strength: number): void;
  update(sample: CoastalAmbienceSample): void;
}

interface AmbienceRig {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly indoorFilter: BiquadFilterNode;
  readonly duckFilter: BiquadFilterNode;
  readonly duckGain: GainNode;
  readonly surfFilter: BiquadFilterNode;
  readonly surfPanner: StereoPannerNode;
  readonly surfGain: GainNode;
  readonly breezeGain: GainNode;
  readonly townGain: GainNode;
}

function buildPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.max(4096, Math.floor(ctx.sampleRate * COASTAL_AMBIENCE_TUNE.noiseSeconds));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
    b6 = white * 0.115926;
  }
  const fade = Math.min(2048, Math.floor(length * 0.05));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    const tailIdx = length - fade + i;
    data[i] = (data[i] ?? 0) * t + (data[tailIdx] ?? 0) * (1 - t);
  }
  return buf;
}

export function createCoastalAmbience(): CoastalAmbience {
  let rig: AmbienceRig | null = null;
  let muted = false;
  let volume = 1;

  const applyMaster = (): void => {
    if (!rig) return;
    const now = rig.ctx.currentTime;
    rig.master.gain.setTargetAtTime(muted ? 0 : volume, now, COASTAL_AMBIENCE_TUNE.paramSmoothSeconds);
  };

  const ensure = (): AmbienceRig | null => {
    if (rig) {
      if (rig.ctx.state === 'suspended' && (typeof document === 'undefined' || !document.hidden)) {
        void rig.ctx.resume().catch(() => {});
      }
      return rig;
    }
    if (typeof window === 'undefined' || typeof window.AudioContext !== 'function') return null;
    const ctx = new window.AudioContext();
    const buf = buildPinkNoiseBuffer(ctx);

    const master = ctx.createGain();
    master.gain.value = muted ? 0 : volume;
    const indoorFilter = ctx.createBiquadFilter();
    indoorFilter.type = 'lowpass';
    indoorFilter.frequency.value = SPATIAL_AUDIO.openCutoffHz;
    const duckFilter = ctx.createBiquadFilter();
    duckFilter.type = 'lowpass';
    duckFilter.frequency.value = SPATIAL_AUDIO.openCutoffHz;
    const duckGain = ctx.createGain();
    duckGain.gain.value = 1;
    indoorFilter.connect(duckFilter).connect(duckGain).connect(master).connect(ctx.destination);

    const startNoise = (): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.start();
      return src;
    };

    const surfSrc = startNoise();
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = SPATIAL_AUDIO.surfCutoffBaseHz;
    const surfPanner = ctx.createStereoPanner();
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0;
    surfSrc.connect(surfFilter).connect(surfPanner).connect(surfGain).connect(indoorFilter);

    const breezeSrc = startNoise();
    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = COASTAL_AMBIENCE_TUNE.breezeCutoffHz;
    breezeFilter.Q.value = COASTAL_AMBIENCE_TUNE.breezeQ;
    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0;
    breezeSrc.connect(breezeFilter).connect(breezeGain).connect(indoorFilter);

    const townSrc = startNoise();
    const townFilter = ctx.createBiquadFilter();
    townFilter.type = 'lowpass';
    townFilter.frequency.value = COASTAL_AMBIENCE_TUNE.townCutoffHz;
    const townGain = ctx.createGain();
    townGain.gain.value = 0;
    townSrc.connect(townFilter).connect(townGain).connect(indoorFilter);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        void (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {});
      });
    }

    rig = { ctx, master, indoorFilter, duckFilter, duckGain, surfFilter, surfPanner, surfGain, breezeGain, townGain };
    return rig;
  };

  return {
    unlock() {
      ensure();
    },
    setMuted(nextMuted, nextVolume) {
      muted = nextMuted;
      volume = clamp(nextVolume, 0, 1);
      applyMaster();
    },
    triggerAdrenalineDuck(strength) {
      if (!rig || muted || volume <= 0.001) return;
      const s = clamp(strength, 0, 1);
      if (s <= 0) return;
      const now = rig.ctx.currentTime;
      const targetCutoff = SPATIAL_AUDIO.openCutoffHz + (SPATIAL_AUDIO.duckCutoffHz - SPATIAL_AUDIO.openCutoffHz) * s;
      const targetGain = 1 - (1 - SPATIAL_AUDIO.duckGainShare) * s;
      rig.duckFilter.frequency.cancelScheduledValues(now);
      rig.duckFilter.frequency.setTargetAtTime(targetCutoff, now, COASTAL_AMBIENCE_TUNE.duckAttackSeconds);
      rig.duckFilter.frequency.setTargetAtTime(
        SPATIAL_AUDIO.openCutoffHz,
        now + COASTAL_AMBIENCE_TUNE.duckHoldSeconds,
        COASTAL_AMBIENCE_TUNE.paramSmoothSeconds * COASTAL_AMBIENCE_TUNE.duckFilterReleaseScale,
      );
      rig.duckGain.gain.cancelScheduledValues(now);
      rig.duckGain.gain.setTargetAtTime(targetGain, now, COASTAL_AMBIENCE_TUNE.duckAttackSeconds);
      rig.duckGain.gain.setTargetAtTime(
        1,
        now + COASTAL_AMBIENCE_TUNE.duckHoldSeconds,
        SPATIAL_AUDIO.duckRecoverSeconds * COASTAL_AMBIENCE_TUNE.duckGainReleaseScale,
      );
    },
    update(sample) {
      if (!rig || muted || volume <= 0.001) return;
      const mix = computeMalibuAmbienceMix(
        sample.x, sample.y, sample.z, sample.shoreZ, sample.shelter, sample.driving, sample.elapsed, sample.rightX, sample.rightZ,
      );
      const now = rig.ctx.currentTime;
      const k = COASTAL_AMBIENCE_TUNE.paramSmoothSeconds;
      rig.surfGain.gain.setTargetAtTime(mix.surfVol, now, k);
      rig.surfFilter.frequency.setTargetAtTime(mix.surfCutoffHz, now, k);
      rig.surfPanner.pan.setTargetAtTime(mix.surfPan, now, k);
      rig.breezeGain.gain.setTargetAtTime(mix.breezeVol, now, k);
      rig.townGain.gain.setTargetAtTime(mix.townVol, now, k);
      rig.indoorFilter.frequency.setTargetAtTime(mix.indoorCutoffHz, now, k);
    },
  };
}
