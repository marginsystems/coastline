import type { CarInput, CarState } from '../../sim/car.ts';
import { DRIFT_ZONES } from '../../sim/drift-zones.ts';
import type { CoastlineSim } from '../../sim/game.ts';
import { SPEED_TRAPS } from '../../sim/speed-traps.ts';
import { buildGraph, findRoute, spotNear, type Route } from '../../sim/world/gps.ts';
import { GARAGE_ECONOMY, GARAGE_UPGRADES, parseGarageProgress } from '../../sim/world/garage-upgrades.ts';
import { bustShare, evadeShare, pullOverShare } from '../../sim/world/police.ts';
import { STOREFRONT } from '../../sim/world/storefront.ts';
import { garageAt, nearestRoadTo, type Garage, type World as MalibuWorld } from '../../sim/world/world.ts';
import { createWorldHud, type GarageChoice, type MapDot } from '../hud/world-hud.ts';
import { readStorage, writeStorage } from '../page.ts';
import { createGarageExitState, stepGarageExit } from './garage-exit.ts';
import { createGarageLedger } from './garage-progress.ts';

type Destination =
  | { readonly kind: 'garage'; readonly garage: Garage }
  | { readonly kind: 'place'; readonly id: string; readonly label: string; readonly x: number; readonly z: number };

const RAMP_LABELS: Readonly<Record<string, string>> = {
  'beach-ramp': 'Ramp · Beach',
  'beach-kicker': 'Ramp · Pier Beach',
  'park-ramp': 'Ramp · Civic Park',
} as const;

const LIMITS = {
  garageEnterSpeed: 9,
  garageCooldownSeconds: 4.5,
  garagePromptMetres: 22,
  garagePromptMaxSpeed: 10,
  routeEverySeconds: 0.75,
  roadLabelEverySeconds: 0.12,
  offRoadTailMetres: 10,
  offRoadDirectMetres: 25,
  arrivalMetres: 30,
  repairDamageThreshold: 0.04,
} as const;

function withOffRoadLeg(roadRoute: Route | null, focusX: number, focusZ: number, target: { readonly x: number; readonly z: number } | null): Route | null {
  if (!roadRoute || !target) return roadRoute;
  const last = roadRoute.points[roadRoute.points.length - 1];
  const tailDist = last ? Math.hypot(target.x - last[0], target.z - last[1]) : 0;
  if (tailDist <= LIMITS.offRoadTailMetres) return roadRoute;
  if (roadRoute.metres <= LIMITS.offRoadDirectMetres) {
    return { points: [[focusX, focusZ], [target.x, target.z]], metres: Math.hypot(target.x - focusX, target.z - focusZ) };
  }
  return { points: [...roadRoute.points, [target.x, target.z]], metres: roadRoute.metres + tailDist };
}

export interface GarageSessionHooks {
  toast(text: string, tone: 'good' | 'best' | 'bad'): void;
  onStartSound(): void;
  onClickSound(): void;
  onRepair(carDamaged: boolean): void;
  onCarbonSpoiler(fitted: boolean): void;
  onCashChange?(cash: number): void;
}

export interface GarageSession {
  readonly inGarage: boolean;
  readonly hatchOpen: boolean;
  readonly carbonSpoiler: boolean;
  readonly sportSuspension: boolean;
  readonly cash: number;
  bankDrift(points: number): number;
  adjustCash(delta: number): number;
  flash(text: string, tone: 'wanted' | 'clear' | 'busted' | 'ticket'): void;
  step(car: CarState, airborne: boolean, input: CarInput, dt: number, driving: boolean): void;
  updateHud(
    sim: CoastlineSim,
    focusX: number,
    focusZ: number,
    focusYaw: number,
    surface: string,
    speed: number,
    driving: boolean,
    dt: number,
    extraDots?: readonly MapDot[],
  ): void;
}

