import * as THREE from 'three';
import { COFFEE_LIGHT_LAYOUT } from './latigo-coffee-layout.ts';

const ATLAS_URL = 'textures/latigo-coffee-ao.png';
const AO_STRENGTH = 0.94;
const RECEIVER_EPSILON = 0.004;
const NEUTRAL_UV = 1 - 0.5 / COFFEE_LIGHT_LAYOUT.atlasSize;

export function coffeeAmbientBake() {
  let loaded = false;
  const materials: THREE.MeshStandardMaterial[] = [];
  const map = new THREE.TextureLoader().load(ATLAS_URL, () => {
    loaded = true;
    for (const material of materials) material.aoMapIntensity = AO_STRENGTH;
  }, undefined, () => {});
  map.name = 'Latigo Coffee Cycles ambient occlusion';
  map.colorSpace = THREE.NoColorSpace;
  map.anisotropy = 4;
  return (material: THREE.MeshStandardMaterial, receiver: 'wall' | 'apron'): THREE.MeshStandardMaterial => {
    material.aoMap = map;
    material.aoMapIntensity = loaded ? AO_STRENGTH : 0;
    materials.push(material);
    const isWall = receiver === 'wall';
    const pad = COFFEE_LIGHT_LAYOUT.tilePadding / COFFEE_LIGHT_LAYOUT.atlasSize;
    const left = isWall ? pad : 0.5 + pad;
    const [start, end] = isWall ? COFFEE_LIGHT_LAYOUT.y : COFFEE_LIGHT_LAYOUT.z;
    const face = isWall ? `normal.z > 0.5 && coffeeLocal.z >= -${RECEIVER_EPSILON}` : 'normal.y > 0.5';
    const previous = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}|latigo-coffee-${receiver}`;
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#if defined( USE_AOMAP ) && defined( USE_INSTANCING )
  vec3 coffeeLocal = (instanceMatrix * vec4(position, 1.0)).xyz;
  vec2 coffeeUv = clamp(vec2(coffeeLocal.x / ${COFFEE_LIGHT_LAYOUT.width} + 0.5,
    (coffeeLocal.${isWall ? 'y' : 'z'} - (${start})) / ${(end - start).toFixed(6)}), 0.0, 1.0);
  vAoMapUv = (${face}) ? vec2(${left}, ${pad}) + coffeeUv * vec2(${0.5 - 2 * pad}, ${1 - 2 * pad}) : vec2(${NEUTRAL_UV});
#endif`);
    };
    return material;
  };
}
