import * as THREE from 'three';
import type { RoofHeightGrid } from '../../sim/world/roof-cover.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

const RAIN_STREAKS = {
  count: 1400,
  spanXZ: 36,
  spanY: 18,
  dropWidth: 0.014,
  dropLength: 0.72,
  fallSpeed: 19.5,
  windX: 2.4,
  windZ: 1.1,
} as const;

export interface RainStreaks {
  readonly mesh: THREE.Mesh;
  setRoofGrid(grid: RoofHeightGrid | null): void;
  update(cameraPosition: THREE.Vector3, seconds: number, intensity: number, sunset: number, shelter?: number): void;
  dispose(): void;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createRainStreaks(): RainStreaks {
  const base = new THREE.PlaneGeometry(RAIN_STREAKS.dropWidth, RAIN_STREAKS.dropLength);
  const geometry = new THREE.InstancedBufferGeometry();
  const baseIndex = base.getIndex();
  if (baseIndex) geometry.setIndex(baseIndex);
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  base.dispose();

  const random = seeded(7331);
  const offsets = new Float32Array(RAIN_STREAKS.count * 3);
  const seeds = new Float32Array(RAIN_STREAKS.count * 2);
  for (let i = 0; i < RAIN_STREAKS.count; i++) {
    offsets[i * 3] = (random() - 0.5) * RAIN_STREAKS.spanXZ;
    offsets[i * 3 + 1] = random() * RAIN_STREAKS.spanY;
    offsets[i * 3 + 2] = (random() - 0.5) * RAIN_STREAKS.spanXZ;
    seeds[i * 2] = 0.75 + random() * 0.55;
    seeds[i * 2 + 1] = random();
  }
  geometry.setAttribute('aDropOffset', new THREE.InstancedBufferAttribute(offsets, 3));
  geometry.setAttribute('aDropSeed', new THREE.InstancedBufferAttribute(seeds, 2));
  geometry.instanceCount = RAIN_STREAKS.count;

  const fallbackRoof = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  fallbackRoof.needsUpdate = true;
  let ownedRoofTexture: THREE.DataTexture | null = null;

  const uniforms = {
    uRainOrigin: { value: new THREE.Vector3() },
    uRainTime: { value: 0 },
    uRainIntensity: { value: 0 },
    uRainTint: { value: new THREE.Color(0xcbd8ea) },
    uRoofMap: { value: fallbackRoof },
    uRoofExtent: { value: new THREE.Vector4(0, 0, 1, 1) },
    uRoofMaxY: { value: 0 },
    uRainShelter: { value: 0 },
  };
  const coolRain = new THREE.Color(0xc8d6e8);
  const sunsetRain = new THREE.Color(0xf2b58e);

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
attribute vec3 aDropOffset;
attribute vec2 aDropSeed;
uniform vec3 uRainOrigin;
uniform float uRainTime;
uniform sampler2D uRoofMap;
uniform vec4 uRoofExtent;
uniform float uRoofMaxY;
uniform float uRainShelter;
varying vec2 vDropUv;
varying float vDropAlpha;
void main() {
  vDropUv = uv;
  float speed = ${RAIN_STREAKS.fallSpeed.toFixed(1)} * aDropSeed.x;
  vec3 span = vec3(${RAIN_STREAKS.spanXZ.toFixed(1)}, ${RAIN_STREAKS.spanY.toFixed(1)}, ${RAIN_STREAKS.spanXZ.toFixed(1)});
  vec3 wind = vec3(${RAIN_STREAKS.windX.toFixed(2)}, -speed, ${RAIN_STREAKS.windZ.toFixed(2)});
  vec3 moved = aDropOffset + wind * uRainTime;
  vec3 rel = mod(moved - uRainOrigin + span * 0.5, span) - span * 0.5;
  vec3 worldCenter = uRainOrigin + rel;
  vec3 velDir = normalize(wind);
  vec3 toCamVec = cameraPosition - worldCenter;
  vec3 toCam = length(toCamVec) > 0.0001 ? normalize(toCamVec) : vec3(0.0, 0.0, 1.0);
  vec3 rawSide = cross(velDir, toCam);
  vec3 side = length(rawSide) > 0.0001 ? normalize(rawSide) : vec3(1.0, 0.0, 0.0);
  float stretch = mix(0.75, 1.35, aDropSeed.y);
  vec3 worldPos = worldCenter + side * position.x + velDir * (position.y * stretch);
  float dist = length(rel.xz);
  float nearFade = smoothstep(1.2, 3.4, dist);
  float farFade = 1.0 - smoothstep(${(RAIN_STREAKS.spanXZ * 0.30).toFixed(1)}, ${(RAIN_STREAKS.spanXZ * 0.48).toFixed(1)}, dist);
  float groundFade = smoothstep(0.15, 1.35, worldCenter.y);
  float roofClear = 1.0;
  if (uRoofMaxY > 0.5) {
    vec2 roofUv = (worldCenter.xz - uRoofExtent.xy) / uRoofExtent.zw;
    if (roofUv.x >= 0.0 && roofUv.x <= 1.0 && roofUv.y >= 0.0 && roofUv.y <= 1.0) {
      vec2 rg = texture2D(uRoofMap, roofUv).rg * 255.0;
      float roofY = ((rg.r * 256.0 + rg.g) / 65535.0) * uRoofMaxY;
      if (roofY > 0.3 && worldCenter.y < roofY + 0.15) roofClear = 0.0;
    }
  }
  float shelterClear = 1.0 - uRainShelter * (1.0 - smoothstep(1.8, 5.2, dist));
  vDropAlpha = nearFade * farFade * groundFade * roofClear * shelterClear * (0.45 + 0.55 * aDropSeed.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`,
    fragmentShader: `
uniform float uRainIntensity;
uniform vec3 uRainTint;
varying vec2 vDropUv;
varying float vDropAlpha;
void main() {
  float across = 1.0 - smoothstep(0.0, 0.5, abs(vDropUv.x - 0.5));
  float along = smoothstep(0.0, 0.25, vDropUv.y) * (1.0 - smoothstep(0.65, 1.0, vDropUv.y));
  float alpha = across * along * vDropAlpha * uRainIntensity * 0.34;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uRainTint * alpha, alpha);
}`,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Malibu coastal rain streaks';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 6;
  mesh.layers.set(UNREFLECTED_LAYER);

  return {
    mesh,
    setRoofGrid(grid) {
      ownedRoofTexture?.dispose();
      ownedRoofTexture = null;
      if (!grid) {
        uniforms.uRoofMap.value = fallbackRoof;
        uniforms.uRoofMaxY.value = 0;
        return;
      }
      const tex = new THREE.DataTexture(grid.data, grid.size, grid.size, THREE.RGBAFormat, THREE.UnsignedByteType);
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      ownedRoofTexture = tex;
      uniforms.uRoofMap.value = tex;
      uniforms.uRoofExtent.value.set(grid.minX, grid.minZ, grid.spanX, grid.spanZ);
      uniforms.uRoofMaxY.value = grid.maxHeight;
    },
    update(cameraPosition, seconds, intensity, sunset, shelter = 0) {
      const clamped = Math.max(0, Math.min(1, intensity));
      mesh.visible = clamped > 0.005;
      if (!mesh.visible) return;
      uniforms.uRainOrigin.value.copy(cameraPosition);
      uniforms.uRainTime.value = seconds;
      uniforms.uRainIntensity.value = clamped;
      uniforms.uRainShelter.value = Math.max(0, Math.min(1, shelter));
      uniforms.uRainTint.value.copy(coolRain).lerp(sunsetRain, Math.max(0, Math.min(1, sunset)));
    },
    dispose() {
      ownedRoofTexture?.dispose();
      fallbackRoof.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
