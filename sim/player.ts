import { CRASH, recordCrashHit, type CrashInjuries } from './crash-injury.ts';
import { sweepFall } from './fall-contact.ts';
import { rememberSupport, rideSupport } from './vehicle-surfaces.ts';
import type { BenchMode } from './bench.ts';
import { M } from './dmath.ts';
import { clamp, wrapAngle } from './math.ts';
import { BTN, type InputFrame } from './input.ts';
import { WORLD_PHYS, type World } from './world.ts';

export const MOVE = {
  clearance: 0.002,
  liftStep: 0.04,
  walkSpeed: 4.7,
  casualSpeed: 1.55,
  backSpeed: 2.8,
  diagonalSprint: 1,
  sprintSpeed: 6.4,
  crouchSpeed: 1.75,
  adsSpeed: 2.1,
  adsBackFactor: 0.85,
  swimSpeed: 4.5,
  slideStartSpeed: 10.8,
  slideTriggerSpeed: 5.2,
  slideMinSpeed: 3.6,
  slideDecay: 4.8,
  slideTravelTolerance: 0.02,
  slideSlopeAccel: 14,
  groundAccel: 19,
  braking: 22,
  airAccel: 10,
  gravity: 21,
  jumpSpeed: 8.1,
  coyoteSeconds: 0.12,
  jumpBufferSeconds: 0.14,
  standHeight: 1.78,
  crouchHeight: 1.12,
  stepHeight: 0.45,
  groundSnap: 0.38,
  dropHeight: 180,
  diveFallSpeed: 34,
  diveMaxFallSpeed: 44,
  diveForwardSpeed: 17,
  chuteFallSpeed: 9.5,
  chuteSteerSpeed: 13.5,
  chuteAutoOpenHeight: 30,
  chuteCutFloorHeight: 45,
  mantleMaxHeight: 1.48,
  mantleMinHeight: 0.48,
  mantleDuration: 0.46,
  vaultMaxHeight: 1.05,
  vaultDuration: 0.36,
  vaultClearDist: 1.42,
  vaultPeakLift: 0.16,
  mantleProbeDist: 0.78,
  mantleProbeBottomLift: 0.22,
  mantleClearTopLift: 0.08,
  mantleMaxVy: 4,
  windshieldClear: 0.115,
  ragdollForceRecoverSeconds: 2.5,
  fallStillSpeed: 1.2,
  fallRise: 0.8,
  fallSafetyMargin: 1.35,
  approachSpeed: 5.0,
  boardSeconds: 1.48,
  exitSeconds: 1.18,
  exitPitch: -0.06,
  maxHp: 100,
  maxShield: 100,
} as const;

export function footSpeed(forward: number, _right: number, sprint: boolean, crouch: boolean, walking: boolean, aiming: boolean): number {
  if (sprint) return MOVE.sprintSpeed;
  if (crouch) return MOVE.crouchSpeed;
  if (walking) return MOVE.casualSpeed;
  if (aiming) return MOVE.adsSpeed * (forward < 0 ? MOVE.adsBackFactor : 1);
  return MOVE.walkSpeed;
}

export interface BoardingOccupant {
  readonly kind: 'citizen' | 'town' | 'cop';
  readonly sourceId: number;
  readonly seed: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  progress: number;
  committed: boolean;
}

export type DoorSide = 1 | -1;

export type PlayerMode =
  | BenchMode
  | { readonly kind: 'on-foot' }
  | {
      readonly kind: 'entering-vehicle';
      readonly vehicleId: number;
      phase: 'approach' | 'eject' | 'board';
      progress: number;
      duration: number;
      path: { readonly x: number; readonly z: number }[];
      remaining: number;
      held: number;
      open: boolean;
      retreat: boolean;
      seat: { x: number; y: number; z: number; yaw: number };
      startYaw: number;
      doorX: number;
      doorY: number;
      doorZ: number;
      readonly side: DoorSide;
      cross: number;
      vehicleYaw?: number;
      occupant?: BoardingOccupant;
    }
  | { readonly kind: 'driving'; readonly vehicleId: number; readonly stopping?: number }
  | {
      readonly kind: 'exiting-vehicle';
      readonly vehicleId: number;
      progress: number;
      duration: number;
      exitX: number;
      exitY: number;
      exitZ: number;
    };

export type ChuteMode = 'none' | 'dive' | 'open';

export type HitDir = 'front' | 'back' | 'left' | 'right';

