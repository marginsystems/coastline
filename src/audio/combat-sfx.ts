import type { WeaponId } from '../../sim/weapons.ts';
import type { Surface } from '../../sim/world/world.ts';
import type { BulletSurface } from '../fx/ballistic-fx.ts';

export const COMBAT_SFX_TUNE = {
  headshotDinkFreqA: 1760,
  headshotDinkFreqB: 1320,
  headshotDinkDur: 0.065,
  headshotDinkVol: 0.14,
  streakBaseFreq: 523.25,
  streakStepSemitone: 1.06,
  streakMaxStep: 5,
  streakNoteDur: 0.15,
  streakVol: 0.16,
  heartbeatFreqA: 64,
  heartbeatFreqB: 34,
  heartbeatDur: 0.11,
  heartbeatSecondDelay: 0.16,
  heartbeatBaseVol: 0.14,
  healFreqA: 523.25,
  healFreqB: 783.99,
  healDur: 0.18,
  healVol: 0.15,
  radarShutterDur: 0.045,
  radarShutterVol: 0.22,
  radarShutterCutoff: 4200,
  radarPingFreqA: 1046.5,
  radarPingFreqB: 1567.98,
  radarPingDur: 0.14,
  radarPingDelay: 0.045,
  radarPingVol: 0.16,
  nearMissWhooshDur: 0.14,
  nearMissWhooshVol: 0.18,
  nearMissWhooshCutoff: 1450,
  nearMissBaseFreq: 587.33,
  nearMissStepRatio: 1.1225,
  nearMissChimeDur: 0.11,
  nearMissChimeDelay: 0.05,
  nearMissChimeVol: 0.15,
  dryFireFreqA: 1450,
  dryFireFreqB: 520,
  dryFireDur: 0.032,
  dryFireVol: 0.14,
  dryFireNoiseCutoff: 3200,
  pickupFreqA: 659.25,
  pickupFreqB: 987.77,
  pickupDur: 0.075,
  pickupSecondDelay: 0.045,
  pickupVol: 0.11,
  pickupMinIntervalMs: 120,
  driftZoneBaseFreq: 440,
  driftZoneStepRatio: 1.1892,
  driftZoneDur: 0.14,
  driftZoneDelay: 0.065,
  driftZoneVol: 0.16,
  escapeBaseFreq: 392,
  escapeStepRatio: 1.09,
  escapeDur: 0.16,
  escapeDelay: 0.07,
  escapeVol: 0.17,
  bountyFreqA: 523.25,
  bountyFreqB: 659.25,
  bountyFreqC: 1046.5,
  bountyDur: 0.19,
  bountyDelay: 0.075,
  bountyVol: 0.17,
  stepRoadCutoff: 950,
  stepSandCutoff: 1950,
  stepGrassCutoff: 1450,
  stepWaterCutoff: 2400,
  stepBaseVol: 0.065,
  stepSprintScale: 1.35,
  stepCrouchScale: 0.52,
  stepDur: 0.048,
  stepJitterMin: 0.92,
  stepJitterSpan: 0.16,
  stepRoadToneA: 110,
  stepRoadToneB: 52,
  stepRoadToneDurScale: 0.85,
  stepRoadToneVolScale: 0.85,
  jumpNoiseDur: 0.06,
  jumpNoiseVolScale: 0.7,
  jumpNoiseCutoff: 900,
  jumpFreqA: 170,
  jumpFreqB: 290,
  jumpDur: 0.085,
  jumpVol: 0.075,
  landMinIntensity: 0.15,
  landBaseVol: 0.16,
  landNoiseVolScale: 0.8,
  landNoiseCutoff: 720,
  landFreqA: 125,
  landFreqB: 42,
  landDur: 0.12,
  slideDur: 0.34,
  slideVol: 0.14,
  slideCutoff: 1350,
  slideToneA: 220,
  slideToneB: 88,
  slideToneDurScale: 0.6,
  slideToneVolScale: 0.55,
  mantleDur: 0.085,
  mantleVol: 0.11,
  mantleCutoffA: 1100,
  mantleCutoffB: 850,
  mantleToneA: 150,
  mantleToneB: 95,
  mantleToneVolScale: 0.9,
  mantleSecondDurScale: 0.9,
  mantleSecondVolScale: 0.85,
  mantleSecondDelay: 0.08,
  drawVol: 0.11,
  drawShotgunNoiseADur: 0.055,
  drawShotgunCutoffA: 1750,
  drawShotgunToneA1: 340,
  drawShotgunToneA2: 210,
  drawShotgunToneADur: 0.05,
  drawShotgunNoiseBDur: 0.06,
  drawShotgunCutoffB: 2200,
  drawShotgunDelayB: 0.065,
  drawShotgunVolBScale: 0.9,
  drawShotgunToneB1: 420,
  drawShotgunToneB2: 560,
  drawShotgunToneBVolScale: 0.85,
  drawSniperNoiseDur: 0.07,
  drawSniperVolScale: 1.1,
  drawSniperCutoff: 1450,
  drawSniperToneA: 280,
  drawSniperToneB: 440,
  drawSniperToneDur: 0.075,
  drawSniperToneDelay: 0.03,
  drawSmgDur: 0.04,
  drawSmgVolScale: 0.85,
  drawSmgCutoff: 2900,
  drawSmgToneA: 620,
  drawSmgToneB: 440,
  drawSmgToneVolScale: 0.8,
  drawArDur: 0.05,
  drawArVolScale: 0.9,
  drawArCutoff: 2300,
  drawArToneA: 460,
  drawArToneB: 320,
  drawArToneVolScale: 0.85,
  drawArToneDelay: 0.02,
  nitroReadyFreqA: 587.33,
  nitroReadyFreqB: 880,
  nitroReadyFreqC: 1174.66,
  nitroReadyDur: 0.11,
  nitroReadyDelay: 0.055,
  nitroReadyVol: 0.11,
  nitroReadySecondVolScale: 0.85,
  driftMilestoneBaseFreq: 493.88,
  driftMilestoneStepRatio: 1.1892,
  driftMilestoneIntervalA: 1.25,
  driftMilestoneIntervalB: 1.5,
  driftMilestoneIntervalC: 2.0,
  driftMilestoneDur: 0.13,
  driftMilestoneTailScale: 1.35,
  driftMilestoneDelay: 0.06,
  driftMilestoneVol: 0.14,
  driftMilestoneSecondVolScale: 0.9,
  driftMilestoneThirdVolScale: 0.82,
  chassisWarnFreqA: 740,
  chassisWarnFreqB: 554.37,
  chassisWarnDur: 0.095,
  chassisWarnDelay: 0.14,
  chassisWarnVol: 0.15,
  repairNoiseDur: 0.055,
  repairNoiseCutoff: 2400,
  repairNoiseVol: 0.13,
  repairFreqA: 523.25,
  repairFreqB: 659.25,
  repairFreqC: 783.99,
  repairFreqD: 1046.5,
  repairToneDur: 0.14,
  repairDelayA: 0.05,
  repairDelayB: 0.12,
  repairVol: 0.14,
  repairSecondVolScale: 0.88,
  shotMaxDistance: 200,
  explosionMaxDistance: 280,
  explosionNoiseDur: 0.65,
  explosionNoiseVol: 0.52,
  explosionNoiseCutoffNear: 360,
  explosionNoiseCutoffFar: 170,
  explosionToneFreqA: 110,
  explosionToneFreqB: 26,
  explosionToneDur: 0.55,
  explosionToneVol: 0.45,
  attenuationLinearShare: 0.35,
  attenuationQuadShare: 0.65,
  impactMaxDistance: 95,
  impactMinIntervalMs: 32,
  impactWaterFreqA: 340,
  impactWaterFreqB: 135,
  impactWaterDur: 0.14,
  impactWaterCutoff: 2400,
  impactWaterVol: 0.16,
  impactMetalFreqA: 1960,
  impactMetalFreqB: 1280,
  impactMetalDur: 0.085,
  impactMetalCutoff: 3100,
  impactMetalVol: 0.14,
  impactConcreteFreqA: 280,
  impactConcreteFreqB: 95,
  impactConcreteDur: 0.065,
  impactConcreteCutoff: 1450,
  impactConcreteVol: 0.12,
  impactSandFreqA: 115,
  impactSandFreqB: 48,
  impactSandDur: 0.08,
  impactSandCutoff: 950,
  impactSandVol: 0.11,
  impactGrassFreqA: 140,
  impactGrassFreqB: 58,
  impactGrassDur: 0.075,
  impactGrassCutoff: 1150,
  impactGrassVol: 0.1,
  impactWoodFreqA: 250,
  impactWoodFreqB: 105,
  impactWoodDur: 0.075,
  impactWoodCutoff: 1350,
  impactWoodVol: 0.13,
  shellClinkBounceDelay: 0.11,
  shellClinkFreqA: 4650,
  shellClinkFreqB: 3850,
  shellClinkDur: 0.028,
  shellClinkVol: 0.032,
  shellClinkMinIntervalMs: 95,
  doorOpenLatchDur: 0.032,
  doorOpenLatchVol: 0.12,
  doorOpenLatchCutoff: 2300,
  doorOpenLatchFreqA: 1240,
  doorOpenLatchFreqB: 680,
  doorOpenSwingDelay: 0.045,
  doorOpenSwingDur: 0.11,
  doorOpenSwingVol: 0.09,
  doorOpenSwingFreqA: 220,
  doorOpenSwingFreqB: 105,
  doorCloseLatchDur: 0.03,
  doorCloseLatchVol: 0.13,
  doorCloseLatchCutoff: 1950,
  doorCloseThudDelay: 0.04,
  doorCloseThudDur: 0.12,
  doorCloseThudVol: 0.22,
  doorCloseThudCutoff: 520,
  doorCloseThudFreqA: 118,
  doorCloseThudFreqB: 42,
  shotJitterMin: 0.96,
  shotJitterSpan: 0.08,
  lowAmmoThresholdShare: 0.25,
  lowAmmoFreqMin: 1380,
  lowAmmoFreqMax: 2240,
  lowAmmoFreqDropShare: 0.72,
  lowAmmoDur: 0.036,
  lowAmmoVolMin: 0.045,
  lowAmmoVolMax: 0.115,
  lowAmmoNoiseCutoff: 3400,
  lowAmmoNoiseVolScale: 0.55,
  boltLockDelay: 0.026,
  boltLockFreqA: 1920,
  boltLockFreqB: 980,
  boltLockDur: 0.042,
  boltLockVol: 0.125,
  boltLockNoiseCutoff: 3800,
  thumpFreqA: 96,
  thumpFreqB: 34,
  thumpDur: 0.095,
  thumpHardDur: 0.145,
  thumpBaseVol: 0.19,
  thumpNoiseCutoff: 390,
  thumpNoiseVolScale: 0.65,
  thumpMinIntervalMs: 90,
} as const;

