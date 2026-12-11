import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { insideRect } from '../../../sim/world/grocery.ts';
import { onAnyRoad, roadSample, ROADS } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { blocksNear, groundHeight, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { planPalmSpots } from './town-palms.ts';

export const COASTAL_SHRUBS = {
  url: 'models/malibu-shrubs.glb',
  spacing: 10,
  setback: 1.05,
  scaleRange: [0.80, 1.32],
  drawReach: 165,
  refreshMetres: 12,
  maxInstances: 300,
  swayAmplitude: 0.045,
  swayFrequency: 2.1,
  seed: 3341,
} as const;

export interface ShrubSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: number;
}

export function planCoastalShrubs(world: World): ShrubSpot[] {
  const random = seededRandom(world.map.seed ^ COASTAL_SHRUBS.seed);
  const spots: ShrubSpot[] = [];
  const nearExisting = (x: number, z: number, gap: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < gap * gap);
  const blocked = (x: number, z: number): boolean => {
    if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.4)) return true;
    for (const idx of blocksNear(world, x, z, 2.4)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 1.4 && x <= block.maxX + 1.4 && z >= block.minZ - 1.4 && z <= block.maxZ + 1.4) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 11.5 * 11.5) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 1.8)) return true;
    return false;
  };
  const tryPush = (x: number, z: number, minGap: number): void => {
    if (spots.length >= COASTAL_SHRUBS.maxInstances) return;
    if (blocked(x, z) || nearExisting(x, z, minGap)) return;
    const y = groundHeight(world, x, z);
    if (y < -0.08 || y > 1.2) return;
    spots.push({
      x, y: y - 0.04, z,
      yaw: random() * Math.PI * 2,
      scale: between(random, ...COASTAL_SHRUBS.scaleRange),
      tint: between(random, 0.86, 1.12),
    });
  };

  for (const palm of planPalmSpots(world)) {
    const angle = random() * Math.PI * 2;
    const dist = between(random, 1.05, 1.85);
    tryPush(palm.x + Math.cos(angle) * dist, palm.z + Math.sin(angle) * dist, 2.8);
  }

  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const step = Math.max(1, Math.round(COASTAL_SHRUBS.spacing / road.spacing));
    for (let i = 3; i < road.samples.length - 3; i += step) {
      const sample = roadSample(road, i);
      for (const side of [-1, 1] as const) {
        const lateral = side * (road.halfWidth + TOWN.sidewalkWidth + COASTAL_SHRUBS.setback + between(random, 0.1, 1.8));
        const x = sample.x + sample.nx * lateral + sample.tx * between(random, -2.0, 2.0);
        const z = sample.z + sample.nz * lateral + sample.tz * between(random, -2.0, 2.0);
        tryPush(x, z, 4.2);
      }
    }
  }
  return spots;
}

interface ShrubPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
}

let cachedParts: Promise<readonly ShrubPart[] | null> | undefined;

function extractParts(scene: THREE.Group): ShrubPart[] {
  const parts: ShrubPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: geometry.hasAttribute('color'),
      roughness: 0.76,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    parts.push({ geometry, material: mat });
  });
  return parts;
}

export function loadCoastalShrubParts(): Promise<readonly ShrubPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= new GLTFLoader().loadAsync(COASTAL_SHRUBS.url)
    .then((gltf) => extractParts(gltf.scene))
    .catch((error: unknown) => {
      console.warn('Could not load Malibu coastal shrubs model.', error);
      return null;
    });
  return cachedParts;
}

const SHRUB_WIND_VERTEX = `#include <begin_vertex>
vec3 shrubAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  shrubAnchor = instanceMatrix[3].xyz;
#endif
float shrubLift = smoothstep(0.08, 0.95, transformed.y);
float shrubPhase = dot(shrubAnchor.xz, vec2(0.23, 0.17)) + transformed.x * 1.4;
transformed.x += sin(uShrubTime * ${COASTAL_SHRUBS.swayFrequency.toFixed(2)} + shrubPhase) * ${COASTAL_SHRUBS.swayAmplitude.toFixed(3)} * shrubLift;
transformed.z += cos(uShrubTime * 1.7 + shrubPhase * 1.2) * ${(COASTAL_SHRUBS.swayAmplitude * 0.7).toFixed(3)} * shrubLift;`;

function applyShrubWind(material: THREE.MeshStandardMaterial, timeUniform: THREE.IUniform<number>): void {
  material.customProgramCacheKey = () => 'malibu-coastal-shrub-wind';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uShrubTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uShrubTime;')
      .replace('#include <begin_vertex>', SHRUB_WIND_VERTEX);
  };
}

function shrubWindDepthMaterial(timeUniform: THREE.IUniform<number>): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide });
  depth.customProgramCacheKey = () => 'malibu-coastal-shrub-wind-depth';
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uShrubTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uShrubTime;')
      .replace('#include <begin_vertex>', SHRUB_WIND_VERTEX);
  };
  return depth;
}

export function buildCoastalShrubs(world: World) {
  const group = new THREE.Group();
  group.name = 'Malibu coastal agave and bougainvillea landscaping';
  const spots = planCoastalShrubs(world);
  const timeUniform: THREE.IUniform<number> = { value: 0 };
  const meshes: THREE.InstancedMesh[] = [];
  const matrices: THREE.Matrix4[] = [];
  const tints: THREE.Color[] = [];
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (const spot of spots) {
    quat.setFromAxisAngle(up, spot.yaw);
    matrices.push(new THREE.Matrix4().compose(pos.set(spot.x, spot.y, spot.z), quat, scale.setScalar(spot.scale)));
    tints.push(new THREE.Color().setScalar(spot.tint));
  }

  let ready = false;
  let disposed = false;
  let viewX = 0;
  let viewZ = 0;
  let lastX = Infinity;
  let lastZ = Infinity;

  const refresh = (x: number, z: number): void => {
    if (!ready) return;
    if (Math.hypot(x - lastX, z - lastZ) < COASTAL_SHRUBS.refreshMetres) return;
    lastX = x;
    lastZ = z;
    const reachSq = COASTAL_SHRUBS.drawReach * COASTAL_SHRUBS.drawReach;
    for (const mesh of meshes) {
      let count = 0;
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const matrix = matrices[i];
        const tint = tints[i];
        if (!spot || !matrix || !tint) continue;
        if ((spot.x - x) ** 2 + (spot.z - z) ** 2 > reachSq) continue;
        mesh.setMatrixAt(count, matrix);
        mesh.setColorAt(count, tint);
        count += 1;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.visible) mesh.computeBoundingSphere();
    }
  };

  void loadCoastalShrubParts().then((parts) => {
    if (disposed || !parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      applyShrubWind(material, timeUniform);
      const mesh = new THREE.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = 'Malibu coastal shrub clusters';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = shrubWindDepthMaterial(timeUniform);
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      meshes.push(mesh);
    }
    receiveBuildingSun(group);
    ready = true;
    lastX = Infinity;
    refresh(viewX, viewZ);
  });

  return {
    group,
    spots,
    update(x: number, z: number, seconds: number): void {
      viewX = x;
      viewZ = z;
      timeUniform.value = seconds;
      refresh(x, z);
    },
    dispose(): void {
      disposed = true;
      for (const mesh of meshes) {
        mesh.dispose();
        if (mesh.material instanceof THREE.Material) mesh.material.dispose();
        mesh.customDepthMaterial?.dispose();
      }
      meshes.length = 0;
    },
  };
}
