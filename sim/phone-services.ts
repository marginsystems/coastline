import { calmBots } from './bots.ts';
import { createChassis } from './chassis.ts';
import { M } from './dmath.ts';
import type { CoastlineSim } from './game.ts';
import { MOVE } from './player.ts';
import {
  isPlayerVehicleId,
  isSpecialVehicleId,
  PLAYER_VEHICLES,
  SPECIAL_VEHICLES,
  vehicleMaxHp,
  vehicleStockTune,
  type HeroVehicleId,
} from './vehicle-catalog.ts';
import { fleetPoses, vehicleSurfaces } from './vehicle-surfaces.ts';
import { spawnVehicles, type Vehicle } from './vehicles.ts';
import { placeCar } from './world/drive.ts';
import { clearHeat } from './world/police.ts';
import { roadSample } from './world/roads.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import { nearestRoadTo, shoreAt } from './world/world.ts';
import type { World } from './world.ts';

export const PHONE_SERVICES = {
  summonVehicleId: 30001,
  repairCost: 150,
  insuranceCost: 250,
  fixerCostPerStar: 200,
  paramedicCost: 150,
  repairMaxDist: 48,
  recoveryNearDist: 24,
  searchOffsets: [0, 8, -8, 16, -16, 26, -26, 38, -38, 54, -54] as readonly number[],
  laneSigns: [1, -1] as readonly number[],
  carLaneShare: 0.44,
  jetLaneShare: 0,
  minPlayerDist: 6.2,
  jetMinPlayerDist: 8.5,
  maxPlayerDist: 75,
  otherVehicleClearance: 6.2,
  jetVehicleClearance: 8.2,
  probeLift: 0.25,
  probeHeight: 2.0,
  carProbeRadius: 1.85,
  jetProbeRadius: 3.1,
  beachFallbackOffsets: [0, 14, -14, 28, -28] as readonly number[],
  beachSandInset: 18,
} as const;

export interface PhoneVehicleCatalogItem {
  readonly kind: HeroVehicleId;
  readonly name: string;
  readonly badge: string;
  readonly defaultPaint: string;
  readonly hint: string;
}

export const PHONE_VEHICLE_CATALOG: readonly PhoneVehicleCatalogItem[] = [
  {
    kind: 'gt4rs',
    name: PLAYER_VEHICLES.gt4rs.name,
    badge: 'GT WING',
    defaultPaint: 'olive',
    hint: 'Swan-neck aero track supercar with CAD drivetrain internals.',
  },
  {
    kind: 'vantage',
    name: PLAYER_VEHICLES.vantage.name,
    badge: 'V12 COUPE',
    defaultPaint: 'red',
    hint: 'Sleek grand-touring V12 supercar coupe with full-width LED tailbar.',
  },
  {
    kind: 'gts911',
    name: PLAYER_VEHICLES.gts911.name,
    badge: '911 GTS',
    defaultPaint: 'white',
    hint: 'Modern widebody flat-six coupe with ceramic brakes and red lightbar.',
  },
  {
    kind: 'supercar',
    name: PLAYER_VEHICLES.supercar.name,
    badge: 'SUPERCAR',
    defaultPaint: 'blue',
    hint: 'High-downforce V8 coastal exotic.',
  },
  {
    kind: 'gt',
    name: PLAYER_VEHICLES.gt.name,
    badge: 'GERMAN GT',
    defaultPaint: 'red',
    hint: 'Sharp rear-biased grand tourer.',
  },
  {
    kind: 'coupe',
    name: PLAYER_VEHICLES.coupe.name,
    badge: 'CLASSIC',
    defaultPaint: 'silver',
    hint: 'Original Kaldera GT-5 Malibu street coupe.',
  },
  {
    kind: 'suv',
    name: PLAYER_VEHICLES.suv.name,
    badge: '4x4 SUV',
    defaultPaint: 'black',
    hint: 'Heavy 4x4 built for sand and curbs.',
  },
  {
    kind: 'jet',
    name: SPECIAL_VEHICLES.jet.name,
    badge: 'FLYABLE JET',
    defaultPaint: SPECIAL_VEHICLES.jet.defaultPaint,
    hint: 'W to roll, Space to climb, C to dive, Shift afterburner, F mid-air to skydive.',
  },
  {
    kind: 'ufo',
    name: SPECIAL_VEHICLES.ufo.name,
    badge: 'VTOL UFO',
    defaultPaint: SPECIAL_VEHICLES.ufo.defaultPaint,
    hint: 'Hover saucer: Space straight up, C descend, Shift warp surge, floats over ocean.',
  },
  {
    kind: 'cart',
    name: SPECIAL_VEHICLES.cart.name,
    badge: 'ROCKET MEME',
    defaultPaint: SPECIAL_VEHICLES.cart.defaultPaint,
    hint: 'Twin-rocket shopping cart with rogue caster drifts.',
  },
  {
    kind: 'banana',
    name: SPECIAL_VEHICLES.banana.name,
    badge: 'DRIFT MEME',
    defaultPaint: SPECIAL_VEHICLES.banana.defaultPaint,
    hint: 'Giant slippery banana cruiser tuned for wild peel slides.',
  },
  {
    kind: 'duck',
    name: SPECIAL_VEHICLES.duck.name,
    badge: 'OCEAN DUCK',
    defaultPaint: SPECIAL_VEHICLES.duck.defaultPaint,
    hint: 'Amphibious rubber duck that drives on roads and floats on the ocean.',
  },
  {
    kind: 'couch',
    name: SPECIAL_VEHICLES.couch.name,
    badge: 'COUCH MEME',
    defaultPaint: SPECIAL_VEHICLES.couch.defaultPaint,
    hint: 'Motorized velvet sofa with coffee table hood ornament and twin V8 exhausts.',
  },
] as const;

