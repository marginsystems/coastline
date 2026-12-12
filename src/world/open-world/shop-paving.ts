import * as THREE from 'three';
import { surfaceMaps } from '../surfaces.ts';

export function pavingMaterial() {
  const paving = new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk'), roughness: 0.88 });
  paving.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
vec2 metres = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz));
vec2 deckUV = uv * metres / 2.8;
vMapUv = deckUV;
vNormalMapUv = deckUV;
vRoughnessMapUv = deckUV;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
vec2 joint = abs(fract(vMapUv * 2.0) - 0.5);
vec2 seam = smoothstep(vec2(0.002), vec2(0.003) + fwidth(vMapUv) * 2.0, joint);
diffuseColor.rgb *= mix(0.64, 1.0, min(seam.x, seam.y));`);
  };
  return paving;
}