export interface HitReaction {
  readonly dir: HitDir;
  readonly headshot: boolean;
  readonly seq: number;
  readonly running: boolean;
  readonly crouched: boolean;
  readonly heavy: boolean;
}

export interface MantleState {
  t: number;
  readonly dur: number;
  readonly startX: number;
  readonly startY: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endY: number;
  readonly endZ: number;
  readonly dx: number;
  readonly dz: number;
  readonly rise: number;
  readonly vault?: boolean;
  readonly peakY?: number;
}

export interface RagdollState {
  timer: number;
  elapsed: number;
  ejected?: boolean;
  injuries?: CrashInjuries;
  source?: number;
  roll: number;
  pitch: number;
  spin: number;
}

export interface PlayerState {
  platform?: { part: number; side: number; forward: number };
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouched: boolean;
  sliding: boolean;
  sprinting: boolean;
  swimming: boolean;
  wishing: boolean;
  gesture: 'dance' | 'talk' | 'fold' | null;
  walking: boolean;
  recovery: number;
  airTime: number;
  jumpEvent: boolean;
  landSpeed: number;
  mantle: MantleState | null;
  ragdoll: RagdollState | null;
  chute: ChuteMode;
  chuteLocked: boolean;
  coyote: number;
  jumpBuf: number;
  slideTimer: number;
  height: number;
  hp: number;
  shield: number;
  alive: boolean;
  lastHit?: HitReaction;
  mode: PlayerMode;
}

export function createPlayerState(x: number, y: number, z: number, yaw = 0): PlayerState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0,
    grounded: true, crouched: false, sliding: false, sprinting: false, swimming: false,
    gesture: null, walking: false, recovery: 0, wishing: false, airTime: 0, jumpEvent: false, landSpeed: 0, mantle: null, ragdoll: null,
    chute: 'none', chuteLocked: false, coyote: 0, jumpBuf: 0, slideTimer: 0,
    height: MOVE.standHeight, hp: MOVE.maxHp, shield: 0, alive: true, mode: { kind: 'on-foot' },
  };
}

export function placePlayerOnFoot(p: PlayerState, x: number, y: number, z: number, yaw: number, dropIn = false): void {
  p.x = x;
  p.y = dropIn ? y + MOVE.dropHeight : y;
  p.z = z;
  p.vx = 0;
  p.vy = dropIn ? -12 : 0;
  p.vz = 0;
  p.yaw = yaw;
  p.pitch = dropIn ? -0.35 : 0;
  p.grounded = !dropIn;
  p.crouched = false;
  p.sliding = false;
  p.sprinting = false;
  p.swimming = false;
  p.gesture = null;
  p.walking = false;
  p.recovery = 0;
  p.wishing = false;
  p.airTime = 0;
  p.jumpEvent = false;
  p.landSpeed = 0;
  p.mantle = null;
  p.ragdoll = null;
  p.lastHit = undefined;
  p.platform = undefined;
  p.chute = dropIn ? 'dive' : 'none';
  p.chuteLocked = false;
  p.coyote = 0;
  p.jumpBuf = 0;
  p.slideTimer = 0;
  p.height = MOVE.standHeight;
  p.mode = { kind: 'on-foot' };
}

export function launchPlayerRagdoll(p: PlayerState, vx: number, vy: number, vz: number, duration = 1.35): void {
  if (p.recovery > 0) return;
  if (p.mode.kind === 'bench' || p.mode.kind === 'exiting-vehicle') { p.mode = { kind: 'on-foot' }; p.wishing = false; }
  p.platform = undefined;
  p.vx = vx;
  p.vy = vy;
  p.vz = vz;
  p.grounded = false;
  p.sliding = false;
  p.crouched = false;
  p.sprinting = false;
  p.height = MOVE.standHeight;
  p.mantle = null;
  p.chute = 'none';
  const speed = M.hypot(vx, vz);
  p.ragdoll = {
    timer: duration, elapsed: 0,
    roll: 0,
    pitch: 0.35,
    spin: clamp(speed * 0.55, 2.2, 9.5),
  };
}

export function clearingWindshield(rd: RagdollState): boolean {
  return !!rd.ejected && rd.source !== undefined && rd.elapsed < MOVE.windshieldClear;
}

