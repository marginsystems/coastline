import { roadYaw, ROAD_MOTION } from '../sim/road-motion.ts';
import { clamp, wrapAngle } from '../sim/math.ts';

export const REMOTE_INTERP = {
  minSampleDt: 0.025,
  maxSampleDt: 0.55,
  defaultSampleDt: 0.06,
  serverTickHalfSec: 0.025,
  leadRttShare: 0.80,
  maxDriveLeadSec: 0.24,
  maxFootLeadSec: 0.12,
  maxDriveExtrapSec: 0.36,
  maxFootExtrapSec: 0.16,
  extrapDecayRate: 3.2,
  yawRateDecayRate: 2.6,
  maxYawRate: 3.2,
  yawRateSmooth: 0.45,
  steerWeight: 0.35,
  maxSteerCorrection: 0.45,
  driveHeadingBlend: 0.55,
  driveSpringOmega: 10.5,
  footSpringOmega: 13.5,
  yawSpringRate: 12.0,
  minSnapDist: 16,
  snapSpeedFactor: 0.65,
  maxSnapDist: 44,
  snapDy: 4.0,
  maxTrackSpeed: 95,
  minTurnRate: 1e-3,
  minDt: 1e-4,
  minRollingSpeed: 1.5,
  stopSpeedEps: 0.25,
  brakeDecelMps2: 5.0,
  brakeMinSpeed: 2.5,
  brakeHoldSec: 0.28,
} as const;

export interface RemoteInterpSample {
  readonly steer?: number;
  readonly wheelbase?: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly driving: boolean;
  readonly alive: boolean;
  readonly seq: number;
  readonly serverTimeMs: number;
  readonly recvTimeMs: number;
}

export interface RemoteInterpOutput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly vx: number;
  readonly vz: number;
  readonly snapped: boolean;
  readonly braking: boolean;
}

export interface RemoteInterpTrack {
  lastSeq: number;
  lastServerTimeMs: number;
  lastRecvTimeMs: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  anchorYaw: number;
  anchorSpeed: number;
  anchorDriving: boolean;
  anchorAlive: boolean;
  estVx: number;
  estVy: number;
  estVz: number;
  estYawRate: number;
  brakeHoldSec: number;
  renderX: number;
  renderY: number;
  renderZ: number;
  renderYaw: number;
  renderVx: number;
  renderVy: number;
  renderVz: number;
}

export function createRemoteInterpTrack(sample: RemoteInterpSample): RemoteInterpTrack {
  const vx = sample.driving ? Math.sin(sample.yaw) * sample.speed : 0;
  const vz = sample.driving ? Math.cos(sample.yaw) * sample.speed : 0;
  return {
    lastSeq: sample.seq,
    lastServerTimeMs: sample.serverTimeMs,
    lastRecvTimeMs: sample.recvTimeMs,
    anchorX: sample.x,
    anchorY: sample.y,
    anchorZ: sample.z,
    anchorYaw: sample.yaw,
    anchorSpeed: sample.speed,
    anchorDriving: sample.driving,
    anchorAlive: sample.alive,
    estVx: vx,
    estVy: 0,
    estVz: vz,
    estYawRate: 0,
    brakeHoldSec: 0,
    renderX: sample.x,
    renderY: sample.y,
    renderZ: sample.z,
    renderYaw: sample.yaw,
    renderVx: vx,
    renderVy: 0,
    renderVz: vz,
  };
}

function advanceArc(
  x0: number,
  z0: number,
  yaw0: number,
  vx0: number,
  vz0: number,
  yawRate: number,
  t: number,
): { readonly x: number; readonly z: number; readonly yaw: number; readonly vx: number; readonly vz: number } {
  if (t <= 0) return { x: x0, z: z0, yaw: yaw0, vx: vx0, vz: vz0 };
  const w = yawRate;
  const theta = w * t;
  if (Math.abs(theta) < REMOTE_INTERP.minTurnRate) {
    return {
      x: x0 + vx0 * t,
      z: z0 + vz0 * t,
      yaw: wrapAngle(yaw0 + theta),
      vx: vx0,
      vz: vz0,
    };
  }
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const s = sinT / w;
  const c = (1 - cosT) / w;
  return {
    x: x0 + vx0 * s + vz0 * c,
    z: z0 + vz0 * s - vx0 * c,
    yaw: wrapAngle(yaw0 + theta),
    vx: vx0 * cosT + vz0 * sinT,
    vz: vz0 * cosT - vx0 * sinT,
  };
}

function dampSpring1D(
  pos: number,
  vel: number,
  targetPos: number,
  targetVel: number,
  omega: number,
  dt: number,
): { readonly pos: number; readonly vel: number } {
  const err = pos - (targetPos - targetVel * dt);
  const errVel = vel - targetVel;
  const decay = Math.exp(-omega * dt);
  const c2 = errVel + omega * err;
  const nextErr = (err + c2 * dt) * decay;
  const nextErrVel = (errVel - omega * c2 * dt) * decay;
  return {
    pos: targetPos + nextErr,
    vel: targetVel + nextErrVel,
  };
}

