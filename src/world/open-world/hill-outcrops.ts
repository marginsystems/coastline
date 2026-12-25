import { sectors } from './visibility.ts';
import * as THREE from 'three';
import { showWhenPrepared, type PrepareScenery } from './loaded-scenery.ts';
import { modelLoader } from '../model-loader.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { whenSceneryMayLoad } from '../../boot-gate.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { hillsHeightAt } from './lush-grass.ts';

export const HILL_OUTCROPS = {
  url: 'models/scenery/hill-outcrop.glb',
  seed: 811,
  minHillHeight: 7,
  clustersPerHill: [2, 5.5],
  rocksPerCluster: [2, 6],
  ring: [0.16, 0.6],
  clusterMetres: [2.5, 7],
  leadScale: [2.2, 4.2],
  scale: [0.6, 1.6],
  footprint: [1.2, 1.53],
  height: 1.473,
  sink: [0.22, 0.48],
  maxBury: 0.9,
  maxLift: 0.2,
  slopeFollow: 0.9,
  maxLean: 0.85,
  tumble: 0.24,
  roadMargin: 4,
  blockMargin: 4,
  clearanceSamples: 12,
  normalStep: 1,
  tint: [0.8, 0.79, 0.77],
  saturation: 0.5,
} as const;

export interface OutcropRock {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotation: readonly [number, number, number, number];
  readonly scale: number;
}

function insideBlock(world: World, x: number, z: number): boolean {
  const margin = HILL_OUTCROPS.blockMargin;
  return world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin);
}

export function slopeNormal(world: World, x: number, z: number): THREE.Vector3 {
  const step = HILL_OUTCROPS.normalStep;
  const east = hillsHeightAt(world.mounds, x + step, z) - hillsHeightAt(world.mounds, x - step, z);
  const south = hillsHeightAt(world.mounds, x, z + step) - hillsHeightAt(world.mounds, x, z - step);
  return new THREE.Vector3(-east, 2 * step, -south).normalize();
}

function setRock(world: World, x: number, z: number, scale: number, random: () => number): OutcropRock | null {
  const halfX = HILL_OUTCROPS.footprint[0] * scale, halfZ = HILL_OUTCROPS.footprint[1] * scale;
  const corners = [[x, z], [x - halfX, z], [x + halfX, z], [x, z - halfZ], [x, z + halfZ]] as const;
  const reach = Math.hypot(halfX, halfZ);
  const clearance = Array.from({ length: HILL_OUTCROPS.clearanceSamples }, (_, index) => {
    const angle = (index / HILL_OUTCROPS.clearanceSamples) * Math.PI * 2;
    return [x + Math.cos(angle) * reach, z + Math.sin(angle) * reach] as const;
  });
  if ([...corners, ...clearance].some(([px, pz]) => onAnyRoad(world.index, px, pz, HILL_OUTCROPS.roadMargin) || insideBlock(world, px, pz))) return null;
  const ground = corners.map(([px, pz]) => hillsHeightAt(world.mounds, px, pz));
  if (ground.some((height) => height <= 0)) return null;
  const up = new THREE.Vector3(0, 1, 0);
  const follow = up.clone().lerp(slopeNormal(world, x, z), HILL_OUTCROPS.slopeFollow).normalize();
  const lean = up.angleTo(follow) > HILL_OUTCROPS.maxLean ? up.clone().applyAxisAngle(new THREE.Vector3().crossVectors(up, follow).normalize(), HILL_OUTCROPS.maxLean) : follow;
  const rotation = new THREE.Quaternion().setFromUnitVectors(up, lean)
    .multiply(new THREE.Quaternion().setFromAxisAngle(up, random() * Math.PI * 2))
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * HILL_OUTCROPS.tumble, 0, (random() - 0.5) * HILL_OUTCROPS.tumble)));
  const rise = HILL_OUTCROPS.height * scale;
  const y = hillsHeightAt(world.mounds, x, z) - rise * between(random, ...HILL_OUTCROPS.sink);
  const baseAt = (px: number, pz: number): number => y - (lean.x * (px - x) + lean.z * (pz - z)) / lean.y;
  const depths = corners.map(([px, pz], index) => (ground[index] ?? 0) - baseAt(px, pz));
  if (Math.max(...depths) > rise * HILL_OUTCROPS.maxBury || Math.min(...depths) < -rise * HILL_OUTCROPS.maxLift) return null;
  return { x, y, z, rotation: [rotation.x, rotation.y, rotation.z, rotation.w], scale };
}

