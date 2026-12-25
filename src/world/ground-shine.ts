import type * as THREE from 'three';

export const GROUND_SHINE = {
  sun: 0.3,
  sky: 0.7,
  soaking: [0.2, 0.7],
} as const;

const number = (value: number): string => value.toFixed(2);

export function groundShineGlsl(wetness?: string): string {
  const { sun, sky, soaking } = GROUND_SHINE;
  const soaked = wetness === undefined ? '0.0' : `smoothstep(${soaking.map(number).join(', ')}, ${wetness})`;
  return `#include <lights_fragment_end>
float groundSoaked = ${soaked};
reflectedLight.directSpecular *= mix(${number(sun)}, 1.0, groundSoaked);
reflectedLight.indirectSpecular *= mix(${number(sky)}, 1.0, groundSoaked);`;
}

export function matteGround<T extends THREE.Material>(material: T): T {
  const key = material.customProgramCacheKey(), compile = material.onBeforeCompile;
  material.customProgramCacheKey = () => `${key}|matte-ground`;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', groundShineGlsl());
  };
  return material;
}
