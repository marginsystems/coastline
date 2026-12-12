import { clamp } from '../../sim/math.ts';
import type { WeaponId } from '../../sim/weapons.ts';

export type ReloadFoleyStage = 'mag-out' | 'mag-in' | 'bolt' | 'shell-in' | 'rack';

export interface ReloadFoleyCue {
  readonly delaySec: number;
  readonly stage: ReloadFoleyStage;
}

export interface ReloadAudio {
  unlock(): void;
  setVolume(volume: number, muted: boolean): void;
  startReload(weaponId: WeaponId, reloadTotalSec: number): void;
  playShellInsert(): void;
  cancelReload(): void;
  playActiveReload(perfect: boolean): void;
  playShieldHit(broken: boolean): void;
}

export const RELOAD_AUDIO_TUNE = {
  noiseBufferSec: 0.45,
  minNoiseSamples: 512,
  masterSmoothSec: 0.035,
  cancelRampSec: 0.028,
  cancelStopPadSec: 0.008,
  toneStopPadSec: 0.005,
  noiseStopPadSec: 0.01,
  muteVolumeThreshold: 0.001,
  minGain: 0.0001,
  minFreqHz: 24,
  arMagOutRatio: 0.14,
  arMagInRatio: 0.56,
  arBoltRatio: 0.82,
  smgMagOutRatio: 0.12,
  smgMagInRatio: 0.52,
  smgBoltRatio: 0.78,
  sniperMagOutRatio: 0.16,
  sniperMagInRatio: 0.54,
  sniperBoltRatio: 0.76,
  sniperRackRatio: 0.89,
  shotgunShellSpanSec: 0.6,
  shotgunMinShells: 1,
  shotgunMaxShells: 4,
  shotgunFirstShellRatio: 0.18,
  shotgunLastShellRatio: 0.72,
  shotgunSingleShellRatio: 0.24,
  shotgunRackRatio: 0.86,
  weaponPitch: {
    ar: 1,
    smg: 1.24,
    shotgun: 0.86,
    sniper: 0.78,
  },
  magOutNoiseDur: 0.032,
  magOutNoiseVol: 0.14,
  magOutNoiseHz: 3200,
  magOutNoiseQ: 1.4,
  magOutToneA: 520,
  magOutToneB: 230,
  magOutToneDur: 0.065,
  magOutToneVol: 0.12,
  magInThudA: 195,
  magInThudB: 84,
  magInThudDur: 0.075,
  magInThudVol: 0.19,
  magInNoiseDur: 0.048,
  magInNoiseVol: 0.16,
  magInNoiseHz: 1450,
  magInNoiseQ: 1.8,
  magInLatchDelay: 0.028,
  magInLatchA: 1180,
  magInLatchB: 740,
  magInLatchDur: 0.024,
  magInLatchVol: 0.11,
  boltNoiseDur: 0.058,
  boltNoiseVol: 0.18,
  boltNoiseHz: 2750,
  boltNoiseQ: 2.4,
  boltToneA: 680,
  boltToneB: 410,
  boltToneDur: 0.048,
  boltToneVol: 0.14,
  boltSnapDelay: 0.036,
  boltSnapA: 1140,
  boltSnapB: 860,
  boltSnapDur: 0.034,
  boltSnapVol: 0.12,
  shellNoiseDur: 0.04,
  shellNoiseVol: 0.15,
  shellNoiseHz: 2150,
  shellNoiseQ: 2.1,
  shellToneA: 310,
  shellToneB: 540,
  shellToneDur: 0.048,
  shellToneVol: 0.13,
  shellDetentDelay: 0.024,
  shellDetentA: 1460,
  shellDetentB: 920,
  shellDetentDur: 0.02,
  shellDetentVol: 0.1,
  rackPullNoiseDur: 0.058,
  rackPullNoiseVol: 0.19,
  rackPullNoiseHz: 1320,
  rackPullNoiseQ: 1.7,
  rackPullToneA: 360,
  rackPullToneB: 190,
  rackPullToneDur: 0.054,
  rackPullToneVol: 0.15,
  rackForwardDelay: 0.085,
  rackForwardNoiseDur: 0.054,
  rackForwardNoiseVol: 0.21,
  rackForwardNoiseHz: 2280,
  rackForwardNoiseQ: 2.2,
  rackForwardToneA: 295,
  rackForwardToneB: 530,
  rackForwardToneDur: 0.064,
  rackForwardToneVol: 0.16,
  activePerfectNoiseDur: 0.024,
  activePerfectNoiseVol: 0.12,
  activePerfectNoiseHz: 4200,
  activePerfectNoiseQ: 1.8,
  activePerfectA1: 980,
  activePerfectB1: 1320,
  activePerfectDur1: 0.075,
  activePerfectVol1: 0.18,
  activePerfectDelay2: 0.036,
  activePerfectA2: 1470,
  activePerfectB2: 1960,
  activePerfectDur2: 0.11,
  activePerfectVol2: 0.16,
  activeJamNoiseDur: 0.046,
  activeJamNoiseVol: 0.16,
  activeJamNoiseHz: 920,
  activeJamNoiseQ: 2.0,
  activeJamA1: 215,
  activeJamB1: 122,
  activeJamDur1: 0.052,
  activeJamVol1: 0.17,
  activeJamDelay2: 0.044,
  activeJamA2: 168,
  activeJamB2: 94,
  activeJamDur2: 0.06,
  activeJamVol2: 0.15,
  shieldHitNoiseDur: 0.056,
  shieldHitNoiseVol: 0.16,
  shieldHitNoiseHz: 4600,
  shieldHitNoiseQ: 3.4,
  shieldHitA1: 1680,
  shieldHitB1: 1120,
  shieldHitDur1: 0.072,
  shieldHitVol1: 0.17,
  shieldHitA2: 2520,
  shieldHitB2: 1860,
  shieldHitDur2: 0.06,
  shieldHitVol2: 0.11,
  shieldBreakNoiseDur: 0.15,
  shieldBreakNoiseVol: 0.26,
  shieldBreakNoiseHz: 3200,
  shieldBreakNoiseQ: 1.6,
  shieldBreakSweepA: 2180,
  shieldBreakSweepB: 340,
  shieldBreakSweepDur: 0.19,
  shieldBreakSweepVol: 0.22,
  shieldBreakCrackleDelay: 0.03,
  shieldBreakCrackleDur: 0.18,
  shieldBreakCrackleVol: 0.2,
  shieldBreakCrackleHz: 5200,
  shieldBreakCrackleQ: 2.8,
  shieldBreakShardDelays: [0.034, 0.074, 0.116],
  shieldBreakShardFreqsA: [3180, 2640, 3620],
  shieldBreakShardFreqsB: [1940, 1420, 2100],
  shieldBreakShardDur: 0.058,
  shieldBreakShardVol: 0.13,
} as const;

