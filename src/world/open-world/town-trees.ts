import * as THREE from 'three';
import { limitCanopyShadows, shadowDistance, swaysWithin } from './canopy-shadows.ts';
import { rigidFixture } from './instance-views.ts';
import { modelLoader } from '../model-loader.ts';
import { lerp } from '../../../sim/math.ts';
import { TOWN_TREE_SCALE, townTreeScale } from '../../../sim/world/street-scenery.ts';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { filteredLeafAlpha, leafDepthMaterial } from '../../render/foliage-coverage.ts';
import { createLodFade, lodNeeds, type LodSide } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import type { TreeSpot } from '../trees.ts';

export const STREET_TREES = {
  paths: ['models/malibu-small-tree.glb', 'models/malibu-island-tree.glb'],
  sizeToHeight: TOWN_TREE_SCALE.height,
  maxDrawDistance: 215,
  detailShare: 0.56,
  fadeWidth: 9,
  refresh: 12,
  anisotropy: 8,
  alphaCutoff: 0.30,
  normalBlend: 0.52,
  crownCentre: 0.72,
  crownSpreadGain: 1.38,
  crownHeightGain: 1.03,
  leafWrapDay: 0.20,
  leafAlbedoGain: 1.67,
  leafRoughness: 0.71,
  leafEnvIntensity: 0.92,
  leafSunShine: 0.1,
  leafSkyShine: 0.5,
  leafWrapNight: 0.012,
  swayAmplitude: 0.022,
  swayBounds: 0.04,
  shade: [0.88, 1.12],
  woodFull: 55,
  woodGrowth: 0.0008,
  seed: 193,
} as const;

const TREE_SUN = `vec3(${TOWN_SUN.map((c) => c.toFixed(6)).join(', ')})`;

type PartName = 'Bark' | 'Branches' | 'CrownNear' | 'CrownFar';
const PARTS: readonly PartName[] = ['Bark', 'Branches', 'CrownNear', 'CrownFar'];

interface TreePart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
}

interface TreeAsset {
  readonly parts: Record<PartName, TreePart>;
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

function prepareCrownGeometry(geometry: THREE.BufferGeometry): void {
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const outward = new THREE.Vector3(), surface = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    const px = positions.getX(i) * STREET_TREES.crownSpreadGain;
    const py = STREET_TREES.crownCentre + (positions.getY(i) - STREET_TREES.crownCentre) * STREET_TREES.crownHeightGain;
    const pz = positions.getZ(i) * STREET_TREES.crownSpreadGain;
    positions.setXYZ(i, px, py, pz);
    outward.set(px, py - STREET_TREES.crownCentre, pz).normalize();
    surface.set(normals.getX(i), normals.getY(i), normals.getZ(i));
    if (surface.dot(outward) < 0) surface.negate();
    surface.lerp(outward, STREET_TREES.normalBlend).normalize();
    normals.setXYZ(i, surface.x, surface.y, surface.z);
  }
  positions.needsUpdate = true;
  normals.needsUpdate = true;
}

async function loadAsset(path: string): Promise<TreeAsset> {
  const { scene } = await modelLoader().loadAsync(path);
  const parts = {
    Bark: readTreePart(scene, 'Bark'),
    Branches: readTreePart(scene, 'Branches'),
    CrownNear: readTreePart(scene, 'CrownNear'),
    CrownFar: readTreePart(scene, 'CrownFar'),
  };
  prepareCrownGeometry(parts.CrownNear.geometry);
  prepareCrownGeometry(parts.CrownFar.geometry);
  return { parts };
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
  key: number;
  distance: number;
  readonly spot: TreeSpot;
  readonly transform: THREE.Matrix4;
  readonly colour: THREE.Color;
}

const TREE_WIND_VERTEX = `
vec3 treeAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  treeAnchor = instanceMatrix[3].xyz;
#endif
float treeCrownMask = smoothstep(0.28, 0.96, transformed.y);
float treePhase = dot(treeAnchor.xz, vec2(0.19, 0.13));
float treeBreeze = sin(uTreeTime * 1.75 + treePhase) * 0.65 + sin(uTreeTime * 3.9 + transformed.x * 7.5 + transformed.z * 6.2 + treePhase) * 0.35;
transformed.x += treeBreeze * ${STREET_TREES.swayAmplitude.toFixed(4)} * treeCrownMask;
transformed.z += cos(uTreeTime * 1.42 + treePhase + transformed.y * 4.0) * ${(STREET_TREES.swayAmplitude * 0.72).toFixed(4)} * treeCrownMask;
`;

