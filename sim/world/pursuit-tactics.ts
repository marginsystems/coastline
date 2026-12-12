import { M } from '../dmath.ts';
import { clamp } from '../math.ts';

export const PURSUIT_TACTICS = {
  pitMinHeat: 2,
  pitMinSpeed: 4,
  pitEngageDistance: 24,
  pitRearOffset: 1.85,
  pitContactLateral: 1.75,
  pitApproachLateral: 3.3,
  pitTuckDistance: 12,
  pitWideDistance: 44,
  pitSideDeadzone: 0.65,
  trailBehind: 7.5,
  directLeadSeconds: 0.45,
  roadblockMinHeat: 3,
  maxRoadblocks: 2,
  roadblockSpawnCooldown: 18,
  roadblockMinSpawnDist: 45,
  roadblockMinSpacing: 160,
  roadblockDespawnBehind: 140,
  roadblockDespawnDistance: 360,
  roadblockLifetime: 55,
  roadblockHalfWidth: 5.2,
  spikeHalfLength: 3.1,
  spikeHalfWidth: 0.42,
  spikeWidthShare: 0.65,
  wheelHalfTrack: 0.86,
  wheelHalfBase: 1.25,
  chopperMinHeat: 4,
  chopperAltitude: 44,
  chopperOrbitRadius: 34,
  chopperOrbitSpeed: 0.55,
  chopperHeat5SpeedScale: 1.25,
  chopperMoveRate: 2.6,
  chopperSweepSpeed: 1.35,
  chopperSweepCrossRatio: 1.7,
  chopperSweepRadius: 18,
  chopperLockRadius: 16,
  chopperBeamRadius: 6.2,
  chopperBeamLockedRadius: 4.8,
  chopperBeamFollowRate: 4.5,
  chopperShelterSuppress: 0.55,
  chopperRotorSpeed: 22,
  lkpInitialRadius: 18,
  lkpMaxRadius: 95,
  lkpExpandRate: 4.5,
  lkpDecaySeconds: 26,
  stealthMaxScale: 2.2,
  stealthIdleSpeed: 2.5,
  stealthMaxSpeed: 10,
  stealthShelterMin: 0.2,
  stealthShelterFull: 0.85,
  stealthShelterBonus: 0.65,
  stealthDarkBonus: 0.55,
  stealthActiveMinScale: 1.15,
  dispatchHoldSeconds: 4.5,
  segmentEpsilon: 1e-9,
  eventCooldown: {
    'roadblock-ahead': 4,
    'spike-hit': 1.5,
    'chopper-inbound': 12,
    'stealth-evade': 7,
    'lkp-lost': 7,
    'pit-engage': 8,
  },
} as const;

export type PursuitTacticEvent =
  | 'roadblock-ahead'
  | 'spike-hit'
  | 'chopper-inbound'
  | 'stealth-evade'
  | 'lkp-lost'
  | 'pit-engage';

export type PursuitDispatchTone = 'alert' | 'chopper' | 'stealth' | 'info';

export interface RoadblockState {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly roadName: string;
  readonly halfWidth: number;
  readonly spikeOffset: number;
  readonly spikeHalfLength: number;
  readonly spikeHalfWidth: number;
  age: number;
  lifetime: number;
  spikeStripActive: boolean;
  announced: boolean;
}

export interface ChopperState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  orbitAngle: number;
  sweepPhase: number;
  beamX: number;
  beamZ: number;
  beamRadius: number;
  locked: boolean;
  lockSeconds: number;
  rotorAngle: number;
}

export interface LastKnownPos {
  active: boolean;
  x: number;
  z: number;
  radius: number;
  age: number;
  maxAge: number;
}

export interface PursuitTacticsState {
  readonly roadblocks: RoadblockState[];
  readonly chopper: ChopperState;
  readonly lkp: LastKnownPos;
  stealthEvadeScale: number;
  stealthActive: boolean;
  dispatchLine: string | null;
  dispatchTone: PursuitDispatchTone | null;
  dispatchTimer: number;
  nextRoadblockId: number;
  roadblockCooldown: number;
  wasSpotted: boolean;
  hadSighting: boolean;
  hasPlayerPos: boolean;
  lastPlayerX: number;
  lastPlayerZ: number;
  readonly eventCooldowns: Record<PursuitTacticEvent, number>;
}

