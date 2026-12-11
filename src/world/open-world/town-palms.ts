import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { insideRect } from '../../../sim/world/grocery.ts';
import { onAnyRoad, roadSample } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { blocksNear, groundHeight, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { between, seededRandom } from '../random.ts';

export const TOWN_PALMS = {
  url: 'models/malibu-palm.glb',
  spacing: 24,
  setback: 2.35,
  lotDepth: [4.2, 11.5],
  scaleRange: [0.88, 1.34],
  leanMax: 0.085,
  drawReach: 280,
  refreshMetres: 14,
  maxInstances: 160,
  swayAmplitude: 0.22,
  swayFrequency: 1.55,
  seed: 917,
} as const;

export interface PalmSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly scale: number;
  readonly tint: number;
}

export function planPalmSpots(world: World): PalmSpot[] {
  const random = seededRandom(world.map.seed ^ TOWN_PALMS.seed);
  const spots: PalmSpot[] = [];
  const placed = (x: number, z: number, minGap: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < minGap * minGap);
  const blocked = (x: number, z: number): boolean => {
    if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth + 0.8)) return true;
    for (const idx of blocksNear(world, x, z, 2.2)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 1.9 && x <= block.maxX + 1.9 && z >= block.minZ - 1.9 && z <= block.maxZ + 1.9) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 14 * 14) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 2)) return true;
    return false;
  };
  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const step = Math.max(1, Math.round(TOWN_PALMS.spacing / road.spacing));
    for (let i = Math.floor(step * 0.45); i < road.samples.length - 2; i += step) {
      const sample = roadSample(road, i);
      for (const side of [-1, 1] as const) {
        const extra = between(random, ...TOWN_PALMS.lotDepth);
        const lateral = side * (road.halfWidth + TOWN.sidewalkWidth + TOWN_PALMS.setback + extra * (random() < 0.65 ? 0.25 : 1));
        const x = sample.x + sample.nx * lateral + sample.tx * between(random, -3.5, 3.5);
        const z = sample.z + sample.nz * lateral + sample.tz * between(random, -3.5, 3.5);
        if (blocked(x, z) || placed(x, z, 11)) continue;
        const y = groundHeight(world, x, z) - 0.08;
        if (y < -0.15) continue;
        spots.push({
          x, y, z,
          yaw: random() * Math.PI * 2,
          leanX: between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax),
          leanZ: between(random, -TOWN_PALMS.leanMax, TOWN_PALMS.leanMax),
          scale: between(random, ...TOWN_PALMS.scaleRange),
          tint: between(random, 0.88, 1.08),
        });
        if (spots.length >= TOWN_PALMS.maxInstances) return spots;
      }
    }
  }
  return spots;
}

interface PalmPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly isCrown: boolean;
}

let cachedParts: Promise<readonly PalmPart[] | null> | undefined;

function extractPalmParts(scene: THREE.Group): PalmPart[] {
  const parts: PalmPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMat = Array.isArray(object.material) ? object.material[0] : object.material;
    const isCrown = object.name.toLowerCase().includes('crown');
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: geometry.hasAttribute('color'),
      roughness: isCrown ? 0.56 : 0.92,
      metalness: 0,
      side: isCrown ? THREE.DoubleSide : (sourceMat instanceof THREE.Material ? sourceMat.side : THREE.FrontSide),
      color: sourceMat instanceof THREE.MeshStandardMaterial ? sourceMat.color : 0xffffff,
    });
    parts.push({ geometry, material: mat, isCrown });
  });
  return parts;
}

export function loadPalmParts(): Promise<readonly PalmPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= new GLTFLoader().loadAsync(TOWN_PALMS.url)
    .then((gltf) => extractPalmParts(gltf.scene))
    .catch((error: unknown) => {
      console.warn('Could not load Malibu palm tree model.', error);
      return null;
    });
  return cachedParts;
}

function palmWindVertex(isCrown: boolean): string {
  return `#include <begin_vertex>
vec3 palmAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  palmAnchor = instanceMatrix[3].xyz;
#endif
float palmHeight = clamp(transformed.y / 12.2, 0.0, 1.25);
float palmBend = palmHeight * palmHeight;
float palmPhase = dot(palmAnchor.xz, vec2(0.11, 0.07));
float palmGust = sin(uPalmTime * ${TOWN_PALMS.swayFrequency.toFixed(2)} + palmPhase) * 0.65 + sin(uPalmTime * 2.85 + palmPhase * 1.9) * 0.35;
float palmFlutter = ${isCrown ? 'sin(uPalmTime * 4.6 + transformed.x * 2.1 + transformed.z * 1.8 + palmPhase) * 0.055 * smoothstep(0.7, 1.05, palmHeight)' : '0.0'};
transformed.x += (palmGust * ${TOWN_PALMS.swayAmplitude.toFixed(2)} * palmBend) + palmFlutter;
transformed.z += (cos(uPalmTime * 1.28 + palmPhase) * 0.14 * palmBend) + palmFlutter * 0.7;`;
}

function applyPalmWind(material: THREE.MeshStandardMaterial, timeUniform: THREE.IUniform<number>, isCrown: boolean): void {
  material.customProgramCacheKey = () => isCrown ? 'malibu-palm-crown-wind' : 'malibu-palm-trunk-wind';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPalmTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPalmTime;')
      .replace('#include <begin_vertex>', palmWindVertex(isCrown));
  };
}

function palmWindDepthMaterial(timeUniform: THREE.IUniform<number>, isCrown: boolean, side: THREE.Side): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side });
  depth.customProgramCacheKey = () => isCrown ? 'malibu-palm-crown-wind-depth' : 'malibu-palm-trunk-wind-depth';
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uPalmTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPalmTime;')
      .replace('#include <begin_vertex>', palmWindVertex(isCrown));
  };
  return depth;
}

export function buildTownPalms(world: World) {
  const group = new THREE.Group();
  group.name = 'Malibu California fan palms';
  const spots = planPalmSpots(world);
  const timeUniform: THREE.IUniform<number> = { value: 0 };
  const meshes: THREE.InstancedMesh[] = [];
  const matrices: THREE.Matrix4[] = [];
  const tints: THREE.Color[] = [];
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (const spot of spots) {
    euler.set(spot.leanX, spot.yaw, spot.leanZ, 'YXZ');
    quat.setFromEuler(euler);
    matrices.push(new THREE.Matrix4().compose(pos.set(spot.x, spot.y, spot.z), quat, scale.setScalar(spot.scale)));
    tints.push(new THREE.Color().setScalar(spot.tint));
  }

  let ready = false;
  let lastX = Infinity;
  let lastZ = Infinity;

  const refresh = (x: number, z: number): void => {
    if (!ready) return;
    if (Math.hypot(x - lastX, z - lastZ) < TOWN_PALMS.refreshMetres) return;
    lastX = x;
    lastZ = z;
    const reachSq = TOWN_PALMS.drawReach * TOWN_PALMS.drawReach;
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

  void loadPalmParts().then((parts) => {
    if (!parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      applyPalmWind(material, timeUniform, part.isCrown);
      const mesh = new THREE.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = part.isCrown ? 'Malibu palm crowns' : 'Malibu palm trunks';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = palmWindDepthMaterial(timeUniform, part.isCrown, part.material.side);
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      meshes.push(mesh);
    }
    receiveBuildingSun(group);
    ready = true;
    lastX = Infinity;
    refresh(0, 0);
  });

  return {
    group,
    spots,
    update(x: number, z: number, seconds: number): void {
      timeUniform.value = seconds;
      refresh(x, z);
    },
  };
}
