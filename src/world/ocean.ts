import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const OCEAN = {
  offshoreColour: 0x3b6578,
  waterRoughness: 0.38,
  distantRoughness: 0.82,
  waterMetalness: 0.08,
  waterSpecular: 0.62,
  directGlintKnee: 0.52,
  directGlintRolloff: 1.55,
  washColour: 0x9ec4c2,
  washOpacity: 0.82,
  foamLight: 0.24,
  washRows: 12,
  swellLift: 0.14,
} as const;

const oceanClock = () => performance.now() / 1000;

export function oceanSurface(size: number, level: number, centreZ = 0): THREE.Mesh {
  const clock = { value: 0 };
  const material = new THREE.MeshPhysicalMaterial({
    color: OCEAN.offshoreColour, roughness: OCEAN.waterRoughness, metalness: OCEAN.waterMetalness,
  });
  material.customProgramCacheKey = () => 'coast-open-ocean';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOcean;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOcean = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vOcean;\nuniform float uOceanTime;')
      .replace('#include <map_fragment>', `#include <map_fragment>
float oceanScale = length(fwidth(vOcean));
float swellA = dot(vOcean, vec2(0.098, 0.24)) + uOceanTime * 0.85;
float swellB = dot(vOcean, vec2(-0.28, 0.39)) - uOceanTime * 1.26;
float swellVisible = 1.0 - smoothstep(0.30, 2.4, oceanScale);
float oceanTone = 0.94 + (sin(swellA) * 0.08 + sin(swellB) * 0.05) * swellVisible;
vec3 waveTint = mix(vec3(0.86, 0.94, 1.03), vec3(1.10, 1.13, 1.04), clamp(0.5 + (sin(swellA) * 0.35 + sin(swellB) * 0.25) * swellVisible, 0.0, 1.0));
diffuseColor.rgb *= waveTint * oceanTone;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(${OCEAN.distantRoughness}, roughnessFactor, swellVisible);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
float oceanSpecular = mix(${OCEAN.waterSpecular}, 1.0, swellVisible);
material.specularColor *= oceanSpecular;
material.specularF90 = mix(oceanSpecular, 1.0, metalnessFactor);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 wave = vec2(0.054, 0.142) * cos(swellA) + vec2(-0.053, 0.063) * cos(swellB);
float rippleVisible = 1.0 - smoothstep(0.09, 0.74, oceanScale);
if (rippleVisible > 0.0) {
  float ripple = dot(vOcean, vec2(1.71, 1.21)) - uOceanTime * 1.58;
  wave += vec2(0.038, 0.031) * cos(ripple) * rippleVisible;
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
    color: OCEAN.washColour, emissive: OCEAN.washColour, emissiveIntensity: OCEAN.foamLight, roughness: 0.65, transparent: true, depthWrite: false,
    opacity: OCEAN.washOpacity, side: THREE.DoubleSide, forceSinglePass: true,
  });
  material.customProgramCacheKey = () => 'coast-wash';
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
float washDetail = 1.0 - smoothstep(0.035, 0.19, length(fwidth(vWash)));
float border = smoothstep(0.025, 0.11, vWash.x) * (1.0 - smoothstep(0.75, 1.0, vWash.x));
float uneven = sin(vWash.y * 2.65 + sin(vWash.y * 0.77) * 1.3) * 0.09;
float front = sin(vWash.x * 26.0 + uneven * 15.1 + uOceanTime * 1.43);
float back = sin(vWash.x * 46.5 + uneven * 10.3 + uOceanTime * 1.83);
float foam = smoothstep(0.50, 0.90, front) * (0.80 + 0.20 * back);
float crest = smoothstep(0.68, 0.96, front * 0.72 + back * 0.28);
float broken = 0.62 + 0.38 * smoothstep(-0.34, 0.44, sin(vWash.y * 7.84 + back + uOceanTime * 0.24));
float lacy = 0.76 + 0.24 * sin(vWash.x * 84.0 + vWash.y * 19.0 - uOceanTime * 2.1) * washDetail;
diffuseColor.a *= (0.14 + (foam * 0.85 + crest * 0.35) * broken * lacy * washDetail) * border;
vec3 foamTone = mix(vec3(0.72, 0.89, 0.91), vec3(1.06, 1.04, 1.00), clamp(foam * 0.65 + crest * 0.55, 0.0, 1.0));
diffuseColor.rgb *= foamTone;`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Shorebreak and tidal wash';
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.onBeforeRender = () => { clock.value = oceanClock(); };
  return mesh;
}