function softExtrapSeconds(rawAgeSec: number, maxExtrapSec: number): number {
  if (rawAgeSec <= 0) return 0;
  const linearCap = maxExtrapSec * 0.65;
  if (rawAgeSec <= linearCap) return rawAgeSec;
  const extra = rawAgeSec - linearCap;
  const tail = maxExtrapSec - linearCap;
  return linearCap + tail * (1 - Math.exp((-extra * REMOTE_INTERP.extrapDecayRate) / Math.max(0.01, tail)));
}

export function stepRemoteInterp(
  track: RemoteInterpTrack,
  sample: RemoteInterpSample,
  nowMs: number,
  dt: number,
  rttMs: number,
): RemoteInterpOutput {
  const safeDt = Math.max(REMOTE_INTERP.minDt, dt);
  const respawned = !track.anchorAlive && sample.alive;
  const modeChanged = track.anchorDriving !== sample.driving;

  if (sample.seq !== track.lastSeq) {
    const rawServerDt = sample.serverTimeMs > 0 && track.lastServerTimeMs > 0
      ? (sample.serverTimeMs - track.lastServerTimeMs) / 1000
      : (sample.recvTimeMs - track.lastRecvTimeMs) / 1000;
    const sampleDt = clamp(
      rawServerDt > 0 ? rawServerDt : REMOTE_INTERP.defaultSampleDt,
      REMOTE_INTERP.minSampleDt,
      REMOTE_INTERP.maxSampleDt,
    );
    const dx = sample.x - track.anchorX;
    const dy = sample.y - track.anchorY;
    const dz = sample.z - track.anchorZ;
    const jumpDist = Math.hypot(dx, dz);
    const maxSampleJump = Math.max(
      REMOTE_INTERP.minSnapDist,
      Math.max(sample.speed, track.anchorSpeed) * sampleDt * 2.2 + REMOTE_INTERP.minSnapDist,
    );

    if (respawned || modeChanged || jumpDist > maxSampleJump || Math.abs(dy) > REMOTE_INTERP.snapDy) {
      track.estVx = sample.driving ? Math.sin(sample.yaw) * sample.speed : 0;
      track.estVy = 0;
      track.estVz = sample.driving ? Math.cos(sample.yaw) * sample.speed : 0;
      track.estYawRate = 0;
    } else {
      let measVx = dx / sampleDt;
      let measVz = dz / sampleDt;
      const measSpeed = Math.hypot(measVx, measVz);
      if (measSpeed > REMOTE_INTERP.maxTrackSpeed) {
        const scale = REMOTE_INTERP.maxTrackSpeed / measSpeed;
        measVx *= scale;
        measVz *= scale;
      }
      if (sample.driving) {
        const fwdX = Math.sin(sample.yaw);
        const fwdZ = Math.cos(sample.yaw);
        const sign = measVx * fwdX + measVz * fwdZ < -REMOTE_INTERP.stopSpeedEps ? -1 : 1;
        const headVx = fwdX * sample.speed * sign;
        const headVz = fwdZ * sample.speed * sign;
        const b = sample.speed < REMOTE_INTERP.stopSpeedEps ? 0.8 : REMOTE_INTERP.driveHeadingBlend;
        track.estVx = measVx * (1 - b) + headVx * b;
        track.estVz = measVz * (1 - b) + headVz * b;
      } else {
        track.estVx = measVx;
        track.estVz = measVz;
      }
      track.estVy = clamp(dy / sampleDt, -25, 25);
      const rawYawRate = clamp(wrapAngle(sample.yaw - track.anchorYaw) / sampleDt, -REMOTE_INTERP.maxYawRate, REMOTE_INTERP.maxYawRate);
      track.estYawRate = sample.driving && sample.speed > REMOTE_INTERP.stopSpeedEps
        ? track.estYawRate * (1 - REMOTE_INTERP.yawRateSmooth) + rawYawRate * REMOTE_INTERP.yawRateSmooth
        : 0;
    }

    if (sample.driving && sample.alive) {
      const decel = (track.anchorSpeed - sample.speed) / sampleDt;
      if (decel >= REMOTE_INTERP.brakeDecelMps2 && track.anchorSpeed >= REMOTE_INTERP.brakeMinSpeed) {
        track.brakeHoldSec = REMOTE_INTERP.brakeHoldSec;
      } else if (sample.speed > track.anchorSpeed + 0.5) {
        track.brakeHoldSec = 0;
      }
    } else {
      track.brakeHoldSec = 0;
    }

    track.lastSeq = sample.seq;
    track.lastServerTimeMs = sample.serverTimeMs;
    track.lastRecvTimeMs = sample.recvTimeMs;
    track.anchorX = sample.x;
    track.anchorY = sample.y;
    track.anchorZ = sample.z;
    track.anchorYaw = sample.yaw;
    track.anchorSpeed = sample.speed;
    track.anchorDriving = sample.driving;
    track.anchorAlive = sample.alive;
  }

  const rawAgeSec = Math.max(0, (nowMs - track.lastRecvTimeMs) / 1000);
  const clampedRttSec = clamp(rttMs, 0, 600) / 1000;
  const maxLead = track.anchorDriving ? REMOTE_INTERP.maxDriveLeadSec : REMOTE_INTERP.maxFootLeadSec;
  const maxExtrap = track.anchorDriving ? REMOTE_INTERP.maxDriveExtrapSec : REMOTE_INTERP.maxFootExtrapSec;
  const leadSec = track.anchorAlive
    ? clamp(clampedRttSec * REMOTE_INTERP.leadRttShare + REMOTE_INTERP.serverTickHalfSec, 0, maxLead)
    : 0;
  const effectiveAge = track.anchorAlive ? softExtrapSeconds(rawAgeSec, maxExtrap) : 0;
  const totalT = track.anchorAlive ? Math.min(maxExtrap + maxLead, effectiveAge + leadSec) : 0;
  let rate = track.estYawRate;
  if (sample.driving && sample.wheelbase && sample.steer !== undefined && Number.isFinite(sample.steer)) {
    const forward = track.estVx * Math.sin(track.anchorYaw) + track.estVz * Math.cos(track.anchorYaw);
    const expected = roadYaw(forward, clamp(sample.steer, -ROAD_MOTION.maxSteer, ROAD_MOTION.maxSteer), sample.wheelbase);
    const bound = REMOTE_INTERP.maxSteerCorrection;
    rate += clamp(expected - rate, -bound, bound) * REMOTE_INTERP.steerWeight;
  }
  const dampedYawRate = rate * Math.exp(-REMOTE_INTERP.yawRateDecayRate * effectiveAge);

  const predicted = advanceArc(
    track.anchorX,
    track.anchorZ,
    track.anchorYaw,
    track.estVx,
    track.estVz,
    dampedYawRate,
    totalT,
  );
  const targetY = track.anchorY + track.estVy * Math.min(0.12, effectiveAge);

  const errDist = Math.hypot(predicted.x - track.renderX, predicted.z - track.renderZ);
  const errDy = Math.abs(targetY - track.renderY);
  const dynamicSnap = clamp(
    Math.max(REMOTE_INTERP.minSnapDist, track.anchorSpeed * REMOTE_INTERP.snapSpeedFactor),
    REMOTE_INTERP.minSnapDist,
    REMOTE_INTERP.maxSnapDist,
  );
  const snapped = respawned || (modeChanged && sample.alive) || errDist > dynamicSnap || errDy > REMOTE_INTERP.snapDy;

  if (snapped) {
    track.renderX = predicted.x;
    track.renderY = targetY;
    track.renderZ = predicted.z;
    track.renderYaw = predicted.yaw;
    track.renderVx = respawned ? 0 : predicted.vx;
    track.renderVy = 0;
    track.renderVz = respawned ? 0 : predicted.vz;
  } else {
    const omega = track.anchorDriving ? REMOTE_INTERP.driveSpringOmega : REMOTE_INTERP.footSpringOmega;
    const sx = dampSpring1D(track.renderX, track.renderVx, predicted.x, predicted.vx, omega, safeDt);
    const sy = dampSpring1D(track.renderY, track.renderVy, targetY, 0, omega, safeDt);
    const sz = dampSpring1D(track.renderZ, track.renderVz, predicted.z, predicted.vz, omega, safeDt);
    const fx = Math.sin(track.anchorYaw), fz = Math.cos(track.anchorYaw);
    const along = (sx.pos - track.renderX) * fx + (sz.pos - track.renderZ) * fz;
    const direction = track.estVx * fx + track.estVz * fz;
    const backtrack = track.anchorDriving && track.anchorAlive && track.anchorSpeed >= REMOTE_INTERP.minRollingSpeed
      && Math.abs(direction) >= REMOTE_INTERP.minRollingSpeed && along * direction < 0 ? along : 0;
    track.renderX = sx.pos - fx * backtrack;
    track.renderVx = sx.vel;
    track.renderY = sy.pos;
    track.renderVy = sy.vel;
    track.renderZ = sz.pos - fz * backtrack;
    track.renderVz = sz.vel;
    const yawFactor = 1 - Math.exp(-REMOTE_INTERP.yawSpringRate * safeDt);
    track.renderYaw = wrapAngle(track.renderYaw + wrapAngle(predicted.yaw - track.renderYaw) * yawFactor);
  }

  track.brakeHoldSec = Math.max(0, track.brakeHoldSec - safeDt);

  return {
    x: track.renderX,
    y: track.renderY,
    z: track.renderZ,
    yaw: track.renderYaw,
    vx: track.renderVx,
    vz: track.renderVz,
    snapped,
    braking: track.anchorDriving && track.anchorAlive && track.brakeHoldSec > 0,
  };
}