export function ragdollTravel(p: PlayerState, elapsed: number) {
  const clearance = p.ragdoll?.ejected ? clamp(1 - elapsed / MOVE.windshieldClear, 0, 1) : 0;
  const held = (p.vx * M.cos(p.yaw) - p.vz * M.sin(p.yaw)) * clearance;
  return { vx: p.vx - held * M.cos(p.yaw), vz: p.vz + held * M.sin(p.yaw) };
}

export function stepPlayerRagdoll(p: PlayerState, world: World, dt: number): boolean {
  const rd = p.ragdoll;
  if (!rd) return false;
  rideSupport(p, world);
  rd.elapsed += dt;
  p.vy -= MOVE.gravity * dt;
  const { vx, vz } = ragdollTravel(p, rd.elapsed);
  const floor = sweepFall(p, rd, world, vx, vz, dt);
  const bounds = world.malibu.map.bounds;
  const pad = WORLD_PHYS.playerRadius + 1;
  p.x = clamp(p.x, bounds.minX + pad, bounds.maxX - pad);
  p.z = clamp(p.z, bounds.minZ + pad, bounds.maxZ - pad);
  p.grounded = false;
  if (p.y <= floor && p.vy <= 0) {
    p.y = floor;
    if (!p.alive) {
      p.vx = p.vy = p.vz = rd.spin = 0;
      p.grounded = true;
    } else if (p.vy < -3.2) {
      recordCrashHit(rd, 'landing', -p.vy);
      p.vy = -p.vy * 0.32;
      p.vx *= 0.49;
      p.vz *= 0.49;
      rd.spin *= 0.65;
    } else {
      p.vy = 0;
      const dampF = M.exp(-6.5 * dt);
      p.vx *= dampF;
      p.vz *= dampF;
      rd.spin *= M.exp(-8 * dt);
      p.grounded = true;
    }
  }
  rememberSupport(p, world);
  const hSpeed = M.hypot(p.vx, p.vz);
  const pitch = rd.ejected ? 1.56 + Math.min(1, rd.elapsed) * 0.28 : 1.48;
  rd.pitch += (pitch - rd.pitch) * Math.min(1, dt * (rd.ejected ? 21 : 7));
  rd.roll = wrapAngle(rd.roll + rd.spin * dt * (hSpeed > 0.6 ? 1 : 0.2));
  if (p.alive) {
    const settled = p.grounded && hSpeed < (rd.ejected ? CRASH.still : MOVE.fallStillSpeed);
    if (rd.ejected) {
      if (!settled) {
        rd.timer = CRASH.rest + CRASH.rise;
        return true;
      }
      if (rd.timer >= CRASH.rise) p.vx = p.vz = rd.spin = 0;
      rd.timer -= dt;
      if (rd.timer > 0) return true;
    } else {
      const maxUnsettled = MOVE.ragdollForceRecoverSeconds + MOVE.fallSafetyMargin;
      if (settled) rd.timer = Math.min(rd.timer, MOVE.fallRise) - dt;
      else if (rd.timer > MOVE.fallRise || rd.timer <= 0) rd.timer -= dt;
      if (settled ? rd.timer > 0 : rd.timer > -MOVE.ragdollForceRecoverSeconds && rd.elapsed < maxUnsettled) return true;
    }
    p.ragdoll = null;
    p.vx = p.vz = 0;
    return false;
  }
  return true;
}

export function pushPlayerClear(p: PlayerState, world: World, bottom: number, height: number): void {
  for (let pass = 0; pass < 3; pass++) {
    const push = world.pushCircleOut(p.x, p.z, WORLD_PHYS.playerRadius, bottom, height);
    if (!push) return;
    p.x += push.x + push.nx * MOVE.clearance;
    p.z += push.z + push.nz * MOVE.clearance;
  }
}

export function liftPlayerClear(p: PlayerState, world: World, probeLift: number, height: number): void {
  const still = world.blockedAt(p.x, p.y + probeLift, p.z, height);
  if (!still) return;
  stepOutOfOverlap(p, world, still.maxY);
}

function stepOutOfOverlap(p: PlayerState, world: World, top: number): boolean {
  const ceiling = p.y + MOVE.stepHeight;
  let y = Math.min(top + MOVE.clearance, ceiling);
  if (world.blockedAt(p.x, y, p.z, p.height)) return false;
  while (y - MOVE.liftStep > p.y && !world.blockedAt(p.x, y - MOVE.liftStep, p.z, p.height)) y -= MOVE.liftStep;
  p.y = y;
  p.vy = Math.max(0, p.vy);
  return true;
}

