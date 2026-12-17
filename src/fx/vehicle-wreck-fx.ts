import * as THREE from 'three';
import { vehicleMaxHp } from '../../sim/vehicle-catalog.ts';
import { isVehicleBurning } from '../../sim/vehicle-wreck.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import type { CarVisual } from '../world/car-model.ts';
import { groundOffset } from '../world/ground-layers.ts';
import { radialGlowTexture, smokeTexture } from '../world/textures.ts';
import { Debris } from './debris.ts';
import { burst, Particles } from './particles.ts';
import { computeHoodDamageFx } from './rainline-car-fx.ts';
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
  fireGlow: 24,
  fireFlicker: 0.32,
  fireGlowReach: 22,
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
  firePoolCount: 8,
  firePoolRadius: 4.8,
  firePoolEngineRadius: 3.6,
  firePoolOpacity: 0.16,
  firePoolEngineOpacity: 0.13,
  firePoolLift: 0.04,
  firePoolColour: 0xd93a08,
  engineGlow: 15,
  blastPoolCount: 4,
  blastPoolRadius: 15,
  blastPoolSeconds: 0.48,
  blastPoolOpacity: 0.56,
  blastPoolLift: 0.06,
  blastPoolColour: 0xffa64a,
  scorchPoolCount: 10,
  scorchRadius: 6.4,
  scorchOpacity: 0.92,
  scorchSeconds: 42,
  scorchFadeSeconds: 8,
  scorchLift: 0.025,
  hoodForwardOffset: 1.45,
  hoodHeightOffset: 0.86,
  steamColour: [0.84, 0.87, 0.9] as readonly [number, number, number],
  darkSmokeColour: [0.1, 0.1, 0.11] as readonly [number, number, number],
} as const;

export function scorchTexture(): THREE.DataTexture {
  const size = 64;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const wobble = 0.08 * Math.sin(ang * 5 + 0.7) + 0.05 * Math.cos(ang * 9 - 1.1);
      const t = Math.max(0, 1 - (r + wobble) / 0.95);
      const alpha = t * Math.sqrt(t);
      const soot = Math.round(14 + (1 - t) * 18);
      const idx = (y * size + x) * 4;
      rgba[idx] = soot;
      rgba[idx + 1] = Math.round(soot * 0.92);
      rgba[idx + 2] = Math.round(soot * 0.85);
      rgba[idx + 3] = Math.round(Math.min(1, alpha) * 255);
    }
  }
  const tex = new THREE.DataTexture(rgba, size, size);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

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

interface GroundPool {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  age: number;
}

interface DamagedAcc {
  steam: number;
  smoke: number;
  flame: number;
  spark: number;
}