export interface SpawnSpot {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly road: string;
}

export interface PhoneServiceResult {
  readonly ok: boolean;
  readonly cost: number;
  readonly vehicle: Vehicle | null;
  readonly message: string;
  readonly road?: string;
}

export function phoneVehicleName(kind: HeroVehicleId): string {
  return isPlayerVehicleId(kind) ? PLAYER_VEHICLES[kind].name : SPECIAL_VEHICLES[kind].name;
}

function isSpotClearFor(
  world: World,
  vehicles: readonly Vehicle[],
  x: number,
  z: number,
  px: number,
  pz: number,
  ignoreId: number,
  isJet: boolean,
): boolean {
  if (world.isDeepWater(x, z)) return false;
  const minPlayer = isJet ? PHONE_SERVICES.jetMinPlayerDist : PHONE_SERVICES.minPlayerDist;
  const distPlayer = M.hypot(x - px, z - pz);
  if (distPlayer < minPlayer || distPlayer > PHONE_SERVICES.maxPlayerDist) return false;
  const vehClear = isJet ? PHONE_SERVICES.jetVehicleClearance : PHONE_SERVICES.otherVehicleClearance;
  for (const v of vehicles) {
    if (v.id === ignoreId) continue;
    if (M.hypot(v.car.x - x, v.car.z - z) < vehClear) return false;
  }
  const y = world.groundAt(x, z);
  const probeY = y + PHONE_SERVICES.probeLift;
  const radius = isJet ? PHONE_SERVICES.jetProbeRadius : PHONE_SERVICES.carProbeRadius;
  if (world.blockedAt(x, probeY, z, PHONE_SERVICES.probeHeight) !== null) return false;
  if (world.pushCircleOut(x, z, radius, probeY, PHONE_SERVICES.probeHeight) !== null) return false;
  return true;
}

export function findVehicleSpawnSpot(
  world: World,
  vehicles: readonly Vehicle[],
  player: { readonly x: number; readonly z: number },
  kind: HeroVehicleId,
  ignoreId: number = PHONE_SERVICES.summonVehicleId,
): SpawnSpot | null {
  const isJet = kind === 'jet' || kind === 'ufo';
  const hit = nearestRoadTo(world.malibu, player.x, player.z);
  if (hit) {
    const { road, index, lateral } = hit;
    const preferSign = lateral < 0 ? -1 : 1;
    const signs = isJet ? [0] : [preferSign, -preferSign];
    const laneMag = isJet ? 0 : road.halfWidth * PHONE_SERVICES.carLaneShare;
    for (const offset of PHONE_SERVICES.searchOffsets) {
      const sample = roadSample(road, index + Math.round(offset / Math.max(0.5, road.spacing)));
      for (const sign of signs) {
        const lane = sign * laneMag;
        const x = sample.x + sample.nx * lane;
        const z = sample.z + sample.nz * lane;
        if (!isSpotClearFor(world, vehicles, x, z, player.x, player.z, ignoreId, isJet)) continue;
        const yaw = M.atan2(sample.tx * (sign < 0 ? -1 : 1), sample.tz * (sign < 0 ? -1 : 1));
        return { x, z, yaw, road: road.name };
      }
    }
  }

  for (const offset of PHONE_SERVICES.beachFallbackOffsets) {
    const x = player.x + offset;
    const z = shoreAt(world.malibu.map, x) - PHONE_SERVICES.beachSandInset;
    if (isSpotClearFor(world, vehicles, x, z, player.x, player.z, ignoreId, isJet)) {
      return { x, z, yaw: M.PI * 0.5, road: 'Zuma Beach' };
    }
  }

  const nearAngles = [0, 0.75, -0.75, 1.5, -1.5, 2.3, -2.3, M.PI];
  for (const dist of [10, 16, 24]) {
    for (const ang of nearAngles) {
      const x = player.x + M.sin(ang) * dist;
      const z = player.z + M.cos(ang) * dist;
      if (isSpotClearFor(world, vehicles, x, z, player.x, player.z, ignoreId, isJet)) {
        return { x, z, yaw: ang, road: 'Malibu Coast' };
      }
    }
  }
  return null;
}

