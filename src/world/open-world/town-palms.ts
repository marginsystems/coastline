import { palmBeds } from './palm-beds.ts';
import * as THREE from 'three';
import { tiledTexture, surfaceUrl } from '../surfaces.ts';
import { limitCanopyShadows, shadowDistance } from './canopy-shadows.ts';
import { modelLoader } from '../model-loader.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import type { World } from '../../../sim/world/world.ts';
import { TOWN_PALMS } from '../../../sim/world/town-palms.ts';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';

const BARK = {
  wrap: 2, rise: 0.52, textureRelief: 0.54, relief: 0.25,
  rows: 7.25, detailStart: 0.018, detailEnd: 0.088,
  scanBase: 0.42, scanScale: 5.4,
  luma: [0.22, 0.71, 0.07], ridges: 5.8, ridgeSlope: 0.84,
  streaks: 24.0, drift: 0.34, trackRange: [0.37, 0.78],
  streakMix: 0.76, ridgeMix: 0.24, tilt: [0.24, 0.42],
  ridgeGain: 0.32, arc: 0.52, curve: 3.2,
  groove: 0.2, bias: 0.10, limit: 0.1,
  scarRange: [0.018, 0.136], rimRange: [0.02, 0.19], rimHeight: 0.13,
  grainRange: [0.48, 1.66], trackGain: 0.22, rimGain: 0.19,
  scarGain: 0.47, rootRange: [0.14, 1.75], rootRidge: 0.36,
  ashRange: [0.06, 0.93], silverHeight: 0.36, silverTrack: 0.17,
  shade: [0.63, 0.91], scarRoughness: 0.08, rimGloss: 0.07,
  finishRange: [0.74, 0.98],
  fibre: [1.12, 0.85, 0.68], silver: [0.87, 0.94, 1.02],
} as const;

export * from '../../../sim/world/town-palms.ts';

export function planPalmSpots(world: World) {
  return world.scenery.sidewalk.palms;
}

type PalmKind = 'trunk' | 'skirt' | 'crown';

interface PalmPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly kind: PalmKind;
  readonly isCrown: boolean;
}

const PALM_SUN = `vec3(${TOWN_SUN.map((c) => c.toFixed(6)).join(', ')})`;

let cachedParts: Promise<readonly PalmPart[] | null> | undefined;

function extractPalmParts(scene: THREE.Group): PalmPart[] {
  const parts: PalmPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMat = Array.isArray(object.material) ? object.material[0] : object.material;
    const lower = object.name.toLowerCase();
    const kind: PalmKind = lower.includes('crown') ? 'crown' : lower.includes('skirt') ? 'skirt' : 'trunk';
    const isCrown = kind === 'crown';
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: geometry.hasAttribute('color'),
      roughness: isCrown ? 0.36 : kind === 'skirt' ? 0.90 : 0.88,
      metalness: 0,
      envMapIntensity: isCrown ? 1.15 : 0.72,
      side: isCrown || kind === 'skirt' ? THREE.DoubleSide : (sourceMat instanceof THREE.Material ? sourceMat.side : THREE.FrontSide),
      color: sourceMat instanceof THREE.MeshStandardMaterial ? sourceMat.color : 0xffffff,
    });
    parts.push({ geometry, material: mat, kind, isCrown });
  });
  return parts;
}

export function loadPalmParts(): Promise<readonly PalmPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= modelLoader().loadAsync(TOWN_PALMS.url)
    .then((gltf) => extractPalmParts(gltf.scene))
    .catch((error: unknown) => {
      console.warn('Could not load Malibu palm tree model.', error);
      return null;
    });
  return cachedParts;
}

function palmWindVertex(kind: PalmKind): string {
  const isCrown = kind === 'crown';
  return `#include <begin_vertex>
vec3 palmAnchor = vec3(0.0);
#ifdef USE_INSTANCING
  palmAnchor = instanceMatrix[3].xyz;
#endif
float palmHeight = clamp(transformed.y / 12.6, 0.0, 1.25);
float palmBend = palmHeight * palmHeight;
float palmPhase = dot(palmAnchor.xz, vec2(0.11, 0.07));
float palmGust = sin(uPalmTime * ${TOWN_PALMS.swayFrequency.toFixed(2)} + palmPhase) * 0.65 + sin(uPalmTime * 2.85 + palmPhase * 1.9) * 0.35;
float palmFlutter = ${isCrown ? '(sin(uPalmTime * 4.8 + transformed.x * 2.3 + transformed.z * 1.9 + palmPhase) * 0.068 + sin(uPalmTime * 8.1 + transformed.x * 5.2 - transformed.z * 4.4) * 0.022) * smoothstep(0.66, 1.04, palmHeight)' : '0.0'};
transformed.x += (palmGust * ${TOWN_PALMS.swayAmplitude.toFixed(2)} * palmBend) + palmFlutter;
transformed.z += (cos(uPalmTime * 1.28 + palmPhase) * 0.15 * palmBend) + palmFlutter * 0.72;
transformed.y += ${isCrown ? 'palmFlutter * 0.32' : '0.0'};`;
}

