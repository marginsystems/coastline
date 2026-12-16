import type { WeaponId } from '../../sim/weapons.ts';
import type { DoorStyle } from '../../sim/world/doors.ts';
import type { Surface } from '../../sim/world/world.ts';
import type { BulletSurface } from '../fx/ballistic-fx.ts';
import { COMBAT_SFX_TUNE } from './combat-sfx-tune.ts';
import { computeDistanceFilter, SPATIAL_AUDIO } from './spatial-audio.ts';

export { COMBAT_SFX_TUNE };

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
  playShot(weapon: WeaponId, distance: number, lowAmmoIntensity?: number, magEmpty?: boolean, pan?: number): void;
  playHit(headshot: boolean, kill: boolean): void;
  playShieldBreak(): void;
  playVehicleHit(): void;
  playExplosion(distance?: number, pan?: number): void;
  playPlayerHit(): void;
  playReload(duration: number): void;
  playDryFire(): void;
  playPickup(): void;
  playChest(): void;
  playDoor(open: boolean, style?: DoorStyle, barge?: boolean): void;
  playGlassShatter?(distance: number, pan?: number): void;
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
  playFootstep(surface: Surface, sprinting: boolean, crouched: boolean, sheltered?: boolean): void;
  playJump(): void;
  playLand(intensity: number): void;
  playSlide(): void;
  playMantle(): void;
  playWeaponDraw(weapon: WeaponId): void;
  playNitroReady(): void;
  playDriftMilestone(tier: 1 | 2 | 3): void;
  playChassisCritical(): void;
  playGarageRepair(): void;
  playBulletImpact?(surface: BulletSurface, distance: number, pan?: number): void;
  playShellClink?(surface: Surface): void;
  playSuspensionThump?(intensity: number, hardLanding?: boolean): void;
  playBulletWhiz?(proximity: number, pan: number, supersonic: boolean): void;
  triggerAdrenalineDuck?(strength: number): void;
  playPinPull?(): void;
  playGrenadeBounce?(distance: number, pan: number, speed: number): void;
  playSmokeHiss?(distance: number, pan: number): void;
  playEmpBlast?(distance: number, pan: number): void;
}

const THROWABLE_SFX = {
  pinFreqA: 1750,
  pinFreqB: 2680,
  pinDur: 0.055,
  pinVol: 0.24,
  bounceMaxDist: 45,
  bounceFreqA: 920,
  bounceFreqB: 420,
  bounceDur: 0.06,
  bounceVol: 0.26,
  smokeMaxDist: 65,
  smokeDur: 0.65,
  smokeCutoff: 2400,
  smokeVol: 0.34,
  empMaxDist: 90,
  empFreqA: 880,
  empFreqB: 72,
  empDur: 0.44,
  empVol: 0.48,
  empSparkFreqA: 2400,
  empSparkFreqB: 640,
  empSparkDur: 0.22,
} as const;

