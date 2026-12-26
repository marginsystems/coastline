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
import { createTyreSpray, type RoadExposure } from './tyre-spray.ts';
import { createPlayerExhaust, tyreSmokeDemand, VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';
import { bodyContact, SCRAPE, WallScrape } from './wall-scrape.ts';

export const CAR_FX = {
  flamesPerSecond: 85,
  flameStartSize: 0.38,
  flameEndSize: 0.09,
  flameLife: [0.08, 0.095],
  flameBlue: [0.55, 1.45, 3.6],
  flameAmber: [2.8, 1.15, 0.3],
  wreckSmokePerSecond: 22,
  wreckSmokeFromDamage: 0.45,
  wreckColour: [0.05, 0.05, 0.06],
  wreckAlpha: 0.62,
  steamFromDamage: 0.35,
  heavyFromDamage: 0.58,
  criticalFromDamage: 0.78,
  steamMinRate: 5,
  steamMaxRate: 14,
  heavySmokeMinRate: 12,
  heavySmokeMaxRate: 22,
  criticalSmokeRate: 30,
  heavySparkMinRate: 3,
  heavySparkMaxRate: 9,
  criticalSparkRate: 14,
  criticalFlameMinRate: 28,
  criticalFlameMaxRate: 44,
  steamColour: [0.84, 0.87, 0.9] as readonly [number, number, number],
  steamAlpha: 0.28,
  steamStartSize: 0.36,
  steamEndSize: 1.85,
  steamLifeMin: 0.75,
  steamLifeSpan: 0.55,
  steamRiseMin: 1.5,
  steamRiseSpan: 1.2,
  hoodSpreadX: 0.75,
  hoodFlameSpreadX: 0.55,
  hoodVelCarry: 0.42,
  hoodSteamJitter: 0.6,
  hoodFlameJitter: 0.9,
  hoodSparkSpeed: 3.4,
  hoodSparkMinSpeedShare: 0.4,
  hoodSparkSpeedSpanShare: 0.6,
  hoodSparkRiseMin: 2.2,
  hoodSparkRiseSpan: 2.4,
  hoodSparkLifeMin: 0.2,
  hoodSparkLifeSpan: 0.22,
  hoodSparkStartSize: 0.045,
  hoodSparkEndSize: 0.02,
  hoodFlameRiseMin: 1.8,
  hoodFlameRiseSpan: 1.9,
  hoodFlameLifeMin: 0.2,
  hoodFlameLifeSpan: 0.2,
  hoodFlameStartSize: 0.78,
  hoodFlameEndSize: 0.22,
  hoodFlameCoreShare: 0.3,
  hoodFlameAlpha: 0.96,
  hoodFlameCore: [1.55, 0.72, 0.08] as readonly [number, number, number],
  hoodFlameOuter: [1.35, 0.24, 0.02] as readonly [number, number, number],
  impactSoundFrom: 1.5,
  heavyImpact: 12,
  mediumImpact: 5,
  debrisFromImpact: 7,
  debrisPerImpactSpeed: 0.8,
  debrisSpeedShare: 0.5,
  impactContactHeight: 0.5,
  impactSparkScale: 0.19,
  waterWakeMinSpeed: 2,
  waterWakeMaxSpeed: 22,
  waterWakeScale: 1.25,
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
  tyreWater: number,
  activeDrive: boolean,
  airborne: boolean,
  onWater = false,
  hovering = false,
): CarSurfaceFxSample {
  if (airborne) {
    return { sliding: 0, spinning: 0, smokeRate: 0, sprayRate: 0, canMarkSkid: false };
  }
  if (onWater) {
    return {
      sliding: 0,
      spinning: 0,
      smokeRate: 0,
      sprayRate: smoothstep(CAR_FX.waterWakeMinSpeed, CAR_FX.waterWakeMaxSpeed, car.speed) * VAPOUR.sprayRate * CAR_FX.waterWakeScale,
      canMarkSkid: false,
    };
  }
  if (hovering) {
    return { sliding: 0, spinning: 0, smokeRate: 0, sprayRate: 0, canMarkSkid: false };
  }
  const sliding = car.drifting && car.speed > 4 ? clamp((Math.abs(car.slip) - 0.1) * 2.2, 0, 1) : 0;
  const spinning = car.wheelSpin > 0.4 ? 0.6 : 0;
  const tyreDemand = tyreSmokeDemand(car, handbrake, roadMoisture);
  const dirtRate = car.onRoad ? 0 : clamp(car.speed / 20, 0, 1) * VAPOUR.dustRate;
  const smokeRate = tyreDemand * VAPOUR.tyreRate + dirtRate;
  const sprayRate = car.onRoad ? smoothstep(...VAPOUR.spraySpeed, car.speed) * VAPOUR.sprayRate * clamp(tyreWater, 0, 1) : 0;
  return {
    sliding,
    spinning,
    smokeRate,
    sprayRate,
    canMarkSkid: activeDrive && car.onRoad && car.speed > 3,
  };
}

export type HoodDamageStage = 'clean' | 'warn' | 'heavy' | 'critical';

export interface HoodDamageFxSample {
  readonly stage: HoodDamageStage;
  readonly steamRate: number;
  readonly smokeRate: number;
  readonly sparkRate: number;
  readonly flameRate: number;
}

export function computeHoodDamageFx(damageShare: number, wrecked = false): HoodDamageFxSample {
  if (wrecked) {
    return { stage: 'clean', steamRate: 0, smokeRate: 0, sparkRate: 0, flameRate: 0 };
  }
  const d = Number.isFinite(damageShare) ? clamp(damageShare, 0, 1) : 0;
  if (d < CAR_FX.steamFromDamage) {
    return { stage: 'clean', steamRate: 0, smokeRate: 0, sparkRate: 0, flameRate: 0 };
  }
  if (d < CAR_FX.heavyFromDamage) {
    const t = (d - CAR_FX.steamFromDamage) / (CAR_FX.heavyFromDamage - CAR_FX.steamFromDamage);
    return {
      stage: 'warn',
      steamRate: lerp(CAR_FX.steamMinRate, CAR_FX.steamMaxRate, t),
      smokeRate: 0,
      sparkRate: 0,
      flameRate: 0,
    };
  }
  if (d < CAR_FX.criticalFromDamage) {
    const t = (d - CAR_FX.heavyFromDamage) / (CAR_FX.criticalFromDamage - CAR_FX.heavyFromDamage);
    return {
      stage: 'heavy',
      steamRate: CAR_FX.steamMinRate,
      smokeRate: lerp(CAR_FX.heavySmokeMinRate, CAR_FX.heavySmokeMaxRate, t),
      sparkRate: lerp(CAR_FX.heavySparkMinRate, CAR_FX.heavySparkMaxRate, t),
      flameRate: 0,
    };
  }
  const t = (d - CAR_FX.criticalFromDamage) / (1 - CAR_FX.criticalFromDamage);
  return {
    stage: 'critical',
    steamRate: 0,
    smokeRate: CAR_FX.criticalSmokeRate,
    sparkRate: CAR_FX.criticalSparkRate,
    flameRate: lerp(CAR_FX.criticalFlameMinRate, CAR_FX.criticalFlameMaxRate, t),
  };
}

interface SurfaceWater {
  readonly exposedRain: number;
  readonly roadMoisture: number;
  readonly tyreWater: number;
}

export interface RainlineCarFx {
  readonly overlays: readonly THREE.Object3D[];
  readonly offerExhaust: OfferExhaust;
  beginNearbyExhaust(camX: number, camZ: number, rangeMetres: number): void;
  onShift(): void;
  onImpact(car: CarState, airY: number, carVisual: CarVisual): { readonly sound: 'impact-heavy' | 'impact' | 'impact-light'; readonly loudness: number; readonly shake: number } | null;
  stepWallScrape(car: CarState, airY: number, dt: number): void;
  emit(car: CarState, carVisual: CarVisual, input: CarInput, dt: number, water: SurfaceWater, activeDrive: boolean, airborne?: boolean, chassisDamage?: number, wrecked?: boolean, onWater?: boolean, hovering?: boolean): void;
  update(dt: number, exposedRain: number, streetWater: number, exposure: RoadExposure): void;
  clear(): void;
}

export function createRainlineCarFx(stage: Stage): RainlineCarFx {
  const vapourMap = smokeTexture();
  const smoke = new Particles({ capacity: 480, map: vapourMap, atlasColumns: VAPOUR.tileColumns, additive: false, gravity: -0.9, drag: 1.2 });
  const spray = createTyreSpray(vapourMap);
  const sparks = new Particles({ capacity: 320, map: radialGlowTexture(), additive: true, gravity: 9, drag: 0.6 });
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
  stage.scene.add(debris.object, smoke.object, sparks.object, skids.object, spray.object);

  let smokeDebt = 0;
  let wakeDebt = 0;
  let flameDebt = 0;
  let wreckDebt = 0;
  let steamDebt = 0;
  let hoodSparkDebt = 0;
  let hoodFlameDebt = 0;
  let nextSmokeWheel = 0;
  let nextWakeWheel = 0;

  let cachedRearVisual: CarVisual | null = null;
  let cachedRearWheels: CarVisual['wheels'][number][] = [];

  const rearWheelPoint = (carVisual: CarVisual, index: number, back: number, height: number): boolean => {
    if (cachedRearVisual !== carVisual) {
      cachedRearVisual = carVisual;
      cachedRearWheels = carVisual.wheels.filter((w) => w.rear);
    }
    if (cachedRearWheels.length === 0) return false;
    const wheel = cachedRearWheels[index % cachedRearWheels.length];
    if (!wheel) return false;
    carVisual.localToWorld(wheel.x, height, wheel.z - back, point);
    return true;
  };

  return {
    overlays: [skids.object, smoke.object, sparks.object, spray.object],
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
      burst(sparks, point.x, point.y, point.z, Math.round(clamp(impact * 2, 6, 40)), 4 + impact * 0.4, [3.2, 1.6, 0.4], CAR_FX.impactSparkScale);
      if (impact > CAR.damageFreeImpact) {
        if (!car.structure) carVisual.damage.hit(contact.sideways, contact.forwards, impact);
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
    emit(car, carVisual, input, dt, { exposedRain, roadMoisture, tyreWater }, activeDrive, airborne = false, chassisDamage = 0, wrecked = false, onWater = false, hovering = false) {
      const surfaceFx = computeCarSurfaceFx(car, input.handbrake, roadMoisture, tyreWater, activeDrive, airborne, onWater, hovering);
      const { sliding, spinning, smokeRate } = surfaceFx;
      smokeDebt += smokeRate * dt;
      wakeDebt += onWater ? surfaceFx.sprayRate * dt : 0;
      spray.emit(car, carVisual, onWater ? 0 : surfaceFx.sprayRate / VAPOUR.sprayRate, dt, activeDrive);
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
      while (wakeDebt >= 1) {
        wakeDebt -= 1;
        if (!rearWheelPoint(carVisual, nextWakeWheel++, ...VAPOUR.sprayContact)) break;
        smoke.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * VAPOUR.sprayCarry + between(Math.random, -VAPOUR.sprayJitter, VAPOUR.sprayJitter),
          vy: between(Math.random, ...VAPOUR.sprayRise),
          vz: car.vz * VAPOUR.sprayCarry + between(Math.random, -VAPOUR.sprayJitter, VAPOUR.sprayJitter),
          life: between(Math.random, ...VAPOUR.sprayLife), startSize: VAPOUR.sprayStartSize, endSize: VAPOUR.sprayEndSize,
          colour: VAPOUR.sprayColour, alpha: VAPOUR.sprayAlpha, tile: VAPOUR_TILE.spray,
        });
      }
      const hoodFx = computeHoodDamageFx(Math.max(car.damage, chassisDamage), wrecked);
      steamDebt += hoodFx.steamRate * dt;
      while (steamDebt >= 1) {
        steamDebt -= 1;
        carVisual.localToWorld(CAR_LOOK.hood[0] + (Math.random() - 0.5) * CAR_FX.hoodSpreadX, CAR_LOOK.hood[1], CAR_LOOK.hood[2], point);
        smoke.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * CAR_FX.hoodVelCarry + (Math.random() - 0.5) * CAR_FX.hoodSteamJitter,
          vy: CAR_FX.steamRiseMin + Math.random() * CAR_FX.steamRiseSpan,
          vz: car.vz * CAR_FX.hoodVelCarry + (Math.random() - 0.5) * CAR_FX.hoodSteamJitter,
          life: CAR_FX.steamLifeMin + Math.random() * CAR_FX.steamLifeSpan,
          startSize: CAR_FX.steamStartSize, endSize: CAR_FX.steamEndSize,
          colour: CAR_FX.steamColour, alpha: CAR_FX.steamAlpha, tile: VAPOUR_TILE.exhaust,
        });
      }
      wreckDebt += hoodFx.smokeRate * dt;
      while (wreckDebt >= 1) {
        wreckDebt -= 1;
        carVisual.localToWorld(CAR_LOOK.hood[0] + (Math.random() - 0.5) * CAR_FX.hoodSpreadX, CAR_LOOK.hood[1], CAR_LOOK.hood[2], point);
        smoke.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * CAR_FX.hoodVelCarry + (Math.random() - 0.5), vy: 1.4 + Math.random() * 1.4, vz: car.vz * CAR_FX.hoodVelCarry + (Math.random() - 0.5),
          life: 1 + Math.random() * 0.8, startSize: 0.7, endSize: 3.2, colour: CAR_FX.wreckColour, alpha: CAR_FX.wreckAlpha, tile: VAPOUR_TILE.dust,
        });
      }
      hoodSparkDebt += hoodFx.sparkRate * dt;
      while (hoodSparkDebt >= 1) {
        hoodSparkDebt -= 1;
        carVisual.localToWorld(CAR_LOOK.hood[0] + (Math.random() - 0.5) * CAR_FX.hoodSpreadX, CAR_LOOK.hood[1], CAR_LOOK.hood[2], point);
        const ang = Math.random() * Math.PI * 2;
        const speed = CAR_FX.hoodSparkSpeed * (CAR_FX.hoodSparkMinSpeedShare + Math.random() * CAR_FX.hoodSparkSpeedSpanShare);
        sparks.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * CAR_FX.hoodVelCarry + Math.cos(ang) * speed,
          vy: CAR_FX.hoodSparkRiseMin + Math.random() * CAR_FX.hoodSparkRiseSpan,
          vz: car.vz * CAR_FX.hoodVelCarry + Math.sin(ang) * speed,
          life: CAR_FX.hoodSparkLifeMin + Math.random() * CAR_FX.hoodSparkLifeSpan,
          startSize: CAR_FX.hoodSparkStartSize, endSize: CAR_FX.hoodSparkEndSize,
          colour: CAR_FX.flameAmber, alpha: 1,
        });
      }
      hoodFlameDebt += hoodFx.flameRate * dt;
      while (hoodFlameDebt >= 1) {
        hoodFlameDebt -= 1;
        carVisual.localToWorld(CAR_LOOK.hood[0] + (Math.random() - 0.5) * CAR_FX.hoodFlameSpreadX, CAR_LOOK.hood[1], CAR_LOOK.hood[2], point);
        sparks.spawn({
          x: point.x, y: point.y, z: point.z,
          vx: car.vx * CAR_FX.hoodVelCarry + (Math.random() - 0.5) * CAR_FX.hoodFlameJitter,
          vy: CAR_FX.hoodFlameRiseMin + Math.random() * CAR_FX.hoodFlameRiseSpan,
          vz: car.vz * CAR_FX.hoodVelCarry + (Math.random() - 0.5) * CAR_FX.hoodFlameJitter,
          life: CAR_FX.hoodFlameLifeMin + Math.random() * CAR_FX.hoodFlameLifeSpan,
          startSize: CAR_FX.hoodFlameStartSize, endSize: CAR_FX.hoodFlameEndSize,
          colour: Math.random() < CAR_FX.hoodFlameCoreShare ? CAR_FX.hoodFlameCore : CAR_FX.hoodFlameOuter, alpha: CAR_FX.hoodFlameAlpha,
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
    update(dt, exposedRain, streetWater, exposure) {
      spray.traffic(nearbyExhaust.nearby, dt, streetWater, exposure);
      nearbyExhaust.emit(dt, exposedRain);
      smoke.update(dt);
      spray.update(dt);
      sparks.update(dt);
      debris.update(dt);
    },
    clear() {
      debris.clear();
      nearbyExhaust.clear();
      playerExhaust.clear();
      spray.clear();
      smokeDebt = wakeDebt = flameDebt = wreckDebt = steamDebt = hoodSparkDebt = hoodFlameDebt = 0;
      for (let i = 0; i < 4; i++) skids.lift(i);
    },
  };
}