const PALM_NOISE_GLSL = `
float palmHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float palmNoise(vec2 p){
  vec2 c = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(palmHash(c), palmHash(c + vec2(1.0, 0.0)), f.x), mix(palmHash(c + vec2(0.0, 1.0)), palmHash(c + vec2(1.0, 1.0)), f.x), f.y);
}
`;

function applyPalmSurface(material: THREE.MeshStandardMaterial, timeUniform: THREE.IUniform<number>, kind: PalmKind): void {
  if (kind === 'trunk') {
    material.map = tiledTexture(surfaceUrl('bark', 'diff'), true, BARK.wrap, BARK.rise);
    material.normalMap = tiledTexture(surfaceUrl('bark', 'nor_gl'), false, BARK.wrap, BARK.rise);
    material.normalScale.setScalar(BARK.textureRelief);
  }
  material.customProgramCacheKey = () => `malibu-palm-${kind}-v3`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPalmTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPalmTime;\nvarying vec2 vPalmUv;\nvarying vec3 vPalmWorld;\nvarying vec3 vPalmLocal;')
      .replace('#include <begin_vertex>', `${palmWindVertex(kind)}
vPalmUv = uv;
#ifdef USE_MAP
  float start = fract(palmPhase);
  vMapUv.y += start;
  vNormalMapUv.y += start;
#endif
vPalmLocal = transformed;
vec4 palmW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  palmW = instanceMatrix * palmW;
#endif
vPalmWorld = (modelMatrix * palmW).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vPalmUv;\nvarying vec3 vPalmWorld;\nvarying vec3 vPalmLocal;\n${PALM_NOISE_GLSL}`);
    if (kind === 'trunk') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', 'vec3 palmScan = texture2D(map, vMapUv).rgb;')
        .replace('#include <color_fragment>', `#include <color_fragment>
float fibre = dot(palmScan, vec3(${BARK.luma}));
float clarity = 1.0 - smoothstep(${BARK.detailStart}, ${BARK.detailEnd}, length(fwidth(vPalmWorld)));
float angle = vPalmUv.x * 6.283185;
vec2 belt = vec2(cos(angle), sin(angle));
float trunkY = vPalmLocal.y;
float ridges = palmNoise(belt * ${BARK.ridges} + trunkY * ${BARK.ridgeSlope});
float rain = palmNoise(belt * ${BARK.streaks.toFixed(1)} + trunkY * ${BARK.drift});
float tracks = smoothstep(${BARK.trackRange}, rain * ${BARK.streakMix} + ridges * ${BARK.ridgeMix});
float spiral = dot(belt, vec2(${BARK.tilt})) + ${BARK.ridgeGain} * ridges;
float course = trunkY * ${BARK.rows} + ${BARK.arc} * sin(trunkY * ${BARK.curve}) + spiral;
float centre = fract(course + ${BARK.groove} * tracks + clamp(fibre - ${BARK.bias}, -${BARK.limit}, ${BARK.limit})) - 0.5;
float scar = (1.0 - smoothstep(${BARK.scarRange}, abs(centre))) * clarity;
float lip = (1.0 - smoothstep(${BARK.rimRange}, abs(centre - ${BARK.rimHeight}))) * clarity;
float grain = mix(1.0, clamp(${BARK.scanBase} + fibre * ${BARK.scanScale}, ${BARK.grainRange}), clarity);
float scale = 1.0 + ${BARK.trackGain} * tracks + ${BARK.rimGain} * lip - ${BARK.scarGain} * scar;
float boot = smoothstep(${BARK.rootRange}, trunkY + ${BARK.rootRidge} * ridges);
float ash = smoothstep(${BARK.ashRange}, ridges + boot * ${BARK.silverHeight} - tracks * ${BARK.silverTrack});
vec3 tone = mix(vec3(${BARK.fibre}), vec3(${BARK.silver}), ash);
vec3 wood = sqrt(diffuseColor.rgb) * tone * mix(${BARK.shade}, boot);
diffuseColor.rgb = wood * scale * grain;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + ${BARK.scarRoughness} * scar - ${BARK.rimGloss} * lip, ${BARK.finishRange});`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
#ifdef USE_NORMALMAP_TANGENTSPACE
  normal = normalize(normal + tbn[1] * ((lip - scar) * ${BARK.relief}));
#endif`);
    } else if (kind === 'skirt') {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
float skirtFoot = length(fwidth(vPalmWorld));
float skirtDetail = 1.0 - smoothstep(0.05, 0.28, skirtFoot);
float skirtRibs = 0.5 + 0.5 * sin(vPalmUv.x * 56.0 + palmNoise(vPalmUv * 8.0) * 1.4);
float dryStraw = palmNoise(vec2(vPalmUv.x * 24.0, vPalmUv.y * 12.0) + 7.1);
diffuseColor.rgb *= mix(1.0, (0.76 + 0.34 * skirtRibs) * mix(0.84, 1.18, dryStraw), skirtDetail);`);
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
float frondFoot = length(fwidth(vPalmWorld));
float frondDetail = 1.0 - smoothstep(0.05, 0.30, frondFoot);
float pleatRib = 0.5 + 0.5 * cos((vPalmUv.x - 0.5) * 28.0);
float veinGrain = palmNoise(vec2(vPalmUv.x * 16.0, vPalmUv.y * 34.0));
diffuseColor.rgb *= mix(1.0, (0.86 + 0.22 * pleatRib) * mix(0.92, 1.10, veinGrain), frondDetail);`)
        .replace('#include <opaque_fragment>', `vec3 palmView = normalize(cameraPosition - vPalmWorld);
float palmBacklit = pow(max(dot(-palmView, ${PALM_SUN}), 0.0), 3.0);
float palmThin = smoothstep(0.18, 0.92, vPalmUv.y);
vec3 sssTint = vec3(0.46, 0.62, 0.14) * diffuseColor.rgb * 1.85;
float transmitted = 0.34 + 0.66 * smoothstep(0.016, 0.35, length(reflectedLight.directDiffuse));
outgoingLight *= mix(vec3(0.78, 0.84, 0.74), vec3(1.16, 1.08, 0.82), palmThin);
outgoingLight += sssTint * (palmBacklit * 0.93 + 0.13) * palmThin * transmitted;
#include <opaque_fragment>`);
    }
  };
}