export function createCombatSfx(): CombatSfx {
  let ctx: AudioContext | null = null;
  let busFilter: BiquadFilterNode | null = null;
  let muted = false;
  let volume = 1;
  let lastPickupMs = -Infinity;
  let lastImpactMs = -Infinity;
  let lastClinkMs = -Infinity;
  let lastThumpMs = -Infinity;
  let lastWhizMs = -Infinity;

  const ensure = (): AudioContext | null => {
    if (muted || volume <= 0.001) return null;
    if (!ctx && typeof window !== 'undefined' && typeof window.AudioContext === 'function') {
      ctx = new window.AudioContext();
      busFilter = ctx.createBiquadFilter();
      busFilter.type = 'lowpass';
      busFilter.frequency.value = SPATIAL_AUDIO.openCutoffHz;
      busFilter.connect(ctx.destination);
    }
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  };

  const connectOut = (ac: AudioContext, node: AudioNode, pan: number, endSource: AudioScheduledSourceNode): void => {
    const dest = busFilter ?? ac.destination;
    if (Math.abs(pan) <= COMBAT_SFX_TUNE.panDeadzone || typeof ac.createStereoPanner !== 'function') {
      node.connect(dest);
      return;
    }
    const panner = ac.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(panner).connect(dest);
    endSource.onended = () => {
      node.disconnect();
      panner.disconnect();
    };
  };

  const tone = (freqA: number, freqB: number, dur: number, vol: number, type: OscillatorType = 'triangle', delay = 0, pan = 0): void => {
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
    osc.connect(gain);
    connectOut(ac, gain, pan, osc);
    osc.start(now);
    osc.stop(now + dur);
  };

  const noise = (dur: number, vol: number, cutoff: number, delay = 0, pan = 0, filterType: BiquadFilterType = 'bandpass'): void => {
    const ac = ensure();
    if (!ac) return;
    const samples = Math.max(256, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, samples, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / samples);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const filter = ac.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = cutoff;
    const gain = ac.createGain();
    const now = ac.currentTime + delay;
    gain.gain.setValueAtTime(Math.max(0.0001, vol * volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(filter).connect(gain);
    connectOut(ac, gain, pan, src);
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
    playShot(weapon, distance, lowAmmoIntensity = 0, magEmpty = false, pan = 0) {
      const att = distanceAttenuation(distance, COMBAT_SFX_TUNE.shotMaxDistance);
      if (att <= 0) return;
      const distFx = computeDistanceFilter(distance);
      const jitter = COMBAT_SFX_TUNE.shotJitterMin + Math.random() * COMBAT_SFX_TUNE.shotJitterSpan;
      if (weapon === 'shotgun') {
        noise(0.18, 0.34 * att, Math.min(650 * jitter, distFx.cutoffHz), 0, pan);
        tone(140 * jitter, 38, 0.14, 0.28 * att, 'sawtooth', 0, pan);
      } else if (weapon === 'smg') {
        noise(0.07, 0.18 * att, Math.min(1800 * jitter, distFx.cutoffHz), 0, pan);
        tone(290 * jitter, 95, 0.06, 0.12 * att, 'square', 0, pan);
      } else if (weapon === 'sniper') {
        noise(0.16, 0.36 * att, Math.min(950 * jitter, distFx.cutoffHz), 0, pan);
        tone(170 * jitter, 42, 0.16, 0.3 * att, 'sawtooth', 0, pan);
      } else {
        noise(0.11, 0.24 * att, Math.min(1150 * jitter, distFx.cutoffHz), 0, pan);
        tone(210 * jitter, 62, 0.1, 0.2 * att, 'sawtooth', 0, pan);
      }
      if (distFx.tailVol > 0) {
        const tailScale = weapon === 'sniper' || weapon === 'shotgun' ? 1.25 : weapon === 'smg' ? 0.65 : 1;
        noise(distFx.tailDur, distFx.tailVol * att * tailScale, distFx.tailCutoffHz, distFx.tailDelay, pan, 'lowpass');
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
    playExplosion(distance = 0, pan = 0) {
      const att = distanceAttenuation(distance, COMBAT_SFX_TUNE.explosionMaxDistance);
      if (att <= 0) return;
      const frac = Math.min(1, Math.max(0, distance) / COMBAT_SFX_TUNE.explosionMaxDistance);
      const cutoff =
        COMBAT_SFX_TUNE.explosionNoiseCutoffNear +
        (COMBAT_SFX_TUNE.explosionNoiseCutoffFar - COMBAT_SFX_TUNE.explosionNoiseCutoffNear) * frac;
      noise(COMBAT_SFX_TUNE.explosionNoiseDur, COMBAT_SFX_TUNE.explosionNoiseVol * att, cutoff, 0, pan);
      tone(
        COMBAT_SFX_TUNE.explosionToneFreqA,
        COMBAT_SFX_TUNE.explosionToneFreqB,
        COMBAT_SFX_TUNE.explosionToneDur,
        COMBAT_SFX_TUNE.explosionToneVol * att,
        'sawtooth',
        0,
        pan,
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
    playDoor(open, style, barge = false) {
      if (style === 'elevator') {
        tone(784, 784, 0.14, 0.13, 'sine', 0);
        tone(1046.5, 1046.5, 0.22, 0.12, 'sine', 0.11);
        return;
      }
      if (style === 'shutter') {
        noise(0.24, 0.16, open ? 1180 : 920, 0);
        tone(open ? 135 : 175, open ? 190 : 96, 0.22, 0.12, 'sawtooth', 0.01);
        noise(0.08, 0.18, 1750, 0.2);
        return;
      }
      if (style === 'glass') {
        noise(0.14, 0.1, open ? 2800 : 2100, 0);
        if (open) {
          tone(1180, 1480, 0.08, 0.065, 'sine', 0.02);
        } else {
          tone(420, 260, 0.07, 0.08, 'triangle', 0.06);
        }
        return;
      }
      if (style === 'metal') {
        if (barge) {
          noise(0.1, 0.28, 860, 0);
          tone(175, 58, 0.13, 0.24, 'square', 0);
        }
        noise(0.06, 0.17, 2200, 0);
        tone(open ? 310 : 220, open ? 165 : 72, 0.12, 0.16, 'triangle', 0.03);
        return;
      }
      if (barge) {
        noise(0.09, 0.26, 720, 0);
        tone(155, 52, 0.12, 0.24, 'triangle', 0);
        tone(220, 130, 0.1, 0.14, 'sawtooth', 0.025);
        return;
      }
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
    playGlassShatter(distance, pan = 0) {
      const att = distanceAttenuation(distance, 60);
      if (att <= 0) return;
      noise(0.16, 0.26 * att, 4800, 0, pan, 'highpass');
      noise(0.24, 0.18 * att, 3200, 0.035, pan, 'bandpass');
      tone(2950, 1720, 0.07, 0.11 * att, 'triangle', 0, pan);
      tone(4120, 2480, 0.09, 0.08 * att, 'sine', 0.028, pan);
      tone(2380, 1460, 0.11, 0.065 * att, 'sine', 0.072, pan);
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
    playFootstep(surface, sprinting, crouched, sheltered = false) {
      const scale = sprinting ? COMBAT_SFX_TUNE.stepSprintScale : crouched ? COMBAT_SFX_TUNE.stepCrouchScale : 1;
      const vol = COMBAT_SFX_TUNE.stepBaseVol * scale;
      const cutoff = sheltered
        ? 1220
        : surface === 'sand'
          ? COMBAT_SFX_TUNE.stepSandCutoff
          : surface === 'water'
            ? COMBAT_SFX_TUNE.stepWaterCutoff
            : surface === 'grass'
              ? COMBAT_SFX_TUNE.stepGrassCutoff
              : COMBAT_SFX_TUNE.stepRoadCutoff;
      const jitter = COMBAT_SFX_TUNE.stepJitterMin + Math.random() * COMBAT_SFX_TUNE.stepJitterSpan;
      noise(COMBAT_SFX_TUNE.stepDur, vol, cutoff * jitter);
      if (sheltered) {
        tone(148 * jitter, 76, COMBAT_SFX_TUNE.stepDur * 0.85, vol * 0.82, 'triangle');
        noise(COMBAT_SFX_TUNE.stepDur * 1.15, vol * 0.34, 1580 * jitter, 0.042);
      } else if (surface === 'road') {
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
    playBulletImpact(surface, distance, pan = 0) {
      if (surface === 'flesh' || surface === 'shield') return;
      const att = distanceAttenuation(distance, COMBAT_SFX_TUNE.impactMaxDistance);
      if (att <= 0) return;
      const now = performance.now();
      if (now - lastImpactMs < COMBAT_SFX_TUNE.impactMinIntervalMs) return;
      lastImpactMs = now;
      const jitter = 0.92 + Math.random() * 0.16;
      if (surface === 'water') {
        noise(COMBAT_SFX_TUNE.impactWaterDur, COMBAT_SFX_TUNE.impactWaterVol * att, COMBAT_SFX_TUNE.impactWaterCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.impactWaterFreqA * jitter, COMBAT_SFX_TUNE.impactWaterFreqB, COMBAT_SFX_TUNE.impactWaterDur * 0.85, COMBAT_SFX_TUNE.impactWaterVol * 0.85 * att, 'sine', 0, pan);
      } else if (surface === 'metal') {
        noise(COMBAT_SFX_TUNE.impactMetalDur * 0.7, COMBAT_SFX_TUNE.impactMetalVol * att, COMBAT_SFX_TUNE.impactMetalCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.impactMetalFreqA * jitter, COMBAT_SFX_TUNE.impactMetalFreqB * jitter, COMBAT_SFX_TUNE.impactMetalDur, COMBAT_SFX_TUNE.impactMetalVol * 0.9 * att, 'triangle', 0, pan);
      } else if (surface === 'sand') {
        noise(COMBAT_SFX_TUNE.impactSandDur, COMBAT_SFX_TUNE.impactSandVol * att, COMBAT_SFX_TUNE.impactSandCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.impactSandFreqA * jitter, COMBAT_SFX_TUNE.impactSandFreqB, COMBAT_SFX_TUNE.impactSandDur, COMBAT_SFX_TUNE.impactSandVol * 0.85 * att, 'sine', 0, pan);
      } else if (surface === 'grass') {
        noise(COMBAT_SFX_TUNE.impactGrassDur, COMBAT_SFX_TUNE.impactGrassVol * att, COMBAT_SFX_TUNE.impactGrassCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.impactGrassFreqA * jitter, COMBAT_SFX_TUNE.impactGrassFreqB, COMBAT_SFX_TUNE.impactGrassDur, COMBAT_SFX_TUNE.impactGrassVol * 0.85 * att, 'triangle', 0, pan);
      } else if (surface === 'wood') {
        noise(COMBAT_SFX_TUNE.impactWoodDur, COMBAT_SFX_TUNE.impactWoodVol * att, COMBAT_SFX_TUNE.impactWoodCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.impactWoodFreqA * jitter, COMBAT_SFX_TUNE.impactWoodFreqB, COMBAT_SFX_TUNE.impactWoodDur, COMBAT_SFX_TUNE.impactWoodVol * 0.9 * att, 'triangle', 0, pan);
      } else {
        noise(COMBAT_SFX_TUNE.impactConcreteDur, COMBAT_SFX_TUNE.impactConcreteVol * att, COMBAT_SFX_TUNE.impactConcreteCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.impactConcreteFreqA * jitter, COMBAT_SFX_TUNE.impactConcreteFreqB, COMBAT_SFX_TUNE.impactConcreteDur, COMBAT_SFX_TUNE.impactConcreteVol * 0.75 * att, 'triangle', 0, pan);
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
    playBulletWhiz(proximity, pan, supersonic) {
      if (!Number.isFinite(proximity) || proximity <= 0) return;
      const now = performance.now();
      if (now - lastWhizMs < COMBAT_SFX_TUNE.whizMinIntervalMs) return;
      lastWhizMs = now;
      const lvl = Math.min(1, proximity);
      const jitter = COMBAT_SFX_TUNE.stepJitterMin + Math.random() * COMBAT_SFX_TUNE.stepJitterSpan;
      if (supersonic) {
        noise(COMBAT_SFX_TUNE.whizCrackDur, COMBAT_SFX_TUNE.whizCrackVol * lvl, COMBAT_SFX_TUNE.whizCrackCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.whizCrackFreqA * jitter, COMBAT_SFX_TUNE.whizCrackFreqB, COMBAT_SFX_TUNE.whizCrackDur, COMBAT_SFX_TUNE.whizCrackVol * 0.7 * lvl, 'sawtooth', 0, pan);
        noise(COMBAT_SFX_TUNE.whizZipDur, COMBAT_SFX_TUNE.whizZipVol * lvl, COMBAT_SFX_TUNE.whizZipCutoff * jitter, COMBAT_SFX_TUNE.whizZipDelay, pan);
        tone(COMBAT_SFX_TUNE.whizZipFreqA * jitter, COMBAT_SFX_TUNE.whizZipFreqB, COMBAT_SFX_TUNE.whizZipDur, COMBAT_SFX_TUNE.whizZipVol * 0.65 * lvl, 'sine', COMBAT_SFX_TUNE.whizZipDelay, pan);
      } else {
        noise(COMBAT_SFX_TUNE.whizSubsonicDur, COMBAT_SFX_TUNE.whizSubsonicVol * lvl, COMBAT_SFX_TUNE.whizSubsonicCutoff * jitter, 0, pan);
        tone(COMBAT_SFX_TUNE.whizSubsonicFreqA * jitter, COMBAT_SFX_TUNE.whizSubsonicFreqB, COMBAT_SFX_TUNE.whizSubsonicDur, COMBAT_SFX_TUNE.whizSubsonicVol * 0.7 * lvl, 'triangle', 0, pan);
      }
    },
    triggerAdrenalineDuck(strength) {
      const ac = ensure();
      if (!ac || !busFilter || !Number.isFinite(strength) || strength <= 0) return;
      const s = Math.min(1, strength);
      const now = ac.currentTime;
      const target = SPATIAL_AUDIO.openCutoffHz + (SPATIAL_AUDIO.duckCutoffHz - SPATIAL_AUDIO.openCutoffHz) * s;
      busFilter.frequency.cancelScheduledValues(now);
      busFilter.frequency.setTargetAtTime(target, now, COMBAT_SFX_TUNE.duckAttackSeconds);
      busFilter.frequency.setTargetAtTime(SPATIAL_AUDIO.openCutoffHz, now + COMBAT_SFX_TUNE.duckHoldSeconds, SPATIAL_AUDIO.duckRecoverSeconds * COMBAT_SFX_TUNE.duckReleaseMultiplier);
    },
    playPinPull() {
      tone(THROWABLE_SFX.pinFreqA, THROWABLE_SFX.pinFreqB, THROWABLE_SFX.pinDur, THROWABLE_SFX.pinVol, 'triangle', 0);
      noise(0.04, 0.14, 3800, 0.015);
    },
    playGrenadeBounce(distance, pan, speed) {
      const att = distanceAttenuation(distance, THROWABLE_SFX.bounceMaxDist);
      if (att <= 0) return;
      const scale = Math.min(1, Math.max(0.25, speed / 12)) * att;
      tone(THROWABLE_SFX.bounceFreqA, THROWABLE_SFX.bounceFreqB, THROWABLE_SFX.bounceDur, THROWABLE_SFX.bounceVol * scale, 'triangle', 0, pan);
      noise(0.03, THROWABLE_SFX.bounceVol * 0.55 * scale, 2600, 0, pan);
    },
    playSmokeHiss(distance, pan) {
      const att = distanceAttenuation(distance, THROWABLE_SFX.smokeMaxDist);
      if (att <= 0) return;
      noise(THROWABLE_SFX.smokeDur, THROWABLE_SFX.smokeVol * att, THROWABLE_SFX.smokeCutoff, 0, pan);
      tone(340, 180, 0.12, 0.18 * att, 'sine', 0, pan);
    },
    playEmpBlast(distance, pan) {
      const att = distanceAttenuation(distance, THROWABLE_SFX.empMaxDist);
      if (att <= 0) return;
      tone(THROWABLE_SFX.empFreqA, THROWABLE_SFX.empFreqB, THROWABLE_SFX.empDur, THROWABLE_SFX.empVol * att, 'sawtooth', 0, pan);
      tone(THROWABLE_SFX.empSparkFreqA, THROWABLE_SFX.empSparkFreqB, THROWABLE_SFX.empSparkDur, THROWABLE_SFX.empVol * 0.55 * att, 'sine', 0.03, pan);
      noise(0.26, THROWABLE_SFX.empVol * 0.6 * att, 3400, 0, pan);
    },
  };
}
