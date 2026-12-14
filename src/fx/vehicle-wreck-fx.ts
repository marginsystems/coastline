import * as THREE from 'three';
import type { Vehicle } from '../../sim/vehicles.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import type { CarVisual } from '../world/car-model.ts';
import { radialGlowTexture, smokeTexture } from '../world/textures.ts';
import { Debris } from './debris.ts';
import { burst, Particles } from './particles.ts';
import { VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';

export const WRECK_FX = {
  shakePeak: 1.15,
  shakeRange: 70,
  fireballs: 44,
  fireballSpeed: [2.5, 8.5],
  fireballLife: [0.45, 1.05],
  fireballSize: [1.8, 3.6],
  fireballGrowth: 2.3,
  coreSize: 6.5,
  coreLife: 0.22,
  plumes: 26,
  plumeSpeed: [1.2, 4.5],
  plumeLife: [2.8, 5.2],
  plumeSize: [1.6, 3],
  plumeGrowth: 3.4,
  plumeColour: [0.13, 0.12, 0.11],
  embers: 70,
  emberSpeed: 16,
  emberColour: [1, 0.62, 0.22],
  debrisPieces: 14,
  debrisBatches: 4,
  debrisSpeed: 15,
  debrisScale: 1.7,
  ringInner: 0.9,
  ringSegments: 72,
  ringPool: 4,
  ringSeconds: 0.5,
  ringRadius: 16,
  ringOpacity: 0.55,
  ringColour: 0xffd9a0,
  ringLift: 0.15,
  flashColour: 0xffa04a,
  flashPeak: 1100,
  flashReach: 48,
  flashFade: 6.5,
  flashLift: 1.6,
  fireGlow: 70,
  fireFlicker: 0.35,
  fireGlowReach: 30,
  fireSeconds: 9,
  remoteSeconds: 22,
  firePerSecond: 46,
  fireSize: [0.7, 1.5],
  fireLife: [0.35, 0.8],
  fireRise: [1.4, 3.2],
  fireSpread: 0.9,
  fireHeight: 0.7,
  smokePerSecond: 9,
  smokeAfterFirePerSecond: 11,
  smokeSize: [1.2, 2.2],
  smokeGrowth: 4.2,
  smokeLife: [4, 7],
  smokeRise: [1.6, 3],
  smokeHeight: 1.3,
  smokeColour: [0.16, 0.15, 0.14],
  coreColour: [1, 0.95, 0.8],
  coreLift: 0.4,
  hotColour: [1, 0.9, 0.6],
  flameColour: [1, 0.55, 0.15],
  deepColour: [0.9, 0.3, 0.08],
  hotShare: 0.25,
  flameShare: 0.7,
  plumeAlpha: 0.85,
  plumeLift: 0.5,
  plumeRise: 1.4,
  emberLift: 0.3,
  fireColours: [[1, 0.55, 0.16], [1, 0.78, 0.36]],
  fireAlpha: 0.9,
  fireDrift: 0.6,
  smokeDrift: 0.8,
  smokeAlpha: 0.75,
  smokeAfterFireAlpha: 0.72,
  panelLift: 1,
  shardLift: 1.1,
  charColour: 0x15120f,
  metalColour: 0x3a3c40,
  glassColour: 0xbfd6e6,
  panelPieces: 4,
  panelScale: 3.6,
  panelSpeed: 9,
  shardPieces: 14,
  shardScale: 0.55,
  shardSpeed: 6,
  dentSpeed: 34,
  dentDirections: [[1, 0], [-0.7, 0.7], [0.2, -1]],
} as const;

export function wreckShake(distance: number): number {
  const reach = Math.max(0, 1 - distance / WRECK_FX.shakeRange);
  return WRECK_FX.shakePeak * reach * reach;
}

interface Burn {
  readonly vehicle: Vehicle | null;
  x: number;
  y: number;
  z: number;
  age: number;
  fireAcc: number;
  smokeAcc: number;
}

interface Ring {
  readonly mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
}

export interface VehicleWreckFx {
  blast(x: number, y: number, z: number, ground: number, lingering: boolean): void;
  update(dt: number, vehicles: readonly Vehicle[], hero: Vehicle | null, heroVisual: CarVisual): void;
}

const between = (range: readonly [number, number]): number => range[0] + Math.random() * (range[1] - range[0]);

export function createVehicleWreckFx(scene: THREE.Scene): VehicleWreckFx {
  const fire = new Particles({ capacity: 1400, map: radialGlowTexture(), additive: true, gravity: -3, drag: 1.4 });
  const smoke = new Particles({ capacity: 1100, map: smokeTexture(), atlasColumns: VAPOUR.tileColumns, additive: false, gravity: -1.2, drag: 0.7 });
  const embers = new Particles({ capacity: 500, map: radialGlowTexture(), additive: true, gravity: 9, drag: 0.4 });
  const debris = new Debris();
  for (const pool of [fire, smoke, embers]) pool.object.layers.set(UNREFLECTED_LAYER);
  embers.object.layers.enable(0);
  const flash = new THREE.PointLight(WRECK_FX.flashColour, 0, WRECK_FX.flashReach, 2);
  const ringGeometry = new THREE.RingGeometry(WRECK_FX.ringInner, 1, WRECK_FX.ringSegments).rotateX(-Math.PI / 2);
  const rings: Ring[] = [];
  for (let i = 0; i < WRECK_FX.ringPool; i++) {
    const mesh = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: WRECK_FX.ringColour, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    mesh.visible = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    rings.push({ mesh, age: WRECK_FX.ringSeconds });
    scene.add(mesh);
  }
  scene.add(fire.object, smoke.object, embers.object, debris.object, flash);

  const char = new THREE.Color(WRECK_FX.charColour);
  const metal = new THREE.Color(WRECK_FX.metalColour);
  const glass = new THREE.Color(WRECK_FX.glassColour);
  const blastColours = [char, char, metal, glass];
  const burns = new Map<Vehicle, Burn>();
  const spots: Burn[] = [];
  let flashLevel = 0;
  let nextRing = 0;
  let charredHero: Vehicle | null = null;

  const spawnFire = (b: Burn, dt: number, burning: boolean): void => {
    b.fireAcc += burning ? WRECK_FX.firePerSecond * dt : 0;
    while (b.fireAcc >= 1) {
      b.fireAcc--;
      const size = between(WRECK_FX.fireSize);
      fire.spawn({
        x: b.x + (Math.random() - 0.5) * 2 * WRECK_FX.fireSpread, y: b.y + WRECK_FX.fireHeight, z: b.z + (Math.random() - 0.5) * 2 * WRECK_FX.fireSpread,
        vx: (Math.random() - 0.5) * WRECK_FX.fireDrift, vy: between(WRECK_FX.fireRise), vz: (Math.random() - 0.5) * WRECK_FX.fireDrift,
        life: between(WRECK_FX.fireLife), startSize: size, endSize: size * 0.35,
        colour: WRECK_FX.fireColours[Math.random() < 0.5 ? 0 : 1], alpha: WRECK_FX.fireAlpha,
      });
    }
    b.smokeAcc += (burning ? WRECK_FX.smokePerSecond : WRECK_FX.smokeAfterFirePerSecond) * dt;
    while (b.smokeAcc >= 1) {
      b.smokeAcc--;
      const size = between(WRECK_FX.smokeSize);
      smoke.spawn({
        x: b.x + (Math.random() - 0.5), y: b.y + WRECK_FX.smokeHeight, z: b.z + (Math.random() - 0.5),
        vx: (Math.random() - 0.5) * WRECK_FX.smokeDrift, vy: between(WRECK_FX.smokeRise), vz: (Math.random() - 0.5) * WRECK_FX.smokeDrift,
        life: between(WRECK_FX.smokeLife), startSize: size, endSize: size * WRECK_FX.smokeGrowth,
        colour: WRECK_FX.smokeColour, alpha: burning ? WRECK_FX.smokeAlpha : WRECK_FX.smokeAfterFireAlpha, tile: VAPOUR_TILE.exhaust,
      });
    }
  };

  const wreckHero = (hero: Vehicle, visual: CarVisual): void => {
    visual.setWrecked?.(true);
    const ground = hero.air.y;
    for (const [dx, dz] of WRECK_FX.dentDirections) visual.damage.hit(dx, dz, WRECK_FX.dentSpeed);
    for (let i = 0; i < WRECK_FX.panelPieces; i++) {
      const angle = Math.random() * Math.PI * 2;
      debris.spawn(hero.car.x, hero.air.y + WRECK_FX.panelLift, hero.car.z, Math.sin(angle), Math.cos(angle), WRECK_FX.panelSpeed, 1, visual.debrisColours, ground, WRECK_FX.panelScale);
    }
    for (let i = 0; i < 2; i++) {
      const angle = Math.random() * Math.PI * 2;
      debris.spawn(hero.car.x, hero.air.y + WRECK_FX.shardLift, hero.car.z, Math.sin(angle), Math.cos(angle), WRECK_FX.shardSpeed, WRECK_FX.shardPieces / 2, [glass], ground, WRECK_FX.shardScale);
    }
  };

  return {
    blast(x, y, z, ground, lingering) {
      flash.position.set(x, y + WRECK_FX.flashLift, z);
      flashLevel = 1;
      fire.spawn({ x, y: y + WRECK_FX.coreLift, z, vx: 0, vy: 1, vz: 0, life: WRECK_FX.coreLife, startSize: WRECK_FX.coreSize * 0.5, endSize: WRECK_FX.coreSize, colour: WRECK_FX.coreColour, alpha: 1 });
      for (let i = 0; i < WRECK_FX.fireballs; i++) {
        const angle = Math.random() * Math.PI * 2;
        const rise = Math.random();
        const speed = between(WRECK_FX.fireballSpeed);
        const size = between(WRECK_FX.fireballSize);
        const hot = Math.random();
        fire.spawn({
          x, y, z,
          vx: Math.cos(angle) * speed * (1 - rise * 0.5), vy: speed * (0.4 + rise), vz: Math.sin(angle) * speed * (1 - rise * 0.5),
          life: between(WRECK_FX.fireballLife), startSize: size, endSize: size * WRECK_FX.fireballGrowth,
          colour: hot < WRECK_FX.hotShare ? WRECK_FX.hotColour : hot < WRECK_FX.flameShare ? WRECK_FX.flameColour : WRECK_FX.deepColour, alpha: 1,
        });
      }
      for (let i = 0; i < WRECK_FX.plumes; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = between(WRECK_FX.plumeSpeed);
        const size = between(WRECK_FX.plumeSize);
        smoke.spawn({
          x, y: y + WRECK_FX.plumeLift, z,
          vx: Math.cos(angle) * speed, vy: speed * WRECK_FX.plumeRise, vz: Math.sin(angle) * speed,
          life: between(WRECK_FX.plumeLife), startSize: size, endSize: size * WRECK_FX.plumeGrowth,
          colour: WRECK_FX.plumeColour, alpha: WRECK_FX.plumeAlpha, tile: VAPOUR_TILE.exhaust,
        });
      }
      burst(embers, x, y + WRECK_FX.emberLift, z, WRECK_FX.embers, WRECK_FX.emberSpeed, WRECK_FX.emberColour);
      for (let i = 0; i < WRECK_FX.debrisBatches; i++) {
        const angle = (i / WRECK_FX.debrisBatches) * Math.PI * 2 + Math.random();
        debris.spawn(x, y, z, Math.sin(angle), Math.cos(angle), WRECK_FX.debrisSpeed, WRECK_FX.debrisPieces, blastColours, ground, WRECK_FX.debrisScale);
      }
      const ring = rings[nextRing];
      nextRing = (nextRing + 1) % rings.length;
      if (ring) {
        ring.age = 0;
        ring.mesh.position.set(x, ground + WRECK_FX.ringLift, z);
        ring.mesh.visible = true;
      }
      if (lingering) spots.push({ vehicle: null, x, y: ground, z, age: 0, fireAcc: 0, smokeAcc: 0 });
    },
    update(dt, vehicles, hero, heroVisual) {
      for (const v of vehicles) {
        if (v.hp > 0) {
          burns.delete(v);
          continue;
        }
        let b = burns.get(v);
        if (!b) {
          b = { vehicle: v, x: v.car.x, y: v.air.y, z: v.car.z, age: 0, fireAcc: 0, smokeAcc: 0 };
          burns.set(v, b);
        }
        b.x = v.car.x;
        b.y = v.air.y;
        b.z = v.car.z;
        spawnFire(b, dt, v.wreckTimer < WRECK_FX.fireSeconds);
      }
      for (let i = spots.length - 1; i >= 0; i--) {
        const spot = spots[i];
        if (!spot) continue;
        spot.age += dt;
        if (spot.age >= WRECK_FX.remoteSeconds) {
          spots.splice(i, 1);
          continue;
        }
        spawnFire(spot, dt, spot.age < WRECK_FX.fireSeconds);
      }
      if (hero && hero.hp <= 0 && charredHero !== hero) {
        charredHero = hero;
        wreckHero(hero, heroVisual);
      } else if (charredHero && (!hero || hero !== charredHero || hero.hp > 0)) {
        charredHero = null;
        heroVisual.setWrecked?.(false);
        heroVisual.damage.repair();
      }
      flashLevel *= Math.exp(-WRECK_FX.flashFade * dt);
      let glow = 0;
      for (const b of [...burns.values(), ...spots]) {
        const burning = b.vehicle ? b.vehicle.wreckTimer < WRECK_FX.fireSeconds : b.age < WRECK_FX.fireSeconds;
        if (!burning) continue;
        if (flashLevel < 0.05) flash.position.set(b.x, b.y + WRECK_FX.flashLift, b.z);
        glow = WRECK_FX.fireGlow * (1 - WRECK_FX.fireFlicker + Math.random() * WRECK_FX.fireFlicker);
        break;
      }
      flash.intensity = Math.max(WRECK_FX.flashPeak * flashLevel, glow);
      flash.distance = flashLevel > 0.05 ? WRECK_FX.flashReach : WRECK_FX.fireGlowReach;
      for (const ring of rings) {
        if (!ring.mesh.visible) continue;
        ring.age += dt;
        const t = ring.age / WRECK_FX.ringSeconds;
        if (t >= 1) {
          ring.mesh.visible = false;
          continue;
        }
        const eased = 1 - (1 - t) * (1 - t);
        ring.mesh.scale.setScalar(Math.max(0.01, eased * WRECK_FX.ringRadius));
        ring.mesh.material.opacity = WRECK_FX.ringOpacity * (1 - t);
      }
      fire.update(dt);
      smoke.update(dt);
      embers.update(dt);
      debris.update(dt);
    },
  };
}