export interface SpikeHitResult {
  readonly hit: boolean;
  readonly roadblockId: number;
  readonly frontLeft: boolean;
  readonly frontRight: boolean;
  readonly rearLeft: boolean;
  readonly rearRight: boolean;
}

export interface FlankTarget {
  readonly x: number;
  readonly z: number;
  readonly flanking: boolean;
  readonly side: -1 | 0 | 1;
}

export interface StealthEvadeResult {
  readonly scale: number;
  readonly stealthActive: boolean;
}

export interface AheadRoadPoint {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth?: number;
  readonly roadName?: string;
}

export interface PursuitTacticsInput {
  readonly dt: number;
  readonly heatLevel: number;
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerPrevX?: number;
  readonly playerPrevZ?: number;
  readonly playerYaw: number;
  readonly playerSpeed: number;
  readonly spotted: boolean;
  readonly shelter: number;
  readonly headlightsOff: boolean;
  readonly roadName: string;
  readonly aheadRoadPoint: AheadRoadPoint | null;
  readonly nearestCopDistance?: number;
  readonly rng?: () => number;
  readonly onFoot?: boolean;
}

export interface PursuitTacticsStepResult {
  readonly events: readonly PursuitTacticEvent[];
  readonly dispatchLine: string | null;
  readonly dispatchTone: PursuitDispatchTone | null;
  readonly spikeHit: SpikeHitResult | null;
  readonly evadeScale: number;
  readonly stealthActive: boolean;
  readonly chopperSpotted: boolean;
}

const ALL_EVENTS: readonly PursuitTacticEvent[] = [
  'spike-hit', 'chopper-inbound', 'roadblock-ahead', 'pit-engage', 'stealth-evade', 'lkp-lost',
];

const FALLBACK_ROAD = 'Coast Highway';

function emptyCooldowns(): Record<PursuitTacticEvent, number> {
  return { 'roadblock-ahead': 0, 'spike-hit': 0, 'chopper-inbound': 0, 'stealth-evade': 0, 'lkp-lost': 0, 'pit-engage': 0 };
}

export function createPursuitTactics(): PursuitTacticsState {
  return {
    roadblocks: [],
    chopper: {
      active: false, x: 0, y: PURSUIT_TACTICS.chopperAltitude, z: 0, yaw: 0,
      orbitAngle: 0, sweepPhase: 0, beamX: 0, beamZ: 0,
      beamRadius: PURSUIT_TACTICS.chopperBeamRadius, locked: false, lockSeconds: 0, rotorAngle: 0,
    },
    lkp: {
      active: false, x: 0, z: 0, radius: PURSUIT_TACTICS.lkpInitialRadius,
      age: 0, maxAge: PURSUIT_TACTICS.lkpDecaySeconds,
    },
    stealthEvadeScale: 1, stealthActive: false, dispatchLine: null, dispatchTone: null, dispatchTimer: 0,
    nextRoadblockId: 1, roadblockCooldown: 0, wasSpotted: false, hadSighting: false,
    hasPlayerPos: false, lastPlayerX: 0, lastPlayerZ: 0, eventCooldowns: emptyCooldowns(),
  };
}

export function resetPursuitTactics(state: PursuitTacticsState): void {
  state.roadblocks.length = 0;
  Object.assign(state.chopper, {
    active: false, x: 0, y: PURSUIT_TACTICS.chopperAltitude, z: 0, yaw: 0,
    orbitAngle: 0, sweepPhase: 0, beamX: 0, beamZ: 0,
    beamRadius: PURSUIT_TACTICS.chopperBeamRadius, locked: false, lockSeconds: 0, rotorAngle: 0,
  });
  Object.assign(state.lkp, {
    active: false, x: 0, z: 0, radius: PURSUIT_TACTICS.lkpInitialRadius,
    age: 0, maxAge: PURSUIT_TACTICS.lkpDecaySeconds,
  });
  state.stealthEvadeScale = 1;
  state.stealthActive = false;
  state.dispatchLine = null;
  state.dispatchTone = null;
  state.dispatchTimer = 0;
  state.nextRoadblockId = 1;
  state.roadblockCooldown = 0;
  state.wasSpotted = false;
  state.hadSighting = false;
  state.hasPlayerPos = false;
  state.lastPlayerX = 0;
  state.lastPlayerZ = 0;
  for (const event of ALL_EVENTS) state.eventCooldowns[event] = 0;
}

