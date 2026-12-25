import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LOT_LIFE, type LotCar, type LotCarModel } from '../../../sim/world/city-lot-life.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { lerp } from '../../../sim/math.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { reflectStreet } from '../../render/traffic-reflections.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { lampPoolMaterial } from '../coast/lamps.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { modelLoader } from '../model-loader.ts';
import { tuneTrafficMaterial } from '../traffic-materials.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import { glowGrass, paintGrassLight, type GrassLamp } from './grass-lamps.ts';
import { rigidFixture } from './instance-views.ts';
import { propInstances } from './prop-instances.ts';
import { PARKED_CARS } from './residence-cars.ts';

export const LOT_LIFE_LOOK = {
  models: {
    sedan: { near: 'models/traffic/sedan.glb', far: 'models/traffic/sedan-far.glb' },
    compact: { near: 'models/traffic/compact.glb', far: 'models/traffic/compact-far.glb' },
  },
  compactTints: [0xffffff, 0xd6dbe0, 0xc9c1b4, 0xb7c4cf, 0xd9b8a8],
  shadowParts: ['Body', 'Tyre', 'Enamel and trim'],
  nearMetres: 32,
  mostNear: 12,
  reach: 210,
  refresh: 5,
  pole: { colour: 0x3c4146, base: 0xa7a298, radius: 0.075, foot: 0.25, footHeight: 0.42, sides: 10, arm: 0.62, head: [0.74, 0.11, 0.32], lens: [0.62, 0.03, 0.24] },
  lens: { colour: 0xfff0d2, day: 0.05, night: 4.2 },
  pool: { colour: [1, 0.86, 0.66], span: 34, sides: 28, rings: 6, stride: 4, fine: 0.05, arc: 8, shrink: 0.94, margin: 0.25, gain: 13, dark: 0.015 },
} as const;

const L = LOT_LIFE_LOOK;

export interface LotTier { readonly near: readonly LotCar[]; readonly far: readonly LotCar[] }

export function splitLotCars(cars: readonly LotCar[], x: number, z: number, at: (car: LotCar) => { readonly x: number; readonly z: number } = ({ prop }) => prop): LotTier {
  const ranked = cars.flatMap((car) => {
    const spot = at(car), distance = Math.hypot(spot.x - x, spot.z - z);
    return distance < L.reach ? [{ car, distance }] : [];
  }).sort((a, b) => a.distance - b.distance);
  let taken = 0;
  while (taken < L.mostNear && (ranked[taken]?.distance ?? Infinity) < L.nearMetres) taken++;
  return { near: ranked.slice(0, taken).map(({ car }) => car), far: ranked.slice(taken).map(({ car }) => car) };
}

export function castsLotShadow(part: string): boolean {
  return L.shadowParts.some((name) => name === part);
}

interface Part { readonly mesh: THREE.InstancedMesh; readonly place: THREE.Matrix4; readonly painted: boolean }

function carPaint({ model, tone }: LotCar): number {
  const paints = model === 'sedan' ? PARKED_CARS.paints : L.compactTints;
  return paints[Math.floor(tone * paints.length)] ?? 0xffffff;
}

