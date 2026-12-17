import { DT } from '../../sim/clock.ts';
import { clamp, lerp, wrapAngle } from '../../sim/math.ts';
import { MOVE, type PlayerState, type RagdollState } from '../../sim/player.ts';
import type { Vehicle } from '../../sim/vehicles.ts';

export interface VehicleFramePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  ragdoll: RagdollState | null;
  rdElapsed: number;
  rdTimer: number;
  rdPitch: number;
  rdRoll: number;
  rdSpin: number;
}

const MAX_ACTOR_STEP = 4.0;
const MAX_VEHICLE_STEP = 6.0;

export interface ActorFrameTracker {
  capturePlayer(p: PlayerState): void;
  samplePlayer(p: PlayerState, alpha: number): PlayerState;
  captureVehicles(vehicles: readonly Vehicle[]): void;
  sampleVehicle(v: Vehicle, alpha: number): VehicleFramePose;
  captureHeroWheels(hero: Vehicle | null): void;
  sampleHeroWheel(hero: Vehicle, cornerIdx: number, alpha: number): number | undefined;
}

export function createActorFrameTracker(): ActorFrameTracker {
  const prevPlayers = new WeakMap<PlayerState, PlayerSnapshot>();
  const previews = new WeakMap<PlayerState, PlayerState>();
  const prevVehicles = new WeakMap<Vehicle, VehicleFramePose>();
  let trackedHero: Vehicle | null = null;
  const prevWheels = new Float32Array(4);
  let hasPrevWheels = false;

  const copyPreview = (existing: PlayerState | undefined, p: PlayerState): PlayerState => {
    if (!existing) {
      return { ...p, ragdoll: p.ragdoll ? { ...p.ragdoll } : null };
    }
    const existingRagdoll = existing.ragdoll;
    Object.assign(existing, p);
    if (p.ragdoll) {
      existing.ragdoll = existingRagdoll ? Object.assign(existingRagdoll, p.ragdoll) : { ...p.ragdoll };
    } else {
      existing.ragdoll = null;
    }
    return existing;
  };

  return {
    capturePlayer(p) {
      const rd = p.ragdoll;
      const existing = prevPlayers.get(p);
      if (existing) {
        existing.x = p.x;
        existing.y = p.y;
        existing.z = p.z;
        existing.vx = p.vx;
        existing.vy = p.vy;
        existing.vz = p.vz;
        existing.yaw = p.yaw;
        existing.pitch = p.pitch;
        existing.grounded = p.grounded;
        existing.ragdoll = rd;
        existing.rdElapsed = rd?.elapsed ?? 0;
        existing.rdTimer = rd?.timer ?? 0;
        existing.rdPitch = rd?.pitch ?? 0;
        existing.rdRoll = rd?.roll ?? 0;
        existing.rdSpin = rd?.spin ?? 0;
        return;
      }
      prevPlayers.set(p, {
        x: p.x,
        y: p.y,
        z: p.z,
        vx: p.vx,
        vy: p.vy,
        vz: p.vz,
        yaw: p.yaw,
        pitch: p.pitch,
        grounded: p.grounded,
        ragdoll: rd,
        rdElapsed: rd?.elapsed ?? 0,
        rdTimer: rd?.timer ?? 0,
        rdPitch: rd?.pitch ?? 0,
        rdRoll: rd?.roll ?? 0,
        rdSpin: rd?.spin ?? 0,
      });
    },

    samplePlayer(p, alpha) {
      if (p.mode.kind === 'driving') return p;
      const t = clamp(alpha, 0, 1);
      const prev = prevPlayers.get(p);
      if (!prev) {
        const rd = p.ragdoll;
        if (!rd || rd.elapsed > 0 || p.grounded) return p;
        const preview = copyPreview(previews.get(p), p);
        previews.set(p, preview);
        const before = DT * (1 - t);
        preview.x -= p.vx * before;
        preview.z -= p.vz * before;
        preview.y -= (p.vy - MOVE.gravity * DT) * before;
        return preview;
      }
      if (Math.hypot(p.x - prev.x, p.z - prev.z) > MAX_ACTOR_STEP || Math.abs(p.y - prev.y) > MAX_ACTOR_STEP) {
        return p;
      }
      const preview = copyPreview(previews.get(p), p);
      previews.set(p, preview);
      preview.x = lerp(prev.x, p.x, t);
      preview.y = lerp(prev.y, p.y, t);
      preview.z = lerp(prev.z, p.z, t);
      preview.vx = lerp(prev.vx, p.vx, t);
      preview.vy = lerp(prev.vy, p.vy, t);
      preview.vz = lerp(prev.vz, p.vz, t);
      preview.yaw = wrapAngle(prev.yaw + wrapAngle(p.yaw - prev.yaw) * t);
      preview.pitch = lerp(prev.pitch, p.pitch, t);
      const rd = p.ragdoll;
      const pose = preview.ragdoll;
      if (rd && pose) {
        if (prev.ragdoll === rd) {
          pose.elapsed = lerp(prev.rdElapsed, rd.elapsed, t);
          pose.timer = lerp(prev.rdTimer, rd.timer, t);
          pose.pitch = lerp(prev.rdPitch, rd.pitch, t);
          pose.spin = lerp(prev.rdSpin, rd.spin, t);
          pose.roll = wrapAngle(prev.rdRoll + wrapAngle(rd.roll - prev.rdRoll) * t);
          preview.grounded = t < 1 ? prev.grounded : p.grounded;
        } else if (rd.elapsed === 0 && !p.grounded) {
          const before = DT * (1 - t);
          preview.x = p.x - p.vx * before;
          preview.z = p.z - p.vz * before;
          preview.y = p.y - (p.vy - MOVE.gravity * DT) * before;
        }
      }
      return preview;
    },

    captureVehicles(vehicles) {
      for (const v of vehicles) {
        const existing = prevVehicles.get(v);
        if (existing) {
          existing.x = v.car.x;
          existing.y = v.air.y;
          existing.z = v.car.z;
          existing.yaw = v.car.yaw;
          existing.pitch = v.air.pitch;
          existing.roll = v.air.roll;
        } else {
          prevVehicles.set(v, {
            x: v.car.x,
            y: v.air.y,
            z: v.car.z,
            yaw: v.car.yaw,
            pitch: v.air.pitch,
            roll: v.air.roll,
          });
        }
      }
    },

    sampleVehicle(v, alpha) {
      const prev = prevVehicles.get(v);
      const t = clamp(alpha, 0, 1);
      if (!prev || Math.hypot(v.car.x - prev.x, v.car.z - prev.z) > MAX_VEHICLE_STEP || Math.abs(v.air.y - prev.y) > MAX_VEHICLE_STEP) {
        return { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll };
      }
      return {
        x: lerp(prev.x, v.car.x, t),
        y: lerp(prev.y, v.air.y, t),
        z: lerp(prev.z, v.car.z, t),
        yaw: prev.yaw + wrapAngle(v.car.yaw - prev.yaw) * t,
        pitch: lerp(prev.pitch, v.air.pitch, t),
        roll: prev.roll + wrapAngle(v.air.roll - prev.roll) * t,
      };
    },

    captureHeroWheels(hero) {
      if (!hero?.air.rapierOffsets) {
        trackedHero = hero;
        hasPrevWheels = false;
        return;
      }
      trackedHero = hero;
      for (let i = 0; i < 4; i++) prevWheels[i] = hero.air.rapierOffsets[i] ?? 0;
      hasPrevWheels = true;
    },

    sampleHeroWheel(hero, cornerIdx, alpha) {
      const curr = hero.air.rapierOffsets?.[cornerIdx];
      if (curr === undefined) return undefined;
      if (trackedHero !== hero || !hasPrevWheels) return curr;
      return lerp(prevWheels[cornerIdx] ?? curr, curr, clamp(alpha, 0, 1));
    },
  };
}