export function planHillOutcrops(world: World): OutcropRock[] {
  const random = seededRandom(world.map.seed + HILL_OUTCROPS.seed);
  const rocks: OutcropRock[] = [];
  for (const mound of world.mounds) {
    if (mound.height < HILL_OUTCROPS.minHillHeight) continue;
    const clusters = Math.floor(between(random, ...HILL_OUTCROPS.clustersPerHill));
    for (let c = 0; c < clusters; c++) {
      const angle = random() * Math.PI * 2;
      const ring = between(random, ...HILL_OUTCROPS.ring);
      const cx = mound.x + Math.cos(angle) * mound.rx * ring, cz = mound.z + Math.sin(angle) * mound.rz * ring;
      const spread = between(random, ...HILL_OUTCROPS.clusterMetres);
      const count = Math.round(between(random, ...HILL_OUTCROPS.rocksPerCluster));
      for (let i = 0; i < count; i++) {
        const lead = i === 0;
        const turn = random() * Math.PI * 2, reach = lead ? 0 : spread * Math.sqrt(random());
        const [small, large] = lead ? HILL_OUTCROPS.leadScale : HILL_OUTCROPS.scale;
        const scale = between(random, small, large);
        const rock = setRock(world, cx + Math.cos(turn) * reach, cz + Math.sin(turn) * reach, scale, random);
        if (rock) rocks.push(rock);
      }
    }
  }
  return rocks;
}

export function rockMatrix(rock: OutcropRock, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  return target.compose(new THREE.Vector3(rock.x, rock.y, rock.z), new THREE.Quaternion(...rock.rotation), new THREE.Vector3().setScalar(rock.scale));
}

export function weatheredStone(material: THREE.Material): THREE.Material {
  if (!(material instanceof THREE.MeshStandardMaterial)) return material;
  const stone = material.clone();
  stone.color.multiply(new THREE.Color(...HILL_OUTCROPS.tint));
  stone.customProgramCacheKey = () => 'malibu-hill-outcrop';
  stone.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, ${HILL_OUTCROPS.saturation.toFixed(2)});`);
  };
  return stone;
}

export function buildHillOutcrops(world: World, prepare?: PrepareScenery): THREE.Group {
  const rocks = planHillOutcrops(world);
  const group = new THREE.Group();
  group.name = 'Malibu hill outcrops';
  if (!rocks.length) return group;
  void whenSceneryMayLoad().then(() => modelLoader().loadAsync(HILL_OUTCROPS.url)).then(async ({ scene }) => {
    const loaded = new THREE.Group();
    scene.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4(), placed = new THREE.Matrix4();
    const cells = sectors(rocks);
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const material = Array.isArray(part.material) ? part.material.map(weatheredStone) : weatheredStone(part.material);
      for (const cell of cells) {
        const batch = new THREE.InstancedMesh(part.geometry, material, cell.length);
        cell.forEach((rock, index) => batch.setMatrixAt(index, placed.multiplyMatrices(rockMatrix(rock, matrix), part.matrixWorld)));
        batch.computeBoundingSphere();
        batch.castShadow = false;
        batch.receiveShadow = true;
        batch.layers.set(UNREFLECTED_LAYER);
        loaded.add(batch);
        freezeStaticTransforms(batch);
      }
    });
    await showWhenPrepared(group, loaded, prepare);
  }).catch((error: unknown) => console.warn('Could not load hill outcrops.', error));
  return group;
}