export interface LowAmmoCue {
  readonly intensity: number;
  readonly empty: boolean;
}

export function lowAmmoCue(magRemaining: number, magCapacity: number): LowAmmoCue {
  if (!Number.isFinite(magRemaining) || !Number.isFinite(magCapacity) || magCapacity <= 0) {
    return { intensity: 0, empty: false };
  }
  const rem = Math.max(0, Math.floor(magRemaining));
  const cap = Math.max(1, Math.floor(magCapacity));
  const threshold = Math.max(1, Math.floor(cap * COMBAT_SFX_TUNE.lowAmmoThresholdShare));
  if (rem > threshold) return { intensity: 0, empty: false };
  const intensity = 1 - rem / (threshold + 1);
  return { intensity, empty: rem === 0 };
}

export function distanceAttenuation(distance: number, maxDistance: number): number {
  if (!Number.isFinite(distance) || maxDistance <= 0) return 0;
  const clamped = Math.max(0, distance);
  if (clamped >= maxDistance) return 0;
  const u = 1 - clamped / maxDistance;
  return u * (COMBAT_SFX_TUNE.attenuationLinearShare + COMBAT_SFX_TUNE.attenuationQuadShare * u);
}

export interface CombatSfx {
  unlock(): void;
  setMuted(muted: boolean, volume: number): void;
  playShot(weapon: WeaponId, distance: number, lowAmmoIntensity?: number, magEmpty?: boolean): void;
  playHit(headshot: boolean, kill: boolean): void;
  playShieldBreak(): void;
  playVehicleHit(): void;
  playExplosion(distance?: number): void;
  playPlayerHit(): void;
  playReload(duration: number): void;
  playDryFire(): void;
  playPickup(): void;
  playChest(): void;
  playDoor(open: boolean): void;
  playHammer(hit: boolean): void;
  playBuild(): void;
  playStreak(streak: number): void;
  playHeartbeat(intensity: number): void;
  playHealComplete(): void;
  playRadarFlash(): void;
  playNearMiss(combo: number): void;
  playDriftZone(stars: 0 | 1 | 2 | 3): void;
  playPursuitEscaped(level: number): void;
  playBountyClaimed(): void;
  playFootstep(surface: Surface, sprinting: boolean, crouched: boolean): void;
  playJump(): void;
  playLand(intensity: number): void;
  playSlide(): void;
  playMantle(): void;
  playWeaponDraw(weapon: WeaponId): void;
  playNitroReady(): void;
  playDriftMilestone(tier: 1 | 2 | 3): void;
  playChassisCritical(): void;
  playGarageRepair(): void;
  playBulletImpact?(surface: BulletSurface, distance: number): void;
  playShellClink?(surface: Surface): void;
  playSuspensionThump?(intensity: number, hardLanding?: boolean): void;
}

