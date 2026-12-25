import * as THREE from 'three';
import type { HouseLot } from '../../../sim/world/neighborhoods.ts';
import { blocksNear, type World, type Block } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { filteredLeafAlpha } from '../../render/foliage-coverage.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { wallBed, WALL_REACH } from './wall-bed.ts';
import { canyonBeds, inlandBeds, northBeds } from './canyon-beds.ts';
import { sprayAtlas } from './coastal-sprays.ts';
import { coastalCrown, setbackBed, type Rail, type Crown } from './setback-planting.ts';
import { cornerBorder, frontBorder, yardBorder } from './yard-borders.ts';
import { swaysWithin } from './canopy-shadows.ts';
import { rigidFixture } from './instance-views.ts';

export const SHRUBS = {
  budget: 2000, end: 118, fade: 84, step: 12, offset: 8, threshold: 0.29, swayBounds: 1.2,
  lean: 0.057, bendStart: 0.91, bendEnd: 2.7, leaf: 0.81, name: 'Coastal shrub beds',
} as const;

const MOVE = `
#include <begin_vertex>
vec2 base = instanceMatrix[3].xz;
vec2 separation = base - bedFocus;
float reach = length(separation);
float sway = sin(dot(base,vec2(0.79,0.21)) + position.x * 2.7 + bedClock * 2.26);
float flutter = sin(position.z * 9.7 + bedClock * 4.17 + base.x);
float fade = 1.0 - smoothstep(${SHRUBS.fade}.0, ${SHRUBS.end}.0, reach);
float force = 1.0 - smoothstep(${SHRUBS.bendStart}, ${SHRUBS.bendEnd}, reach);
vec2 away = separation / max(0.18,reach);
vec2 direction = vec2(dot(away, normalize(instanceMatrix[0].xz)), dot(away, normalize(instanceMatrix[2].xz)));
transformed.xz += position.y * position.y * vec2(1.0,0.37) * ${SHRUBS.lean} * (sway + 0.26 * flutter);
transformed.xz += direction * force * position.y * 0.64;
transformed.y *= 1.0 - 0.91 * force;
transformed *= fade;`;

export function setbackFoliage(world: World, palms: readonly Crown[] = []) {
  const clock = { value: 0 }, focus = { value: new THREE.Vector2() };
  const atlas = sprayAtlas();
  const material = new THREE.MeshStandardMaterial({
    map: atlas, vertexColors: true, side: THREE.DoubleSide, roughness: SHRUBS.leaf,
    alphaTest: SHRUBS.threshold, alphaToCoverage: true,
  });
  const geometry = coastalCrown();
  const variety = new THREE.InstancedBufferAttribute(new Float32Array(SHRUBS.budget), 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('shrubType', variety);
  material.customProgramCacheKey = () => 'coastal-spray-' + material.type;
  material.onBeforeCompile = shader => {
    shader.uniforms.bedFocus = focus;
    shader.uniforms.bedClock = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float bedClock;\nuniform vec2 bedFocus;\nattribute float shrubType;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv.x += shrubType * 0.25;\n#endif')
      .replace('#include <begin_vertex>', MOVE);
    shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal *= faceDirection;`);
  };
  const mesh = new THREE.InstancedMesh(geometry, material, SHRUBS.budget);
  mesh.name = SHRUBS.name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  receiveBuildingSun(mesh);
  rigidFixture(swaysWithin(mesh, SHRUBS.swayBounds));
  const cache = new Map<Rail, Crown[]>();
  const scrub = [...canyonBeds(world), ...inlandBeds(world), ...northBeds(world)];
  const walls = new Map<Block, Crown[]>();
  const yards = new Map<HouseLot, Crown[]>();
  let lastX = Infinity, lastZ = Infinity;
  const visible: Crown[] = [];
  function distanceSquared({ matrix }: Crown, x: number, z: number) {
    return (x - matrix.elements[12]) ** 2 + (z - matrix.elements[14]) ** 2;
  }
  function collect(crowns: readonly Crown[], x: number, z: number) {
    for (const crown of crowns) {
      if (distanceSquared(crown, x, z) <= (SHRUBS.end + SHRUBS.step) ** 2) visible.push(crown);
    }
  }
  return {
    mesh,
    update(x: number, z: number, density: number, seconds: number) {
      mesh.visible = density > 0;
      focus.value.set(x, z);
      clock.value = seconds;
      if (!mesh.visible || Math.hypot(x - lastX, z - lastZ) < SHRUBS.step) return;
      lastX = x;
      lastZ = z;
      mesh.count = 0;
      visible.length = 0;
      collect(palms, x, z);
      const reach = SHRUBS.end + SHRUBS.step;
      for (const bed of scrub) {
        if ((x - bed.x) ** 2 + (z - bed.z) ** 2 <= (reach + bed.radius) ** 2) collect(bed.plants(), x, z);
      }
      for (const rail of world.scenery.sidewalk.street.fencePosts) {
        if ((x - rail.x) ** 2 + (z - rail.z) ** 2 > (SHRUBS.end + SHRUBS.step + SHRUBS.offset + rail.span / 2) ** 2) continue;
        let bed = cache.get(rail);
        if (!bed) {
          bed = setbackBed(world, rail);
          cache.set(rail, bed);
        }
        collect(bed, x, z);
      }
      for (const index of blocksNear(world, x, z, SHRUBS.end + SHRUBS.step + WALL_REACH)) {
        const block = world.blocks[index];
        if (!block) continue;
        let bed = walls.get(block);
        if (!bed) {
          bed = wallBed(world, block);
          walls.set(block, bed);
        }
        collect(bed, x, z);
      }
      for (const lot of world.houseLots) {
        const { minX, maxX, minZ, maxZ } = lot.yard;
        if (Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ)) > SHRUBS.end + SHRUBS.step) continue;
        let bed = yards.get(lot);
        if (!bed) {
          bed = [...yardBorder(world, lot), ...frontBorder(world, lot), ...cornerBorder(world, lot)];
          yards.set(lot, bed);
        }
        collect(bed, x, z);
      }
      if (visible.length > SHRUBS.budget) {
        visible.sort((a, b) => distanceSquared(a, x, z) - distanceSquared(b, x, z));
        visible.length = SHRUBS.budget;
      }
      for (const { matrix, kind } of visible) {
        mesh.setMatrixAt(mesh.count, matrix);
        variety.setX(mesh.count++, kind);
      }
      mesh.instanceMatrix.needsUpdate = variety.needsUpdate = true;
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      atlas?.dispose();
      material.dispose();
      visible.length = 0;
      cache.clear();
      walls.clear();
      yards.clear();
      scrub.length = 0;
    },
  };
}