function thickenWood<T extends THREE.Material>(material: T, eye: THREE.IUniform<THREE.Vector2>, key: string): T {
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWoodEye = eye;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uWoodEye;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float woodAway = distance(uWoodEye, instanceMatrix[3].xz);
  transformed += normal * max(woodAway - ${STREET_TREES.woodFull.toFixed(1)}, 0.0) * ${STREET_TREES.woodGrowth} / vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#endif`);
  };
  return material;
}

export function woodMaterials(source: THREE.MeshStandardMaterial, eye: THREE.IUniform<THREE.Vector2>) {
  return {
    surface: thickenWood(source.clone(), eye, 'town-tree-wood'),
    shadow: thickenWood(new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: source.side }), eye, 'town-tree-wood-shadow'),
  } as const;
}

function leafMaterial(source: THREE.MeshStandardMaterial, wrap: THREE.IUniform<number>, time: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const material = source.clone();
  material.color.multiplyScalar(STREET_TREES.leafAlbedoGain);
  material.color.multiply(new THREE.Color(0xc4e594));
  material.roughness = STREET_TREES.leafRoughness;
  material.envMapIntensity = STREET_TREES.leafEnvIntensity;
  material.side = THREE.DoubleSide;
  material.transparent = false;
  material.depthWrite = true;
  material.alphaTest = STREET_TREES.alphaCutoff;
  material.alphaToCoverage = true;
  material.customProgramCacheKey = () => 'town-canopy-v3';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCanopyWrap = wrap;
    shader.uniforms.uTreeTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTreeTime;\nvarying float vCrownLight;\nvarying vec3 vLeafWorld;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${TREE_WIND_VERTEX}
vCrownLight = smoothstep(0.32, 1.02, position.y + 0.19 * normal.y + 0.13 * sin(dot(position, vec3(21.0, 9.0, -28.0))));
vec4 leafW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  leafW = instanceMatrix * leafW;
#endif
vLeafWorld = (modelMatrix * leafW).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCanopyWrap;\nvarying float vCrownLight;\nvarying vec3 vLeafWorld;');
    shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= ${STREET_TREES.leafSunShine.toFixed(2)};
reflectedLight.indirectSpecular *= ${STREET_TREES.leafSkyShine.toFixed(2)};`);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 leafView = normalize(cameraPosition - vLeafWorld);
float leafBacklit = pow(max(dot(-leafView, ${TREE_SUN}), 0.0), 2.8);
float dayScale = clamp(uCanopyWrap / ${STREET_TREES.leafWrapDay}, 0.0, 1.0);
float sunlit = smoothstep(0.018, 0.38, length(reflectedLight.directDiffuse));
vec3 sssGlow = diffuseColor.rgb * vec3(0.94, 1.25, 0.34) * (leafBacklit * (0.20 + 0.56 * sunlit) + 0.05) * dayScale * mix(0.35, 1.0, vCrownLight);
outgoingLight *= mix(vec3(0.67, 0.78, 0.73), vec3(1.10, 1.04, 0.88), vCrownLight);
outgoingLight += diffuseColor.rgb * uCanopyWrap * mix(0.36, 0.96, vCrownLight) + sssGlow;
#include <opaque_fragment>`,
    );
  };
  return material;
}