function depenetratePlayer(p: PlayerState, world: World): void {
  const probeBottom = p.y + 0.08;
  const probeHeight = Math.max(0.2, p.height - 0.12);
  const overlap = world.blockedAt(p.x, probeBottom, p.z, probeHeight);
  if (!overlap) return;
  if (stepOutOfOverlap(p, world, overlap.maxY)) return;
  pushPlayerClear(p, world, p.y + 0.08, probeHeight);
  liftPlayerClear(p, world, 0.08, probeHeight);
}

function resolveAxisMove(p: PlayerState, world: World, dx: number, dy: number, dz: number, preGravityVy = p.vy): void {
  const wasGrounded = p.grounded;
  const preVy = p.vy;
  const bounds = world.malibu.map.bounds;
  const r = WORLD_PHYS.playerRadius;
  const startX = p.x, startY = p.y, startZ = p.z;

  depenetratePlayer(p, world);

  if (
    wasGrounded && dx === 0 && dz === 0 && dy <= 0 && preGravityVy === 0
    && !p.swimming && p.mantle === null && p.platform === undefined
    && p.x === startX && p.y === startY && p.z === startZ
    && p.x >= bounds.minX + r + 1 && p.x <= bounds.maxX - r - 1
    && p.z >= bounds.minZ + r + 1 && p.z <= bounds.maxZ - r - 1
  ) {
    const floor = world.groundAt(p.x, p.z);
    if (p.y <= floor + 0.02) {
      let nearDynamic = false;
      const pad = r + 0.15;
      for (const c of world.dynamicColliders) {
        if (p.x + pad > c.minX && p.x - pad < c.maxX && p.z + pad > c.minZ && p.z - pad < c.maxZ && p.y < c.maxY && p.y + p.height > c.minY) {
          nearDynamic = true;
          break;
        }
      }
      if (!nearDynamic) {
        if (p.y < floor) p.y = floor;
        p.vy = 0;
        return;
      }
    }
  }

  if (world.phys) {
    world.phys.sync(p.x, p.y, p.z, p.height);
    const moved = world.phys.move(dx, dy, dz);
    p.x = clamp(p.x + moved.x, bounds.minX + r + 1, bounds.maxX - r - 1);
    p.z = clamp(p.z + moved.z, bounds.minZ + r + 1, bounds.maxZ - r - 1);
    p.y += moved.y;
    const floor = world.groundAt(p.x, p.z);
    if (p.y < floor) {
      p.y = floor;
      p.vy = 0;
      p.grounded = true;
    } else {
      p.grounded = moved.grounded && p.vy <= 0.15;
      if (p.grounded) p.vy = 0;
    }
    if (!wasGrounded && p.grounded && preVy < -2) p.landSpeed = Math.max(p.landSpeed, -preVy);
    return;
  }

  const tryHoriz = (nx: number, nz: number): boolean => {
    if (!world.blockedAt(nx, p.y + 0.05, nz, p.height - 0.05)) {
      p.x = nx;
      p.z = nz;
      return true;
    }
    if (p.grounded && !world.blockedAt(nx, p.y + MOVE.stepHeight, nz, p.height)) {
      p.x = nx;
      p.z = nz;
      const stepped = world.groundBelow(nx, p.y + MOVE.stepHeight + 0.05, nz, MOVE.stepHeight + 0.2);
      p.y = stepped !== null && stepped > p.y ? stepped : p.y + MOVE.stepHeight;
      return true;
    }
    return false;
  };

  if (!tryHoriz(p.x + dx, p.z)) p.vx = 0;
  if (!tryHoriz(p.x, p.z + dz)) p.vz = 0;

  p.x = clamp(p.x, bounds.minX + r + 1, bounds.maxX - r - 1);
  p.z = clamp(p.z, bounds.minZ + r + 1, bounds.maxZ - r - 1);

  const nextY = p.y + dy;
  const floor = world.groundAt(p.x, p.z);
  const sweepDepth = Math.max(MOVE.groundSnap, p.y - nextY + MOVE.stepHeight + 0.15);
  const sweptSurface = dy <= 0 ? world.groundBelow(p.x, p.y + MOVE.stepHeight, p.z, sweepDepth) : null;
  const hitDown = dy <= 0 ? world.blockedAt(p.x, nextY, p.z, p.height) : null;
  const landY = sweptSurface !== null && sweptSurface >= nextY - 0.06 && sweptSurface <= p.y + MOVE.stepHeight
    ? sweptSurface
    : hitDown && hitDown.maxY <= p.y + MOVE.stepHeight && hitDown.maxY >= nextY - 0.06
      ? hitDown.maxY
      : null;
  if (dy <= 0 && landY !== null) {
    p.y = Math.max(floor, landY);
    p.vy = 0;
    p.grounded = true;
  } else if (dy > 0 && world.blockedAt(p.x, nextY, p.z, p.height)) {
    p.vy = 0;
    p.grounded = false;
  } else if (nextY <= floor) {
    p.y = floor;
    p.vy = 0;
    p.grounded = true;
  } else if (p.grounded && dy <= 0 && nextY - floor <= MOVE.groundSnap) {
    p.y = floor;
    p.vy = 0;
    p.grounded = true;
  } else {
    p.y = nextY;
    p.grounded = false;
  }
  if (!wasGrounded && p.grounded && preVy < -2) p.landSpeed = Math.max(p.landSpeed, -preVy);
}