export function reloadScheduleFor(weaponId: WeaponId, reloadTotalSec: number): readonly ReloadFoleyCue[] {
  if (!Number.isFinite(reloadTotalSec) || reloadTotalSec <= 0) return [];
  const total = reloadTotalSec;
  if (weaponId === 'shotgun') {
    const shellCount = clamp(
      Math.round(total / RELOAD_AUDIO_TUNE.shotgunShellSpanSec),
      RELOAD_AUDIO_TUNE.shotgunMinShells,
      RELOAD_AUDIO_TUNE.shotgunMaxShells,
    );
    const cues: ReloadFoleyCue[] = [];
    if (shellCount === 1) {
      cues.push({ delaySec: total * RELOAD_AUDIO_TUNE.shotgunSingleShellRatio, stage: 'shell-in' });
    } else {
      const start = total * RELOAD_AUDIO_TUNE.shotgunFirstShellRatio;
      const end = total * RELOAD_AUDIO_TUNE.shotgunLastShellRatio;
      for (let i = 0; i < shellCount; i++) {
        const share = i / (shellCount - 1);
        cues.push({ delaySec: start + (end - start) * share, stage: 'shell-in' });
      }
    }
    cues.push({ delaySec: total * RELOAD_AUDIO_TUNE.shotgunRackRatio, stage: 'rack' });
    return cues;
  }
  if (weaponId === 'smg') {
    return [
      { delaySec: total * RELOAD_AUDIO_TUNE.smgMagOutRatio, stage: 'mag-out' },
      { delaySec: total * RELOAD_AUDIO_TUNE.smgMagInRatio, stage: 'mag-in' },
      { delaySec: total * RELOAD_AUDIO_TUNE.smgBoltRatio, stage: 'bolt' },
    ];
  }
  if (weaponId === 'sniper') {
    return [
      { delaySec: total * RELOAD_AUDIO_TUNE.sniperMagOutRatio, stage: 'mag-out' },
      { delaySec: total * RELOAD_AUDIO_TUNE.sniperMagInRatio, stage: 'mag-in' },
      { delaySec: total * RELOAD_AUDIO_TUNE.sniperBoltRatio, stage: 'bolt' },
      { delaySec: total * RELOAD_AUDIO_TUNE.sniperRackRatio, stage: 'rack' },
    ];
  }
  return [
    { delaySec: total * RELOAD_AUDIO_TUNE.arMagOutRatio, stage: 'mag-out' },
    { delaySec: total * RELOAD_AUDIO_TUNE.arMagInRatio, stage: 'mag-in' },
    { delaySec: total * RELOAD_AUDIO_TUNE.arBoltRatio, stage: 'bolt' },
  ];
}

function buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.max(RELOAD_AUDIO_TUNE.minNoiseSamples, Math.floor(ctx.sampleRate * RELOAD_AUDIO_TUNE.noiseBufferSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function createReloadAudio(): ReloadAudio {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let reloadBus: GainNode | null = null;
  let fxBus: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let volume = 1;
  let muted = false;
  let reloadGeneration = 0;
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  const activeReloadSources = new Set<AudioScheduledSourceNode>();

  const applyMaster = (): void => {
    if (!ctx || !master) return;
    master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, RELOAD_AUDIO_TUNE.masterSmoothSec);
  };

  const settleContext = (): void => {
    if (!ctx) return;
    if (typeof document !== 'undefined' && document.hidden) {
      void ctx.suspend().catch(() => {});
    } else if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };

  const ensure = (): AudioContext | null => {
    if (typeof document !== 'undefined' && document.hidden) {
      settleContext();
      return null;
    }
    if (!ctx) {
      if (typeof AudioContext === 'undefined') return null;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      master.connect(ctx.destination);

      reloadBus = ctx.createGain();
      reloadBus.gain.value = 1;
      reloadBus.connect(master);

      fxBus = ctx.createGain();
      fxBus.gain.value = 1;
      fxBus.connect(master);

      noiseBuffer = buildNoiseBuffer(ctx);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', settleContext);
      }
    }
    settleContext();
    return ctx;
  };

  const restoreReloadBus = (ac: AudioContext): void => {
    if (!reloadBus) return;
    const now = ac.currentTime;
    reloadBus.gain.cancelScheduledValues(now);
    reloadBus.gain.setValueAtTime(1, now);
  };

  const trackSource = (source: AudioScheduledSourceNode, trackReload: boolean): void => {
    if (!trackReload) return;
    activeReloadSources.add(source);
    source.onended = () => {
      activeReloadSources.delete(source);
    };
  };

  const playTone = (
    ac: AudioContext,
    dest: AudioNode,
    freqA: number,
    freqB: number,
    dur: number,
    vol: number,
    type: OscillatorType,
    delay: number,
    trackReload: boolean,
  ): void => {
    const start = ac.currentTime + Math.max(0, delay);
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(RELOAD_AUDIO_TUNE.minFreqHz, freqA), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(RELOAD_AUDIO_TUNE.minFreqHz, freqB), start + dur);
    gain.gain.setValueAtTime(Math.max(RELOAD_AUDIO_TUNE.minGain, vol), start);
    gain.gain.exponentialRampToValueAtTime(RELOAD_AUDIO_TUNE.minGain, start + dur);
    osc.connect(gain).connect(dest);
    trackSource(osc, trackReload);
    osc.start(start);
    osc.stop(start + dur + RELOAD_AUDIO_TUNE.toneStopPadSec);
  };

  const playNoise = (
    ac: AudioContext,
    dest: AudioNode,
    dur: number,
    vol: number,
    cutoffHz: number,
    filterType: BiquadFilterType,
    q: number,
    delay: number,
    trackReload: boolean,
  ): void => {
    if (!noiseBuffer) return;
    const start = ac.currentTime + Math.max(0, delay);
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, start);
    filter.Q.setValueAtTime(q, start);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(Math.max(RELOAD_AUDIO_TUNE.minGain, vol), start);
    gain.gain.exponentialRampToValueAtTime(RELOAD_AUDIO_TUNE.minGain, start + dur);
    src.connect(filter).connect(gain).connect(dest);
    trackSource(src, trackReload);
    src.start(start);
    src.stop(start + Math.min(dur + RELOAD_AUDIO_TUNE.noiseStopPadSec, RELOAD_AUDIO_TUNE.noiseBufferSec));
  };

  const triggerStage = (stage: ReloadFoleyStage, weaponId: WeaponId): void => {
    if (muted || volume <= RELOAD_AUDIO_TUNE.muteVolumeThreshold) return;
    const ac = ensure();
    if (!ac || !reloadBus) return;
    const pitch = RELOAD_AUDIO_TUNE.weaponPitch[weaponId];
    if (stage === 'mag-out') {
      playNoise(ac, reloadBus, RELOAD_AUDIO_TUNE.magOutNoiseDur, RELOAD_AUDIO_TUNE.magOutNoiseVol, RELOAD_AUDIO_TUNE.magOutNoiseHz * pitch, 'highpass', RELOAD_AUDIO_TUNE.magOutNoiseQ, 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.magOutToneA * pitch, RELOAD_AUDIO_TUNE.magOutToneB * pitch, RELOAD_AUDIO_TUNE.magOutToneDur, RELOAD_AUDIO_TUNE.magOutToneVol, 'triangle', 0, true);
    } else if (stage === 'mag-in') {
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.magInThudA * pitch, RELOAD_AUDIO_TUNE.magInThudB * pitch, RELOAD_AUDIO_TUNE.magInThudDur, RELOAD_AUDIO_TUNE.magInThudVol, 'sine', 0, true);
      playNoise(ac, reloadBus, RELOAD_AUDIO_TUNE.magInNoiseDur, RELOAD_AUDIO_TUNE.magInNoiseVol, RELOAD_AUDIO_TUNE.magInNoiseHz * pitch, 'bandpass', RELOAD_AUDIO_TUNE.magInNoiseQ, 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.magInLatchA * pitch, RELOAD_AUDIO_TUNE.magInLatchB * pitch, RELOAD_AUDIO_TUNE.magInLatchDur, RELOAD_AUDIO_TUNE.magInLatchVol, 'square', RELOAD_AUDIO_TUNE.magInLatchDelay, true);
    } else if (stage === 'bolt') {
      playNoise(ac, reloadBus, RELOAD_AUDIO_TUNE.boltNoiseDur, RELOAD_AUDIO_TUNE.boltNoiseVol, RELOAD_AUDIO_TUNE.boltNoiseHz * pitch, 'bandpass', RELOAD_AUDIO_TUNE.boltNoiseQ, 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.boltToneA * pitch, RELOAD_AUDIO_TUNE.boltToneB * pitch, RELOAD_AUDIO_TUNE.boltToneDur, RELOAD_AUDIO_TUNE.boltToneVol, 'square', 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.boltSnapA * pitch, RELOAD_AUDIO_TUNE.boltSnapB * pitch, RELOAD_AUDIO_TUNE.boltSnapDur, RELOAD_AUDIO_TUNE.boltSnapVol, 'triangle', RELOAD_AUDIO_TUNE.boltSnapDelay, true);
    } else if (stage === 'shell-in') {
      playNoise(ac, reloadBus, RELOAD_AUDIO_TUNE.shellNoiseDur, RELOAD_AUDIO_TUNE.shellNoiseVol, RELOAD_AUDIO_TUNE.shellNoiseHz * pitch, 'bandpass', RELOAD_AUDIO_TUNE.shellNoiseQ, 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.shellToneA * pitch, RELOAD_AUDIO_TUNE.shellToneB * pitch, RELOAD_AUDIO_TUNE.shellToneDur, RELOAD_AUDIO_TUNE.shellToneVol, 'triangle', 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.shellDetentA * pitch, RELOAD_AUDIO_TUNE.shellDetentB * pitch, RELOAD_AUDIO_TUNE.shellDetentDur, RELOAD_AUDIO_TUNE.shellDetentVol, 'square', RELOAD_AUDIO_TUNE.shellDetentDelay, true);
    } else {
      playNoise(ac, reloadBus, RELOAD_AUDIO_TUNE.rackPullNoiseDur, RELOAD_AUDIO_TUNE.rackPullNoiseVol, RELOAD_AUDIO_TUNE.rackPullNoiseHz * pitch, 'bandpass', RELOAD_AUDIO_TUNE.rackPullNoiseQ, 0, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.rackPullToneA * pitch, RELOAD_AUDIO_TUNE.rackPullToneB * pitch, RELOAD_AUDIO_TUNE.rackPullToneDur, RELOAD_AUDIO_TUNE.rackPullToneVol, 'square', 0, true);
      playNoise(ac, reloadBus, RELOAD_AUDIO_TUNE.rackForwardNoiseDur, RELOAD_AUDIO_TUNE.rackForwardNoiseVol, RELOAD_AUDIO_TUNE.rackForwardNoiseHz * pitch, 'bandpass', RELOAD_AUDIO_TUNE.rackForwardNoiseQ, RELOAD_AUDIO_TUNE.rackForwardDelay, true);
      playTone(ac, reloadBus, RELOAD_AUDIO_TUNE.rackForwardToneA * pitch, RELOAD_AUDIO_TUNE.rackForwardToneB * pitch, RELOAD_AUDIO_TUNE.rackForwardToneDur, RELOAD_AUDIO_TUNE.rackForwardToneVol, 'triangle', RELOAD_AUDIO_TUNE.rackForwardDelay, true);
    }
  };

  const cancelReload = (): void => {
    reloadGeneration += 1;
    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }
    pendingTimers.clear();
    if (!ctx || !reloadBus) return;
    const now = ctx.currentTime;
    const rampEnd = now + RELOAD_AUDIO_TUNE.cancelRampSec;
    reloadBus.gain.cancelScheduledValues(now);
    reloadBus.gain.setValueAtTime(reloadBus.gain.value, now);
    reloadBus.gain.linearRampToValueAtTime(0, rampEnd);
    for (const src of activeReloadSources) {
      try {
        src.stop(rampEnd + RELOAD_AUDIO_TUNE.cancelStopPadSec);
      } catch {
      }
    }
    activeReloadSources.clear();
  };

  return {
    unlock() {
      ensure();
    },
    setVolume(nextVolume, nextMuted) {
      volume = Number.isFinite(nextVolume) ? clamp(nextVolume, 0, 1) : volume;
      muted = nextMuted;
      applyMaster();
    },
    startReload(weaponId, reloadTotalSec) {
      cancelReload();
      if (muted || volume <= RELOAD_AUDIO_TUNE.muteVolumeThreshold) return;
      const ac = ensure();
      if (!ac) return;
      restoreReloadBus(ac);
      const schedule = reloadScheduleFor(weaponId, reloadTotalSec);
      const gen = reloadGeneration;
      for (const cue of schedule) {
        const delayMs = Math.max(0, Math.round(cue.delaySec * 1000));
        if (delayMs === 0) {
          triggerStage(cue.stage, weaponId);
          continue;
        }
        const handle = setTimeout(() => {
          pendingTimers.delete(handle);
          if (gen !== reloadGeneration) return;
          triggerStage(cue.stage, weaponId);
        }, delayMs);
        pendingTimers.add(handle);
      }
    },
    playShellInsert() {
      if (muted || volume <= RELOAD_AUDIO_TUNE.muteVolumeThreshold) return;
      const ac = ensure();
      if (!ac) return;
      restoreReloadBus(ac);
      triggerStage('shell-in', 'shotgun');
    },
    cancelReload,
    playActiveReload(perfect) {
      if (muted || volume <= RELOAD_AUDIO_TUNE.muteVolumeThreshold) return;
      const ac = ensure();
      if (!ac || !fxBus) return;
      if (perfect) {
        playNoise(ac, fxBus, RELOAD_AUDIO_TUNE.activePerfectNoiseDur, RELOAD_AUDIO_TUNE.activePerfectNoiseVol, RELOAD_AUDIO_TUNE.activePerfectNoiseHz, 'highpass', RELOAD_AUDIO_TUNE.activePerfectNoiseQ, 0, false);
        playTone(ac, fxBus, RELOAD_AUDIO_TUNE.activePerfectA1, RELOAD_AUDIO_TUNE.activePerfectB1, RELOAD_AUDIO_TUNE.activePerfectDur1, RELOAD_AUDIO_TUNE.activePerfectVol1, 'triangle', 0, false);
        playTone(ac, fxBus, RELOAD_AUDIO_TUNE.activePerfectA2, RELOAD_AUDIO_TUNE.activePerfectB2, RELOAD_AUDIO_TUNE.activePerfectDur2, RELOAD_AUDIO_TUNE.activePerfectVol2, 'sine', RELOAD_AUDIO_TUNE.activePerfectDelay2, false);
      } else {
        playNoise(ac, fxBus, RELOAD_AUDIO_TUNE.activeJamNoiseDur, RELOAD_AUDIO_TUNE.activeJamNoiseVol, RELOAD_AUDIO_TUNE.activeJamNoiseHz, 'bandpass', RELOAD_AUDIO_TUNE.activeJamNoiseQ, 0, false);
        playTone(ac, fxBus, RELOAD_AUDIO_TUNE.activeJamA1, RELOAD_AUDIO_TUNE.activeJamB1, RELOAD_AUDIO_TUNE.activeJamDur1, RELOAD_AUDIO_TUNE.activeJamVol1, 'square', 0, false);
        playTone(ac, fxBus, RELOAD_AUDIO_TUNE.activeJamA2, RELOAD_AUDIO_TUNE.activeJamB2, RELOAD_AUDIO_TUNE.activeJamDur2, RELOAD_AUDIO_TUNE.activeJamVol2, 'sawtooth', RELOAD_AUDIO_TUNE.activeJamDelay2, false);
      }
    },
    playShieldHit(broken) {
      if (muted || volume <= RELOAD_AUDIO_TUNE.muteVolumeThreshold) return;
      const ac = ensure();
      if (!ac || !fxBus) return;
      if (!broken) {
        playNoise(ac, fxBus, RELOAD_AUDIO_TUNE.shieldHitNoiseDur, RELOAD_AUDIO_TUNE.shieldHitNoiseVol, RELOAD_AUDIO_TUNE.shieldHitNoiseHz, 'bandpass', RELOAD_AUDIO_TUNE.shieldHitNoiseQ, 0, false);
        playTone(ac, fxBus, RELOAD_AUDIO_TUNE.shieldHitA1, RELOAD_AUDIO_TUNE.shieldHitB1, RELOAD_AUDIO_TUNE.shieldHitDur1, RELOAD_AUDIO_TUNE.shieldHitVol1, 'sine', 0, false);
        playTone(ac, fxBus, RELOAD_AUDIO_TUNE.shieldHitA2, RELOAD_AUDIO_TUNE.shieldHitB2, RELOAD_AUDIO_TUNE.shieldHitDur2, RELOAD_AUDIO_TUNE.shieldHitVol2, 'triangle', 0, false);
        return;
      }
      playNoise(ac, fxBus, RELOAD_AUDIO_TUNE.shieldBreakNoiseDur, RELOAD_AUDIO_TUNE.shieldBreakNoiseVol, RELOAD_AUDIO_TUNE.shieldBreakNoiseHz, 'highpass', RELOAD_AUDIO_TUNE.shieldBreakNoiseQ, 0, false);
      playTone(ac, fxBus, RELOAD_AUDIO_TUNE.shieldBreakSweepA, RELOAD_AUDIO_TUNE.shieldBreakSweepB, RELOAD_AUDIO_TUNE.shieldBreakSweepDur, RELOAD_AUDIO_TUNE.shieldBreakSweepVol, 'sawtooth', 0, false);
      playNoise(ac, fxBus, RELOAD_AUDIO_TUNE.shieldBreakCrackleDur, RELOAD_AUDIO_TUNE.shieldBreakCrackleVol, RELOAD_AUDIO_TUNE.shieldBreakCrackleHz, 'bandpass', RELOAD_AUDIO_TUNE.shieldBreakCrackleQ, RELOAD_AUDIO_TUNE.shieldBreakCrackleDelay, false);
      for (let i = 0; i < RELOAD_AUDIO_TUNE.shieldBreakShardDelays.length; i++) {
        const delay = RELOAD_AUDIO_TUNE.shieldBreakShardDelays[i] ?? 0;
        const freqA = RELOAD_AUDIO_TUNE.shieldBreakShardFreqsA[i] ?? RELOAD_AUDIO_TUNE.shieldHitA1;
        const freqB = RELOAD_AUDIO_TUNE.shieldBreakShardFreqsB[i] ?? RELOAD_AUDIO_TUNE.shieldHitB1;
        playTone(ac, fxBus, freqA, freqB, RELOAD_AUDIO_TUNE.shieldBreakShardDur, RELOAD_AUDIO_TUNE.shieldBreakShardVol, 'triangle', delay, false);
      }
    },
  };
}