export function computeFlankTarget(
  copX: number, copZ: number, copIndex: number,
  playerX: number, playerZ: number, playerYaw: number, playerSpeed: number, heatLevel: number,
): FlankTarget {
  const fx = M.sin(playerYaw), fz = M.cos(playerYaw);
  const lx = fz, lz = -fx;
  const isOdd = Math.abs(copIndex) % 2 === 1;
  if (heatLevel < PURSUIT_TACTICS.pitMinHeat || !isOdd || Math.abs(playerSpeed) < PURSUIT_TACTICS.pitMinSpeed) {
    const along = heatLevel >= PURSUIT_TACTICS.pitMinHeat
      ? playerSpeed * PURSUIT_TACTICS.directLeadSeconds
      : -PURSUIT_TACTICS.trailBehind;
    return { x: playerX + fx * along, z: playerZ + fz * along, flanking: false, side: 0 };
  }
  const dx = copX - playerX, dz = copZ - playerZ;
  const copLateral = dx * lx + dz * lz;
  const side: -1 | 1 = Math.abs(copLateral) > PURSUIT_TACTICS.pitSideDeadzone
    ? (copLateral >= 0 ? 1 : -1)
    : ((Math.floor(Math.abs(copIndex) / 2) % 2 === 0) ? 1 : -1);
  const dist = M.hypot(dx, dz);
  const wideSpan = PURSUIT_TACTICS.pitWideDistance - PURSUIT_TACTICS.pitTuckDistance;
  const wideShare = wideSpan > 0 ? clamp((dist - PURSUIT_TACTICS.pitTuckDistance) / wideSpan, 0, 1) : 0;
  const lateral = side * (
    PURSUIT_TACTICS.pitContactLateral
    + (PURSUIT_TACTICS.pitApproachLateral - PURSUIT_TACTICS.pitContactLateral) * wideShare
  );
  return {
    x: playerX - fx * PURSUIT_TACTICS.pitRearOffset + lx * lateral,
    z: playerZ - fz * PURSUIT_TACTICS.pitRearOffset + lz * lateral,
    flanking: true,
    side,
  };
}

export function computeStealthEvadeScale(shelter: number, headlightsOff: boolean, speed: number): StealthEvadeResult {
  const speedRange = PURSUIT_TACTICS.stealthMaxSpeed - PURSUIT_TACTICS.stealthIdleSpeed;
  const speedFactor = speedRange > 0
    ? clamp(1 - (Math.abs(speed) - PURSUIT_TACTICS.stealthIdleSpeed) / speedRange, 0, 1)
    : (Math.abs(speed) <= PURSUIT_TACTICS.stealthIdleSpeed ? 1 : 0);
  const shelterSpan = PURSUIT_TACTICS.stealthShelterFull - PURSUIT_TACTICS.stealthShelterMin;
  const shelterFactor = shelterSpan > 0
    ? clamp((shelter - PURSUIT_TACTICS.stealthShelterMin) / shelterSpan, 0, 1)
    : (shelter >= PURSUIT_TACTICS.stealthShelterFull ? 1 : 0);
  const darkFactor = headlightsOff ? 1 : 0;
  const bonus = (shelterFactor * PURSUIT_TACTICS.stealthShelterBonus + darkFactor * PURSUIT_TACTICS.stealthDarkBonus) * speedFactor;
  const scale = clamp(1 + bonus, 1, PURSUIT_TACTICS.stealthMaxScale);
  return { scale, stealthActive: scale >= PURSUIT_TACTICS.stealthActiveMinScale };
}