export function stepPlayerOnFoot(p: PlayerState, frame: InputFrame, world: World, dt: number, healingSlow = false): void {
  if (!p.alive || p.mode.kind !== 'on-foot') return;
  rideSupport(p, world);
  p.yaw = wrapAngle(frame.yaw);
  p.pitch = clamp(frame.pitch, -1.35, 1.35);

  if (p.mantle) {
    const m = p.mantle;
    m.t += dt;
    const u = clamp(m.t / m.dur, 0, 1);
    if (m.peakY !== undefined) {
      const fwdEase = u * u * (3 - 2 * u);
      const baseY = m.startY + (m.endY - m.startY) * u;
      const midBase = (m.startY + m.endY) * 0.5;
      p.x = m.startX + (m.endX - m.startX) * fwdEase;
      p.z = m.startZ + (m.endZ - m.startZ) * fwdEase;
      p.y = baseY + Math.max(0, m.peakY - midBase) * M.sin(u * M.PI);
    } else {
      const riseU = clamp(u / 0.62, 0, 1);
      const riseEase = 1 - (1 - riseU) * (1 - riseU) * (1 - riseU);
      const fwdU = clamp((u - 0.42) / 0.58, 0, 1);
      const fwdEase = fwdU * fwdU * (3 - 2 * fwdU);
      p.x = m.startX + (m.endX - m.startX) * fwdEase;
      p.z = m.startZ + (m.endZ - m.startZ) * fwdEase;
      p.y = m.startY + (m.endY - m.startY) * riseEase;
    }
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.grounded = u >= 1;
    if (u >= 1) p.mantle = null;
    return;
  }

  const fwdInput = ((frame.b & BTN.FWD) !== 0 ? 1 : 0) - ((frame.b & BTN.BACK) !== 0 ? 1 : 0);
  const sideInput = ((frame.b & BTN.RIGHT) !== 0 ? 1 : 0) - ((frame.b & BTN.LEFT) !== 0 ? 1 : 0);
  const sinY = M.sin(p.yaw);
  const cosY = M.cos(p.yaw);
  let wishX = sinY * fwdInput - cosY * sideInput;
  let wishZ = cosY * fwdInput + sinY * sideInput;
  const wishLen = M.hypot(wishX, wishZ);
  p.wishing = wishLen > 1e-4;
  if (wishLen > 1e-4) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  if (p.chute !== 'none') {
    const floor = world.groundBelow(p.x, p.y + 0.5, p.z, 300) ?? world.groundAt(p.x, p.z);
    const agl = p.y - floor;
    if ((frame.b & BTN.JUMP_P) !== 0) {
      if (p.chute === 'dive') p.chute = 'open';
      else if (!p.chuteLocked && agl > MOVE.chuteCutFloorHeight) p.chute = 'dive';
    }
    if (agl <= MOVE.chuteAutoOpenHeight) {
      p.chute = 'open';
      p.chuteLocked = true;
    }
    if (p.chute === 'dive') {
      const divePitch = clamp(-p.pitch, 0, 1);
      const targetVy = -(MOVE.diveFallSpeed + divePitch * (MOVE.diveMaxFallSpeed - MOVE.diveFallSpeed));
      p.vy += (targetVy - p.vy) * Math.min(1, dt * 6);
      const fwdSpd = MOVE.diveForwardSpeed + Math.max(0, fwdInput) * 5;
      p.vx += (sinY * fwdSpd - cosY * sideInput * 7 - p.vx) * Math.min(1, dt * 3);
      p.vz += (cosY * fwdSpd + sinY * sideInput * 7 - p.vz) * Math.min(1, dt * 3);
    } else {
      p.vy += (-MOVE.chuteFallSpeed - p.vy) * Math.min(1, dt * 7);
      p.vx += (wishX * MOVE.chuteSteerSpeed - p.vx) * Math.min(1, dt * 3.5);
      p.vz += (wishZ * MOVE.chuteSteerSpeed - p.vz) * Math.min(1, dt * 3.5);
    }
    resolveAxisMove(p, world, p.vx * dt, p.vy * dt, p.vz * dt);
    rememberSupport(p, world);
    if (p.grounded || p.y <= floor + 0.05) {
      p.chute = 'none';
      p.chuteLocked = false;
      p.grounded = true;
      p.landSpeed = Math.max(p.landSpeed, 6);
    }
    return;
  }

  const deepWater = world.isDeepWater(p.x, p.z) && p.y <= WORLD_PHYS.seaLevel + 0.42;
  p.swimming = deepWater;
  if (deepWater) {
    p.sliding = false;
    p.crouched = false;
    p.height = MOVE.standHeight;
    p.vx += (wishX * MOVE.swimSpeed - p.vx) * Math.min(1, dt * 8);
    p.vz += (wishZ * MOVE.swimSpeed - p.vz) * Math.min(1, dt * 8);
    const targetY = WORLD_PHYS.seaLevel - 0.55;
    p.vy = (targetY - p.y) * 6;
    resolveAxisMove(p, world, p.vx * dt, p.vy * dt, p.vz * dt);
    rememberSupport(p, world);
    return;
  }

  const wantJump = (frame.b & BTN.JUMP_P) !== 0;
  p.jumpBuf = wantJump ? MOVE.jumpBufferSeconds : Math.max(0, p.jumpBuf - dt);
  p.coyote = p.grounded ? MOVE.coyoteSeconds : Math.max(0, p.coyote - dt);
  p.airTime = p.grounded ? 0 : p.airTime + dt;

  const wantCrouch = (frame.b & BTN.CROUCH) !== 0;
  const horizSpeed = M.hypot(p.vx, p.vz);
  if ((frame.b & BTN.CROUCH_P) !== 0 && p.grounded && p.sprinting && horizSpeed > MOVE.slideTriggerSpeed && !p.sliding) {
    p.sliding = true;
    p.slideTimer = 0.85;
    const dirX = horizSpeed > 0.1 ? p.vx / horizSpeed : sinY;
    const dirZ = horizSpeed > 0.1 ? p.vz / horizSpeed : cosY;
    p.vx = dirX * MOVE.slideStartSpeed;
    p.vz = dirZ * MOVE.slideStartSpeed;
  }

  if (p.sliding) {
    p.slideTimer -= dt;
    p.crouched = true;
    const normal = world.groundNormalAt(p.x, p.z);
    p.vx += normal.x * MOVE.slideSlopeAccel * dt;
    p.vz += normal.z * MOVE.slideSlopeAccel * dt;
    const spd = M.hypot(p.vx, p.vz);
    const nextSpd = Math.max(0, spd - MOVE.slideDecay * dt);
    if (spd > 1e-4) {
      p.vx = (p.vx / spd) * nextSpd;
      p.vz = (p.vz / spd) * nextSpd;
    }
    if (p.slideTimer <= 0 || nextSpd < MOVE.slideMinSpeed || !p.grounded) p.sliding = false;
  } else {
    const canStand = !world.blockedAt(p.x, p.y + 0.05, p.z, MOVE.standHeight);
    p.crouched = wantCrouch || (!canStand && p.crouched);
  }
  p.height = p.crouched ? MOVE.crouchHeight : MOVE.standHeight;

  const ads = (frame.b & BTN.ADS) !== 0;
  p.sprinting = !p.crouched && !ads && !healingSlow && (frame.b & BTN.SPRINT) !== 0 && p.wishing;
  if (!p.sliding) {
    const targetSpeed = footSpeed(fwdInput, sideInput, p.sprinting, p.crouched, p.walking, ads || healingSlow);
    const accel = p.grounded ? p.wishing ? MOVE.groundAccel : MOVE.braking : MOVE.airAccel;
    const targetVx = wishX * targetSpeed;
    const targetVz = wishZ * targetSpeed;
    const dvx = targetVx - p.vx;
    const dvz = targetVz - p.vz;
    const dv = M.hypot(dvx, dvz);
    const maxStep = accel * dt;
    if (dv <= maxStep) {
      p.vx = targetVx;
      p.vz = targetVz;
    } else if (dv > 1e-5) {
      p.vx += (dvx / dv) * maxStep;
      p.vz += (dvz / dv) * maxStep;
    }
  }

  if (p.jumpBuf > 0 && p.coyote > 0) {
    p.vy = MOVE.jumpSpeed;
    p.grounded = false;
    p.sliding = false;
    p.coyote = 0;
    p.jumpBuf = 0;
    p.jumpEvent = true;
  } else if (p.jumpBuf > 0 && !p.grounded && p.vy < MOVE.mantleMaxVy) {
    const probeX = p.x + sinY * MOVE.mantleProbeDist;
    const probeZ = p.z + cosY * MOVE.mantleProbeDist;
    const obstacle = world.blockedAt(probeX, p.y + MOVE.mantleProbeBottomLift, probeZ, p.height);
    if (obstacle) {
      const climb = obstacle.maxY - p.y;
      if (climb >= MOVE.mantleMinHeight && climb <= MOVE.mantleMaxHeight && !world.blockedAt(probeX, obstacle.maxY + MOVE.mantleClearTopLift, probeZ, MOVE.standHeight)) {
        const isVault = climb <= MOVE.vaultMaxHeight;
        let endX = probeX;
        let endY = obstacle.maxY;
        let endZ = probeZ;
        let peakY: number | undefined;
        if (isVault) {
          const farX = p.x + sinY * MOVE.vaultClearDist;
          const farZ = p.z + cosY * MOVE.vaultClearDist;
          const farFloor = world.groundBelow(farX, obstacle.maxY + 0.25, farZ, 3.0) ?? world.groundAt(farX, farZ);
          const midX = (p.x + farX) * 0.5;
          const midZ = (p.z + farZ) * 0.5;
          if (
            farFloor >= p.y - 2.2
            && farFloor < obstacle.maxY - 0.15
            && !world.blockedAt(farX, farFloor + MOVE.mantleClearTopLift, farZ, MOVE.standHeight)
            && !world.blockedAt(midX, obstacle.maxY + MOVE.mantleClearTopLift, midZ, MOVE.standHeight)
          ) {
            endX = farX;
            endY = farFloor;
            endZ = farZ;
            const fullPeak = obstacle.maxY + MOVE.vaultPeakLift;
            peakY = (
              world.blockedAt(probeX, fullPeak + MOVE.mantleClearTopLift, probeZ, MOVE.standHeight)
              || world.blockedAt(midX, fullPeak + MOVE.mantleClearTopLift, midZ, MOVE.standHeight)
            )
              ? obstacle.maxY + 0.02
              : fullPeak;
          }
        }
        p.mantle = {
          t: 0,
          dur: isVault ? MOVE.vaultDuration : MOVE.mantleDuration,
          startX: p.x,
          startY: p.y,
          startZ: p.z,
          endX,
          endY,
          endZ,
          dx: sinY,
          dz: cosY,
          rise: climb,
          vault: isVault,
          ...(peakY !== undefined ? { peakY } : {}),
        };
        p.jumpBuf = 0;
        p.sliding = false;
        p.crouched = false;
        p.height = MOVE.standHeight;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        return;
      }
    }
  }

  const preGravityVy = p.vy;
  p.vy -= MOVE.gravity * dt;
  const x = p.x, z = p.z;
  resolveAxisMove(p, world, p.vx * dt, p.vy * dt, p.vz * dt, preGravityVy);
  rememberSupport(p, world);
  if (p.sliding && dt > 0) {
    const vx = (p.x - x) / dt, vz = (p.z - z) / dt;
    const travel = M.hypot(vx, vz);
    if (travel < MOVE.slideMinSpeed) {
      p.sliding = false;
      p.slideTimer = 0;
      p.vx = vx;
      p.vz = vz;
    } else if (travel < M.hypot(p.vx, p.vz) * (1 - MOVE.slideTravelTolerance)) {
      p.vx = vx;
      p.vz = vz;
    }
  }
}