function syncSimVehicleSurfaces(sim: CoastlineSim): void {
  const poses = fleetPoses(sim.vehicles);
  sim.world.vehicleSurfaces = vehicleSurfaces(poses);
  const h = sim.primaryHuman();
  const drivenId = h.player.mode.kind === 'driving' ? h.player.mode.vehicleId : null;
  sim.world.phys?.syncVehicles(poses, drivenId, sim.world.vehicleSurfaces);
}

function restoreVehicleIntact(v: Vehicle): void {
  v.hp = vehicleMaxHp(v.kind);
  v.wreckTimer = 0;
  v.car.damage = 0;
  v.car.structure = createChassis(v.kind);
  v.empStallTimer = 0;
  v.car.boost = 1;
  v.car.boostCooldown = 0;
}

export function isVehicleDamaged(v: Vehicle): boolean {
  if (v.hp < vehicleMaxHp(v.kind) || v.car.damage > 0.01 || (v.empStallTimer ?? 0) > 0) return true;
  const chassis = v.car.structure;
  if (!chassis) return false;
  if (chassis.wheels.some((w) => w.punctured || w.pressure < 0.99 || Math.abs(w.toe) > 0.01)) return true;
  return chassis.crush.nose > 0.01 || chassis.crush.tail > 0.01 || chassis.crush.left > 0.01 || chassis.crush.right > 0.01;
}

export function findPersonalVehicle(sim: CoastlineSim): Vehicle | null {
  const h = sim.primaryHuman();
  if (h.player.mode.kind === 'driving') {
    const vid = h.player.mode.vehicleId;
    const driven = sim.vehicles.find((v) => v.id === vid);
    if (driven) return driven;
  }
  if (h.lastVehicleId !== null) {
    const last = sim.vehicles.find((v) => v.id === h.lastVehicleId);
    if (last && last.hp <= 0) return last;
  }
  if (h.garageVehicleId !== null) {
    const garage = sim.vehicles.find((v) => v.id === h.garageVehicleId);
    if (garage) return garage;
  }
  if (h.lastVehicleId !== null) {
    const last = sim.vehicles.find((v) => v.id === h.lastVehicleId);
    if (last) return last;
  }
  return sim.vehicles[0] ?? null;
}

export function summonPhoneVehicle(
  sim: CoastlineSim,
  kind: HeroVehicleId,
  paint?: string,
): PhoneServiceResult {
  const h = sim.primaryHuman();
  const p = h.player;
  if (sim.mode !== 'freeroam' || !p.alive) {
    return { ok: false, cost: 0, vehicle: null, message: 'Phone delivery is available in Freeroam.' };
  }
  const existingIdx = sim.vehicles.findIndex((v) => v.id === PHONE_SERVICES.summonVehicleId);
  const existing = existingIdx >= 0 ? sim.vehicles[existingIdx] : undefined;
  if (existing && existing.driverId === h.id) {
    return { ok: false, cost: 0, vehicle: null, message: 'Step out of your summoned ride first (F).' };
  }
  const spot = findVehicleSpawnSpot(sim.world, sim.vehicles, p, kind, PHONE_SERVICES.summonVehicleId);
  if (!spot) {
    return { ok: false, cost: 0, vehicle: null, message: 'No clear street nearby. Move closer to an open road.' };
  }
  const catalogItem = PHONE_VEHICLE_CATALOG.find((item) => item.kind === kind);
  const chosenPaint = paint ?? catalogItem?.defaultPaint ?? 'silver';
  const [fresh] = spawnVehicles([{ x: spot.x, z: spot.z, yaw: spot.yaw, kind, paint: chosenPaint }], sim.world);
  if (!fresh) {
    return { ok: false, cost: 0, vehicle: null, message: 'Could not dispatch vehicle right now.' };
  }
  const tune = kind === h.vehicleClass ? h.resolvedTune : vehicleStockTune(kind);
  const delivered: Vehicle = {
    ...fresh,
    id: PHONE_SERVICES.summonVehicleId,
    tune,
  };
  delivered.car.armorScale = tune.armorScale ?? 1;
  if (existingIdx >= 0) sim.vehicles[existingIdx] = delivered;
  else sim.vehicles.push(delivered);
  h.lastVehicleId = delivered.id;
  syncSimVehicleSurfaces(sim);

  const name = phoneVehicleName(kind);
  const extra = kind === 'jet'
    ? ' Hold W + Space to take off.'
    : kind === 'ufo'
      ? ' Hold Space to hover up, C to descend.'
      : kind === 'duck'
        ? ' Floats on ocean water.'
        : '';
  return {
    ok: true,
    cost: 0,
    vehicle: delivered,
    road: spot.road,
    message: `${name} delivered on ${spot.road}.${extra}`,
  };
}

