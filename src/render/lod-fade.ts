import * as THREE from 'three';

export const LOD_FADE = {
  noiseScale: 52.9829189,
  noiseStep: [0.06711056, 0.00583715],
  minWidth: 1e-3,
  glideMetresPerSecond: 20,
  maxGlideSeconds: 0.1,
} as const;

export const LOD_CLASS_ATTRIBUTE = 'lodClass';

export type LodSide = 'near' | 'far';

export interface LodFadeRange {
  readonly start: number;
  readonly end: number;
}

export interface LodShader {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

export interface LodUniforms {
  readonly centre: THREE.IUniform<THREE.Vector2>;
  readonly ends: THREE.IUniform<THREE.Vector2>;
  readonly width: THREE.IUniform<number>;
}

export interface LodExtent {
  readonly low: THREE.Vector2;
  readonly high: THREE.Vector2;
}

export type LodClock = () => number;

export interface LodFade extends LodUniforms {
  readonly extent: LodExtent;
  follow(x: number, z: number): void;
  setEnds(primary: number, secondary?: number): void;
  apply(material: THREE.Material, side: LodSide, classified?: boolean): THREE.Material;
}

export function lodNearWeight(distance: number, range: LodFadeRange): number {
  if (range.end <= range.start) return distance < range.start ? 1 : 0;
  const t = Math.min(1, Math.max(0, (distance - range.start) / (range.end - range.start)));
  return 1 - t * t * (3 - 2 * t);
}

export function lodNoise(x: number, y: number): number {
  const inner = x * LOD_FADE.noiseStep[0] + y * LOD_FADE.noiseStep[1];
  const scaled = LOD_FADE.noiseScale * (inner - Math.floor(inner));
  return scaled - Math.floor(scaled);
}

export function lodKeeps(side: LodSide, weight: number, noise: number): boolean {
  return side === 'near' ? noise < weight : noise >= weight;
}

export function lodNeeds(side: LodSide, distance: number, range: LodFadeRange): boolean {
  return side === 'near' ? distance < range.end : distance >= range.start;
}

const glslFloat = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));

const vertexDeclarations = (classified: boolean): string => `#include <common>
uniform vec2 uLodCentre;
uniform vec2 uLodEnds;
uniform float uLodWidth;
${classified ? `attribute float ${LOD_CLASS_ATTRIBUTE};` : ''}
varying float vLodWeight;`;

const vertexWeight = (classified: boolean): string => `#include <begin_vertex>
vec4 lodOrigin = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  lodOrigin = instanceMatrix * lodOrigin;
#endif
lodOrigin = modelMatrix * lodOrigin;
float lodEnd = ${classified ? `mix(uLodEnds.x, uLodEnds.y, ${LOD_CLASS_ATTRIBUTE})` : 'uLodEnds.x'};
float lodT = clamp((distance(lodOrigin.xz, uLodCentre) - lodEnd + uLodWidth) / max(uLodWidth, ${glslFloat(LOD_FADE.minWidth)}), 0.0, 1.0);
vLodWeight = 1.0 - lodT * lodT * (3.0 - 2.0 * lodT);`;

const FRAGMENT_DECLARATIONS = `#include <common>
uniform float uLodSide;
varying float vLodWeight;
float lodNoise(vec2 pixel) {
  return fract(${glslFloat(LOD_FADE.noiseScale)} * fract(dot(pixel, vec2(${glslFloat(LOD_FADE.noiseStep[0])}, ${glslFloat(LOD_FADE.noiseStep[1])}))));
}`;

const FRAGMENT_DISCARD = `#include <clipping_planes_fragment>
if ((lodNoise(floor(gl_FragCoord.xy)) < vLodWeight) != (uLodSide > 0.5)) discard;`;

const COVERAGE_DISCARD = `#include <clipping_planes_fragment>
float lodPattern = lodNoise(floor(gl_FragCoord.xy));
float lodCoverage = 1.0;
if (uLodSamples > 1.0) {
  lodCoverage = floor(vLodWeight * uLodSamples + lodPattern) / uLodSamples;
  if (lodCoverage <= 0.0) discard;
} else if (lodPattern >= vLodWeight) discard;`;

export const lodSideValue = (side: LodSide): number => (side === 'near' ? 1 : 0);

export function patchLodShader(shader: LodShader, side: LodSide, uniforms: LodUniforms, classified = false, samples?: THREE.IUniform<number>): void {
  shader.uniforms.uLodCentre = uniforms.centre;
  shader.uniforms.uLodEnds = uniforms.ends;
  shader.uniforms.uLodWidth = uniforms.width;
  shader.uniforms.uLodSide = { value: lodSideValue(side) };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', vertexDeclarations(classified))
    .replace('#include <begin_vertex>', vertexWeight(classified));
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', FRAGMENT_DECLARATIONS)
    .replace('#include <clipping_planes_fragment>', samples ? COVERAGE_DISCARD : FRAGMENT_DISCARD);
  if (samples) {
    shader.uniforms.uLodSamples = samples;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLodSamples;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = lodCoverage;');
  }
}

export function lodGlide(current: number, target: number, step: number): number {
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

const systemClock: LodClock = () => performance.now() / 1000;

export function createLodFade(width: number, end: number, clock: LodClock = systemClock): LodFade {
  const uniforms: LodUniforms = {
    centre: { value: new THREE.Vector2() },
    ends: { value: new THREE.Vector2(end, end) },
    width: { value: width },
  };
  const extent: LodExtent = { low: new THREE.Vector2(end, end), high: new THREE.Vector2(end, end) };
  const target = new THREE.Vector2(end, end);
  let placed = false;
  let lastSeconds = clock();
  return {
    ...uniforms,
    extent,
    follow(x, z) {
      uniforms.centre.value.set(x, z);
    },
    setEnds(primary, secondary = primary) {
      const seconds = clock();
      const elapsed = Math.min(LOD_FADE.maxGlideSeconds, Math.max(0, seconds - lastSeconds));
      const step = elapsed * LOD_FADE.glideMetresPerSecond;
      lastSeconds = seconds;
      const ends = uniforms.ends.value;
      if (!placed) {
        placed = true;
        ends.set(primary, secondary);
      } else {
        ends.set(lodGlide(ends.x, primary, step), lodGlide(ends.y, secondary, step));
      }
      target.set(primary, secondary);
      extent.low.copy(ends).min(target);
      extent.high.copy(ends).max(target);
    },
    apply(material, side, classified = false) {
      const coverage = classified && side === 'near' && !material.transparent && !material.alphaTest
        && !material.alphaToCoverage && material instanceof THREE.MeshStandardMaterial;
      const samples = coverage ? { value: 0 } : undefined;
      if (samples) {
        const prepare = material.onBeforeRender.bind(material);
        material.alphaToCoverage = true;
        material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
          prepare(renderer, scene, camera, geometry, object, group);
          samples.value = renderer.getRenderTarget()?.samples ?? 0;
        };
      }
      const previous = material.onBeforeCompile.bind(material);
      const previousKey = material.customProgramCacheKey.bind(material);
      material.onBeforeCompile = (shader, renderer) => {
        previous(shader, renderer);
        patchLodShader(shader, side, uniforms, classified, samples);
      };
      material.customProgramCacheKey = () => `${previousKey()}|lod${classified ? '-classified' : ''}${coverage ? '-coverage' : ''}`;
      material.needsUpdate = true;
      return material;
    },
  };
}
