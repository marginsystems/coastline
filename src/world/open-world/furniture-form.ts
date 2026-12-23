import * as THREE from 'three';
import { INTERIOR_LOOK, interiorSurface } from './interior-materials.ts';

export type FurnitureFinish = 'fabric' | 'joinery';

export const FURNITURE = {
  rounding: { fabric: 0.075, joinery: 0.014 },
  share: { fabric: 0.46, joinery: 0.3 },
  segments: { fabric: 5, joinery: 3 },
  roughness: { fabric: 0.96, joinery: 0.56 },
  weavePerMetre: 210,
  grainAcross: 26,
  grainAlong: 1.5,
  timber: [1.5, 2.6],
  frontThickness: 0.032,
  frontEdgeShade: 0.3,
  edgeShine: 0.12,
  footShade: 0.72,
  footMetres: 0.16,
} as const;

export const PIECE_LIGHT = 'mix(vec3(0.72), vec3(1.0), 0.5 + 0.5 * intN.y) * mix(vec3(1.02, 0.95, 0.86), vec3(1.0), uIntNight)';

const glsl = (value: number): string => value.toFixed(4);

export function furnitureGeometry(finish: FurnitureFinish): THREE.BufferGeometry {
  const segments = FURNITURE.segments[finish], geometry = new THREE.BoxGeometry(1, 1, 1, segments, segments, segments);
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
  const point = new THREE.Vector3(), corner = new THREE.Vector3(), half = 0.5 / segments;
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    corner.set(Math.sign(point.x), Math.sign(point.y), Math.sign(point.z));
    point.addScaledVector(corner, -half).normalize();
    position.setXYZ(i, corner.x / 2, corner.y / 2, corner.z / 2);
    normal.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeBoundingSphere();
  return geometry;
}

const PIECE_VERTEX = `
varying vec3 vPiecePoint;
varying vec3 vPieceSize;
varying vec3 vPieceNormal;`;

const PIECE_FRAGMENT = `
varying vec3 vPiecePoint;
varying vec3 vPieceSize;
varying vec3 vPieceNormal;
vec2 pieceFace(vec3 p, vec3 n) {
  vec3 a = abs(n);
  return a.y >= a.x && a.y >= a.z ? p.xz : a.x > a.z ? p.zy : p.xy;
}
vec2 fabricDetail(vec3 p, vec3 n) {
  vec2 q = pieceFace(p, n) * ${glsl(FURNITURE.weavePerMetre)};
  float near = 1.0 - smoothstep(0.25, 0.9, max(fwidth(q.x), fwidth(q.y)));
  float weave = sin(q.x * 3.1416) * sin(q.y * 3.1416);
  vec2 soft = pieceFace(p, n);
  float nap = intNoise(soft * 7.0) * 0.6 + intNoise(soft * 19.0) * 0.4;
  return vec2((0.93 + 0.12 * nap) * (1.0 + 0.09 * weave * near), 0.0);
}
float pieceEdge(vec3 n, vec3 size) {
  float thin = min(size.x, min(size.y, size.z));
  float across = thin == size.x ? abs(n.x) : thin == size.y ? abs(n.y) : abs(n.z);
  return step(thin, ${glsl(FURNITURE.frontThickness)}) * (1.0 - smoothstep(0.5, 0.95, across));
}
vec2 joineryDetail(vec3 p, vec3 n, vec3 size, vec3 tint) {
  float timber = smoothstep(${glsl(FURNITURE.timber[0])}, ${glsl(FURNITURE.timber[1])}, tint.r / max(tint.b, 0.004)) * smoothstep(1.0, 1.35, tint.g / max(tint.b, 0.004));
  vec3 along = size.x >= size.y && size.x >= size.z ? p.xyz : size.z >= size.y ? p.zyx : p.yxz;
  vec2 q = vec2(along.x, abs(n.y) > 0.7 ? along.z + along.y : along.y + along.z);
  float wander = intNoise(vec2(q.x * 0.9, q.y * 5.0)) * 0.12;
  float band = intNoise(vec2(q.x * ${glsl(FURNITURE.grainAlong)}, (q.y + wander) * ${glsl(FURNITURE.grainAcross)}));
  float pore = intNoise(vec2(q.x * 9.0, q.y * 140.0));
  float near = 1.0 - smoothstep(0.002, 0.009, length(fwidth(q)));
  float shade = 0.86 + 0.24 * band + 0.10 * (pore - 0.5) * near;
  float edge = pieceEdge(n, size);
  return vec2(mix(1.0, shade, timber) * mix(1.0, ${glsl(FURNITURE.frontEdgeShade)}, edge), timber * (0.5 - band) * 0.14);
}`;