export function repairPhoneVehicle(sim: CoastlineSim): PhoneServiceResult {
  const h = sim.primaryHuman();
  const p = h.player;
  if (sim.mode !== 'freeroam' || !p.alive) {
    return { ok: false, cost: 0, vehicle: null, message: 'Mechanic is available in Freeroam.' };
  }
  let target: Vehicle | null = null;
  if (p.mode.kind === 'driving') {
    const vid = p.mode.vehicleId;
    target = sim.vehicles.find((v) => v.id === vid) ?? null;
  } else {
    const candidates = [
      h.lastVehicleId !== null ? sim.vehicles.find((v) => v.id === h.lastVehicleId) : undefined,
      h.garageVehicleId !== null ? sim.vehicles.find((v) => v.id === h.garageVehicleId) : undefined,
    ];
    for (const c of candidates) {
      if (c && M.hypot(c.car.x - p.x, c.car.z - p.z) <= PHONE_SERVICES.repairMaxDist) {
        target = c;
        break;
      }
    }
    if (!target) {
      let bestDist: number = PHONE_SERVICES.repairMaxDist;
      for (const v of sim.vehicles) {
        const d = M.hypot(v.car.x - p.x, v.car.z - p.z);
        if (d < bestDist) {
          bestDist = d;
          target = v;
        }
      }
    }
  }
  if (!target) {
    return { ok: false, cost: 0, vehicle: null, message: 'No vehicle within 48 m. Call Valet or Insurance first.' };
  }
  if (target.hp <= 0) {
    return { ok: false, cost: 0, vehicle: target, message: 'Vehicle totaled. Call Mors Malibu Mutual to claim insurance.' };
  }
  if (!isVehicleDamaged(target)) {
    return { ok: false, cost: 0, vehicle: target, message: 'Vehicle is already in mint condition.' };
  }
  const cost = h.cash >= PHONE_SERVICES.repairCost ? PHONE_SERVICES.repairCost : 0;
  h.cash = Math.max(0, h.cash - cost);
  restoreVehicleIntact(target);
  const feeText = cost > 0 ? ` (-$${cost})` : ' (Free roadside cover)';
  return {
    ok: true,
    cost,
    vehicle: target,
    message: `Malibu Mechanic repaired ${target.kind === 'jet' ? 'your Jet' : 'your ride'} to 100%${feeText}.`,
  };
}

