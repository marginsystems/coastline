import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { lerp } from '../../../sim/math.ts';
import { filteredLeafAlpha, leafDepthMaterial } from '../../render/foliage-coverage.ts';
import { createLodFade, lodNeeds, type LodSide } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import type { TreeSpot } from '../trees.ts';

export const STREET_TREES = {
  paths: ['models/malibu-small-tree.glb', 'models/malibu-island-tree.glb'],
  sizeToHeight: 8.6,
  crownSpread: [1.16, 1.38],
  underleafShade: 0.72,
  maxCanopyRadius: 1.84,
  maxDrawDistance: 215,
  detailShare: 0.56,
  fadeWidth: 9,
  refresh: 4,
  anisotropy: 8,
  alphaCutoff: 0.42,
  normalBlend: 0.48,
  crownCentre: 0.72,
  leafWrapDay: 0.23,
  leafAlbedoGain: 1.52,
  leafWrapNight: 0.012,
  shade: [0.87, 1.06],
  seed: 193,
} as const;

type PartName = 'Bark' | 'Branches' | 'CrownNear' | 'CrownFar';
const PARTS: readonly PartName[] = ['Bark', 'Branches', 'CrownNear', 'CrownFar'];

interface TreePart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
}

interface TreeAsset {
  readonly parts: Record<PartName, TreePart>;
  readonly radius: number;
}

export type TownTreeAssets = readonly [TreeAsset, TreeAsset];

let loadPromise: Promise<TownTreeAssets | null> | undefined;

function readTreePart(group: THREE.Group, name: PartName): TreePart {
  const mesh = group.getObjectByName(name);
  if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error(`Town tree is missing ${name}`);
  }
  mesh.updateWorldMatrix(true, false);
  const geometry = mesh.geometry.applyMatrix4(mesh.matrixWorld);
  const colour = mesh.material.map;
  if (colour) colour.anisotropy = STREET_TREES.anisotropy;
  return { geometry, material: mesh.material };
}

function outwardLeafNormals(geometry: THREE.BufferGeometry): void {
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const outward = new THREE.Vector3(), surface = new THREE.Vector3();
  for (let i = 0; i < normals.count; i++) {
    outward.set(positions.getX(i), positions.getY(i) - STREET_TREES.crownCentre, positions.getZ(i)).normalize();
    surface.set(normals.getX(i), normals.getY(i), normals.getZ(i));
    if (surface.dot(outward) < 0) surface.negate();
    surface.lerp(outward, STREET_TREES.normalBlend).normalize();
    normals.setXYZ(i, surface.x, surface.y, surface.z);
  }
  normals.needsUpdate = true;
}

async function loadAsset(path: string): Promise<TreeAsset> {
  const { scene } = await new GLTFLoader().loadAsync(path);
  const parts = {
    Bark: readTreePart(scene, 'Bark'),
    Branches: readTreePart(scene, 'Branches'),
    CrownNear: readTreePart(scene, 'CrownNear'),
    CrownFar: readTreePart(scene, 'CrownFar'),
  };
  let radius = 0;
  for (const name of PARTS) {
    const part = parts[name];
    const points = part.geometry.getAttribute('position');
    for (let i = 0; i < points.count; i++) radius = Math.max(radius, Math.hypot(points.getX(i), points.getZ(i)));
    if (name === 'CrownNear' || name === 'CrownFar') outwardLeafNormals(part.geometry);
  }
  if (radius <= 0) throw new Error('Town tree canopy is empty');
  return { parts, radius };
}

export function loadTownTreeAssets(): Promise<TownTreeAssets | null> {
  loadPromise ??= Promise.all([loadAsset(STREET_TREES.paths[0]), loadAsset(STREET_TREES.paths[1])] as const)
    .catch((error: unknown) => {
      console.warn('Using the built-in Malibu tree models.', error);
      return null;
    });
  return loadPromise;
}

interface Placement {
  readonly spot: TreeSpot;
  readonly transform: THREE.Matrix4;
  readonly colour: THREE.Color;
}

