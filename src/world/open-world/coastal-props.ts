import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { insideRect } from '../../../sim/world/grocery.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { faceToWorld, planShopStreet } from '../../../sim/world/shopfronts.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { blocksNear, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';

export const COASTAL_PROPS = {
  planterUrl: 'models/malibu-planters.glb',
  minSpacing: 3.4,
  outset: 0.72,
  scaleRange: [0.88, 1.12],
  drawReach: 145,
  refreshMetres: 10,
  maxInstances: 280,
  swayAmplitude: 0.022,
  swayFrequency: 2.3,
  seed: 5113,
} as const;

export interface PlanterSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: number;
}

export function planCoastalPlanters(world: World): PlanterSpot[] {
  const random = seededRandom(world.map.seed ^ COASTAL_PROPS.seed);
  const spots: PlanterSpot[] = [];
  const nearExisting = (x: number, z: number): boolean =>
    spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < COASTAL_PROPS.minSpacing * COASTAL_PROPS.minSpacing);
  const blocked = (x: number, z: number): boolean => {
    if (onAnyRoad(world.index, x, z, -ROADS.kerbWidth + 0.45)) return true;
    for (const idx of blocksNear(world, x, z, 1.2)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 0.32 && x <= block.maxX + 0.32 && z >= block.minZ - 0.32 && z <= block.maxZ + 0.32) return true;
    }
    for (const garage of world.garages) {
      if ((garage.x - x) ** 2 + (garage.z - z) ** 2 < 10.5 * 10.5) return true;
    }
    if (world.grocery && insideRect(world.grocery.lot, x, z, 1.8)) return true;
    return false;
  };
  const tryPush = (x: number, z: number, yaw: number): void => {
    if (spots.length >= COASTAL_PROPS.maxInstances) return;
    if (blocked(x, z) || nearExisting(x, z)) return;
    const onWalk = Boolean(onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.1));
    const y = onWalk ? TOWN.curbHeight : 0.055;
    spots.push({
      x, y, z,
      yaw: yaw + between(random, -0.4, 0.4),
      scale: between(random, ...COASTAL_PROPS.scaleRange),
      tint: between(random, 0.90, 1.08),
    });
  };

  const street = planShopStreet(world);
  const units = [...street.units].sort(
    (a, b) => ((a.face.x) ** 2 + (a.face.z + 30) ** 2) - ((b.face.x) ** 2 + (b.face.z + 30) ** 2),
  );
  for (const unit of units) {
    const halfSpan = unit.width / 2 - 0.48;
    if (halfSpan < 1.1) continue;
    for (const side of [-1, 1] as const) {
      const u = unit.u + side * halfSpan;
      const point = faceToWorld(unit.face, u, COASTAL_PROPS.outset);
      const nearPatio = street.patio.some((item) => (item.part.x - point.x) ** 2 + (item.part.z - point.z) ** 2 < 1.35 * 1.35);
      if (nearPatio) continue;
      tryPush(point.x, point.z, unit.face.yaw);
    }
  }
  return spots;
}

interface PlanterPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly isFoliage: boolean;
}

let cachedParts: Promise<readonly PlanterPart[] | null> | undefined;

function extractParts(scene: THREE.Group): PlanterPart[] {
  const parts: PlanterPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMat = Array.isArray(object.material) ? object.material[0] : object.material;
    const isFoliage = object.name.toLowerCase().includes('foliage') || object.name.toLowerCase().includes('olive');
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: geometry.hasAttribute('color'),
      roughness: isFoliage ? 0.68 : 0.86,
      metalness: 0,
      side: isFoliage ? THREE.DoubleSide : (sourceMat instanceof THREE.Material ? sourceMat.side : THREE.FrontSide),
    });
    parts.push({ geometry, material: mat, isFoliage });
  });
  return parts;
}

export function loadCoastalPlanterParts(): Promise<readonly PlanterPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= new GLTFLoader().loadAsync(COASTAL_PROPS.planterUrl)
    .then((gltf) => extractParts(gltf.scene))
    .catch((error: unknown) => {
      console.warn('Could not load Malibu coastal planter model.', error);
      return null;
    });
  return cachedParts;
}

const PLANTER_WIND_VERTEX = `#include <begin_vertex>
vec3 planterAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  planterAnchor = instanceMatrix[3].xyz;
#endif
float planterLift = smoothstep(0.58, 1.18, transformed.y);
float planterPhase = dot(planterAnchor.xz, vec2(0.29, 0.21)) + transformed.x * 1.9;
transformed.x += sin(uPlanterTime * ${COASTAL_PROPS.swayFrequency.toFixed(2)} + planterPhase) * ${COASTAL_PROPS.swayAmplitude.toFixed(3)} * planterLift;
transformed.z += cos(uPlanterTime * 1.85 + planterPhase * 1.3) * ${(COASTAL_PROPS.swayAmplitude * 0.72).toFixed(3)} * planterLift;`;

function applyPlanterWind(material: THREE.MeshStandardMaterial, timeUniform: THREE.IUniform<number>): void {
  material.customProgramCacheKey = () => 'malibu-coastal-planter-wind';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPlanterTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPlanterTime;')
      .replace('#include <begin_vertex>', PLANTER_WIND_VERTEX);
  };
}

function planterWindDepthMaterial(timeUniform: THREE.IUniform<number>, side: THREE.Side): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side });
  depth.customProgramCacheKey = () => 'malibu-coastal-planter-wind-depth';
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uPlanterTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPlanterTime;')
      .replace('#include <begin_vertex>', PLANTER_WIND_VERTEX);
  };
  return depth;
}

export function buildCoastalProps(world: World) {
  const group = new THREE.Group();
  group.name = 'Malibu terracotta coastal storefront planters';
  const spots = planCoastalPlanters(world);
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
    if (Math.hypot(x - lastX, z - lastZ) < COASTAL_PROPS.refreshMetres) return;
    lastX = x;
    lastZ = z;
    const reachSq = COASTAL_PROPS.drawReach * COASTAL_PROPS.drawReach;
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

  void loadCoastalPlanterParts().then((parts) => {
    if (disposed || !parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      if (part.isFoliage) applyPlanterWind(material, timeUniform);
      const mesh = new THREE.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = part.isFoliage ? 'Malibu coastal planter foliage' : 'Malibu terracotta planter urns';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (part.isFoliage) mesh.customDepthMaterial = planterWindDepthMaterial(timeUniform, material.side);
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
