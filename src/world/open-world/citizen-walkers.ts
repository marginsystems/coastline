import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import type { CitizenPhaseKind, CitizenProfile } from '../../../sim/world/citizens.ts';
import type { DistrictSpec } from '../../../sim/world/malibu.ts';
import { citizenVoice, dogVoice, type Voice } from '../../audio/citizen-lines.ts';
import type { VoiceSpeaker } from '../../audio/citizen-voices.ts';
import type { CitizenDogs } from './citizen-dogs.ts';
import type { CitizenLook } from './citizen-looks.ts';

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

export const SPEAKER_DOG_ID = 0x100000;

export interface TalkingWalkerSource extends CitizenWalkerSource {
  readonly yaw: number;
  readonly panicSeconds: number;
  readonly moodTag: string;
}

export interface TalkingDriverSource extends EvictedWalkerSource {
  readonly yaw: number;
}

export function createSpeakerList(
  citizens: readonly CitizenProfile[], looks: readonly CitizenLook[], districts: readonly DistrictSpec[],
  dogs: Pick<CitizenDogs, 'of' | 'breedOf'>, falls: ReadonlyMap<number, WalkerFallSource>,
) {
  const voices = looks.map((look, id): Voice => citizenVoice(look, dogs.breedOf(id) !== null));
  const pool: VoiceSpeaker[] = [], out: VoiceSpeaker[] = [];
  const harbor = districts.filter(({ kind }) => kind === 'harbor');

  const write = (id: number, citizen: number, voice: Voice, name: string, x: number, z: number, yaw: number, calm: boolean, withDog: boolean, barking = false): void => {
    const slot = pool[out.length] ??= { id: 0, seed: 0, name: '', voice: 'casual', x: 0, z: 0, yaw: 0, calm: true, withDog: false, atHarbor: false };
    const atHarbor = harbor.some(({ minX, maxX, minZ, maxZ }) => x >= minX && x <= maxX && z >= minZ && z <= maxZ);
    out.push(Object.assign(slot, { id, seed: citizens[citizen]?.seed ?? citizen, name, voice, x, z, yaw, calm, withDog, atHarbor, barking }));
  };

  return (walkers: Iterable<TalkingWalkerSource>, drivers: Iterable<TalkingDriverSource>, x: number, z: number, reach: number, includeIndoors = false): readonly VoiceSpeaker[] => {
    out.length = 0;
    const near = (at: { readonly x: number; readonly z: number }): boolean => (at.x - x) ** 2 + (at.z - z) ** 2 < reach * reach;
    for (const walker of walkers) {
      const { id } = walker, voice = voices[id], name = citizens[id]?.name;
      if (!voice || !name || walker.inVehicle || walker.phase === 'sleeping' || (!includeIndoors && isIndoorPhase(walker.phase)) || !near(walker)) continue;
      if ((falls.get(id)?.down ?? 0) > 0) continue;
      const dog = dogs.of(id);
      const calm = walker.panicSeconds <= 0 && walker.moodTag !== 'aggressive' && walker.moodTag !== 'stressed' && !dog?.tension;
      write(id, id, voice, name, walker.x, walker.z, walker.yaw, calm, dog !== null);
      if (dog) write(SPEAKER_DOG_ID + id, id, dogVoice(dog.breed), `${name}'s dog`, dog.x, dog.z, dog.yaw, calm, true, dog.alert);
    }
    for (const driver of drivers) {
      const voice = voices[driver.id], name = citizens[driver.id]?.name;
      if (!voice || !name || !near(driver) || (falls.get(-1 - driver.id)?.down ?? 0) > 0) continue;
      write(driver.id, driver.id, voice, name, driver.x, driver.z, driver.yaw, false, false);
    }
    return out;
  };
}
