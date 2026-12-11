import * as THREE from 'three';
import { CAR, type CarInput, type CarState } from '../../sim/car.ts';
import { clamp, lerp, smoothstep } from '../../sim/math.ts';
import type { Stage } from '../render/stage.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { CAR_LOOK, type CarVisual } from '../world/car-model.ts';
import { between } from '../world/random.ts';
import { radialGlowTexture, smokeTexture } from '../world/textures.ts';
import { Debris } from './debris.ts';
import { createNearExhaust, type OfferExhaust } from './near-exhaust.ts';
import { burst, Particles } from './particles.ts';
import { SkidMarks } from './skid-marks.ts';
import { createPlayerExhaust, tyreSmokeDemand, VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';
import { bodyContact, SCRAPE, WallScrape } from './wall-scrape.ts';

export const CAR_FX = {
  flamesPerSecond: 65,
  flameStartSize: 0.28,
  flameEndSize: 0.06,
  flameLife: [0.07, 0.08],
  flameBlue: [0.35, 1.15, 2.8],
  flameAmber: [2.6, 1.0, 0.25],
  wreckSmokePerSecond: 22,
  wreckSmokeFromDamage: 0.45,
  wreckColour: [0.06, 0.06, 0.07],
  wreckAlpha: 0.4,
  impactSoundFrom: 1.5,
  heavyImpact: 12,
  mediumImpact: 5,
  debrisFromImpact: 7,
  debrisPerImpactSpeed: 0.8,
  debrisSpeedShare: 0.5,
  impactContactHeight: 0.5,
} as const;

export interface CarSurfaceFxSample {
  readonly sliding: number;
  readonly spinning: number;
  readonly smokeRate: number;
  readonly sprayRate: number;
  readonly canMarkSkid: boolean;
}

export function computeCarSurfaceFx(
  car: Pick<CarState, 'drifting' | 'slip' | 'speed' | 'wheelSpin' | 'onRoad'>,
  handbrake: boolean,
  roadMoisture: number,
  exposedRain: number,
  activeDrive: boolean,
  airborne: boolean,
): CarSurfaceFxSample {
  if (airborne) {
    return { sliding: 0, spinning: 0, smokeRate: 0, sprayRate: 0, canMarkSkid: false };
  }
  const sliding = car.drifting && car.speed > 4 ? clamp((Math.abs(car.slip) - 0.1) * 2.2, 0, 1) : 0;
  const spinning = car.wheelSpin > 0.4 ? 0.6 : 0;
  const tyreDemand = tyreSmokeDemand(car, handbrake, roadMoisture);
  const dirtRate = car.onRoad ? 0 : clamp(car.speed / 20, 0, 1) * VAPOUR.dustRate;
  const smokeRate = tyreDemand * VAPOUR.tyreRate + dirtRate;
  const sprayRate = car.onRoad ? smoothstep(...VAPOUR.spraySpeed, car.speed) * VAPOUR.sprayRate * exposedRain : 0;
  return {
    sliding,
    spinning,
    smokeRate,
    sprayRate,
    canMarkSkid: activeDrive && car.onRoad && car.speed > 3,
  };
}

export interface RainlineCarFx {
  readonly overlays: readonly THREE.Object3D[];
  readonly offerExhaust: OfferExhaust;
  beginNearbyExhaust(camX: number, camZ: number, rangeMetres: number): void;
  onShift(): void;
  onImpact(car: CarState, airY: number, carVisual: CarVisual): { readonly sound: 'impact-heavy' | 'impact' | 'impact-light'; readonly loudness: number; readonly shake: number } | null;
  stepWallScrape(car: CarState, airY: number, dt: number): void;
  emit(car: CarState, carVisual: CarVisual, input: CarInput, dt: number, exposedRain: number, roadMoisture: number, activeDrive: boolean, airborne?: boolean): void;
  update(dt: number, exposedRain: number): void;
  clear(): void;
}

export function createRainlineCarFx(stage: Stage): RainlineCarFx {
  const smoke = new Particles({ capacity: 900, map: smokeTexture(), atlasColumns: VAPOUR.tileColumns, additive: false, gravity: -0.9, drag: 1.2 });
  const sparks = new Particles({ capacity: 500, map: radialGlowTexture(), additive: true, gravity: 9, drag: 0.6 });
  const debris = new Debris();
  const skids = new SkidMarks(4);
  const playerExhaust = createPlayerExhaust((puff) => smoke.spawn(puff));
  const nearbyExhaust = createNearExhaust((puff) => smoke.spawn(puff));
  const wallScrape = new WallScrape();
  const point = new THREE.Vector3();

  smoke.object.layers.set(UNREFLECTED_LAYER);
  sparks.object.layers.set(UNREFLECTED_LAYER);
  sparks.object.layers.enable(0);
  skids.object.layers.set(UNREFLECTED_LAYER);
  stage.scene.add(debris.object, smoke.object, sparks.object, skids.object);

  let smokeDebt = 0;
  let sprayDebt = 0;
  let flameDebt = 0;
  let wreckDebt = 0;
  let nextSmokeWheel = 0;
  let nextSprayWheel = 0;

  const rearWheelPoint = (carVisual: CarVisual, index: number, back: number, height: number): boolean => {
    const rear = carVisual.wheels.filter((w) => w.rear);
    if (rear.length === 0) return false;
    const wheel = rear[index % rear.length];
    if (!wheel) return false;
    carVisual.localToWorld(wheel.x, height, wheel.z - back, point);
    return true;
  };

  return {
    overlays: [skids.object, smoke.object, sparks.object],
    offerExhaust: nearbyExhaust.offer,
    beginNearbyExhaust(camX, camZ, rangeMetres) {
      nearbyExhaust.begin(camX, camZ, rangeMetres);
    },
    onShift() {
      playerExhaust.shift();
    },
    onImpact(car, airY, carVisual) {
      const impact = car.impact;
      if (impact <= CAR_FX.impactSoundFrom) return null;
      const loudness = 0.3 * clamp(impact / 16, 0.3, 1);
      const sound = impact > CAR_FX.heavyImpact ? 'impact-heavy' : impact > CAR_FX.mediumImpact ? 'impact' : 'impact-light';
      const shake = clamp(impact / 16, 0.15, 1);
      const contact = bodyContact(car, car.impactNx, car.impactNz);
      point.set(contact.x, airY + CAR_FX.impactContactHeight, contact.z);
      burst(sparks, point.x, point.y, point.z, Math.round(clamp(impact * 2, 6, 40)), 4 + impact * 0.4, [3.2, 1.6, 0.4]);
      if (impact > CAR.damageFreeImpact) {
        carVisual.damage.hit(contact.sideways, contact.forwards, impact);
        if (impact >= CAR_FX.debrisFromImpact) {
          debris.spawn(point.x, point.y, point.z, -car.impactNx, -car.impactNz, impact * CAR_FX.debrisSpeedShare, Math.round(impact * CAR_FX.debrisPerImpactSpeed), carVisual.debrisColours);
        }
      }
      return { sound, loudness, shake };
    },
    stepWallScrape(car, airY, dt) {
      if (wallScrape.step(car, dt, CAR_FX.impactSoundFrom)) {
        const contact = bodyContact(car, car.wallNx, car.wallNz);
        burst(sparks, contact.x, airY + CAR_FX.impactContactHeight, contact.z, SCRAPE.count, SCRAPE.scatter, SCRAPE.colour);
      }
    },
    emit(car, carVisual, input, dt, exposedRain, roadMoisture, activeDrive, airborne = false) {
      const surfaceFx = computeCarSurfaceFx(car, input.handbrake, roadMoisture, exposedRain, activeDrive, airborne);
      const { sliding, spinning, smokeRate } = surfaceFx;
      smokeDebt += smokeRate * dt;
      sprayDebt += surfaceFx.sprayRate * dt;
      carVisual.wheels.forEach((wheel, i) => {
        carVisual.localToWorld(wheel.x, 0.05, wheel.z, point);
        const marking = surfaceFx.canMarkSkid && (sliding > 0.15 || (wheel.rear && (input.handbrake || spinning > 0)));
        if (marking) skids.mark(i, point.x, point.z, wheel.rear ? Math.max(sliding, 0.5) : sliding * 0.8);
        else skids.lift(i);
      });
      while (smokeDebt >= 1) {
        smokeDebt -= 1;
        if (!rearWheelPoint(carVisual, nextSmokeWheel++, ...VAPOUR.tyreContact)) break;
        const rubber = car.onRoad;
        const trailing = Math.min(dt, smokeDebt / Math.max(1, smokeRate));
        smoke.spawn({
          x: point.x - car.vx * trailing, y: point.y, z: point.z - car.vz * trailing,
          vx: car.vx * VAPOUR.tyreCarry + between(Math.random, -VAPOUR.tyreJitter, VAPOUR.tyreJitter),
          vy: between(Math.random, ...VAPOUR.tyreRise),
          vz: car.vz * VAPOUR.tyreCarry + between(Math.random, -VAPOUR.tyreJitter, VAPOUR.tyreJitter),
          life: between(Math.random, ...VAPOUR.tyreLife) * (rubber ? 1 : VAPOUR.dustLifeShare),
          startSize: between(Math.random, ...VAPOUR.tyreStartSize),
          endSize: between(Math.random, ...VAPOUR.tyreEndSize) * (rubber ? 1 : VAPOUR.dustSizeShare),
          colour: rubber ? VAPOUR.smokeColour : VAPOUR.dustColour,
          alpha: rubber ? VAPOUR.smokeAlpha * lerp(1, VAPOUR.wetOpacityShare, roadMoisture) : VAPOUR.dustAlpha,
          tile: rubber ? VAPOUR_TILE.rubber : VAPOUR_TILE.dust,
        });
      }
      while (sprayDebt >= 1) {
        sprayDebt -= 1;
        if (!rearWheelPoint(carVisual, nextSprayWheel++, ...VAPOUR.sprayContact)) break;
        smoke.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * VAPOUR.sprayCarry + between(Math.random, -VAPOUR.sprayJitter, VAPOUR.sprayJitter),
          vy: between(Math.random, ...VAPOUR.sprayRise),
          vz: car.vz * VAPOUR.sprayCarry + between(Math.random, -VAPOUR.sprayJitter, VAPOUR.sprayJitter),
          life: between(Math.random, ...VAPOUR.sprayLife), startSize: VAPOUR.sprayStartSize, endSize: VAPOUR.sprayEndSize,
          colour: VAPOUR.sprayColour, alpha: VAPOUR.sprayAlpha, tile: VAPOUR_TILE.spray,
        });
      }
      wreckDebt += (car.damage > CAR_FX.wreckSmokeFromDamage ? car.damage * CAR_FX.wreckSmokePerSecond : 0) * dt;
      while (wreckDebt >= 1) {
        wreckDebt -= 1;
        carVisual.localToWorld(CAR_LOOK.hood[0] + (Math.random() - 0.5) * 0.8, CAR_LOOK.hood[1], CAR_LOOK.hood[2], point);
        smoke.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * 0.4 + (Math.random() - 0.5), vy: 1.4 + Math.random() * 1.4, vz: car.vz * 0.4 + (Math.random() - 0.5),
          life: 1 + Math.random() * 0.8, startSize: 0.7, endSize: 3.2, colour: CAR_FX.wreckColour, alpha: CAR_FX.wreckAlpha, tile: VAPOUR_TILE.dust,
        });
      }
      if (activeDrive) playerExhaust.emit(car, carVisual, input.throttle, exposedRain, dt);
      flameDebt += (car.boosting && activeDrive ? CAR_FX.flamesPerSecond : 0) * dt;
      while (flameDebt >= 1) {
        flameDebt -= 1;
        const exhaust = carVisual.exhausts[Math.floor(Math.random() * carVisual.exhausts.length)];
        if (!exhaust) break;
        carVisual.localToWorld(exhaust.x, exhaust.y, exhaust.z, point);
        const back = 6 + Math.random() * 5;
        sparks.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx - Math.sin(car.yaw) * back, vy: (Math.random() - 0.3) * 0.8, vz: car.vz - Math.cos(car.yaw) * back,
          life: CAR_FX.flameLife[0] + Math.random() * CAR_FX.flameLife[1], startSize: CAR_FX.flameStartSize, endSize: CAR_FX.flameEndSize,
          colour: Math.random() < 0.5 ? CAR_FX.flameBlue : CAR_FX.flameAmber, alpha: 1,
        });
      }
    },
    update(dt, exposedRain) {
      nearbyExhaust.emit(dt, exposedRain);
      smoke.update(dt);
      sparks.update(dt);
      debris.update(dt);
    },
    clear() {
      debris.clear();
      nearbyExhaust.clear();
      playerExhaust.clear();
      smokeDebt = sprayDebt = flameDebt = wreckDebt = 0;
      for (let i = 0; i < 4; i++) skids.lift(i);
    },
  };
}