export interface VehicleWreckFx {
  blast(x: number, y: number, z: number, ground: number, lingering: boolean): void;
  update(dt: number, vehicles: readonly Vehicle[], hero: Vehicle | null, heroVisual: CarVisual, groundAt?: (x: number, z: number) => number): void;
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
  const groundQuad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const glowMap = radialGlowTexture();
  const scorchMap = scorchTexture();
  const rings: Ring[] = [];
  for (let i = 0; i < WRECK_FX.ringPool; i++) {
    const mesh = new THREE.Mesh(ringGeometry, new THREE.MeshBasicMaterial({ color: WRECK_FX.ringColour, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    mesh.visible = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    rings.push({ mesh, age: WRECK_FX.ringSeconds });
    scene.add(mesh);
  }
  const firePools: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  for (let i = 0; i < WRECK_FX.firePoolCount; i++) {
    const mesh = new THREE.Mesh(groundQuad, new THREE.MeshBasicMaterial({
      map: glowMap, color: WRECK_FX.firePoolColour, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, ...groundOffset('contact'),
    }));
    mesh.visible = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    firePools.push(mesh);
    scene.add(mesh);
  }
  const blastPools: GroundPool[] = [];
  for (let i = 0; i < WRECK_FX.blastPoolCount; i++) {
    const mesh = new THREE.Mesh(groundQuad, new THREE.MeshBasicMaterial({
      map: glowMap, color: WRECK_FX.blastPoolColour, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, ...groundOffset('contact'),
    }));
    mesh.visible = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    blastPools.push({ mesh, age: WRECK_FX.blastPoolSeconds });
    scene.add(mesh);
  }
  const scorches: GroundPool[] = [];
  for (let i = 0; i < WRECK_FX.scorchPoolCount; i++) {
    const mesh = new THREE.Mesh(groundQuad, new THREE.MeshBasicMaterial({
      map: scorchMap, color: 0xffffff, transparent: true, opacity: 0,
      depthWrite: false, ...groundOffset('marks'),
    }));
    mesh.visible = false;
    mesh.layers.set(UNREFLECTED_LAYER);
    scorches.push({ mesh, age: WRECK_FX.scorchSeconds });
    scene.add(mesh);
  }
  scene.add(fire.object, smoke.object, embers.object, debris.object, flash);

  const char = new THREE.Color(WRECK_FX.charColour);
  const metal = new THREE.Color(WRECK_FX.metalColour);
  const glass = new THREE.Color(WRECK_FX.glassColour);
  const blastColours = [char, char, metal, glass];
  const burns = new Map<Vehicle, Burn>();
  const damagedAccs = new WeakMap<Vehicle, DamagedAcc>();
  const spots: Burn[] = [];
  let flashLevel = 0;
  let nextRing = 0;
  let nextBlastPool = 0;
  let nextScorch = 0;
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
      const bPool = blastPools[nextBlastPool];
      nextBlastPool = (nextBlastPool + 1) % blastPools.length;
      if (bPool) {
        bPool.age = 0;
        bPool.mesh.position.set(x, ground + WRECK_FX.blastPoolLift, z);
        bPool.mesh.scale.set(WRECK_FX.blastPoolRadius * 0.4, 1, WRECK_FX.blastPoolRadius * 0.4);
        bPool.mesh.material.opacity = WRECK_FX.blastPoolOpacity;
        bPool.mesh.visible = true;
      }
      const scorch = scorches[nextScorch];
      nextScorch = (nextScorch + 1) % scorches.length;
      if (scorch) {
        scorch.age = 0;
        scorch.mesh.position.set(x, ground + WRECK_FX.scorchLift, z);
        scorch.mesh.rotation.y = Math.random() * Math.PI * 2;
        scorch.mesh.scale.set(WRECK_FX.scorchRadius, 1, WRECK_FX.scorchRadius);
        scorch.mesh.material.opacity = WRECK_FX.scorchOpacity;
        scorch.mesh.visible = true;
      }
      if (lingering) spots.push({ vehicle: null, x, y: ground, z, age: 0, fireAcc: 0, smokeAcc: 0 });
    },
    update(dt, vehicles, hero, heroVisual, groundAt) {
      let firePoolIdx = 0;
      const placeFirePool = (px: number, py: number, pz: number, radius: number, opacity: number): void => {
        const pool = firePools[firePoolIdx];
        if (!pool) return;
        firePoolIdx++;
        const flicker = 0.86 + Math.random() * 0.28;
        const groundY = groundAt ? groundAt(px, pz) : py;
        pool.position.set(px, groundY + WRECK_FX.firePoolLift, pz);
        pool.scale.set(radius * flicker, 1, radius * flicker);
        pool.material.opacity = opacity * flicker;
        pool.visible = true;
      };
      let engineGlowPos: { readonly x: number; readonly y: number; readonly z: number } | null = null;
      const engineFirePools: { readonly x: number; readonly y: number; readonly z: number }[] = [];
      for (const v of vehicles) {
        if (v.hp > 0) {
          burns.delete(v);
          const maxHp = vehicleMaxHp(v.kind);
          const dmgShare = Math.max(v.car.damage, 1 - v.hp / maxHp);
          const hood = computeHoodDamageFx(dmgShare, false);
          const burningEngine = isVehicleBurning(v);
          const hx = v.car.x + Math.sin(v.car.yaw) * WRECK_FX.hoodForwardOffset;
          const hy = v.air.y + WRECK_FX.hoodHeightOffset;
          const hz = v.car.z + Math.cos(v.car.yaw) * WRECK_FX.hoodForwardOffset;
          if (burningEngine) {
            engineFirePools.push({ x: hx, y: v.air.y, z: hz });
            if (!engineGlowPos) engineGlowPos = { x: hx, y: hy, z: hz };
          }
          if (v !== hero && hood.stage !== 'clean') {
            let acc = damagedAccs.get(v);
            if (!acc) {
              acc = { steam: 0, smoke: 0, flame: 0, spark: 0 };
              damagedAccs.set(v, acc);
            }
            acc.steam += hood.steamRate * dt;
            while (acc.steam >= 1) {
              acc.steam -= 1;
              smoke.spawn({
                x: hx + (Math.random() - 0.5) * 0.65, y: hy, z: hz + (Math.random() - 0.5) * 0.65,
                vx: v.car.vx * 0.4 + (Math.random() - 0.5) * 0.5, vy: 1.4 + Math.random() * 1.1, vz: v.car.vz * 0.4 + (Math.random() - 0.5) * 0.5,
                life: 0.75 + Math.random() * 0.45, startSize: 0.38, endSize: 1.8, colour: WRECK_FX.steamColour, alpha: 0.28, tile: VAPOUR_TILE.exhaust,
              });
            }
            acc.smoke += hood.smokeRate * dt;
            while (acc.smoke >= 1) {
              acc.smoke -= 1;
              smoke.spawn({
                x: hx + (Math.random() - 0.5) * 0.7, y: hy, z: hz + (Math.random() - 0.5) * 0.7,
                vx: v.car.vx * 0.4 + (Math.random() - 0.5) * 0.7, vy: 1.5 + Math.random() * 1.3, vz: v.car.vz * 0.4 + (Math.random() - 0.5) * 0.7,
                life: 1.1 + Math.random() * 0.8, startSize: 0.68, endSize: 3.1, colour: WRECK_FX.darkSmokeColour, alpha: 0.48, tile: VAPOUR_TILE.dust,
              });
            }
            acc.flame += hood.flameRate * dt;
            while (acc.flame >= 1) {
              acc.flame -= 1;
              const size = 0.65 + Math.random() * 0.45;
              fire.spawn({
                x: hx + (Math.random() - 0.5) * 0.6, y: hy, z: hz + (Math.random() - 0.5) * 0.6,
                vx: v.car.vx * 0.35 + (Math.random() - 0.5) * 0.6, vy: 1.6 + Math.random() * 1.6, vz: v.car.vz * 0.35 + (Math.random() - 0.5) * 0.6,
                life: 0.22 + Math.random() * 0.24, startSize: size, endSize: size * 0.28,
                colour: WRECK_FX.fireColours[Math.random() < 0.5 ? 0 : 1], alpha: WRECK_FX.fireAlpha,
              });
            }
            acc.spark += hood.sparkRate * dt;
            while (acc.spark >= 1) {
              acc.spark -= 1;
              const ang = Math.random() * Math.PI * 2;
              embers.spawn({
                x: hx, y: hy, z: hz,
                vx: v.car.vx * 0.4 + Math.cos(ang) * 2.4, vy: 2.2 + Math.random() * 2.2, vz: v.car.vz * 0.4 + Math.sin(ang) * 2.4,
                life: 0.25 + Math.random() * 0.25, startSize: 0.08, endSize: 0.02, colour: WRECK_FX.emberColour, alpha: 1,
              });
            }
          }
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
        const wreckBurning = v.wreckTimer < WRECK_FX.fireSeconds;
        spawnFire(b, dt, wreckBurning);
        if (wreckBurning) placeFirePool(b.x, b.y, b.z, WRECK_FX.firePoolRadius, WRECK_FX.firePoolOpacity);
      }
      for (let i = spots.length - 1; i >= 0; i--) {
        const spot = spots[i];
        if (!spot) continue;
        spot.age += dt;
        if (spot.age >= WRECK_FX.remoteSeconds) {
          spots.splice(i, 1);
          continue;
        }
        const spotBurning = spot.age < WRECK_FX.fireSeconds;
        spawnFire(spot, dt, spotBurning);
        if (spotBurning) placeFirePool(spot.x, spot.y, spot.z, WRECK_FX.firePoolRadius, WRECK_FX.firePoolOpacity);
      }
      for (const ep of engineFirePools) {
        placeFirePool(ep.x, ep.y, ep.z, WRECK_FX.firePoolEngineRadius, WRECK_FX.firePoolEngineOpacity);
      }
      for (let i = firePoolIdx; i < firePools.length; i++) {
        const pool = firePools[i];
        if (pool) pool.visible = false;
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
      if (glow === 0 && engineGlowPos) {
        if (flashLevel < 0.05) flash.position.set(engineGlowPos.x, engineGlowPos.y + 0.7, engineGlowPos.z);
        glow = WRECK_FX.engineGlow * (1 - WRECK_FX.fireFlicker + Math.random() * WRECK_FX.fireFlicker);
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
      for (const bPool of blastPools) {
        if (!bPool.mesh.visible) continue;
        bPool.age += dt;
        const t = bPool.age / WRECK_FX.blastPoolSeconds;
        if (t >= 1) {
          bPool.mesh.visible = false;
          continue;
        }
        const eased = 1 - (1 - t) * (1 - t);
        const radius = WRECK_FX.blastPoolRadius * (0.45 + 0.55 * eased);
        bPool.mesh.scale.set(radius, 1, radius);
        bPool.mesh.material.opacity = WRECK_FX.blastPoolOpacity * (1 - t) * (1 - t);
      }
      for (const scorch of scorches) {
        if (!scorch.mesh.visible) continue;
        scorch.age += dt;
        if (scorch.age >= WRECK_FX.scorchSeconds) {
          scorch.mesh.visible = false;
          continue;
        }
        const remain = WRECK_FX.scorchSeconds - scorch.age;
        const fade = remain < WRECK_FX.scorchFadeSeconds ? remain / WRECK_FX.scorchFadeSeconds : 1;
        scorch.mesh.material.opacity = WRECK_FX.scorchOpacity * fade;
      }
      fire.update(dt);
      smoke.update(dt);
      embers.update(dt);
      debris.update(dt);
    },
  };
}