function segmentHitsBox(
  x0: number, y0: number, x1: number, y1: number,
  minX: number, maxX: number, minY: number, maxY: number,
): boolean {
  let tMin = 0, tMax = 1;
  const dx = x1 - x0, dy = y1 - y0;
  if (Math.abs(dx) < PURSUIT_TACTICS.segmentEpsilon) {
    if (x0 < minX || x0 > maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - x0) * inv, t2 = (maxX - x0) * inv;
    if (t1 > t2) { const swap = t1; t1 = t2; t2 = swap; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  if (Math.abs(dy) < PURSUIT_TACTICS.segmentEpsilon) {
    if (y0 < minY || y0 > maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - y0) * inv, t2 = (maxY - y0) * inv;
    if (t1 > t2) { const swap = t1; t1 = t2; t2 = swap; }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  return tMax >= 0 && tMin <= 1;
}

export function checkSpikeStripHit(
  roadblock: RoadblockState, prevX: number, prevZ: number, x: number, z: number, yaw: number,
): SpikeHitResult {
  if (!roadblock.spikeStripActive) {
    return { hit: false, roadblockId: roadblock.id, frontLeft: false, frontRight: false, rearLeft: false, rearRight: false };
  }
  const c = M.cos(yaw), s = M.sin(yaw);
  const rc = M.cos(roadblock.yaw), rs = M.sin(roadblock.yaw);
  const minAcross = roadblock.spikeOffset - roadblock.spikeHalfLength;
  const maxAcross = roadblock.spikeOffset + roadblock.spikeHalfLength;
  const minAlong = -roadblock.spikeHalfWidth;
  const maxAlong = roadblock.spikeHalfWidth;

  const testWheel = (lx: number, lz: number): boolean => {
    const offX = lx * c + lz * s, offZ = lz * c - lx * s;
    const dx0 = prevX + offX - roadblock.x, dz0 = prevZ + offZ - roadblock.z;
    const dx1 = x + offX - roadblock.x, dz1 = z + offZ - roadblock.z;
    return segmentHitsBox(
      dx0 * rc - dz0 * rs, dz0 * rc + dx0 * rs,
      dx1 * rc - dz1 * rs, dz1 * rc + dx1 * rs,
      minAcross, maxAcross, minAlong, maxAlong,
    );
  };

  const track = PURSUIT_TACTICS.wheelHalfTrack, base = PURSUIT_TACTICS.wheelHalfBase;
  const frontLeft = testWheel(track, base);
  const frontRight = testWheel(-track, base);
  const rearLeft = testWheel(track, -base);
  const rearRight = testWheel(-track, -base);
  return {
    hit: frontLeft || frontRight || rearLeft || rearRight,
    roadblockId: roadblock.id,
    frontLeft, frontRight, rearLeft, rearRight,
  };
}

export function dispatchToneFor(event: PursuitTacticEvent): PursuitDispatchTone {
  switch (event) {
    case 'spike-hit':
    case 'roadblock-ahead':
    case 'pit-engage':
      return 'alert';
    case 'chopper-inbound':
      return 'chopper';
    case 'stealth-evade':
      return 'stealth';
    case 'lkp-lost':
      return 'info';
  }
}

export function formatDispatchCallout(event: PursuitTacticEvent, roadName: string, heatLevel: number): string {
  const road = roadName.trim().length > 0 ? roadName.trim() : FALLBACK_ROAD;
  const level = Math.max(1, Math.round(heatLevel));
  switch (event) {
    case 'roadblock-ahead':
      return `DISPATCH · HEAT ${level} · Roadblock set ahead on ${road}`;
    case 'spike-hit':
      return `DISPATCH · Suspect hit spike strip on ${road} — tyres punctured`;
    case 'chopper-inbound':
      return `AIR-1 · Heat ${level} pursuit — police chopper inbound over ${road}`;
    case 'stealth-evade':
      return `SCANNER · Suspect running dark near ${road} — visual fading`;
    case 'lkp-lost':
      return `DISPATCH · Lost visual on ${road} — sweeping last known position`;
    case 'pit-engage':
      return `UNIT-2 · Heat ${level} — flanking suspect for PIT on ${road}`;
  }
}

function tryEmit(
  state: PursuitTacticsState, events: PursuitTacticEvent[], emitted: Set<PursuitTacticEvent>, event: PursuitTacticEvent,
): void {
  if (emitted.has(event) || state.eventCooldowns[event] > 0) return;
  emitted.add(event);
  events.push(event);
  state.eventCooldowns[event] = PURSUIT_TACTICS.eventCooldown[event];
}

function stepRoadblocks(
  state: PursuitTacticsState, input: PursuitTacticsInput, dt: number, prevX: number, prevZ: number,
  events: PursuitTacticEvent[], emitted: Set<PursuitTacticEvent>,
): SpikeHitResult | null {
  state.roadblockCooldown = Math.max(0, state.roadblockCooldown - dt);
  const fx = M.sin(input.playerYaw), fz = M.cos(input.playerYaw);
  let spikeHit: SpikeHitResult | null = null;

  for (let i = state.roadblocks.length - 1; i >= 0; i--) {
    const rb = state.roadblocks[i];
    if (!rb) continue;
    rb.age += dt;
    if (rb.spikeStripActive && !input.onFoot) {
      const hit = checkSpikeStripHit(rb, prevX, prevZ, input.playerX, input.playerZ, input.playerYaw);
      if (hit.hit) {
        rb.spikeStripActive = false;
        if (!spikeHit) spikeHit = hit;
        tryEmit(state, events, emitted, 'spike-hit');
      }
    }
    const toX = rb.x - input.playerX, toZ = rb.z - input.playerZ;
    const dist = M.hypot(toX, toZ);
    const along = toX * fx + toZ * fz;
    if (rb.age >= rb.lifetime || dist > PURSUIT_TACTICS.roadblockDespawnDistance || along < -PURSUIT_TACTICS.roadblockDespawnBehind) {
      state.roadblocks.splice(i, 1);
    }
  }

  const ahead = input.aheadRoadPoint;
  if (
    input.heatLevel >= PURSUIT_TACTICS.roadblockMinHeat
    && state.roadblocks.length < PURSUIT_TACTICS.maxRoadblocks
    && state.roadblockCooldown <= 0
    && ahead !== null
  ) {
    const distPlayer = M.hypot(ahead.x - input.playerX, ahead.z - input.playerZ);
    const spaced = state.roadblocks.every(
      (existing) => M.hypot(existing.x - ahead.x, existing.z - ahead.z) >= PURSUIT_TACTICS.roadblockMinSpacing,
    );
    if (distPlayer >= PURSUIT_TACTICS.roadblockMinSpawnDist && spaced) {
      const halfWidth = ahead.halfWidth ?? PURSUIT_TACTICS.roadblockHalfWidth;
      const spikeHalfLength = Math.min(PURSUIT_TACTICS.spikeHalfLength, halfWidth * PURSUIT_TACTICS.spikeWidthShare);
      state.roadblocks.push({
        id: state.nextRoadblockId++, x: ahead.x, z: ahead.z, yaw: ahead.yaw,
        roadName: ahead.roadName ?? input.roadName, halfWidth, spikeOffset: 0,
        spikeHalfLength, spikeHalfWidth: PURSUIT_TACTICS.spikeHalfWidth,
        age: 0, lifetime: PURSUIT_TACTICS.roadblockLifetime, spikeStripActive: true, announced: true,
      });
      state.roadblockCooldown = PURSUIT_TACTICS.roadblockSpawnCooldown;
      tryEmit(state, events, emitted, 'roadblock-ahead');
    }
  }
  return spikeHit;
}

function stepLkp(
  state: PursuitTacticsState, input: PursuitTacticsInput, dt: number,
  events: PursuitTacticEvent[], emitted: Set<PursuitTacticEvent>,
): void {
  const lkp = state.lkp;
  if (input.spotted) {
    lkp.active = false;
    lkp.x = input.playerX;
    lkp.z = input.playerZ;
    lkp.age = 0;
    lkp.radius = PURSUIT_TACTICS.lkpInitialRadius;
    state.wasSpotted = true;
    state.hadSighting = true;
    return;
  }
  if (!lkp.active && (state.wasSpotted || !state.hadSighting)) {
    if (!state.hadSighting) {
      lkp.x = input.playerX;
      lkp.z = input.playerZ;
      state.hadSighting = true;
    }
    lkp.active = true;
    lkp.age = 0;
    lkp.radius = PURSUIT_TACTICS.lkpInitialRadius;
    state.wasSpotted = false;
    tryEmit(state, events, emitted, 'lkp-lost');
  }
  if (lkp.active) {
    lkp.age += dt;
    lkp.radius = Math.min(PURSUIT_TACTICS.lkpMaxRadius, PURSUIT_TACTICS.lkpInitialRadius + lkp.age * PURSUIT_TACTICS.lkpExpandRate);
    if (lkp.age >= lkp.maxAge) lkp.active = false;
  }
}

function stepChopper(
  state: PursuitTacticsState, input: PursuitTacticsInput, dt: number,
  events: PursuitTacticEvent[], emitted: Set<PursuitTacticEvent>,
): void {
  const chopper = state.chopper;
  if (input.heatLevel < PURSUIT_TACTICS.chopperMinHeat) {
    chopper.active = false;
    chopper.locked = false;
    chopper.lockSeconds = 0;
    return;
  }
  const anchorX = input.spotted || chopper.locked || !state.lkp.active ? input.playerX : state.lkp.x;
  const anchorZ = input.spotted || chopper.locked || !state.lkp.active ? input.playerZ : state.lkp.z;

  if (!chopper.active) {
    chopper.active = true;
    chopper.orbitAngle = input.rng ? input.rng() * M.PI * 2 : 0;
    chopper.sweepPhase = 0;
    chopper.x = anchorX + M.cos(chopper.orbitAngle) * PURSUIT_TACTICS.chopperOrbitRadius;
    chopper.y = PURSUIT_TACTICS.chopperAltitude;
    chopper.z = anchorZ + M.sin(chopper.orbitAngle) * PURSUIT_TACTICS.chopperOrbitRadius;
    chopper.beamX = anchorX;
    chopper.beamZ = anchorZ;
    chopper.beamRadius = PURSUIT_TACTICS.chopperBeamRadius;
    chopper.locked = false;
    chopper.lockSeconds = 0;
    tryEmit(state, events, emitted, 'chopper-inbound');
  }

  const speedScale = input.heatLevel >= 5 ? PURSUIT_TACTICS.chopperHeat5SpeedScale : 1;
  chopper.orbitAngle += PURSUIT_TACTICS.chopperOrbitSpeed * speedScale * dt;
  chopper.sweepPhase += PURSUIT_TACTICS.chopperSweepSpeed * speedScale * dt;
  chopper.rotorAngle += PURSUIT_TACTICS.chopperRotorSpeed * dt;

  const desiredX = anchorX + M.cos(chopper.orbitAngle) * PURSUIT_TACTICS.chopperOrbitRadius;
  const desiredZ = anchorZ + M.sin(chopper.orbitAngle) * PURSUIT_TACTICS.chopperOrbitRadius;
  const moveAlpha = 1 - M.exp(-PURSUIT_TACTICS.chopperMoveRate * dt);
  chopper.x += (desiredX - chopper.x) * moveAlpha;
  chopper.z += (desiredZ - chopper.z) * moveAlpha;
  chopper.y = PURSUIT_TACTICS.chopperAltitude;

  const sheltered = input.shelter > PURSUIT_TACTICS.chopperShelterSuppress;
  const sweepX = anchorX + M.cos(chopper.sweepPhase) * PURSUIT_TACTICS.chopperSweepRadius;
  const sweepZ = anchorZ + M.sin(chopper.sweepPhase * PURSUIT_TACTICS.chopperSweepCrossRatio) * PURSUIT_TACTICS.chopperSweepRadius;
  const trackPlayer = !sheltered && (input.spotted || chopper.locked);
  const beamAlpha = 1 - M.exp(-PURSUIT_TACTICS.chopperBeamFollowRate * dt);
  chopper.beamX += ((trackPlayer ? input.playerX : sweepX) - chopper.beamX) * beamAlpha;
  chopper.beamZ += ((trackPlayer ? input.playerZ : sweepZ) - chopper.beamZ) * beamAlpha;
  chopper.yaw = M.atan2(chopper.beamX - chopper.x, chopper.beamZ - chopper.z);

  if (sheltered) {
    chopper.locked = false;
    chopper.lockSeconds = 0;
    chopper.beamRadius = PURSUIT_TACTICS.chopperBeamRadius;
    return;
  }

  const beamDist = M.hypot(chopper.beamX - input.playerX, chopper.beamZ - input.playerZ);
  if (beamDist <= PURSUIT_TACTICS.chopperLockRadius) {
    chopper.locked = true;
    chopper.lockSeconds += dt;
    chopper.beamRadius = PURSUIT_TACTICS.chopperBeamLockedRadius;
  } else {
    chopper.locked = false;
    chopper.lockSeconds = 0;
    chopper.beamRadius = PURSUIT_TACTICS.chopperBeamRadius;
  }
}

export function stepPursuitTactics(state: PursuitTacticsState, input: PursuitTacticsInput): PursuitTacticsStepResult {
  const dt = Math.max(0, input.dt);
  for (const event of ALL_EVENTS) state.eventCooldowns[event] = Math.max(0, state.eventCooldowns[event] - dt);
  if (state.dispatchTimer > 0) {
    state.dispatchTimer = Math.max(0, state.dispatchTimer - dt);
    if (state.dispatchTimer === 0) {
      state.dispatchLine = null;
      state.dispatchTone = null;
    }
  }

  if (input.heatLevel <= 0) {
    state.roadblocks.length = 0;
    state.chopper.active = false;
    state.chopper.locked = false;
    state.chopper.lockSeconds = 0;
    state.lkp.active = false;
    state.lkp.age = 0;
    state.stealthEvadeScale = 1;
    state.stealthActive = false;
    state.wasSpotted = false;
    state.hadSighting = false;
    state.roadblockCooldown = 0;
    state.lastPlayerX = input.playerX;
    state.lastPlayerZ = input.playerZ;
    state.hasPlayerPos = true;
    return { events: [], dispatchLine: null, dispatchTone: null, spikeHit: null, evadeScale: 1, stealthActive: false, chopperSpotted: false };
  }

  const prevX = input.playerPrevX ?? (state.hasPlayerPos ? state.lastPlayerX : input.playerX);
  const prevZ = input.playerPrevZ ?? (state.hasPlayerPos ? state.lastPlayerZ : input.playerZ);
  const events: PursuitTacticEvent[] = [];
  const emitted = new Set<PursuitTacticEvent>();

  const spikeHit = stepRoadblocks(state, input, dt, prevX, prevZ, events, emitted);
  stepLkp(state, input, dt, events, emitted);
  stepChopper(state, input, dt, events, emitted);

  const chopperSpotted = state.chopper.active && state.chopper.locked;
  const effectivelySpotted = input.spotted || chopperSpotted;
  const stealth = computeStealthEvadeScale(input.shelter, input.headlightsOff, input.playerSpeed);
  const prevStealth = state.stealthActive;
  state.stealthActive = !effectivelySpotted && stealth.stealthActive;
  state.stealthEvadeScale = !effectivelySpotted ? stealth.scale : 1;
  if (state.stealthActive && !prevStealth) tryEmit(state, events, emitted, 'stealth-evade');

  if (
    input.heatLevel >= PURSUIT_TACTICS.pitMinHeat
    && input.spotted
    && Math.abs(input.playerSpeed) >= PURSUIT_TACTICS.pitMinSpeed
    && input.nearestCopDistance !== undefined
    && input.nearestCopDistance <= PURSUIT_TACTICS.pitEngageDistance
  ) {
    tryEmit(state, events, emitted, 'pit-engage');
  }

  state.lastPlayerX = input.playerX;
  state.lastPlayerZ = input.playerZ;
  state.hasPlayerPos = true;

  let dispatchLine: string | null = null;
  let dispatchTone: PursuitDispatchTone | null = null;
  if (events.length > 0) {
    let primary = events[0];
    for (const candidate of ALL_EVENTS) {
      if (emitted.has(candidate)) { primary = candidate; break; }
    }
    if (primary) {
      dispatchLine = formatDispatchCallout(primary, input.roadName, input.heatLevel);
      dispatchTone = dispatchToneFor(primary);
      state.dispatchLine = dispatchLine;
      state.dispatchTone = dispatchTone;
      state.dispatchTimer = PURSUIT_TACTICS.dispatchHoldSeconds;
    }
  }

  return {
    events,
    dispatchLine,
    dispatchTone,
    spikeHit,
    evadeScale: state.stealthEvadeScale,
    stealthActive: state.stealthActive,
    chopperSpotted,
  };
}
