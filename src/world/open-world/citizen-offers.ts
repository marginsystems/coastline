import type { CitizenAction } from '../../../sim/world/citizen-interaction.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import type { CitizenPhaseKind, CitizenRegistry } from '../../../sim/world/citizens.ts';
import type { WorldMap } from '../../../sim/world/malibu.ts';
import { CITIZEN_SHOT } from './citizen-activity-queries.ts';
import type { CitizenDog } from './citizen-dogs.ts';
import { citizenLook, wornAccessory, type CitizenLook } from './citizen-looks.ts';
import type { EvictedCitizenDriver } from './citizen-remote-views.ts';
import { walkerFallShare, type CitizenVehicleRig, type CitizenWalkerFall } from './citizen-vehicle-state.ts';
import type { CoastalPose, CoastalVisitor } from './coastal-people.ts';

export const CITIZEN_REACH = {
  driver: 135,
  walker: 165,
  indoor: 52,
} as const;

export interface OfferedCitizen {
  readonly id: number;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly stride: number;
  readonly walking: boolean;
  readonly inVehicle: boolean;
  readonly wrecked: boolean;
  readonly action?: CitizenAction;
}

export interface CitizenOfferSources {
  readonly registry: CitizenRegistry;
  readonly falls: ReadonlyMap<number, CitizenWalkerFall>;
  readonly flinches: ReadonlyMap<number, number>;
  readonly taken: ReadonlySet<number>;
  groundY(x: number, z: number): number;
  vehicleRig(id: number): Pick<CitizenVehicleRig, 'y' | 'pitch' | 'roll'> | undefined;
  hasVehicle(id: number): boolean;
  dogOf(id: number): CitizenDog | null;
}

export interface CitizenIdentity {
  readonly seed: number;
  readonly look?: CitizenLook;
}