export function swapped(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`furniture shader is missing ${from}`);
  return source.replace(from, to);
}

export function furnitureMaterial(finish: FurnitureFinish): THREE.MeshStandardMaterial {
  const material = interiorSurface(0xffffff, FURNITURE.roughness[finish], 0, undefined, undefined, 'furniture');
  const room = material.onBeforeCompile;
  material.customProgramCacheKey = () => `interior-furniture-${finish}`;
  material.onBeforeCompile = (shader, renderer) => {
    room.call(material, shader, renderer);
    let vertex = swapped(shader.vertexShader, '#include <common>', `#include <common>${PIECE_VERTEX}`);
    vertex = swapped(vertex, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 pieceSize = vec3(1.0);
#ifdef USE_INSTANCING
  pieceSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#endif
float pieceRound = min(${glsl(FURNITURE.rounding[finish])}, min(pieceSize.x, min(pieceSize.y, pieceSize.z)) * ${glsl(FURNITURE.share[finish])});
objectNormal = normal * pieceSize;`);
    vertex = swapped(vertex, '#include <begin_vertex>', `#include <begin_vertex>
transformed = position + (normal - sign(position)) * pieceRound / pieceSize;
vPiecePoint = transformed * pieceSize;
vPieceSize = pieceSize;
vPieceNormal = normal;`);
    vertex = swapped(vertex, 'vIntNorm = normalize(mat3(modelMatrix) * intNrm);', `vec3 pieceNormal = normal / pieceSize;
#ifdef USE_INSTANCING
  pieceNormal = mat3(instanceMatrix) * pieceNormal;
#endif
vIntNorm = normalize(mat3(modelMatrix) * pieceNormal);`);
    shader.vertexShader = vertex;
    let fragment = swapped(shader.fragmentShader, 'intSampleLightmass(vIntWorld, intN, uIntCool, uIntHasAtlas, uIntLightmass)', PIECE_LIGHT);
    fragment = swapped(fragment, 'intMicroDetail(vIntWorld, intN, uIntMode, vIntSlab)', finish === 'fabric'
      ? 'fabricDetail(vPiecePoint, vPieceNormal)' : 'joineryDetail(vPiecePoint, vPieceNormal, vPieceSize, diffuseColor.rgb)');
    fragment = swapped(fragment, 'diffuseColor.rgb *= intTex.x', `float pieceLift = fract(max(vIntWorld.y - 0.06, 0.0) / ${glsl(INTERIOR_LOOK.storeyHeight)}) * ${glsl(INTERIOR_LOOK.storeyHeight)};
diffuseColor.rgb *= mix(${glsl(FURNITURE.footShade)}, 1.0, smoothstep(0.0, ${glsl(FURNITURE.footMetres)}, pieceLift + step(0.7, vPieceNormal.y)));
diffuseColor.rgb *= intTex.x`);
    if (finish === 'joinery') fragment = swapped(fragment, '#include <lights_fragment_end>', `#include <lights_fragment_end>
float pieceFlat = max(abs(vPieceNormal.x), max(abs(vPieceNormal.y), abs(vPieceNormal.z)));
float pieceShine = mix(${glsl(FURNITURE.edgeShine)}, 1.0, smoothstep(0.75, 0.98, pieceFlat)) * (1.0 - pieceEdge(vPieceNormal, vPieceSize));
reflectedLight.directSpecular *= pieceShine;
reflectedLight.indirectSpecular *= pieceShine;`);
    shader.fragmentShader = swapped(fragment, 'vec3 intFallbackLightmass', `${PIECE_FRAGMENT.trim()}\n\nvec3 intFallbackLightmass`);
  };
  return material;
}