function palmWindDepthMaterial(timeUniform: THREE.IUniform<number>, kind: PalmKind, side: THREE.Side): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side });
  depth.customProgramCacheKey = () => `malibu-palm-${kind}-wind-depth-v2`;
  depth.onBeforeCompile = (shader) => {
    shader.uniforms.uPalmTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPalmTime;')
      .replace('#include <begin_vertex>', palmWindVertex(kind));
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
  const indices = spots.map((spot, index) => ({ spot, index, key: 0 }));
  const ordered: typeof indices = [];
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
    ordered.length = 0;
    for (const item of indices) {
      const { spot } = item;
      if ((spot.x - x) ** 2 + (spot.z - z) ** 2 > reachSq) continue;
      item.key = shadowDistance(spot.x - x, spot.y, spot.z - z);
      ordered.push(item);
    }
    ordered.sort((a, b) => a.key - b.key);
    for (const mesh of meshes) {
      let count = 0;
      for (const { index } of ordered) {
        const matrix = matrices[index];
        const tint = tints[index];
        if (!matrix || !tint) continue;
        mesh.setMatrixAt(count, matrix);
        mesh.setColorAt(count, tint);
        count += 1;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.computeBoundingSphere();
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      }
    }
  };

  void loadPalmParts().then((parts) => {
    if (!parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      applyPalmSurface(material, timeUniform, part.kind);
      const mesh = new THREE.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = part.kind === 'crown' ? 'Malibu palm crowns' : part.kind === 'skirt' ? 'Malibu palm skirts' : 'Malibu palm trunks';
      mesh.castShadow = part.kind !== 'skirt';
      if (mesh.castShadow) limitCanopyShadows(mesh, 'palm');
      else mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = palmWindDepthMaterial(timeUniform, part.kind, part.material.side);
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      meshes.push(mesh);
    }
    const soil = palmBeds(world);
    if (soil) group.add(soil);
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