function lotCars(world: World) {
  const group = new THREE.Group(), cars = world.scenery.lotLife.cars;
  group.name = 'Cars in the city lots';
  const owners = new Set(cars.map(({ prop }) => prop)), moving = propInstances(world);
  const tiers = { near: { sedan: [], compact: [] }, far: { sedan: [], compact: [] } } as const satisfies Record<keyof LotTier, Record<LotCarModel, Part[]>>;
  const parts: Record<keyof LotTier, Record<LotCarModel, Part[]>> = tiers;
  const pose = new THREE.Matrix4(), rest = new THREE.Matrix4(), paint = new THREE.Color();
  let atX = Infinity, atZ = Infinity, wantedX = 0, wantedZ = 0;
  const fill = (): void => {
    moving.clear();
    const split = splitLotCars(cars, wantedX, wantedZ, ({ prop }) => world.looseMotions.get(prop) ?? prop);
    for (const tier of ['near', 'far'] as const) {
      for (const model of ['sedan', 'compact'] as const) {
        const shown = split[tier].filter((car) => car.model === model)
          .map((car) => ({ car, key: shadowDistance(car.prop.x - wantedX, car.prop.y, car.prop.z - wantedZ) })).sort((a, b) => a.key - b.key).map(({ car }) => car);
        for (const { mesh, place, painted } of parts[tier][model]) {
          shown.forEach((car, i) => {
            rest.makeRotationY(car.prop.yaw).setPosition(car.prop.x, car.prop.y, car.prop.z);
            mesh.setMatrixAt(i, pose.multiplyMatrices(rest, place));
            if (painted) mesh.setColorAt(i, paint.setHex(carPaint(car)));
            moving.bind(car.prop, mesh, i);
          });
          mesh.count = shown.length;
          mesh.visible = shown.length > 0;
          mesh.boundingSphere = null;
          if (shown.length === 0) continue;
          for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]] as const) {
            if (!attribute) continue;
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, shown.length * size);
            attribute.needsUpdate = true;
          }
        }
      }
    }
  };
  const assemble = (scene: THREE.Object3D, model: LotCarModel, tier: keyof LotTier, materials: Map<string, { material: THREE.Material; painted: boolean }>): void => {
    scene.updateMatrixWorld(true);
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.Material)) return;
      let finish = materials.get(object.material.name);
      if (!finish) {
        const material = object.material.clone(), { painted } = tuneTrafficMaterial(material);
        if (material instanceof THREE.MeshStandardMaterial) material.emissiveIntensity = 0;
        finish = { material, painted: painted || model === 'compact' };
        materials.set(object.material.name, finish);
      }
      const mesh = rigidFixture(new THREE.InstancedMesh(object.geometry, finish.material, tier === 'near' ? L.mostNear : Math.max(1, cars.length)));
      mesh.name = `City lot ${model} ${tier}`;
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = castsLotShadow(object.material.name);
      mesh.receiveShadow = true;
      if (mesh.castShadow) limitShadowTail(mesh, SHADOW_TAIL.prop);
      mesh.layers.set(UNREFLECTED_LAYER);
      parts[tier][model].push({ mesh, place: object.matrixWorld.clone(), painted: finish.painted });
      group.add(mesh);
    });
  };
  if (cars.length > 0 && typeof document !== 'undefined') {
    for (const model of ['sedan', 'compact'] as const) {
      const { near, far } = L.models[model];
      void Promise.all([modelLoader().loadAsync(near), modelLoader().loadAsync(far)]).then(([full, light]) => {
        const materials = new Map<string, { material: THREE.Material; painted: boolean }>();
        assemble(full.scene, model, 'near', materials);
        assemble(light.scene, model, 'far', materials);
        reflectStreet(group);
        receiveBuildingSun(group);
        fill();
      }).catch((error: unknown) => console.warn('Could not load the city lot cars.', error));
    }
  }
  return {
    group,
    update(x: number, z: number): void {
      if (Math.hypot(x - atX, z - atZ) > L.refresh || moving.crossedRange(owners, x, z, L.reach)) {
        atX = wantedX = x;
        atZ = wantedZ = z;
        fill();
      }
      moving.update();
    },
  };
}

export function lotPoleGeometry(): { readonly post: THREE.BufferGeometry; readonly foot: THREE.BufferGeometry; readonly lens: THREE.BufferGeometry } {
  const p = L.pole, { height } = LOT_LIFE.pole, [headX, headY, headZ] = p.head;
  const parts = [
    new THREE.CylinderGeometry(p.radius * 0.75, p.radius, height, p.sides).translate(0, height / 2, 0),
    new THREE.BoxGeometry(p.arm * 2, 0.06, 0.06).translate(0, height - 0.06, 0),
    ...[-1, 1].map((side) => new THREE.BoxGeometry(headX, headY, headZ).translate(side * (p.arm + headX / 2 - 0.1), height - 0.06, 0)),
  ];
  const lenses = [-1, 1].map((side) => new THREE.BoxGeometry(...p.lens).translate(side * (p.arm + headX / 2 - 0.1), height - 0.06 - headY / 2 - 0.012, 0));
  const post = mergeGeometries(parts), lens = mergeGeometries(lenses);
  if (!post || !lens) throw new Error('City lot light parts do not merge');
  for (const part of [...parts, ...lenses]) part.dispose();
  return { post, lens, foot: new THREE.CylinderGeometry(p.foot, p.foot, p.footHeight, p.sides + 4).translate(0, p.footHeight / 2, 0) };
}

type PoolReach = readonly [number, number, number, number];

const QUARTERS = [[1, 0], [0, -1], [-1, 0], [0, 1]] as const satisfies readonly (readonly [number, number])[];
const nextQuarter = (quarter: number): number => (quarter + 1) % QUARTERS.length;

export function lotPoolPoint(reach: PoolReach, quarter: number, turn: number): readonly [number, number] {
  const next = nextQuarter(quarter), [ax, az] = QUARTERS[quarter] ?? [0, 0], [bx, bz] = QUARTERS[next] ?? [0, 0];
  const a = Math.cos(turn * Math.PI / 2) * (reach[quarter] ?? 0), b = Math.sin(turn * Math.PI / 2) * (reach[next] ?? 0);
  return [ax * a + bx * b, az * a + bz * b];
}

