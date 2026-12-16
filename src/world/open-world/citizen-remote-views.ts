import {
  createRemoteInterpTrack,
  stepRemoteInterp,
  type RemoteInterpSample,
  type RemoteInterpTrack,
} from '../../../net/remote-interp.ts';
import type { CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { phaseActivityLabel, type DecodedCitizenSnap } from '../../../sim/world/citizen-sync.ts';
import type { CitizenPhaseKind, CitizenRegistry } from '../../../sim/world/citizens.ts';

export interface RemoteCitizenRender {
  readonly id: number;
  readonly track: RemoteInterpTrack;
  sample: RemoteInterpSample;
  seq: number;
  phase: CitizenPhaseKind;
  x: number;
  z: number;
  yaw: number;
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
  lastSeenElapsed: number;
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
}

export interface EvictedDriverConfig {
  readonly kerbSide: number;
  readonly stepBack: number;
  readonly pauseSeconds: number;
  readonly walkSpeed: number;
  readonly walkSeconds: number;
  readonly lifetimeSeconds: number;
}

export function spawnEvictedCitizenDriver(
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  registry: CitizenRegistry,
  cfg: EvictedDriverConfig,
  id: number,
  x: number,
  z: number,
  yaw: number,
): void {
  if (evictedDrivers.has(id)) return;
  const profile = registry.citizens[id];
  const seed = profile ? profile.seed : id;
  const sine = Math.sin(yaw);
  const cosine = Math.cos(yaw);
  evictedDrivers.set(id, {
    id,
    seed,
    x: x + cosine * cfg.kerbSide + sine * cfg.stepBack,
    z: z - sine * cfg.kerbSide + cosine * cfg.stepBack,
    yaw: yaw + Math.PI,
    stride: 0,
    age: 0,
    walking: false,
  });
}

export function stepEvictedCitizenDrivers(
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  cfg: EvictedDriverConfig,
  dt: number,
): void {
  for (const [id, ev] of evictedDrivers) {
    ev.age += dt;
    if (ev.age >= cfg.lifetimeSeconds) {
      evictedDrivers.delete(id);
      continue;
    }
    if (ev.age > cfg.pauseSeconds && ev.age < cfg.walkSeconds) {
      const stepDist = cfg.walkSpeed * dt;
      ev.x += Math.sin(ev.yaw) * stepDist;
      ev.z += Math.cos(ev.yaw) * stepDist;
      ev.stride += stepDist;
      ev.walking = true;
    } else {
      ev.walking = false;
    }
  }
}

export function upsertRemoteCitizenRender(
  remotes: Map<number, RemoteCitizenRender>,
  knownWrecked: Set<number>,
  evictedDrivers: Map<number, EvictedCitizenDriver>,
  registry: CitizenRegistry,
  evCfg: EvictedDriverConfig,
  snap: DecodedCitizenSnap,
  elapsed: number,
): void {
  const existing = remotes.get(snap.id);
  const recvTimeMs = elapsed * 1000;
  const speed = snap.wrecked ? 0 : snap.speed;
  const driving = snap.inVehicle && !snap.wrecked;
  if (snap.wrecked && snap.inVehicle && !knownWrecked.has(snap.id)) {
    knownWrecked.add(snap.id);
    spawnEvictedCitizenDriver(evictedDrivers, registry, evCfg, snap.id, snap.x, snap.z, snap.yaw);
  } else if (!snap.wrecked) {
    knownWrecked.delete(snap.id);
    evictedDrivers.delete(snap.id);
  }
  if (!existing) {
    const sample: RemoteInterpSample = {
      x: snap.x, y: 0, z: snap.z, yaw: snap.yaw, speed, driving, alive: true,
      seq: 1, serverTimeMs: 0, recvTimeMs,
    };
    remotes.set(snap.id, {
      id: snap.id,
      track: createRemoteInterpTrack(sample),
      sample,
      seq: 1,
      phase: snap.phase,
      x: snap.x,
      z: snap.z,
      yaw: snap.yaw,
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
      lastSeenElapsed: elapsed,
    });
    return;
  }
  const nextSeq = existing.seq + 1;
  existing.seq = nextSeq;
  existing.sample = {
    x: snap.x, y: 0, z: snap.z, yaw: snap.yaw, speed, driving, alive: true,
    seq: nextSeq, serverTimeMs: 0, recvTimeMs,
  };
  existing.phase = snap.phase;
  existing.speed = speed;
  existing.paint = snap.paint;
  existing.inVehicle = snap.inVehicle;
  existing.braking = snap.braking;
  existing.wrecked = snap.wrecked;
  existing.walking = snap.walking;
  existing.moodTag = snap.moodTag;
  existing.energy = snap.energy;
  existing.stress = snap.stress;
  existing.aggression = snap.aggression;
  existing.delayMinutes = snap.delayMinutes;
  existing.activityLabel = phaseActivityLabel(snap.phase);
  existing.lastSeenElapsed = elapsed;
}

export function stepRemoteCitizenRenders(
  remotes: Map<number, RemoteCitizenRender>,
  remoteVehicleIds: Set<number>,
  staleSeconds: number,
  elapsed: number,
  dt: number,
): void {
  const nowMs = elapsed * 1000;
  for (const [id, r] of remotes) {
    if (elapsed - r.lastSeenElapsed > staleSeconds) {
      remotes.delete(id);
      remoteVehicleIds.delete(id);
      continue;
    }
    const out = stepRemoteInterp(r.track, r.sample, nowMs, dt, 0);
    r.x = out.x;
    r.z = out.z;
    r.yaw = out.yaw;
    r.renderSpeed = r.wrecked ? 0 : Math.hypot(out.vx, out.vz);
    if (r.walking) r.stride += Math.max(r.speed, r.renderSpeed) * dt;
  }
}