export function createCombatSfx(): CombatSfx {
  let ctx: AudioContext | null = null;
  let muted = false;
  let volume = 1;
  let lastPickupMs = -Infinity;
  let lastImpactMs = -Infinity;
  let lastClinkMs = -Infinity;
  let lastThumpMs = -Infinity;

  const ensure = (): AudioContext | null => {
    if (muted || volume <= 0.001) return null;
    if (!ctx && typeof window !== 'undefined' && typeof window.AudioContext === 'function') {
      ctx = new window.AudioContext();
    }
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  };

  const tone = (freqA: number, freqB: number, dur: number, vol: number, type: OscillatorType = 'triangle', delay = 0): void => {
    const ac = ensure();
    if (!ac) return;
    const now = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqB), now + dur);
    gain.gain.setValueAtTime(Math.max(0.0001, vol * volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain).connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur);
  };

  const noise = (dur: number, vol: number, cutoff: number, delay = 0): void => {
    const ac = ensure();
    if (!ac) return;
    const samples = Math.max(256, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, samples, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / samples);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    const gain = ac.createGain();
    const now = ac.currentTime + delay;
    gain.gain.setValueAtTime(Math.max(0.0001, vol * volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter).connect(gain).connect(ac.destination);
    src.start(now);
  };

  return {
    unlock() {
      ensure();
    },
    setMuted(nextMuted, nextVolume) {
      muted = nextMuted;
      volume = nextVolume;
    },
    playShot(weapon, distance, lowAmmoIntensity = 0, magEmpty = false) {
      const att = distanceAttenuation(distance, COMBAT_SFX_TUNE.shotMaxDistance);
      if (att <= 0) return;
      const jitter = COMBAT_SFX_TUNE.shotJitterMin + Math.random() * COMBAT_SFX_TUNE.shotJitterSpan;
      if (weapon === 'shotgun') {
        noise(0.18, 0.34 * att, 650 * jitter);
        tone(140 * jitter, 38, 0.14, 0.28 * att, 'sawtooth');
      } else if (weapon === 'smg') {
        noise(0.07, 0.18 * att, 1800 * jitter);
        tone(290 * jitter, 95, 0.06, 0.12 * att, 'square');
      } else if (weapon === 'sniper') {
        noise(0.16, 0.36 * att, 950 * jitter);
        tone(170 * jitter, 42, 0.16, 0.3 * att, 'sawtooth');
      } else {
        noise(0.11, 0.24 * att, 1150 * jitter);
        tone(210 * jitter, 62, 0.1, 0.2 * att, 'sawtooth');
      }
      if (distance <= 1 && lowAmmoIntensity > 0) {
        const lvl = Math.min(1, lowAmmoIntensity);
        const pingFreq = COMBAT_SFX_TUNE.lowAmmoFreqMin + (COMBAT_SFX_TUNE.lowAmmoFreqMax - COMBAT_SFX_TUNE.lowAmmoFreqMin) * lvl;
        const pingVol = COMBAT_SFX_TUNE.lowAmmoVolMin + (COMBAT_SFX_TUNE.lowAmmoVolMax - COMBAT_SFX_TUNE.lowAmmoVolMin) * lvl;
        tone(pingFreq, pingFreq * COMBAT_SFX_TUNE.lowAmmoFreqDropShare, COMBAT_SFX_TUNE.lowAmmoDur, pingVol, 'triangle', 0);
        noise(COMBAT_SFX_TUNE.lowAmmoDur, pingVol * COMBAT_SFX_TUNE.lowAmmoNoiseVolScale, COMBAT_SFX_TUNE.lowAmmoNoiseCutoff, 0);
        if (magEmpty) {
          noise(COMBAT_SFX_TUNE.boltLockDur, COMBAT_SFX_TUNE.boltLockVol * 0.75, COMBAT_SFX_TUNE.boltLockNoiseCutoff, COMBAT_SFX_TUNE.boltLockDelay);
          tone(COMBAT_SFX_TUNE.boltLockFreqA, COMBAT_SFX_TUNE.boltLockFreqB, COMBAT_SFX_TUNE.boltLockDur, COMBAT_SFX_TUNE.boltLockVol, 'square', COMBAT_SFX_TUNE.boltLockDelay);
        }
      }
    },
    playHit(headshot, kill) {
      if (kill) {
        tone(880, 1320, 0.11, 0.2, 'sine');
        tone(1320, 1760, 0.14, 0.14, 'triangle', 0.06);
      } else if (headshot) {
        tone(1280, 820, 0.08, 0.18, 'triangle');
        tone(
          COMBAT_SFX_TUNE.headshotDinkFreqA,
          COMBAT_SFX_TUNE.headshotDinkFreqB,
          COMBAT_SFX_TUNE.headshotDinkDur,
          COMBAT_SFX_TUNE.headshotDinkVol,
          'sine',
          0.02,
        );
      } else {
        tone(640, 390, 0.06, 0.13, 'sine');
      }
    },
    playShieldBreak() {
      noise(0.18, 0.28, 3400);
      tone(1520, 420, 0.18, 0.2, 'sawtooth');
    },
    playVehicleHit() {
      noise(0.06, 0.2, 2200);
      tone(480, 180, 0.07, 0.16, 'square');
    },
    playExplosion(distance = 0) {
      const att = distanceAttenuation(distance, COMBAT_SFX_TUNE.explosionMaxDistance);
      if (att <= 0) return;
      const frac = Math.min(1, Math.max(0, distance) / COMBAT_SFX_TUNE.explosionMaxDistance);
      const cutoff =
        COMBAT_SFX_TUNE.explosionNoiseCutoffNear +
        (COMBAT_SFX_TUNE.explosionNoiseCutoffFar - COMBAT_SFX_TUNE.explosionNoiseCutoffNear) * frac;
      noise(COMBAT_SFX_TUNE.explosionNoiseDur, COMBAT_SFX_TUNE.explosionNoiseVol * att, cutoff);
      tone(
        COMBAT_SFX_TUNE.explosionToneFreqA,
        COMBAT_SFX_TUNE.explosionToneFreqB,
        COMBAT_SFX_TUNE.explosionToneDur,
        COMBAT_SFX_TUNE.explosionToneVol * att,
        'sawtooth',
      );
    },
    playPlayerHit() {
      noise(0.12, 0.28, 520);
      tone(150, 52, 0.14, 0.24, 'triangle');
    },
    playReload(duration) {
      const magIn = Math.max(0.35, duration * 0.62);
      const bolt = Math.max(0.55, duration * 0.82);
      noise(0.05, 0.14, 1800, 0.08);
      tone(340, 210, 0.05, 0.1, 'square', 0.08);
      noise(0.06, 0.18, 1200, magIn);
      tone(220, 380, 0.06, 0.14, 'triangle', magIn);
      noise(0.07, 0.16, 2600, bolt);
      tone(480, 660, 0.06, 0.12, 'square', bolt);
    },
    playDryFire() {
      noise(COMBAT_SFX_TUNE.dryFireDur, COMBAT_SFX_TUNE.dryFireVol * 0.75, COMBAT_SFX_TUNE.dryFireNoiseCutoff);
      tone(COMBAT_SFX_TUNE.dryFireFreqA, COMBAT_SFX_TUNE.dryFireFreqB, COMBAT_SFX_TUNE.dryFireDur, COMBAT_SFX_TUNE.dryFireVol, 'square');
    },
    playPickup() {
      const now = performance.now();
      if (now - lastPickupMs < COMBAT_SFX_TUNE.pickupMinIntervalMs) return;
      lastPickupMs = now;
      tone(COMBAT_SFX_TUNE.pickupFreqA, COMBAT_SFX_TUNE.pickupFreqB, COMBAT_SFX_TUNE.pickupDur, COMBAT_SFX_TUNE.pickupVol, 'triangle', 0);
      tone(
        COMBAT_SFX_TUNE.pickupFreqB,
        COMBAT_SFX_TUNE.pickupFreqB * 1.25,
        COMBAT_SFX_TUNE.pickupDur,
        COMBAT_SFX_TUNE.pickupVol * 0.8,
        'sine',
        COMBAT_SFX_TUNE.pickupSecondDelay,
      );
    },
    playChest() {
      tone(523, 784, 0.18, 0.14, 'triangle');
      tone(659, 1046, 0.24, 0.11, 'sine');
    },
    playDoor(open) {
      if (open) {
        noise(COMBAT_SFX_TUNE.doorOpenLatchDur, COMBAT_SFX_TUNE.doorOpenLatchVol, COMBAT_SFX_TUNE.doorOpenLatchCutoff, 0);
        tone(COMBAT_SFX_TUNE.doorOpenLatchFreqA, COMBAT_SFX_TUNE.doorOpenLatchFreqB, COMBAT_SFX_TUNE.doorOpenLatchDur, COMBAT_SFX_TUNE.doorOpenLatchVol * 0.75, 'square', 0);
        tone(COMBAT_SFX_TUNE.doorOpenSwingFreqA, COMBAT_SFX_TUNE.doorOpenSwingFreqB, COMBAT_SFX_TUNE.doorOpenSwingDur, COMBAT_SFX_TUNE.doorOpenSwingVol, 'triangle', COMBAT_SFX_TUNE.doorOpenSwingDelay);
      } else {
        noise(COMBAT_SFX_TUNE.doorCloseLatchDur, COMBAT_SFX_TUNE.doorCloseLatchVol, COMBAT_SFX_TUNE.doorCloseLatchCutoff, 0);
        noise(COMBAT_SFX_TUNE.doorCloseThudDur, COMBAT_SFX_TUNE.doorCloseThudVol, COMBAT_SFX_TUNE.doorCloseThudCutoff, COMBAT_SFX_TUNE.doorCloseThudDelay);
        tone(COMBAT_SFX_TUNE.doorCloseThudFreqA, COMBAT_SFX_TUNE.doorCloseThudFreqB, COMBAT_SFX_TUNE.doorCloseThudDur, COMBAT_SFX_TUNE.doorCloseThudVol, 'sine', COMBAT_SFX_TUNE.doorCloseThudDelay);
      }
    },
    playHammer(hit) {
      noise(0.08, hit ? 0.26 : 0.12, hit ? 920 : 1400);
      tone(hit ? 220 : 170, 58, 0.1, hit ? 0.22 : 0.1, 'triangle');
    },
    playBuild() {
      noise(0.07, 0.16, 700);
      tone(260, 120, 0.07, 0.14, 'triangle');
    },
    playStreak(streak) {
      const steps = Math.min(COMBAT_SFX_TUNE.streakMaxStep, Math.max(0, streak - 2));
      const root = COMBAT_SFX_TUNE.streakBaseFreq * (COMBAT_SFX_TUNE.streakStepSemitone ** steps);
      tone(root, root * 1.25, COMBAT_SFX_TUNE.streakNoteDur, COMBAT_SFX_TUNE.streakVol, 'triangle', 0);
      tone(root * 1.25, root * 1.5, COMBAT_SFX_TUNE.streakNoteDur, COMBAT_SFX_TUNE.streakVol, 'triangle', 0.07);
      tone(root * 1.5, root * 2, COMBAT_SFX_TUNE.streakNoteDur * 1.4, COMBAT_SFX_TUNE.streakVol * 0.9, 'sine', 0.14);
    },
    playHeartbeat(intensity) {
      const clamped = Math.max(0.15, Math.min(1, intensity));
      const vol = COMBAT_SFX_TUNE.heartbeatBaseVol * clamped;
      tone(COMBAT_SFX_TUNE.heartbeatFreqA, COMBAT_SFX_TUNE.heartbeatFreqB, COMBAT_SFX_TUNE.heartbeatDur, vol, 'sine', 0);
      tone(
        COMBAT_SFX_TUNE.heartbeatFreqA * 0.9,
        COMBAT_SFX_TUNE.heartbeatFreqB,
        COMBAT_SFX_TUNE.heartbeatDur * 0.9,
        vol * 0.72,
        'sine',
        COMBAT_SFX_TUNE.heartbeatSecondDelay,
      );
    },
    playHealComplete() {
      tone(COMBAT_SFX_TUNE.healFreqA, COMBAT_SFX_TUNE.healFreqB, COMBAT_SFX_TUNE.healDur, COMBAT_SFX_TUNE.healVol, 'sine', 0);
      tone(COMBAT_SFX_TUNE.healFreqB, COMBAT_SFX_TUNE.healFreqB * 1.25, COMBAT_SFX_TUNE.healDur, COMBAT_SFX_TUNE.healVol * 0.85, 'triangle', 0.09);
    },
    playRadarFlash() {
      noise(COMBAT_SFX_TUNE.radarShutterDur, COMBAT_SFX_TUNE.radarShutterVol, COMBAT_SFX_TUNE.radarShutterCutoff, 0);
      tone(COMBAT_SFX_TUNE.radarPingFreqA, COMBAT_SFX_TUNE.radarPingFreqB, COMBAT_SFX_TUNE.radarPingDur, COMBAT_SFX_TUNE.radarPingVol, 'sine', COMBAT_SFX_TUNE.radarPingDelay);
      tone(
        COMBAT_SFX_TUNE.radarPingFreqB,
        COMBAT_SFX_TUNE.radarPingFreqB * 1.25,
        COMBAT_SFX_TUNE.radarPingDur,
        COMBAT_SFX_TUNE.radarPingVol * 0.8,
        'triangle',
        COMBAT_SFX_TUNE.radarPingDelay * 2.4,
      );
    },
    playNearMiss(combo) {
      const steps = Math.max(0, Math.min(COMBAT_SFX_TUNE.streakMaxStep, combo - 1));
      const freq = COMBAT_SFX_TUNE.nearMissBaseFreq * (COMBAT_SFX_TUNE.nearMissStepRatio ** steps);
      noise(COMBAT_SFX_TUNE.nearMissWhooshDur, COMBAT_SFX_TUNE.nearMissWhooshVol, COMBAT_SFX_TUNE.nearMissWhooshCutoff, 0);
      tone(freq, freq * 1.33, COMBAT_SFX_TUNE.nearMissChimeDur, COMBAT_SFX_TUNE.nearMissChimeVol, 'triangle', COMBAT_SFX_TUNE.nearMissChimeDelay);
    },
    playDriftZone(stars) {
      const root = COMBAT_SFX_TUNE.driftZoneBaseFreq * (COMBAT_SFX_TUNE.driftZoneStepRatio ** stars);
      tone(root, root * 1.25, COMBAT_SFX_TUNE.driftZoneDur, COMBAT_SFX_TUNE.driftZoneVol, 'triangle', 0);
      if (stars >= 1) {
        tone(root * 1.25, root * 1.5, COMBAT_SFX_TUNE.driftZoneDur, COMBAT_SFX_TUNE.driftZoneVol * 0.9, 'sine', COMBAT_SFX_TUNE.driftZoneDelay);
      }
      if (stars >= 2) {
        tone(root * 1.5, root * 2, COMBAT_SFX_TUNE.driftZoneDur * 1.3, COMBAT_SFX_TUNE.driftZoneVol * 0.85, 'sine', COMBAT_SFX_TUNE.driftZoneDelay * 2);
      }
    },
    playPursuitEscaped(level) {
      const clamped = Math.max(1, Math.min(5, Math.round(level)));
      const root = COMBAT_SFX_TUNE.escapeBaseFreq * (COMBAT_SFX_TUNE.escapeStepRatio ** (clamped - 1));
      tone(root, root * 1.25, COMBAT_SFX_TUNE.escapeDur, COMBAT_SFX_TUNE.escapeVol, 'triangle', 0);
      tone(root * 1.25, root * 1.5, COMBAT_SFX_TUNE.escapeDur, COMBAT_SFX_TUNE.escapeVol * 0.9, 'sine', COMBAT_SFX_TUNE.escapeDelay);
      tone(root * 1.5, root * 2, COMBAT_SFX_TUNE.escapeDur * 1.35, COMBAT_SFX_TUNE.escapeVol * 0.85, 'sine', COMBAT_SFX_TUNE.escapeDelay * 2);
    },
    playBountyClaimed() {
      tone(COMBAT_SFX_TUNE.bountyFreqA, COMBAT_SFX_TUNE.bountyFreqB, COMBAT_SFX_TUNE.bountyDur, COMBAT_SFX_TUNE.bountyVol, 'triangle', 0);
      tone(COMBAT_SFX_TUNE.bountyFreqB, COMBAT_SFX_TUNE.bountyFreqC, COMBAT_SFX_TUNE.bountyDur, COMBAT_SFX_TUNE.bountyVol * 0.95, 'triangle', COMBAT_SFX_TUNE.bountyDelay);
      tone(COMBAT_SFX_TUNE.bountyFreqC, COMBAT_SFX_TUNE.bountyFreqC * 1.25, COMBAT_SFX_TUNE.bountyDur * 1.4, COMBAT_SFX_TUNE.bountyVol * 0.85, 'sine', COMBAT_SFX_TUNE.bountyDelay * 2);
    },
    playFootstep(surface, sprinting, crouched) {
      const scale = sprinting ? COMBAT_SFX_TUNE.stepSprintScale : crouched ? COMBAT_SFX_TUNE.stepCrouchScale : 1;
      const vol = COMBAT_SFX_TUNE.stepBaseVol * scale;
      const cutoff = surface === 'sand'
        ? COMBAT_SFX_TUNE.stepSandCutoff
        : surface === 'water'
          ? COMBAT_SFX_TUNE.stepWaterCutoff
          : surface === 'grass'
            ? COMBAT_SFX_TUNE.stepGrassCutoff
            : COMBAT_SFX_TUNE.stepRoadCutoff;
      const jitter = COMBAT_SFX_TUNE.stepJitterMin + Math.random() * COMBAT_SFX_TUNE.stepJitterSpan;
      noise(COMBAT_SFX_TUNE.stepDur, vol, cutoff * jitter);
      if (surface === 'road') {
        tone(
          COMBAT_SFX_TUNE.stepRoadToneA * jitter,
          COMBAT_SFX_TUNE.stepRoadToneB,
          COMBAT_SFX_TUNE.stepDur * COMBAT_SFX_TUNE.stepRoadToneDurScale,
          vol * COMBAT_SFX_TUNE.stepRoadToneVolScale,
          'triangle',
        );
      }
    },
    playJump() {
      noise(COMBAT_SFX_TUNE.jumpNoiseDur, COMBAT_SFX_TUNE.jumpVol * COMBAT_SFX_TUNE.jumpNoiseVolScale, COMBAT_SFX_TUNE.jumpNoiseCutoff);
      tone(COMBAT_SFX_TUNE.jumpFreqA, COMBAT_SFX_TUNE.jumpFreqB, COMBAT_SFX_TUNE.jumpDur, COMBAT_SFX_TUNE.jumpVol, 'sine');
    },
    playLand(intensity) {
      const clamped = Math.max(COMBAT_SFX_TUNE.landMinIntensity, Math.min(1, intensity));
      const vol = COMBAT_SFX_TUNE.landBaseVol * clamped;
      noise(COMBAT_SFX_TUNE.landDur, vol * COMBAT_SFX_TUNE.landNoiseVolScale, COMBAT_SFX_TUNE.landNoiseCutoff);
      tone(COMBAT_SFX_TUNE.landFreqA, COMBAT_SFX_TUNE.landFreqB, COMBAT_SFX_TUNE.landDur, vol, 'triangle');
    },
    playSlide() {
      noise(COMBAT_SFX_TUNE.slideDur, COMBAT_SFX_TUNE.slideVol, COMBAT_SFX_TUNE.slideCutoff);
      tone(
        COMBAT_SFX_TUNE.slideToneA,
        COMBAT_SFX_TUNE.slideToneB,
        COMBAT_SFX_TUNE.slideDur * COMBAT_SFX_TUNE.slideToneDurScale,
        COMBAT_SFX_TUNE.slideVol * COMBAT_SFX_TUNE.slideToneVolScale,
        'triangle',
      );
    },
    playMantle() {
      noise(COMBAT_SFX_TUNE.mantleDur, COMBAT_SFX_TUNE.mantleVol, COMBAT_SFX_TUNE.mantleCutoffA, 0);
      tone(
        COMBAT_SFX_TUNE.mantleToneA,
        COMBAT_SFX_TUNE.mantleToneB,
        COMBAT_SFX_TUNE.mantleDur,
        COMBAT_SFX_TUNE.mantleVol * COMBAT_SFX_TUNE.mantleToneVolScale,
        'triangle',
        0,
      );
      noise(
        COMBAT_SFX_TUNE.mantleDur * COMBAT_SFX_TUNE.mantleSecondDurScale,
        COMBAT_SFX_TUNE.mantleVol * COMBAT_SFX_TUNE.mantleSecondVolScale,
        COMBAT_SFX_TUNE.mantleCutoffB,
        COMBAT_SFX_TUNE.mantleSecondDelay,
      );
    },
    playWeaponDraw(weapon) {
      if (weapon === 'shotgun') {
        noise(COMBAT_SFX_TUNE.drawShotgunNoiseADur, COMBAT_SFX_TUNE.drawVol, COMBAT_SFX_TUNE.drawShotgunCutoffA, 0);
        tone(COMBAT_SFX_TUNE.drawShotgunToneA1, COMBAT_SFX_TUNE.drawShotgunToneA2, COMBAT_SFX_TUNE.drawShotgunToneADur, COMBAT_SFX_TUNE.drawVol, 'square', 0);
        noise(
          COMBAT_SFX_TUNE.drawShotgunNoiseBDur,
          COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawShotgunVolBScale,
          COMBAT_SFX_TUNE.drawShotgunCutoffB,
          COMBAT_SFX_TUNE.drawShotgunDelayB,
        );
        tone(
          COMBAT_SFX_TUNE.drawShotgunToneB1,
          COMBAT_SFX_TUNE.drawShotgunToneB2,
          COMBAT_SFX_TUNE.drawShotgunToneADur,
          COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawShotgunToneBVolScale,
          'triangle',
          COMBAT_SFX_TUNE.drawShotgunDelayB,
        );
      } else if (weapon === 'sniper') {
        noise(COMBAT_SFX_TUNE.drawSniperNoiseDur, COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawSniperVolScale, COMBAT_SFX_TUNE.drawSniperCutoff, 0);
        tone(COMBAT_SFX_TUNE.drawSniperToneA, COMBAT_SFX_TUNE.drawSniperToneB, COMBAT_SFX_TUNE.drawSniperToneDur, COMBAT_SFX_TUNE.drawVol, 'triangle', COMBAT_SFX_TUNE.drawSniperToneDelay);
      } else if (weapon === 'smg') {
        noise(COMBAT_SFX_TUNE.drawSmgDur, COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawSmgVolScale, COMBAT_SFX_TUNE.drawSmgCutoff, 0);
        tone(COMBAT_SFX_TUNE.drawSmgToneA, COMBAT_SFX_TUNE.drawSmgToneB, COMBAT_SFX_TUNE.drawSmgDur, COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawSmgToneVolScale, 'square', 0);
      } else {
        noise(COMBAT_SFX_TUNE.drawArDur, COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawArVolScale, COMBAT_SFX_TUNE.drawArCutoff, 0);
        tone(COMBAT_SFX_TUNE.drawArToneA, COMBAT_SFX_TUNE.drawArToneB, COMBAT_SFX_TUNE.drawArDur, COMBAT_SFX_TUNE.drawVol * COMBAT_SFX_TUNE.drawArToneVolScale, 'triangle', COMBAT_SFX_TUNE.drawArToneDelay);
      }
    },
    playNitroReady() {
      tone(COMBAT_SFX_TUNE.nitroReadyFreqA, COMBAT_SFX_TUNE.nitroReadyFreqB, COMBAT_SFX_TUNE.nitroReadyDur, COMBAT_SFX_TUNE.nitroReadyVol, 'sine', 0);
      tone(
        COMBAT_SFX_TUNE.nitroReadyFreqB,
        COMBAT_SFX_TUNE.nitroReadyFreqC,
        COMBAT_SFX_TUNE.nitroReadyDur,
        COMBAT_SFX_TUNE.nitroReadyVol * COMBAT_SFX_TUNE.nitroReadySecondVolScale,
        'triangle',
        COMBAT_SFX_TUNE.nitroReadyDelay,
      );
    },
    playDriftMilestone(tier) {
      const root = COMBAT_SFX_TUNE.driftMilestoneBaseFreq * (COMBAT_SFX_TUNE.driftMilestoneStepRatio ** (tier - 1));
      tone(root, root * COMBAT_SFX_TUNE.driftMilestoneIntervalA, COMBAT_SFX_TUNE.driftMilestoneDur, COMBAT_SFX_TUNE.driftMilestoneVol, 'triangle', 0);
      tone(
        root * COMBAT_SFX_TUNE.driftMilestoneIntervalA,
        root * COMBAT_SFX_TUNE.driftMilestoneIntervalB,
        COMBAT_SFX_TUNE.driftMilestoneDur,
        COMBAT_SFX_TUNE.driftMilestoneVol * COMBAT_SFX_TUNE.driftMilestoneSecondVolScale,
        'sine',
        COMBAT_SFX_TUNE.driftMilestoneDelay,
      );
      if (tier >= 2) {
        tone(
          root * COMBAT_SFX_TUNE.driftMilestoneIntervalB,
          root * COMBAT_SFX_TUNE.driftMilestoneIntervalC,
          COMBAT_SFX_TUNE.driftMilestoneDur * COMBAT_SFX_TUNE.driftMilestoneTailScale,
          COMBAT_SFX_TUNE.driftMilestoneVol * COMBAT_SFX_TUNE.driftMilestoneThirdVolScale,
          'sine',
          COMBAT_SFX_TUNE.driftMilestoneDelay * 2,
        );
      }
    },
    playChassisCritical() {
      tone(COMBAT_SFX_TUNE.chassisWarnFreqA, COMBAT_SFX_TUNE.chassisWarnFreqB, COMBAT_SFX_TUNE.chassisWarnDur, COMBAT_SFX_TUNE.chassisWarnVol, 'square', 0);
      tone(COMBAT_SFX_TUNE.chassisWarnFreqA, COMBAT_SFX_TUNE.chassisWarnFreqB, COMBAT_SFX_TUNE.chassisWarnDur, COMBAT_SFX_TUNE.chassisWarnVol, 'square', COMBAT_SFX_TUNE.chassisWarnDelay);
    },
    playGarageRepair() {
      noise(COMBAT_SFX_TUNE.repairNoiseDur, COMBAT_SFX_TUNE.repairNoiseVol, COMBAT_SFX_TUNE.repairNoiseCutoff, 0);
      tone(COMBAT_SFX_TUNE.repairFreqA, COMBAT_SFX_TUNE.repairFreqB, COMBAT_SFX_TUNE.repairToneDur, COMBAT_SFX_TUNE.repairVol, 'triangle', COMBAT_SFX_TUNE.repairDelayA);
      tone(
        COMBAT_SFX_TUNE.repairFreqC,
        COMBAT_SFX_TUNE.repairFreqD,
        COMBAT_SFX_TUNE.repairToneDur,
        COMBAT_SFX_TUNE.repairVol * COMBAT_SFX_TUNE.repairSecondVolScale,
        'sine',
        COMBAT_SFX_TUNE.repairDelayB,
      );
    },
    playBulletImpact(surface, distance) {
      if (surface === 'flesh' || surface === 'shield') return;
      const att = distanceAttenuation(distance, COMBAT_SFX_TUNE.impactMaxDistance);
      if (att <= 0) return;
      const now = performance.now();
      if (now - lastImpactMs < COMBAT_SFX_TUNE.impactMinIntervalMs) return;
      lastImpactMs = now;
      const jitter = 0.92 + Math.random() * 0.16;
      if (surface === 'water') {
        noise(COMBAT_SFX_TUNE.impactWaterDur, COMBAT_SFX_TUNE.impactWaterVol * att, COMBAT_SFX_TUNE.impactWaterCutoff * jitter);
        tone(COMBAT_SFX_TUNE.impactWaterFreqA * jitter, COMBAT_SFX_TUNE.impactWaterFreqB, COMBAT_SFX_TUNE.impactWaterDur * 0.85, COMBAT_SFX_TUNE.impactWaterVol * 0.85 * att, 'sine');
      } else if (surface === 'metal') {
        noise(COMBAT_SFX_TUNE.impactMetalDur * 0.7, COMBAT_SFX_TUNE.impactMetalVol * att, COMBAT_SFX_TUNE.impactMetalCutoff * jitter);
        tone(COMBAT_SFX_TUNE.impactMetalFreqA * jitter, COMBAT_SFX_TUNE.impactMetalFreqB * jitter, COMBAT_SFX_TUNE.impactMetalDur, COMBAT_SFX_TUNE.impactMetalVol * 0.9 * att, 'triangle');
      } else if (surface === 'sand') {
        noise(COMBAT_SFX_TUNE.impactSandDur, COMBAT_SFX_TUNE.impactSandVol * att, COMBAT_SFX_TUNE.impactSandCutoff * jitter);
        tone(COMBAT_SFX_TUNE.impactSandFreqA * jitter, COMBAT_SFX_TUNE.impactSandFreqB, COMBAT_SFX_TUNE.impactSandDur, COMBAT_SFX_TUNE.impactSandVol * 0.85 * att, 'sine');
      } else if (surface === 'grass') {
        noise(COMBAT_SFX_TUNE.impactGrassDur, COMBAT_SFX_TUNE.impactGrassVol * att, COMBAT_SFX_TUNE.impactGrassCutoff * jitter);
        tone(COMBAT_SFX_TUNE.impactGrassFreqA * jitter, COMBAT_SFX_TUNE.impactGrassFreqB, COMBAT_SFX_TUNE.impactGrassDur, COMBAT_SFX_TUNE.impactGrassVol * 0.85 * att, 'triangle');
      } else if (surface === 'wood') {
        noise(COMBAT_SFX_TUNE.impactWoodDur, COMBAT_SFX_TUNE.impactWoodVol * att, COMBAT_SFX_TUNE.impactWoodCutoff * jitter);
        tone(COMBAT_SFX_TUNE.impactWoodFreqA * jitter, COMBAT_SFX_TUNE.impactWoodFreqB, COMBAT_SFX_TUNE.impactWoodDur, COMBAT_SFX_TUNE.impactWoodVol * 0.9 * att, 'triangle');
      } else {
        noise(COMBAT_SFX_TUNE.impactConcreteDur, COMBAT_SFX_TUNE.impactConcreteVol * att, COMBAT_SFX_TUNE.impactConcreteCutoff * jitter);
        tone(COMBAT_SFX_TUNE.impactConcreteFreqA * jitter, COMBAT_SFX_TUNE.impactConcreteFreqB, COMBAT_SFX_TUNE.impactConcreteDur, COMBAT_SFX_TUNE.impactConcreteVol * 0.75 * att, 'triangle');
      }
    },
    playShellClink(surface) {
      if (surface !== 'road') return;
      const now = performance.now();
      if (now - lastClinkMs < COMBAT_SFX_TUNE.shellClinkMinIntervalMs) return;
      lastClinkMs = now;
      const jitter = 0.94 + Math.random() * 0.14;
      tone(COMBAT_SFX_TUNE.shellClinkFreqA * jitter, COMBAT_SFX_TUNE.shellClinkFreqB * jitter, COMBAT_SFX_TUNE.shellClinkDur, COMBAT_SFX_TUNE.shellClinkVol, 'sine', 0);
      tone(COMBAT_SFX_TUNE.shellClinkFreqA * jitter * 1.05, COMBAT_SFX_TUNE.shellClinkFreqB * jitter, COMBAT_SFX_TUNE.shellClinkDur * 0.85, COMBAT_SFX_TUNE.shellClinkVol * 0.55, 'sine', COMBAT_SFX_TUNE.shellClinkBounceDelay);
    },
    playSuspensionThump(intensity, hardLanding = false) {
      if (!Number.isFinite(intensity) || intensity <= 0) return;
      const now = performance.now();
      if (now - lastThumpMs < COMBAT_SFX_TUNE.thumpMinIntervalMs) return;
      lastThumpMs = now;
      const lvl = Math.max(COMBAT_SFX_TUNE.landMinIntensity, Math.min(1, intensity));
      const dur = hardLanding ? COMBAT_SFX_TUNE.thumpHardDur : COMBAT_SFX_TUNE.thumpDur;
      const vol = COMBAT_SFX_TUNE.thumpBaseVol * lvl;
      const jitter = COMBAT_SFX_TUNE.stepJitterMin + Math.random() * COMBAT_SFX_TUNE.stepJitterSpan;
      tone(COMBAT_SFX_TUNE.thumpFreqA * jitter, COMBAT_SFX_TUNE.thumpFreqB, dur, vol, 'sine');
      noise(dur * COMBAT_SFX_TUNE.landNoiseVolScale, vol * COMBAT_SFX_TUNE.thumpNoiseVolScale, COMBAT_SFX_TUNE.thumpNoiseCutoff * jitter);
    },
  };
}