export function createCitizenOffers(map: Pick<WorldMap, 'districts'>, sources: CitizenOfferSources) {
  const { registry, falls, flinches, taken } = sources;
  const looks = registry.citizens.map((profile) => citizenLook(profile, map.districts));
  const pose: CoastalPose = { resident: true, x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false, fallen: 0, flinch: 0 };
  let day = 1;

  const place = (x: number, y: number, z: number, yaw: number, stride: number, walking: boolean, waiting: boolean, flinch: number): void => {
    pose.x = x; pose.y = y; pose.z = z;
    pose.vehicleKind = undefined; pose.pitch = pose.roll = 0;
    pose.yaw = yaw; pose.stride = stride; pose.walking = walking; pose.waiting = waiting;
    pose.fallen = 0; pose.flinch = flinch; pose.fall = undefined; pose.dog = null; pose.action = undefined;
  };
  const flinchOf = (id: number): number => {
    const left = flinches.get(id) ?? 0;
    return left > 0 ? Math.sin((left / CITIZEN_SHOT.flinchSeconds) * Math.PI) : 0;
  };
  const wear = (look: CitizenLook | undefined, phase: CitizenPhaseKind, seat: boolean, indoors: boolean): void => {
    pose.look = look;
    pose.accessory = look ? wornAccessory(look, phase, seat, indoors, day) : null;
  };
  const drop = (fall: CitizenWalkerFall, stride: number, flinch: number): void => {
    place(fall.x, fall.y, fall.z, fall.yaw, stride, false, false, flinch);
    pose.fallen = walkerFallShare(fall.down, fall.duration);
    pose.fall = {
      vx: fall.vx, vy: fall.vy, vz: fall.vz, spin: fall.spin, down: fall.down, duration: fall.duration,
      groundY: fall.floor ?? sources.groundY(fall.x, fall.z),
    };
  };

  return {
    looks,
    setDaylight(next: number) { day = next; },
    identify(id: number): CitizenIdentity | null {
      const profile = registry.citizens[id];
      return profile ? { seed: profile.seed, look: looks[id] } : null;
    },
    offer(
      offer: CoastalVisitor, keyOffset: number, focusX: number | undefined, focusZ: number | undefined,
      citizens: Iterable<OfferedCitizen>, evicted: Iterable<EvictedCitizenDriver>,
    ) {
      const distance = (x: number, z: number): number =>
        focusX === undefined || focusZ === undefined ? 0 : Math.hypot(x - focusX, z - focusZ);
      for (const { id, phase, x, z, yaw, stride, walking, inVehicle, wrecked, action } of citizens) {
        const profile = registry.citizens[id];
        const seed = profile?.seed ?? id, look = looks[id], key = keyOffset + id;
        const fall = falls.get(id);
        if (fall && fall.down > 0) {
          if (distance(fall.x, fall.z) > CITIZEN_REACH.walker) continue;
          drop(fall, stride, flinchOf(id));
          wear(look, phase, false, false);
          pose.dog = sources.dogOf(id);
          offer(pose, seed, 'street', key);
          continue;
        }
        if (phase === 'sleeping') continue;
        const away = distance(x, z);
        if (inVehicle) {
          if ((wrecked && action?.kind !== 'slump') || taken.has(id) || away > CITIZEN_REACH.driver || !sources.hasVehicle(id)) continue;
          const rig = sources.vehicleRig(id);
          place(x, rig?.y ?? 0, z, yaw, 0, false, false, 0);
          pose.vehicleKind = 'sedan';
          pose.pitch = rig?.pitch ?? 0;
          pose.roll = rig?.roll ?? 0;
          wear(look, phase, true, false);
          pose.action = action;
          offer(pose, seed, 'driver', key);
        } else if (isIndoorPhase(phase)) {
          if (away > CITIZEN_REACH.indoor) continue;
          const home = phase === 'at-home';
          const floor = home ? profile?.homeFloorY ?? 0.12 : profile?.workFloorY ?? 0.06;
          const role = phase === 'at-work' && profile ? profile.workRole : 'street';
          place(x, floor, z, yaw, stride, walking, !walking, flinchOf(id));
          if (home) pose.dog = sources.dogOf(id);
          wear(look, phase, false, true);
          pose.action = action;
          if (role !== 'street') pose.accessory = null;
          else if (action?.kind === 'coffee') pose.accessory = 'coffee';
          offer(pose, seed, role, key);
        } else {
          if (away > CITIZEN_REACH.walker) continue;
          place(x, sources.groundY(x, z), z, yaw, stride, walking, !walking, flinchOf(id));
          wear(look, phase, false, false);
          pose.action = action;
          pose.dog = sources.dogOf(id);
          offer(pose, seed, 'street', key);
        }
      }
      for (const driver of evicted) {
        if (distance(driver.x, driver.z) > CITIZEN_REACH.walker) continue;
        const fall = falls.get(-1 - driver.id), flinch = flinchOf(-1 - driver.id);
        if (fall && fall.down > 0) drop(fall, driver.stride, flinch);
        else place(driver.x, sources.groundY(driver.x, driver.z), driver.z, driver.yaw, driver.stride, driver.walking, !driver.walking, flinch);
        wear(looks[driver.id], 'walking-home', true, false);
        offer(pose, driver.seed, 'street', keyOffset + registry.citizens.length + driver.id);
      }
      for (const [key, fall] of falls) {
        if (!fall.fatal || distance(fall.x, fall.z) > CITIZEN_REACH.walker) continue;
        const id = key < 0 ? -1 - key : key;
        const profile = registry.citizens[id];
        if (!profile) continue;
        drop(fall, 0, flinchOf(key));
        wear(looks[id], fall.fatal, false, isIndoorPhase(fall.fatal));
        pose.accessory = null;
        const role = fall.fatal === 'at-work' ? profile.workRole : 'street';
        offer(pose, profile.seed, role, keyOffset + (key < 0 ? registry.citizens.length : 0) + id);
      }
    },
  };
}