export function lotPoolReach(world: World, { x, z }: { readonly x: number; readonly z: number }): PoolReach {
  const { span, stride, fine, arc, shrink, margin } = L.pool, half = span / 2, edge = TOWN.sidewalkWidth + margin;
  const reach: [number, number, number, number] = [half, half, half, half];
  if (!onAnyRoad(world.index, x, z, edge + half)) return reach;
  const meetsRoad = ([dx, dz]: readonly [number, number]): boolean => onAnyRoad(world.index, x + dx, z + dz, edge) !== null;
  for (const [quarter, [dx, dz]] of QUARTERS.entries()) {
    let clear = 0;
    for (let step = half / stride; step > fine;) {
      if (clear + step <= half && !meetsRoad([dx * (clear + step), dz * (clear + step)])) clear += step;
      else step /= 2;
    }
    reach[quarter] = clear;
  }
  const crosses = (quarter: number): boolean => Array.from({ length: arc + 1 }, (_, i) => lotPoolPoint(reach, quarter, i / arc)).some(meetsRoad);
  for (const quarter of QUARTERS.keys()) {
    while (Math.max(reach[quarter] ?? 0, reach[nextQuarter(quarter)] ?? 0) > fine && crosses(quarter)) {
      for (const side of [quarter, nextQuarter(quarter)]) reach[side] = (reach[side] ?? 0) * shrink;
    }
  }
  return reach;
}

function lotLamps(world: World) {
  const group = new THREE.Group(), lamps = [...world.scenery.lotLife.lamps, ...world.scenery.parkSeating.lamps], moving = propInstances(world);
  group.name = 'City lot lights';
  const lensMaterial = new THREE.MeshStandardMaterial({ color: L.lens.colour, emissive: L.lens.colour, emissiveIntensity: L.lens.day, roughness: 0.4 });
  const poolMaterial = lampPoolMaterial(L.pool.colour, false), pools = onGround(new THREE.InstancedMesh(new THREE.RingGeometry(0, 0.5, L.pool.sides / QUARTERS.length, L.pool.rings, 0, Math.PI / 2).rotateX(-Math.PI / 2), poolMaterial, Math.max(1, lamps.length * QUARTERS.length)), 'contact');
  const { post, foot, lens } = lotPoleGeometry(), matrix = new THREE.Matrix4();
  const batches = [
    [post, new THREE.MeshStandardMaterial({ color: L.pole.colour, roughness: 0.5, metalness: 0.6 }), 'City lot light poles'],
    [foot, new THREE.MeshStandardMaterial({ color: L.pole.base, roughness: 0.92 }), 'City lot light footings'],
    [lens, lensMaterial, 'City lot luminaires'],
  ] as const;
  for (const [geometry, material, name] of batches) {
    const mesh = rigidFixture(new THREE.InstancedMesh(geometry, material, Math.max(1, lamps.length)));
    mesh.count = lamps.length;
    mesh.name = name;
    mesh.castShadow = geometry === post;
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    lamps.forEach((prop, i) => {
      mesh.setMatrixAt(i, matrix.makeRotationY(prop.yaw).setPosition(prop.x, prop.y, prop.z));
      moving.bind(prop, mesh, i);
    });
    group.add(mesh);
  }
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0), size = new THREE.Vector3();
  pools.count = lamps.length * QUARTERS.length;
  pools.name = 'City lot light pools';
  pools.layers.set(UNREFLECTED_LAYER);
  const lit = new Map<(typeof lamps)[number], GrassLamp>();
  lamps.forEach((prop, i) => {
    const reach = lotPoolReach(world, prop), first = i * QUARTERS.length;
    for (const quarter of QUARTERS.keys()) {
      size.set((reach[quarter] ?? 0) * 2, 1, (reach[nextQuarter(quarter)] ?? 0) * 2);
      pools.setMatrixAt(first + quarter, matrix.makeRotationY(quarter * Math.PI / 2).scale(size).setPosition(prop.x, groundLift('contact'), prop.z));
    }
    lit.set(prop, { x: prop.x, z: prop.z, reach });
    moving.link(prop, () => {
      if (lit.delete(prop)) paintGrassLight([...lit.values()]);
      for (const quarter of QUARTERS.keys()) pools.setMatrixAt(first + quarter, hidden);
      pools.instanceMatrix.needsUpdate = true;
    });
  });
  paintGrassLight([...lit.values()]);
  group.add(pools);
  return {
    group, overlays: [pools],
    update(day: number): void {
      const night = 1 - day;
      lensMaterial.emissiveIntensity = lerp(L.lens.day, L.lens.night, night);
      pools.visible = night > L.pool.dark;
      if (poolMaterial.uniforms.uGain) poolMaterial.uniforms.uGain.value = L.pool.gain * night;
      moving.update();
      glowGrass(L.pool.colour, pools.visible ? L.pool.gain * night : 0);
    },
  };
}

export function buildCityLotLife(world: World): { readonly group: THREE.Group; readonly overlays: readonly THREE.Object3D[]; update(x: number, z: number, day: number): void } {
  const group = new THREE.Group(), cars = lotCars(world), lamps = lotLamps(world);
  group.name = 'City lot life';
  group.add(cars.group, lamps.group);
  return {
    group, overlays: lamps.overlays,
    update(x, z, day) {
      cars.update(x, z);
      lamps.update(day);
    },
  };
}