function leafMaterial(source: THREE.MeshStandardMaterial, wrap: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const material = source.clone();
  material.color.multiplyScalar(STREET_TREES.leafAlbedoGain);
  material.side = THREE.DoubleSide;
  material.transparent = false;
  material.depthWrite = true;
  material.alphaTest = STREET_TREES.alphaCutoff;
  material.alphaToCoverage = true;
  material.customProgramCacheKey = () => 'town-canopy';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCanopyWrap = wrap;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vCrownLight;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCrownLight = smoothstep(0.38, 0.97, position.y + 0.14 * normal.y);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCanopyWrap;\nvarying float vCrownLight;');
    shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `outgoingLight *= mix(${STREET_TREES.underleafShade}, 1.0, vCrownLight);
outgoingLight += diffuseColor.rgb * uCanopyWrap * mix(0.42, 1.15, vCrownLight);
#include <opaque_fragment>`,
    );
  };
  return material;
}

export function buildTownTrees(spots: readonly TreeSpot[], assets: TownTreeAssets) {
  const group = new THREE.Group(), foliage: THREE.Object3D[] = [];
  const fade = createLodFade(STREET_TREES.fadeWidth, 0);
  const wrap: THREE.IUniform<number> = { value: STREET_TREES.leafWrapDay };
  const random = seededRandom(STREET_TREES.seed);
  const axis = new THREE.Vector3(0, 1, 0);
  const batches = assets.map((asset, index) => {
    const placements = spots.flatMap((spot): Placement[] => {
      if (Number(spot.kind === 'broadleaf-compact') !== index) return [];
      const tall = spot.size * STREET_TREES.sizeToHeight;
      const spread = STREET_TREES.crownSpread[index] ?? 1;
      const across = Math.min(tall * spread, (spot.canopyRadius ?? STREET_TREES.maxCanopyRadius) / asset.radius);
      const rotation = new THREE.Quaternion().setFromAxisAngle(axis, random() * Math.PI * 2);
      const position = new THREE.Vector3(spot.x, spot.y, spot.z);
      const transform = new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(across, tall, across));
      const colour = new THREE.Color().setScalar(between(random, ...STREET_TREES.shade));
      if (spot.tint) colour.multiply(new THREE.Color(...spot.tint));
      return [{ spot, transform, colour }];
    });
    const meshes = PARTS.map((name) => {
      const source = asset.parts[name];
      const side: LodSide | null = name === 'CrownNear' ? 'near' : name === 'CrownFar' ? 'far' : null;
      const material = side ? leafMaterial(source.material, wrap) : source.material;
      const mesh = new THREE.InstancedMesh(source.geometry, material, placements.length);
      mesh.name = `Malibu tree ${index} ${name}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (side) {
        fade.apply(material, side);
        mesh.layers.set(UNREFLECTED_LAYER);
        foliage.push(mesh);
        const depth = leafDepthMaterial(material);
        fade.apply(depth, side);
        mesh.customDepthMaterial = depth;
      }
      group.add(mesh);
      return { mesh, side };
    });
    return { placements, meshes };
  });
  let lastX = Infinity, lastZ = Infinity, lastLow = -1, lastHigh = -1, lastReach = -1;
  return {
    group, foliage,
    update(x: number, z: number, detail: number, day: number, reach: number = STREET_TREES.maxDrawDistance): void {
      wrap.value = lerp(STREET_TREES.leafWrapNight, STREET_TREES.leafWrapDay, day);
      fade.follow(x, z);
      fade.setEnds(detail > 0 ? detail * STREET_TREES.detailShare : 0);
      const { low, high } = fade.extent;
      if (lastLow === low.x && lastHigh === high.x && lastReach === reach && Math.hypot(x - lastX, z - lastZ) < STREET_TREES.refresh) return;
      lastX = x; lastZ = z; lastLow = low.x; lastHigh = high.x; lastReach = reach;
      for (const { placements, meshes } of batches) {
        for (const { mesh, side } of meshes) {
          mesh.count = 0;
          for (const { spot, transform, colour } of placements) {
            const distance = Math.hypot(x - spot.x, z - spot.z);
            if (reach <= 0 || distance > reach + STREET_TREES.refresh) continue;
            if (side) {
              const end = side === 'near' ? high.x : low.x;
              const range = { start: Math.max(0, end - STREET_TREES.fadeWidth - STREET_TREES.refresh), end: end + STREET_TREES.refresh };
              if ((side === 'near' && high.x <= 0) || !lodNeeds(side, distance, range)) continue;
            }
            mesh.setMatrixAt(mesh.count, transform);
            mesh.setColorAt(mesh.count++, colour);
          }
          mesh.visible = mesh.count > 0;
          if (!mesh.visible) continue;
          mesh.computeBoundingSphere();
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}
