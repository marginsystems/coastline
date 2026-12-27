import type { CitizenInteraction } from '../../../sim/world/citizen-interaction.ts';
import { returnToTraffic, type ContactReturn } from '../../../sim/world/contact-return.ts';
import type { TrafficPlayback } from '../../../net/contact-playback.ts';
import {
  createRemoteInterpTrack,
  stepRemoteInterp,
  type RemoteInterpSample,
  type RemoteInterpTrack,
} from '../../../net/remote-interp.ts';
import { clamp, lerp } from '../../../sim/math.ts';
import {
  CITIZEN_DRIVE, applyCitizenImpulseToBody, pushVehicleFromWorldBlocks,
  reconcilePredictiveCitizenVehicle,
  resolveCitizenToCitizenContacts,
  type CitizenContactBody,
  type ContactStart,
  stepPredictiveCitizenVehicle,
  type PredictiveVehicleState,
} from '../../../sim/world/citizen-drive.ts';
import { RESPONSE } from '../../../sim/world/emergency-traffic.ts';
import { moodTagOf, type CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { CITIZEN_PANIC, computeFleeDirection } from '../../../sim/world/citizen-panic.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import { phaseActivityLabel, type DecodedCitizenSnap } from '../../../sim/world/citizen-sync.ts';
import { CITIZEN_TURN, faceMovement, steerToward, type TurnState } from '../../../sim/world/citizen-turn.ts';
import { CITIZENS, type CitizenPhaseKind, type CitizenRegistry } from '../../../sim/world/citizens.ts';
import {
  nearestSidewalkPoint,
  resolveWalkerVehicleAvoidance,
  type WalkerCircleObstacle,
  type WalkerVehicleObstacle,
} from '../../../sim/world/citizen-walk-nav.ts';
import { pushOutOfBlocks, shoreAt, type World } from '../../../sim/world/world.ts';

const DRIVER_SIGHT = { stepMetres: 2, wallMetres: 2.6 } as const;
const DRIVER_WALK = {
  arriveMetres: 0.65,
  headwayShare: 0.5,
  sameRoad: 0.7,
  onward: [{ ahead: 1, aside: 0 }, { ahead: 0, aside: 1 }, { ahead: 0, aside: -1 }, { ahead: -1, aside: 0 }],
  blocked: [{ ahead: 0, aside: 1 }, { ahead: 0, aside: -1 }, { ahead: -1, aside: 0 }],
} as const;
interface QuarterTurn { readonly ahead: number; readonly aside: number }

export interface RemoteCitizenRender extends CitizenInteraction {
  handoff?: ContactReturn;
  pendingHit?: number;
  chain?: Set<number>;
  readonly id: number;
  readonly track: RemoteInterpTrack;
  readonly vehicle: PredictiveVehicleState;
  sample: RemoteInterpSample;
  seq: number;
  phase: CitizenPhaseKind;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  steer: number;
  yawRate: number;
  longAccel: number;
  latAccel: number;
  speed: number;
  renderSpeed: number;
  paint: number;
  inVehicle: boolean;
  braking: boolean;
  wrecked: boolean;
  walking: boolean;
  stride: number;
  moodTag: CitizenMoodTag;
  energy: number;
  stress: number;
  aggression: number;
  delayMinutes: number;
  activityLabel: string;
  panicSeconds: number;
  panicDirX: number;
  panicDirZ: number;
  panicReturning: boolean;
  panicStressBonus: number;
  panicAggressionBonus: number;
  lastSeenElapsed: number;
  turn?: TurnState;
}

export interface EvictedCitizenDriver {
  readonly id: number;
  readonly seed: number;
  x: number;
  z: number;
  yaw: number;
  stride: number;
  age: number;
  walking: boolean;
  panicSeconds: number;
  panicDirX: number;
  panicDirZ: number;
  sidewalkX: number;
  sidewalkZ: number;
  sidewalkTx: number;
  sidewalkTz: number;
  reachedSidewalk: boolean;
  stalledSeconds: number;
  turn?: TurnState;
}

export interface EvictedDriverConfig {
  readonly kerbSide: number;
  readonly stepBack: number;
  readonly pauseSeconds: number;
  readonly walkSpeed: number;
  readonly legMetres: number;
  readonly stalledSeconds: number;
  readonly lifetimeSeconds: number;
  readonly drawnMetres: number;
  readonly mostDrivers: number;
}

function makePredictiveState(snap: DecodedCitizenSnap, speed: number): PredictiveVehicleState {
  return {
    simX: snap.x,
    simZ: snap.z,
    simYaw: snap.yaw,
    errX: 0,
    errZ: 0,
    errYaw: 0,
    vx: snap.vx,
    vz: snap.vz,
    speed,
    steer: snap.steer,
    yawRate: snap.yawRate,
    longAccel: 0,
    latAccel: 0,
    shoveTimer: 0,
    localImpulseGrace: 0,
    braking: snap.braking,
    wrecked: snap.wrecked,
  };
}

export function spawnEvictedCitizenDriver(
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  registry: CitizenRegistry,
  cfg: EvictedDriverConfig,
  id: number,
  x: number,
  z: number,
  yaw: number,
  world?: World,
  exactPose = false,
): void {
  if (evictedDrivers.has(id)) return;
  const profile = registry.citizens[id];
  const seed = profile ? profile.seed : id;
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  const sx = exactPose ? x : x + cosine * cfg.kerbSide + sine * cfg.stepBack;
  const sz = exactPose ? z : z - sine * cfg.kerbSide + cosine * cfg.stepBack;
  const side = world ? nearestSidewalkPoint(world, sx, sz) : { x: sx + cosine * 3.5, z: sz - sine * 3.5, tx: sine, tz: cosine };
  const walkSign = (seed & 1) === 0 ? 1 : -1;
  evictedDrivers.set(id, {
    id,
    seed,
    x: sx,
    z: sz,
    yaw: exactPose ? yaw : yaw + Math.PI,
    stride: 0,
    age: 0,
    walking: false,
    panicSeconds: 0,
    panicDirX: 0,
    panicDirZ: 0,
    sidewalkX: side.x,
    sidewalkZ: side.z,
    sidewalkTx: side.tx * walkSign,
    sidewalkTz: side.tz * walkSign,
    reachedSidewalk: false,
    stalledSeconds: 0,
  });
}

function aimAlongPavement(ev: EvictedCitizenDriver, metres: number, turns: readonly QuarterTurn[], world?: World): void {
  const { x, z, sidewalkTx, sidewalkTz } = ev;
  ev.sidewalkX = x + sidewalkTx * metres;
  ev.sidewalkZ = z + sidewalkTz * metres;
  if (!world) return;
  for (const { ahead, aside } of turns) {
    const hx = sidewalkTx * ahead + sidewalkTz * aside, hz = sidewalkTz * ahead - sidewalkTx * aside;
    const side = nearestSidewalkPoint(world, x + hx * metres, z + hz * metres);
    if ((side.x - x) * hx + (side.z - z) * hz < metres * DRIVER_WALK.headwayShare) continue;
    const along = side.tx * hx + side.tz * hz, follows = Math.abs(along) > DRIVER_WALK.sameRoad;
    ev.sidewalkX = side.x;
    ev.sidewalkZ = side.z;
    ev.sidewalkTx = follows ? side.tx * Math.sign(along) : hx;
    ev.sidewalkTz = follows ? side.tz * Math.sign(along) : hz;
    return;
  }
}

function returnToPavement(ev: EvictedCitizenDriver, world?: World): void {
  const { x, z, panicDirX: tx, panicDirZ: tz } = ev;
  const side = world ? nearestSidewalkPoint(world, x, z) : { x, z, tx, tz };
  const onward = side.tx * tx + side.tz * tz < 0 ? -1 : 1;
  ev.sidewalkX = side.x;
  ev.sidewalkZ = side.z;
  ev.sidewalkTx = side.tx * onward;
  ev.sidewalkTz = side.tz * onward;
  ev.stalledSeconds = 0;
}

function atPavementPoint(ev: EvictedCitizenDriver): boolean {
  const dx = ev.sidewalkX - ev.x, dz = ev.sidewalkZ - ev.z;
  if (Math.hypot(dx, dz) <= DRIVER_WALK.arriveMetres) return true;
  return ev.reachedSidewalk && ev.stalledSeconds > 0 && dx * ev.sidewalkTx + dz * ev.sidewalkTz <= DRIVER_WALK.arriveMetres;
}

type Spot = Pick<EvictedCitizenDriver, 'x' | 'z'>;

function behindWall(world: World, observer: Spot, { x, z }: Spot, away: number): boolean {
  const looks = Math.ceil(away / DRIVER_SIGHT.stepMetres);
  for (let i = 1; i < looks; i++) {
    const at = i / looks;
    if (pushOutOfBlocks(world, lerp(observer.x, x, at), lerp(observer.z, z, at), 0, DRIVER_SIGHT.wallMetres, 0)) return true;
  }
  return false;
}

function dropDriversOverLimit(evictedDrivers: Map<number, EvictedCitizenDriver>, cfg: EvictedDriverConfig, observer: Spot, world?: World): void {
  const surplus = evictedDrivers.size - cfg.mostDrivers;
  if (surplus <= 0) return;
  const ranked = Array.from(evictedDrivers.values(), (driver) => {
    const away = Math.hypot(driver.x - observer.x, driver.z - observer.z);
    const unseen = away > cfg.drawnMetres || world !== undefined && behindWall(world, observer, driver, away);
    return { id: driver.id, rank: away + (unseen ? cfg.drawnMetres : 0) };
  }).sort((a, b) => b.rank - a.rank);
  for (const { id } of ranked.slice(0, surplus)) evictedDrivers.delete(id);
}

export function panicEvictedCitizenDrivers(
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  threatX: number,
  threatZ: number,
  radius: number = CITIZEN_PANIC.radius,
): number {
  const r2 = radius * radius;
  let panicked = 0;
  for (const ev of evictedDrivers.values()) {
    const dx = ev.x - threatX;
    const dz = ev.z - threatZ;
    if (dx * dx + dz * dz > r2) continue;
    const dir = computeFleeDirection(ev.x, ev.z, threatX, threatZ, ev.seed);
    ev.panicSeconds = CITIZEN_PANIC.durationSeconds;
    ev.panicDirX = dir.dx;
    ev.panicDirZ = dir.dz;
    ev.yaw = Math.atan2(dir.dx, dir.dz);
    panicked++;
  }
  return panicked;
}

export function panicRemoteCitizenWalkers(
  remotes: Map<number, RemoteCitizenRender>,
  threatX: number,
  threatZ: number,
  radius: number = CITIZEN_PANIC.radius,
): number {
  const r2 = radius * radius;
  let panicked = 0;
  for (const r of remotes.values()) {
    if (r.inVehicle || r.wrecked || r.phase === 'sleeping' || isIndoorPhase(r.phase)) continue;
    const dx = r.x - threatX;
    const dz = r.z - threatZ;
    if (dx * dx + dz * dz > r2) continue;
    const wasPanicking = r.panicSeconds > 0;
    const dir = computeFleeDirection(r.x, r.z, threatX, threatZ, r.id);
    r.panicSeconds = CITIZEN_PANIC.durationSeconds;
    r.panicDirX = dir.dx;
    r.panicDirZ = dir.dz;
    r.panicReturning = true;
    r.activityLabel = CITIZEN_PANIC.activityLabel;
    if (!wasPanicking) {
      r.panicStressBonus = Math.min(100, r.panicStressBonus + CITIZEN_PANIC.stressHit);
      r.panicAggressionBonus = Math.min(100, r.panicAggressionBonus + CITIZEN_PANIC.aggressionHit);
      r.stress = Math.min(100, r.stress + CITIZEN_PANIC.stressHit);
      r.aggression = Math.min(100, r.aggression + CITIZEN_PANIC.aggressionHit);
      r.moodTag = moodTagOf({ energy: r.energy, stress: r.stress, aggression: r.aggression });
    }
    panicked++;
  }
  return panicked;
}

export function stepEvictedCitizenDrivers(
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  cfg: EvictedDriverConfig,
  dt: number,
  world?: World,
  vehicleBoxes: readonly WalkerVehicleObstacle[] = [],
  obstacles: readonly WalkerCircleObstacle[] = [],
  observer: Spot = { x: 0, z: 0 },
): void {
  dropDriversOverLimit(evictedDrivers, cfg, observer, world);
  for (const [id, ev] of evictedDrivers) {
    ev.age += dt;
    if (ev.age >= cfg.lifetimeSeconds && Math.hypot(ev.x - observer.x, ev.z - observer.z) > cfg.drawnMetres) {
      evictedDrivers.delete(id);
      continue;
    }
    if (ev.panicSeconds > 0) {
      ev.panicSeconds = Math.max(0, ev.panicSeconds - dt);
      const fleeSpeed = cfg.walkSpeed * CITIZEN_PANIC.fleeSpeedScale;
      let nx = ev.x + ev.panicDirX * fleeSpeed * dt;
      let nz = ev.z + ev.panicDirZ * fleeSpeed * dt;
      if (world) {
        const shoreLimit = shoreAt(world.map, nx) - CITIZEN_PANIC.shoreBufferMetres;
        if (nz > shoreLimit && nz > ev.z) {
          nz = Math.max(ev.z, shoreLimit);
          if (ev.panicDirZ > 0) ev.panicDirZ = -Math.abs(ev.panicDirZ);
        }
        const push = pushOutOfBlocks(world, nx, nz, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
        if (push) {
          nx += push.x + push.nx * 0.02;
          nz += push.z + push.nz * 0.02;
        }
      }
      if (vehicleBoxes.length > 0 || obstacles.length > 0) {
        const avoided = resolveWalkerVehicleAvoidance(ev.x, ev.z, nx, nz, fleeSpeed, dt, vehicleBoxes, obstacles);
        nx = avoided.x;
        nz = avoided.z;
      }
      const moved = Math.hypot(nx - ev.x, nz - ev.z);
      ev.x = nx;
      ev.z = nz;
      steerToward(ev, Math.atan2(ev.panicDirX, ev.panicDirZ), CITIZEN_TURN.panicRate, dt);
      ev.stride += moved;
      ev.walking = moved > 1e-3;
      if (ev.panicSeconds === 0) returnToPavement(ev, world);
    } else if (ev.age > cfg.pauseSeconds) {
      if (atPavementPoint(ev)) {
        ev.reachedSidewalk = true;
        aimAlongPavement(ev, cfg.legMetres, DRIVER_WALK.onward, world);
      }
      const toSideX = ev.sidewalkX - ev.x;
      const toSideZ = ev.sidewalkZ - ev.z;
      const distSide = Math.hypot(toSideX, toSideZ) || 1;
      const dirX = toSideX / distSide;
      const dirZ = toSideZ / distSide;
      const moveSpeed = ev.reachedSidewalk ? cfg.walkSpeed : cfg.walkSpeed * 1.35;
      const stepDist = moveSpeed * dt;
      let nx = ev.x + dirX * stepDist;
      let nz = ev.z + dirZ * stepDist;
      let yielded = false;
      if (vehicleBoxes.length > 0 || obstacles.length > 0) {
        const avoided = resolveWalkerVehicleAvoidance(ev.x, ev.z, nx, nz, moveSpeed, dt, vehicleBoxes, obstacles);
        nx = avoided.x;
        nz = avoided.z;
        yielded = avoided.yielded;
      }
      if (world) {
        const shoreLimit = shoreAt(world.map, nx) - CITIZEN_PANIC.shoreBufferMetres;
        if (nz > shoreLimit && nz > ev.z) nz = Math.max(ev.z, shoreLimit);
        const push = pushOutOfBlocks(world, nx, nz, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
        if (push) {
          nx += push.x + push.nx * 0.02;
          nz += push.z + push.nz * 0.02;
        }
      }
      const mdx = nx - ev.x;
      const mdz = nz - ev.z;
      const moved = Math.hypot(mdx, mdz);
      ev.x = nx;
      ev.z = nz;
      if (moved > 1e-3) {
        faceMovement(ev, mdx, mdz, dt);
        ev.stride += moved;
      }
      ev.walking = !yielded && moved > 1e-3;
      const onward = mdx * dirX + mdz * dirZ > stepDist * 0.2;
      ev.stalledSeconds = onward ? 0 : ev.stalledSeconds + dt;
      if (ev.stalledSeconds >= cfg.stalledSeconds) {
        ev.reachedSidewalk = true;
        ev.stalledSeconds = 0;
        aimAlongPavement(ev, cfg.legMetres, DRIVER_WALK.blocked, world);
      }
    } else {
      ev.walking = false;
    }
  }
}

export function applyRemoteCitizenVehicleImpulse(
  remotes: Map<number, RemoteCitizenRender>,
  citizenId: number,
  dvx: number,
  dvz: number,
  dyawRate: number,
  pushX = 0,
  pushZ = 0,
): boolean {
  const r = remotes.get(citizenId);
  if (!r || !r.inVehicle) return false;
  const v = r.vehicle;
  v.simX = r.x + pushX;
  v.simZ = r.z + pushZ;
  v.simYaw = r.yaw;
  v.errX = v.errZ = v.errYaw = 0;
  const base = r.handoff?.previous ? r : v;
  const body = { x: v.simX, z: v.simZ, yaw: r.yaw, vx: base.vx, vz: base.vz, speed: base.speed,
    yawRate: base.yawRate, shoveTimer: v.shoveTimer, braking: true };
  applyCitizenImpulseToBody(body, dvx, dvz, dyawRate);
  v.vx = body.vx; v.vz = body.vz; v.speed = body.speed; v.yawRate = body.yawRate; v.shoveTimer = body.shoveTimer;
  v.localImpulseGrace = CITIZEN_DRIVE.predictionGrace;
  r.handoff = { vx: v.vx, vz: v.vz };
  for (const id of r.chain ?? []) {
    const member = remotes.get(id);
    if (member && member.chain === r.chain) member.vehicle.localImpulseGrace = v.localImpulseGrace;
  }
  v.braking = true;
  r.x = v.simX + v.errX;
  r.z = v.simZ + v.errZ;
  r.vx = v.vx;
  r.vz = v.vz;
  r.yawRate = v.yawRate;
  r.speed = r.renderSpeed = r.wrecked ? 0 : v.speed;
  r.braking = true;
  return true;
}

export function upsertRemoteCitizenRender(
  remotes: Map<number, RemoteCitizenRender>,
  knownWrecked: Set<number>,
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  registry: CitizenRegistry,
  evCfg: EvictedDriverConfig,
  snap: DecodedCitizenSnap,
  elapsed: number,
  world?: World,
  takenCitizenIds?: ReadonlySet<number>,
  serverTimeMs = 0,
): void {
  const existing = remotes.get(snap.id);
  const recvTimeMs = elapsed * 1000;
  const speed = snap.wrecked ? 0 : snap.speed;
  const driving = snap.inVehicle && !snap.wrecked;
  if (snap.wrecked && snap.inVehicle && !knownWrecked.has(snap.id)) {
    knownWrecked.add(snap.id);
    spawnEvictedCitizenDriver(evictedDrivers, registry, evCfg, snap.id, snap.x, snap.z, snap.yaw, world, false);
  } else if (!snap.wrecked) {
    knownWrecked.delete(snap.id);
    if (!takenCitizenIds?.has(snap.id)) evictedDrivers.delete(snap.id);
  }
  if (!existing) {
    const sample: RemoteInterpSample = {
      x: snap.x, y: 0, z: snap.z, yaw: snap.yaw, speed, driving, alive: true,
      seq: 1, serverTimeMs, recvTimeMs,
    };
    remotes.set(snap.id, {
      id: snap.id,
      track: createRemoteInterpTrack(sample),
      vehicle: makePredictiveState(snap, speed),
      sample,
      seq: 1,
      phase: snap.phase,
      x: snap.x,
      z: snap.z,
      yaw: snap.yaw,
      vx: snap.vx,
      vz: snap.vz,
      steer: snap.steer,
      yawRate: snap.yawRate,
      longAccel: 0,
      latAccel: 0,
      speed,
      renderSpeed: speed,
      paint: snap.paint,
      inVehicle: snap.inVehicle,
      braking: snap.braking,
      wrecked: snap.wrecked,
      walking: snap.walking,
      stride: 0,
      moodTag: snap.moodTag,
      energy: snap.energy,
      stress: snap.stress,
      aggression: snap.aggression,
      delayMinutes: snap.delayMinutes,
      activityLabel: phaseActivityLabel(snap.phase),
      panicSeconds: 0,
      panicDirX: 0,
      panicDirZ: 0,
      panicReturning: false,
      panicStressBonus: 0,
      panicAggressionBonus: 0,
      lastSeenElapsed: elapsed,
    });
    return;
  }
  const snapDt = Math.max(0.02, serverTimeMs > 0 && existing.sample.serverTimeMs > 0
    ? (serverTimeMs - existing.sample.serverTimeMs) / 1000 : elapsed - existing.lastSeenElapsed);
  const nextSeq = existing.seq + 1;
  existing.seq = nextSeq;
  existing.sample = {
    x: snap.x, y: 0, z: snap.z, yaw: snap.yaw, speed, driving, alive: true,
    seq: nextSeq, serverTimeMs, recvTimeMs,
  };
  if (!snap.inVehicle || existing.phase !== snap.phase || Math.hypot(snap.x - existing.x, snap.z - existing.z) > RESPONSE.reset) {
    existing.chain?.delete(existing.id); existing.chain = undefined;
    existing.handoff = undefined;
    existing.pendingHit = undefined;
    existing.vehicle.localImpulseGrace = 0;
  }
  if (snap.inVehicle) {
    if (existing.inVehicle) {
      reconcilePredictiveCitizenVehicle(
        existing.vehicle,
        snap.x,
        snap.z,
        snap.yaw,
        speed,
        snap.vx,
        snap.vz,
        snap.steer,
        snap.yawRate,
        snap.wrecked,
        snap.braking,
        snapDt,
      );
    } else {
      const fresh = makePredictiveState(snap, speed);
      Object.assign(existing.vehicle, fresh);
    }
  }
  existing.phase = snap.phase;
  existing.speed = speed;
  existing.paint = snap.paint;
  existing.inVehicle = snap.inVehicle;
  existing.braking = snap.braking;
  existing.wrecked = snap.wrecked;
  existing.walking = snap.walking;
  existing.energy = snap.energy;
  existing.stress = Math.min(100, snap.stress + existing.panicStressBonus);
  existing.aggression = Math.min(100, snap.aggression + existing.panicAggressionBonus);
  existing.moodTag = existing.panicStressBonus > 0 || existing.panicAggressionBonus > 0
    ? moodTagOf({ energy: existing.energy, stress: existing.stress, aggression: existing.aggression })
    : snap.moodTag;
  existing.delayMinutes = snap.delayMinutes;
  if (snap.inVehicle || isIndoorPhase(snap.phase) || snap.phase === 'sleeping') {
    existing.panicSeconds = 0;
    existing.panicDirX = 0;
    existing.panicDirZ = 0;
    existing.panicReturning = false;
  }
  if (existing.panicSeconds <= 0) existing.activityLabel = phaseActivityLabel(snap.phase);
  existing.lastSeenElapsed = elapsed;
}

export function stepRemoteCitizenRenders(
  remotes: Map<number, RemoteCitizenRender>,
  remoteVehicleIds: Set<number>,
  staleSeconds: number,
  elapsed: number,
  dt: number,
  world?: World,
  trafficView?: TrafficPlayback,
  lastUpdateElapsed: number = elapsed,
): void {
  const nowMs = elapsed * 1000;
  const connected = new Map<number, number>();
  for (const r of remotes.values()) {
    if (r.inVehicle && r.vehicle.localImpulseGrace > 0 && elapsed - r.lastSeenElapsed <= staleSeconds) {
      connected.set(r.id, Math.max(0, r.vehicle.localImpulseGrace - dt));
    }
  }
  const starts = connected.size > 0 ? new Map<number, ContactStart>() : undefined;
  for (const [id, r] of remotes) {
    if (lastUpdateElapsed - r.lastSeenElapsed > staleSeconds) {
      remotes.delete(id);
      remoteVehicleIds.delete(id);
      continue;
    }
    if (r.inVehicle) {
      starts?.set(id, { x: r.x, z: r.z });
      const age = Math.max(0, elapsed - r.lastSeenElapsed);
      const predict = r.vehicle.localImpulseGrace > 0 ? dt : clamp(RESPONSE.extrapolate + dt - age, 0, dt);
      const predicted = stepPredictiveCitizenVehicle(r.vehicle, predict, world);
      const out = trafficView && !connected.has(id) && (trafficView.buffered || age < RESPONSE.stale)
        ? trafficView(id, { ...predicted, steer: r.vehicle.steer }) : predicted;
      if (connected.has(id) || !trafficView?.buffered || !r.handoff || !returnToTraffic(r.handoff, r, out, dt)) {
        if (!connected.has(id)) r.handoff = undefined;
        r.x = out.x;
        r.z = out.z;
        r.yaw = out.yaw;
      }
      r.vx = r.handoff?.previous ? r.handoff.vx ?? 0 : r.vehicle.vx;
      r.vz = r.handoff?.previous ? r.handoff.vz ?? 0 : r.vehicle.vz;
      r.steer = r.vehicle.steer;
      r.yawRate = r.vehicle.yawRate;
      r.longAccel = r.vehicle.longAccel;
      r.latAccel = r.vehicle.latAccel;
      r.renderSpeed = r.wrecked ? 0 : r.handoff?.previous ? Math.hypot(r.vx, r.vz) : out.speed;
      continue;
    }
    if (r.panicSeconds > 0 && !r.wrecked && !isIndoorPhase(r.phase) && r.phase !== 'sleeping') {
      r.panicSeconds = Math.max(0, r.panicSeconds - dt);
      const fleeSpeed = CITIZENS.walkSpeedMs * CITIZEN_PANIC.fleeSpeedScale;
      let nx = r.x + r.panicDirX * fleeSpeed * dt;
      let nz = r.z + r.panicDirZ * fleeSpeed * dt;
      if (world) {
        const shoreLimit = shoreAt(world.map, nx) - CITIZEN_PANIC.shoreBufferMetres;
        if (nz > shoreLimit && nz > r.z) {
          nz = Math.max(r.z, shoreLimit);
          if (r.panicDirZ > 0) r.panicDirZ = -Math.abs(r.panicDirZ);
        }
        const push = pushOutOfBlocks(world, nx, nz, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
        if (push) {
          nx += push.x + push.nx * 0.02;
          nz += push.z + push.nz * 0.02;
          const dot = r.panicDirX * push.nx + r.panicDirZ * push.nz;
          if (dot < 0) {
            r.panicDirX -= 2 * dot * push.nx;
            r.panicDirZ -= 2 * dot * push.nz;
            const len = Math.hypot(r.panicDirX, r.panicDirZ) || 1;
            r.panicDirX /= len;
            r.panicDirZ /= len;
          }
        }
      }
      r.x = nx;
      r.z = nz;
      r.vx = r.panicDirX * fleeSpeed;
      r.vz = r.panicDirZ * fleeSpeed;
      r.renderSpeed = fleeSpeed;
      r.walking = true;
      steerToward(r, Math.atan2(r.panicDirX, r.panicDirZ), CITIZEN_TURN.panicRate, dt);
      r.stride += fleeSpeed * dt;
      if (r.panicSeconds <= 0) r.activityLabel = phaseActivityLabel(r.phase);
      continue;
    }
    if (r.panicStressBonus > 0 || r.panicAggressionBonus > 0) {
      r.panicStressBonus = Math.max(0, r.panicStressBonus - dt * 1.2);
      r.panicAggressionBonus = Math.max(0, r.panicAggressionBonus - dt * 0.8);
    }
    const out = { ...stepRemoteInterp(r.track, r.sample, nowMs, dt, 0) };
    if (trafficView?.buffered) {
      const pose = trafficView(id, { x: out.x, z: out.z, yaw: out.yaw, speed: r.speed, steer: 0 });
      out.x = pose.x;
      out.z = pose.z;
      out.yaw = pose.yaw;
      out.vx = Math.sin(pose.yaw) * pose.speed;
      out.vz = Math.cos(pose.yaw) * pose.speed;
      if (world && r.walking && !isIndoorPhase(r.phase)) {
        const push = pushOutOfBlocks(world, out.x, out.z, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
        if (push) {
          out.x += push.x;
          out.z += push.z;
        }
      }
    }
    if (r.panicReturning && !r.wrecked && !isIndoorPhase(r.phase) && r.phase !== 'sleeping') {
      const toX = out.x - r.x;
      const toZ = out.z - r.z;
      const rem = Math.hypot(toX, toZ);
      const returnSpeed = CITIZENS.walkSpeedMs * 1.35;
      const step = returnSpeed * dt;
      if (rem <= step) {
        r.panicReturning = false;
      } else {
        let nx = r.x + (toX / rem) * step;
        let nz = r.z + (toZ / rem) * step;
        if (world) {
          const push = pushOutOfBlocks(world, nx, nz, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
          if (push) {
            nx += push.x + push.nx * 0.02;
            nz += push.z + push.nz * 0.02;
          }
        }
        r.x = nx;
        r.z = nz;
        r.vx = (toX / rem) * returnSpeed;
        r.vz = (toZ / rem) * returnSpeed;
        r.renderSpeed = returnSpeed;
        r.walking = true;
        faceMovement(r, toX, toZ, dt);
        r.stride += step;
        continue;
      }
    }
    r.x = out.x;
    r.z = out.z;
    r.yaw = out.yaw;
    r.vx = out.vx;
    r.vz = out.vz;
    r.renderSpeed = r.wrecked ? 0 : Math.hypot(out.vx, out.vz);
    if (r.walking) r.stride += Math.max(r.speed, r.renderSpeed) * dt;
  }
  if (starts) propagateRemoteContacts(remotes, starts, dt, connected, trafficView);
  if (trafficView?.buffered) separateReturningCars(remotes);
  if (world) for (const r of remotes.values()) {
    if (!r.inVehicle || !r.handoff) continue;
    const body = { ...r, shoveTimer: r.vehicle.shoveTimer };
    pushVehicleFromWorldBlocks(body, world);
    if (body.x === r.x && body.z === r.z) continue;
    r.vehicle.simX = r.x = body.x; r.vehicle.simZ = r.z = body.z;
    r.handoff.vx = r.vehicle.vx = r.vx = body.vx;
    r.handoff.vz = r.vehicle.vz = r.vz = body.vz;
    r.vehicle.speed = r.renderSpeed = body.speed;
  }
}

function separateReturningCars(remotes: Map<number, RemoteCitizenRender>) {
  const returning = new Map<number, number>();
  for (const r of remotes.values()) if (r.inVehicle && r.handoff?.previous) returning.set(r.id, 0);
  if (!returning.size) return;
  const bodies = new Map<number, CitizenContactBody & { fixed: boolean }>();
  for (const r of remotes.values()) {
    if (!r.inVehicle) continue;
    bodies.set(r.id, {
      id: r.id, inVehicle: true, fixed: !returning.has(r.id), wrecked: r.wrecked,
      x: r.x, z: r.z, yaw: r.yaw, vx: 0, vz: 0, yawRate: 0, speed: 0, braking: true, shoveTimer: 0,
    });
  }
  resolveCitizenToCitizenContacts(bodies, undefined, 0, returning);
  for (const body of bodies.values()) {
    const r = remotes.get(body.id);
    if (!r || body.fixed) continue;
    r.x = body.x; r.z = body.z;
  }
}

function propagateRemoteContacts(remotes: Map<number, RemoteCitizenRender>, starts: Map<number, ContactStart>, dt: number, connected: Map<number, number>, trafficView?: TrafficPlayback) {
  const bodies = new Map<number, CitizenContactBody>();
  for (const r of remotes.values()) {
    if (!r.inVehicle) continue;
    bodies.set(r.id, {
      id: r.id, x: r.x, z: r.z, yaw: r.yaw, vx: r.vx, vz: r.vz, speed: r.renderSpeed,
      yawRate: r.yawRate, shoveTimer: r.vehicle.shoveTimer, braking: r.braking, inVehicle: true, wrecked: r.wrecked,
    });
  }
  resolveCitizenToCitizenContacts(bodies, starts, dt, connected, undefined, (a, b) => {
    const left = remotes.get(a), right = remotes.get(b);
    if (!left || !right || (left.chain && left.chain === right.chain)) return;
    const group = left.chain ?? new Set([a]);
    for (const id of group) if (id !== a && remotes.get(id)?.chain !== group) group.delete(id);
    for (const id of right.chain ?? [b]) {
      const member = remotes.get(id);
      if (id === b || (member && member.chain === right.chain)) group.add(id);
    }
    for (const id of group) {
      const member = remotes.get(id);
      if (member) member.chain = group;
    }
  });
  for (const id of connected.keys()) {
    const chain = remotes.get(id)?.chain;
    if (!chain) continue;
    let remaining = 0;
    for (const key of chain) remaining = Math.max(remaining, connected.get(key) ?? 0);
    for (const key of chain) if (connected.has(key)) connected.set(key, remaining);
  }
  for (const [id, remaining] of connected) {
    const r = remotes.get(id), b = bodies.get(id);
    if (!r || !b) continue;
    const v = r.vehicle;
    r.handoff = { vx: b.vx, vz: b.vz };
    v.localImpulseGrace = remaining;
    if (remaining <= 0) {
      r.chain?.delete(id);
      r.chain = undefined;
      if (trafficView?.buffered) {
        const { x, z, yaw } = trafficView(id, { x: b.x, z: b.z, yaw: b.yaw, speed: b.speed, steer: r.steer });
        r.handoff.previous = { x, z, yaw };
      }
    }
    v.simX = r.x = b.x;
    v.simZ = r.z = b.z;
    v.simYaw = b.yaw;
    v.errX = v.errZ = v.errYaw = 0;
    v.vx = r.vx = b.vx;
    v.vz = r.vz = b.vz;
    v.yawRate = r.yawRate = b.yawRate;
    v.shoveTimer = b.shoveTimer;
    v.speed = Math.hypot(b.vx, b.vz);
    r.speed = r.renderSpeed = r.wrecked ? 0 : v.speed;
  }
}