export function createGarageSession(world: MalibuWorld, hudRoot: HTMLElement, hooks: GarageSessionHooks): GarageSession {
  const graph = buildGraph(world);
  const hud = createWorldHud(world);
  hudRoot.append(hud.element);
  const storage = { read: readStorage, write: writeStorage };
  const ledger = createGarageLedger(storage);
  let carbonSpoiler = parseGarageProgress(storage.read(GARAGE_ECONOMY.storageKey)).fitted.includes('carbon-spoiler');
  hooks.onCarbonSpoiler(carbonSpoiler);

  const places: Destination[] = [
    ...world.garages.map((g): Destination => ({ kind: 'garage', garage: g })),
    ...Array.from(world.storefronts.values(), ({ id, label, x, z, nx, nz }): Destination => ({
      kind: 'place', id, label, x: x + nx * STOREFRONT.approach, z: z + nz * STOREFRONT.approach,
    })),
    ...world.ramps.map((ramp): Destination => ({
      kind: 'place', id: ramp.id, label: RAMP_LABELS[ramp.id] ?? `Ramp · ${ramp.id}`, x: ramp.x, z: ramp.z,
    })),
    { kind: 'place', id: 'pier', label: 'Malibu Pier', x: 700, z: 760 },
    { kind: 'place', id: 'canyon', label: 'Latigo Canyon', x: -900, z: -10 },
    ...DRIFT_ZONES.map((z): Destination => ({ kind: 'place', id: `dz-${z.id}`, label: `Drift · ${z.name}`, x: z.gateA.x, z: z.gateA.z })),
    ...SPEED_TRAPS
      .filter((t) => t.id === 'pch-oceanfront' || t.id === 'sunset-blvd')
      .map((t): Destination => ({ kind: 'place', id: `trap-${t.id}`, label: `Trap · ${t.name}`, x: t.x, z: t.z })),
  ];
  const placeId = (p: Destination): string => (p.kind === 'garage' ? p.garage.id : p.id);
  const placeLabel = (p: Destination): string => (p.kind === 'garage' ? p.garage.name : p.label);
  const placePoint = (p: Destination): { x: number; z: number } => (p.kind === 'garage' ? { x: p.garage.x, z: p.garage.z } : { x: p.x, z: p.z });

  let garage: Garage | null = null;
  let hatchOpen = false;
  let garageCooldown: number = LIMITS.garageCooldownSeconds;
  let mustLeavePad = false;
  let exitAsked = false;
  const garageExit = createGarageExitState();
  let destination: Destination | null = null;
  let route: Route | null = null;
  let routeIn = 0;
  let roadLabelIn = 0;
  let roadLabel = 'Main Street';
  const dots: MapDot[] = [];

  const enterGarage = (car: CarState, at: Garage): void => {
    garage = at;
    hatchOpen = false;
    const carDamaged = car.damage >= LIMITS.repairDamageThreshold;
    car.vx = 0;
    car.vz = 0;
    car.damage = 0;
    car.impact = 0;
    hooks.onRepair(carDamaged);
    garageExit.armed = false;
    const choices: GarageChoice[] = places
      .filter((p) => !(p.kind === 'garage' && p.garage === at))
      .map((p) => ({ id: placeId(p), label: placeLabel(p) }));
    const progress = ledger.garage();
    carbonSpoiler = progress.fitted.includes('carbon-spoiler');
    hooks.onCarbonSpoiler(carbonSpoiler);
    hud.openGarage(at.name, choices, destination ? placeId(destination) : '', progress);
    hooks.onStartSound();
  };

  const exitGarage = (): void => {
    garage = null;
    garageExit.armed = false;
    garageCooldown = LIMITS.garageCooldownSeconds;
    mustLeavePad = true;
    hud.closeGarage();
    roadLabelIn = 0;
  };

  hud.onDestination((id) => {
    destination = places.find((p) => placeId(p) === id) ?? null;
    routeIn = 0;
    if (destination) hooks.toast(`GPS  ${placeLabel(destination)}`, 'good');
  });
  hud.onHatch(() => {
    if (!garage) return;
    hatchOpen = !hatchOpen;
    hud.setHatchOpen(hatchOpen);
    hooks.onClickSound();
  });
  hud.onUpgrade((id) => {
    if (!garage) return;
    const wasOwned = ledger.garage().owned.includes(id);
    const progress = ledger.select(id);
    hud.updateGarage(progress);
    if (id === 'carbon-spoiler') {
      carbonSpoiler = progress.fitted.includes(id);
      hooks.onCarbonSpoiler(carbonSpoiler);
    }
    const newlyPurchased = !wasOwned && progress.owned.includes(id);
    if (newlyPurchased) {
      hooks.onCashChange?.(progress.cash);
      const upgradeName = GARAGE_UPGRADES.find((u) => u.id === id)?.name ?? id;
      hooks.toast(`Purchased & fitted ${upgradeName}`, 'best');
      hooks.onStartSound();
    } else {
      hooks.onClickSound();
    }
  });
  hud.onDriveOut(() => {
    exitAsked = true;
  });

  return {
    get inGarage() { return garage !== null; },
    get hatchOpen() { return garage !== null && hatchOpen; },
    get carbonSpoiler() { return carbonSpoiler; },
    get sportSuspension() { return ledger.sport(); },
    get cash() { return ledger.garage().cash; },
    bankDrift(points) {
      const reward = ledger.bank(points);
      if (garage) hud.updateGarage(ledger.garage());
      return reward;
    },
    adjustCash(delta) {
      const total = ledger.adjustCash(delta);
      if (garage) hud.updateGarage(ledger.garage());
      return total;
    },
    flash(text, tone) {
      hud.flash(text, tone);
    },
    step(car, airborne, input, dt, driving) {
      garageCooldown = Math.max(0, garageCooldown - dt);
      if (!driving) {
        if (garage) exitGarage();
        return;
      }
      if (garage) {
        car.vx = 0;
        car.vz = 0;
        if (stepGarageExit(garageExit, input.throttle, input.brake, exitAsked, garageCooldown)) exitGarage();
        exitAsked = false;
        return;
      }
      exitAsked = false;
      const onPad = garageAt(world, car.x, car.z);
      if (!onPad) mustLeavePad = false;
      if (!mustLeavePad && garageCooldown <= 0 && !airborne && car.speed < LIMITS.garageEnterSpeed && onPad) {
        enterGarage(car, onPad);
      }
    },
    updateHud(sim, focusX, focusZ, focusYaw, surface, speed, driving, dt, extraDots) {
      routeIn -= dt;
      if (routeIn <= 0) {
        routeIn = LIMITS.routeEverySeconds;
        const target = destination ? placePoint(destination) : null;
        const start = spotNear(world, focusX, focusZ);
        const goal = target ? spotNear(world, target.x, target.z) : null;
        const roadRoute = start && goal ? findRoute(graph, start, goal) : null;
        route = withOffRoadLeg(roadRoute, focusX, focusZ, target);
        if (destination && target && Math.hypot(target.x - focusX, target.z - focusZ) < LIMITS.arrivalMetres) {
          hooks.toast(`Arrived  ${placeLabel(destination)}`, 'good');
          destination = null;
          route = null;
        }
      }

      roadLabelIn -= dt;
      if (roadLabelIn <= 0) {
        roadLabelIn = LIMITS.roadLabelEverySeconds;
        const road = nearestRoadTo(world, focusX, focusZ);
        roadLabel = road && road.distance < road.road.halfWidth + 3
          ? road.road.name
          : surface === 'sand'
            ? 'Zuma Beach'
            : surface === 'water'
              ? 'Pacific Ocean'
              : 'Malibu';
      }

      dots.length = 0;
      for (const cop of sim.mode === 'freeroam' ? sim.police.cops : []) {
        if (cop.mode !== 'wrecked') dots.push({ x: cop.x, z: cop.z, kind: 'cop', flash: cop.mode === 'chase' });
      }
      for (const b of sim.bots) {
        if (b.player.alive) dots.push({ x: b.player.x, z: b.player.z, kind: 'bot', flash: false });
      }
      for (const d of sim.supplyDrops.active) {
        dots.push({ x: d.x, z: d.z, kind: 'drop', flash: true });
      }
      if (extraDots) {
        for (const extra of extraDots) dots.push(extra);
      }

      const pad = !driving || garage || speed >= LIMITS.garagePromptMaxSpeed
        ? null
        : world.garages.find((c) => Math.hypot(c.x - focusX, c.z - focusZ) < LIMITS.garagePromptMetres) ?? null;

      hud.update({
        x: focusX,
        z: focusZ,
        yaw: focusYaw,
        wanted: sim.police.heat.level,
        evade: evadeShare(sim.police),
        bust: bustShare(sim.police),
        pullOver: pullOverShare(sim.police),
        route: route?.points ?? null,
        destination: destination ? placeLabel(destination) : '',
        metres: route ? route.metres : null,
        road: roadLabel,
        dots,
        online: '',
        garagePrompt: garage ? 'Throttle to drive out' : pad ? `${pad.name}  ·  pull onto the light` : null,
      }, dt);
    },
  };
}