function swayLeafDepthMaterial(source: THREE.MeshStandardMaterial, time: THREE.IUniform<number>): THREE.MeshDepthMaterial {
  const depth = leafDepthMaterial(source);
  const previous = depth.onBeforeCompile;
  const key = depth.customProgramCacheKey();
  depth.customProgramCacheKey = () => `${key}|tree-wind`;
  depth.onBeforeCompile = (shader, renderer) => {
    previous.call(depth, shader, renderer);
    shader.uniforms.uTreeTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTreeTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TREE_WIND_VERTEX}`);
  };
  return depth;
}

export function buildTownTrees(spots: readonly TreeSpot[], assets: TownTreeAssets) {
  const group = new THREE.Group(), foliage: THREE.Object3D[] = [];
  const fade = createLodFade(STREET_TREES.fadeWidth, 0);
  const wrap: THREE.IUniform<number> = { value: STREET_TREES.leafWrapDay };
  const time: THREE.IUniform<number> = { value: 0 };
  const eye: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2() };
  const random = seededRandom(STREET_TREES.seed);
  const axis = new THREE.Vector3(0, 1, 0);
  const batches = assets.map((asset, index) => {
    const placements = spots.flatMap((spot): Placement[] => {
      const scale = townTreeScale(spot);
      if (scale.index !== index) return [];
      const rotation = new THREE.Quaternion().setFromAxisAngle(axis, random() * Math.PI * 2);
      const position = new THREE.Vector3(spot.x, spot.y, spot.z);
      const transform = new THREE.Matrix4().compose(position, rotation, new THREE.Vector3(scale.across, scale.tall, scale.across));
      const shade = between(random, ...STREET_TREES.shade);
      const warmShift = between(random, 0.94, 1.07);
      const colour = new THREE.Color(shade * warmShift, shade * 1.02, shade * (2 - warmShift));
      if (spot.tint) colour.multiply(new THREE.Color(...spot.tint));
      return [{ spot, transform, colour, distance: 0, key: 0 }];
    });
    const meshes = PARTS.map((name) => {
      const source = asset.parts[name];
      const side: LodSide | null = name === 'CrownNear' ? 'near' : name === 'CrownFar' ? 'far' : null;
      const wood = side ? null : woodMaterials(source.material, eye);
      const material = wood?.surface ?? leafMaterial(source.material, wrap, time);
      const mesh = new THREE.InstancedMesh(source.geometry, material, placements.length);
      mesh.name = `Malibu tree ${index} ${name}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = name === 'Bark' || name === 'CrownNear';
      if (mesh.castShadow) limitCanopyShadows(mesh, 'tree');
      else rigidFixture(swaysWithin(mesh, STREET_TREES.swayBounds));
      mesh.receiveShadow = true;
      if (wood && mesh.castShadow) mesh.customDepthMaterial = wood.shadow;
      if (name === 'Branches') mesh.layers.set(UNREFLECTED_LAYER);
      if (side) {
        fade.apply(material, side);
        mesh.layers.set(UNREFLECTED_LAYER);
        foliage.push(mesh);
        const depth = swayLeafDepthMaterial(material, time);
        fade.apply(depth, side);
        mesh.customDepthMaterial = depth;
      }
      receiveBuildingSun(mesh);
      group.add(mesh);
      return { mesh, side };
    });
    return { placements, meshes, ordered: new Array<Placement>() };
  });
  let lastX = Infinity, lastZ = Infinity, lastLow = -1, lastHigh = -1, lastReach = -1;
  const range = { start: 0, end: 0 };
  return {
    group, foliage,
    update(x: number, z: number, detail: number, day: number, reach: number = STREET_TREES.maxDrawDistance, seconds: number = 0): void {
      wrap.value = lerp(STREET_TREES.leafWrapNight, STREET_TREES.leafWrapDay, day);
      time.value = seconds;
      eye.value.set(x, z);
      fade.follow(x, z);
      fade.setEnds(detail > 0 ? detail * STREET_TREES.detailShare : 0);
      const { low, high } = fade.extent;
      if (lastLow === low.x && lastHigh === high.x && lastReach === reach && Math.hypot(x - lastX, z - lastZ) < STREET_TREES.refresh) return;
      lastX = x; lastZ = z; lastLow = low.x; lastHigh = high.x; lastReach = reach;
      for (const { placements, meshes, ordered } of batches) {
        ordered.length = 0;
        for (const placement of placements) {
          const { spot } = placement;
          const distance = Math.hypot(x - spot.x, z - spot.z);
          if (reach <= 0 || distance > reach + STREET_TREES.refresh) continue;
          placement.distance = distance;
          placement.key = shadowDistance(spot.x - x, spot.y, spot.z - z);
          ordered.push(placement);
        }
        ordered.sort((a, b) => a.key - b.key);
        for (const { mesh, side } of meshes) {
          mesh.count = 0;
          if (side) {
            const end = side === 'near' ? high.x : low.x;
            range.start = Math.max(0, end - STREET_TREES.fadeWidth - STREET_TREES.refresh);
            range.end = end + STREET_TREES.refresh;
          }
          for (const { transform, colour, distance } of ordered) {
            if (side && ((side === 'near' && high.x <= 0) || !lodNeeds(side, distance, range))) continue;
            mesh.setMatrixAt(mesh.count, transform);
            mesh.setColorAt(mesh.count++, colour);
          }
          mesh.visible = mesh.count > 0;
          if (!mesh.visible) continue;
          mesh.computeBoundingSphere();
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) {
            mesh.instanceColor.clearUpdateRanges();
            mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
            mesh.instanceColor.needsUpdate = true;
          }
        }
      }
    },
  };
}
