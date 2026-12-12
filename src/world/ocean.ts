import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const OCEAN = {
  offshoreColour: 0x164458,
  waterRoughness: 0.14,
  distantRoughness: 0.56,
  waterMetalness: 0.04,
  waterSpecular: 0.88,
  waterEnvIntensity: 1.48,
  directGlintKnee: 0.82,
  directGlintRolloff: 1.35,
  washColour: 0xdbe9e8,
  washOpacity: 0.88,
  foamLight: 0.18,
  washRows: 12,
  swellLift: 0.16,
} as const;

const oceanClock = () => performance.now() / 1000;

export function oceanSurface(size: number, level: number, centreZ = 0): THREE.Mesh {
  const clock = { value: 0 };
  const material = new THREE.MeshPhysicalMaterial({
    color: OCEAN.offshoreColour,
    roughness: OCEAN.waterRoughness,
    metalness: OCEAN.waterMetalness,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    ior: 1.333,
    envMapIntensity: OCEAN.waterEnvIntensity,
  });
  material.customProgramCacheKey = () => 'coast-open-ocean-pbr';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOcean;\nvarying vec3 vOceanWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 oceanWorldPos = modelMatrix * vec4(transformed, 1.0);\nvOcean = oceanWorldPos.xz;\nvOceanWorld = oceanWorldPos.xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vOcean;
varying vec3 vOceanWorld;
uniform float uOceanTime;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float oceanScale = length(fwidth(vOcean));
float swellA = dot(vOcean, vec2(0.098, 0.24)) + uOceanTime * 0.85;
float swellB = dot(vOcean, vec2(-0.28, 0.39)) - uOceanTime * 1.26;
float swellC = dot(vOcean, vec2(0.41, 0.17)) + uOceanTime * 1.04;
float swellVisible = 1.0 - smoothstep(0.28, 2.6, oceanScale);
float waveHeight = (sin(swellA) * 0.46 + sin(swellB) * 0.34 + sin(swellC) * 0.20) * swellVisible;
vec3 oceanViewDir = normalize(cameraPosition - vOceanWorld);
float oceanFresnel = 0.02 + 0.98 * pow(max(1.0 - clamp(oceanViewDir.y, 0.0, 1.0), 0.0), 4.6);
float offshoreBlend = smoothstep(45.0, 380.0, length(vOcean - cameraPosition.xz));
vec3 shallowJade = vec3(0.065, 0.31, 0.35);
vec3 deepPacific = vec3(0.022, 0.105, 0.195);
vec3 baseWater = mix(shallowJade, deepPacific, offshoreBlend * 0.72 + oceanFresnel * 0.35);
float sssCrest = smoothstep(0.18, 0.88, waveHeight) * (1.0 - oceanFresnel * 0.55) * swellVisible;
vec3 waveTint = baseWater + vec3(0.045, 0.23, 0.22) * sssCrest;
diffuseColor.rgb = mix(diffuseColor.rgb * 0.35 + waveTint * 0.95, waveTint * 1.15, 0.78);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(${OCEAN.distantRoughness}, roughnessFactor * mix(0.85, 1.25, smoothstep(-0.4, 0.7, waveHeight)), swellVisible);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
float oceanSpecular = mix(${OCEAN.waterSpecular}, 1.0, swellVisible);
material.specularColor *= oceanSpecular;
material.specularF90 = mix(oceanSpecular, 1.0, metalnessFactor);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 wave = vec2(0.062, 0.152) * cos(swellA) + vec2(-0.064, 0.072) * cos(swellB) + vec2(0.042, 0.024) * cos(swellC);
float rippleVisible = 1.0 - smoothstep(0.08, 0.72, oceanScale);
if (rippleVisible > 0.0) {
  float rippleA = dot(vOcean, vec2(1.71, 1.21)) - uOceanTime * 1.62;
  float rippleB = dot(vOcean, vec2(-2.35, 1.88)) + uOceanTime * 1.94;
  wave += (vec2(0.042, 0.034) * cos(rippleA) + vec2(-0.031, 0.026) * cos(rippleB)) * rippleVisible;
}
normal = normalize(normal + (viewMatrix * vec4(wave.x, 0.0, wave.y, 0.0)).xyz * swellVisible);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
vec3 glint = reflectedLight.directSpecular;
float peakGlint = max(glint.r, max(glint.g, glint.b));
reflectedLight.directSpecular /= 1.0 + max(0.0, peakGlint - ${OCEAN.directGlintKnee}) * ${OCEAN.directGlintRolloff};`);
  };
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
  surface.name = 'Pacific water to the horizon';
  surface.position.set(0, level, centreZ);
  surface.layers.set(UNREFLECTED_LAYER);
  surface.onBeforeRender = () => { clock.value = oceanClock(); };
  return surface;
}

export function oceanWash(geometry: THREE.BufferGeometry): THREE.Mesh {
  const clock = { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    color: OCEAN.washColour, emissive: OCEAN.washColour, emissiveIntensity: OCEAN.foamLight, roughness: 0.42, transparent: true, depthWrite: false,
    opacity: OCEAN.washOpacity, side: THREE.DoubleSide, forceSinglePass: true,
  });
  material.customProgramCacheKey = () => 'coast-wash-surf';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWash;\nuniform float uOceanTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWash = uv;
float rolling = sin(uv.x * 26.0 + sin(uv.y * 2.65) * 1.36 + uOceanTime * 1.43);
float taper = smoothstep(0.015, 0.13, uv.x) * (1.0 - smoothstep(0.87, 1.0, uv.x));
transformed.y += rolling * taper * ${OCEAN.swellLift};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWash;\nuniform float uOceanTime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
float washDetail = 1.0 - smoothstep(0.035, 0.22, length(fwidth(vWash)));
float border = smoothstep(0.02, 0.11, vWash.x) * (1.0 - smoothstep(0.76, 1.0, vWash.x));
float uneven = sin(vWash.y * 2.65 + sin(vWash.y * 0.77) * 1.3) * 0.095;
float front = sin(vWash.x * 26.0 + uneven * 15.1 + uOceanTime * 1.43);
float back = sin(vWash.x * 46.5 + uneven * 10.3 + uOceanTime * 1.83);
float foam = smoothstep(0.46, 0.88, front) * (0.78 + 0.22 * back);
float crest = smoothstep(0.64, 0.95, front * 0.72 + back * 0.28);
float broken = 0.58 + 0.42 * smoothstep(-0.34, 0.44, sin(vWash.y * 7.84 + back + uOceanTime * 0.24));
float laceA = 0.5 + 0.5 * sin(vWash.x * 84.0 + vWash.y * 19.0 - uOceanTime * 2.1);
float laceB = 0.5 + 0.5 * cos(vWash.x * 128.0 - vWash.y * 37.0 + uOceanTime * 1.5);
float lacy = mix(1.0, 0.62 + 0.38 * smoothstep(0.22, 0.82, laceA * 0.6 + laceB * 0.4), washDetail);
diffuseColor.a *= (0.16 + (foam * 0.88 + crest * 0.42) * broken * lacy * washDetail) * border;
vec3 foamTone = mix(vec3(0.56, 0.82, 0.86), vec3(1.06, 1.04, 1.00), clamp(foam * 0.68 + crest * 0.62, 0.0, 1.0));
diffuseColor.rgb *= foamTone;`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Shorebreak and tidal wash';
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.onBeforeRender = () => { clock.value = oceanClock(); };
  return mesh;
}