export function claimPhoneInsurance(sim: CoastlineSim): PhoneServiceResult {
  const h = sim.primaryHuman();
  const p = h.player;
  if (sim.mode !== 'freeroam' || !p.alive) {
    return { ok: false, cost: 0, vehicle: null, message: 'Insurance is available in Freeroam.' };
  }
  if (p.mode.kind === 'driving') {
    return { ok: false, cost: 0, vehicle: null, message: 'Step out of your vehicle before filing a recovery claim.' };
  }
  const target = findPersonalVehicle(sim);
  if (!target) {
    return { ok: false, cost: 0, vehicle: null, message: 'No personal vehicle on policy.' };
  }
  const wasWrecked = target.hp <= 0;
  const submerged = target.air.surface === 'water' && target.kind !== 'duck';
  const dist = M.hypot(target.car.x - p.x, target.car.z - p.z);
  if (!wasWrecked && !submerged && dist <= PHONE_SERVICES.recoveryNearDist) {
    return {
      ok: false,
      cost: 0,
      vehicle: target,
      message: `Your car is intact ${Math.round(dist)} m away. Call Mechanic if it needs repairs.`,
    };
  }
  const spotKind: HeroVehicleId = isPlayerVehicleId(target.kind) || isSpecialVehicleId(target.kind)
    ? target.kind
    : 'coupe';
  const spot = findVehicleSpawnSpot(sim.world, sim.vehicles, p, spotKind, target.id);
  if (!spot) {
    return { ok: false, cost: 0, vehicle: null, message: 'No clear curb nearby for drop-off. Step toward the street.' };
  }
  const cost = wasWrecked && h.cash >= PHONE_SERVICES.insuranceCost ? PHONE_SERVICES.insuranceCost : 0;
  h.cash = Math.max(0, h.cash - cost);
  target.driverId = null;
  target.reservedBy = null;
  delete target.delivery;
  placeCar(target.car, target.air, spot.x, spot.z, spot.yaw);
  target.air.y = sim.world.groundAt(spot.x, spot.z);
  restoreVehicleIntact(target);
  if (target.id === h.garageVehicleId) {
    target.tune = h.resolvedTune;
    target.car.armorScale = h.resolvedTune.armorScale ?? 1;
  }
  h.lastVehicleId = target.id;
  syncSimVehicleSurfaces(sim);

  const label = target.kind in VEHICLES ? phoneVehicleName(spotKind) : 'your car';
  if (wasWrecked) {
    const fee = cost > 0 ? ` (-$${cost} deductible)` : ' (deductible waived)';
    return {
      ok: true,
      cost,
      vehicle: target,
      road: spot.road,
      message: `Mors Malibu Mutual replaced ${label} on ${spot.road}${fee}.`,
    };
  }
  return {
    ok: true,
    cost: 0,
    vehicle: target,
    road: spot.road,
    message: `Recovered ${label} to ${spot.road}. Ready to drive.`,
  };
}

export function countProvokedLocals(sim: CoastlineSim): number {
  let count = 0;
  for (const bot of sim.bots) {
    if (bot.player.alive && bot.provokedTimer > 0) count += 1;
  }
  return count;
}

export function clearPhoneWanted(sim: CoastlineSim): PhoneServiceResult {
  const h = sim.primaryHuman();
  const p = h.player;
  if (sim.mode !== 'freeroam' || !p.alive) {
    return { ok: false, cost: 0, vehicle: null, message: 'Malibu Fixer is available in Freeroam.' };
  }
  const stars = sim.police.heat.level;
  const heatPoints = sim.police.heat.points;
  const provoked = countProvokedLocals(sim);
  if (stars <= 0 && heatPoints <= 0 && provoked <= 0) {
    return { ok: false, cost: 0, vehicle: null, message: 'No active police heat or street aggro right now.' };
  }
  const rawFee = stars * PHONE_SERVICES.fixerCostPerStar;
  const cost = rawFee > 0 && h.cash >= rawFee ? rawFee : 0;
  h.cash = Math.max(0, h.cash - cost);
  const drivenId = p.mode.kind === 'driving' ? p.mode.vehicleId : null;
  const driven = drivenId !== null ? sim.vehicles.find((v) => v.id === drivenId) : undefined;
  const pos = driven ? { x: driven.car.x, z: driven.car.z } : { x: p.x, z: p.z };
  clearHeat(sim.police, sim.world.malibu, pos);
  calmBots(sim.bots);
  const feeText = cost > 0 ? ` (-$${cost})` : rawFee > 0 ? ' (favor waived)' : '';
  if (stars > 0) {
    return {
      ok: true,
      cost,
      vehicle: null,
      message: `Malibu Fixer cleared ${stars}-star heat and calmed the streets${feeText}.`,
    };
  }
  return {
    ok: true,
    cost: 0,
    vehicle: null,
    message: 'Malibu Fixer smoothed things over. Locals stood down.',
  };
}

export function callPhoneParamedic(sim: CoastlineSim): PhoneServiceResult {
  const h = sim.primaryHuman();
  const p = h.player;
  if (sim.mode !== 'freeroam' || !p.alive) {
    return { ok: false, cost: 0, vehicle: null, message: 'Paramedic is available in Freeroam.' };
  }
  if (p.hp >= MOVE.maxHp && p.shield >= MOVE.maxShield) {
    return { ok: false, cost: 0, vehicle: null, message: 'Health and armor are already at 100%.' };
  }
  const cost = h.cash >= PHONE_SERVICES.paramedicCost ? PHONE_SERVICES.paramedicCost : 0;
  h.cash = Math.max(0, h.cash - cost);
  p.hp = MOVE.maxHp;
  p.shield = MOVE.maxShield;
  const feeText = cost > 0 ? ` (-$${cost})` : ' (covered)';
  return {
    ok: true,
    cost,
    vehicle: null,
    message: `Emergency Paramedic restored 100 HP and 100 Shield${feeText}.`,
  };
}
