import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import type { CitizenPhaseKind } from '../../../sim/world/citizens.ts';

export interface WalkerPoint {
  x: number;
  z: number;
}

export interface WalkerFallSource {
  readonly x: number;
  readonly z: number;
  readonly down: number;
}

export interface CitizenWalkerSource {
  readonly id: number;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly inVehicle: boolean;
}

export interface EvictedWalkerSource {
  readonly id: number;
  readonly x: number;
  readonly z: number;
}

function writePoint(out: WalkerPoint[], index: number, x: number, z: number): number {
  const slot = out[index];
  if (slot) {
    slot.x = x;
    slot.z = z;
  } else {
    out.push({ x, z });
  }
  return index + 1;
}

export function collectCitizenWalkers(
  online: boolean,
  remotes: ReadonlyMap<number, CitizenWalkerSource>,
  active: ReadonlyMap<number, CitizenWalkerSource>,
  evictedDrivers: ReadonlyMap<number, EvictedWalkerSource>,
  walkerFalls: ReadonlyMap<number, WalkerFallSource>,
  out: WalkerPoint[],
): void {
  let count = 0;
  const source = online ? remotes : active;
  for (const c of source.values()) {
    if (c.inVehicle || c.phase === 'sleeping' || isIndoorPhase(c.phase)) continue;
    const fall = walkerFalls.get(c.id);
    const px = fall && fall.down > 0 ? fall.x : c.x;
    const pz = fall && fall.down > 0 ? fall.z : c.z;
    count = writePoint(out, count, px, pz);
  }
  for (const ev of evictedDrivers.values()) {
    const fall = walkerFalls.get(-1 - ev.id);
    const px = fall && fall.down > 0 ? fall.x : ev.x;
    const pz = fall && fall.down > 0 ? fall.z : ev.z;
    count = writePoint(out, count, px, pz);
  }
  out.length = count;
}
