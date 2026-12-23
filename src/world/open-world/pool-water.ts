import * as THREE from 'three';
import type { GardenPad } from '../../../sim/world/neighborhoods.ts';
import { streetLight } from '../../render/street-light.ts';

export const POOL_WATER = {
  shallow: 1.05,
  deep: 2.3,
  tile: 0.3,
  grout: 0.05,
  bandHeight: 0.17,
  plaster: [0.74, 0.9, 0.92],
  band: [0.05, 0.2, 0.4],
  absorb: [0.66, 0.15, 0.08],
  scatter: [0.02, 0.24, 0.32],
  ripple: 0.05,
  causticMetres: 1.9,
  causticGain: 0.85,
  roughness: 0.07,
  nightGlow: [0.1, 0.3, 0.36],
} as const;

const glsl = (value: number | readonly number[]): string =>
  typeof value === 'number' ? value.toFixed(4) : `vec3(${value.map((part) => part.toFixed(4)).join(', ')})`;

const TANK = `
uniform float uPoolTime;
uniform float uPoolDay;
varying vec4 vPoolSpot;
varying vec2 vPoolTurn;

vec2 poolSlope(vec2 p, float t) {
  vec2 slope = vec2(0.0);
  slope += vec2(0.80, 0.60) * cos(dot(p, vec2(0.80, 0.60)) * 3.1 + t * 1.3);
  slope += vec2(-0.55, 0.84) * cos(dot(p, vec2(-0.55, 0.84)) * 4.7 - t * 1.7);
  slope += vec2(0.28, -0.96) * cos(dot(p, vec2(0.28, -0.96)) * 7.9 + t * 2.3) * 0.6;
  slope += vec2(-0.93, -0.37) * cos(dot(p, vec2(-0.93, -0.37)) * 11.3 + t * 2.9) * 0.4;
  return slope * ${glsl(POOL_WATER.ripple)};
}

float poolCaustic(vec2 p, float t) {
  vec2 q = mod(p * ${glsl(6.2832 / POOL_WATER.causticMetres)}, 6.2832) - 250.0;
  vec2 w = q;
  float sum = 1.0;
  for (int i = 0; i < 4; i++) {
    float s = t * (1.0 - 3.0 / float(i + 2));
    w = q + vec2(cos(s - w.x) + sin(s + w.y), sin(s - w.y) + cos(s + w.x));
    sum += 1.0 / length(vec2(q.x / (sin(w.x + s) * 200.0), q.y / (cos(w.y + s) * 200.0)));
  }
  float bright = max(1.17 - pow(max(sum * 0.25, 0.0), 1.4), 0.0);
  return clamp(pow(max(bright, 0.0), 8.0), 0.0, 1.0);
}

float poolGrid(vec2 p, float near) {
  vec2 edge = abs(fract(p / ${glsl(POOL_WATER.tile)}) - 0.5);
  return smoothstep(${glsl(0.5 - POOL_WATER.grout)}, 0.5, max(edge.x, edge.y)) * near;
}

vec3 poolTank(vec2 from, vec3 ray, vec2 bounds, float foot, float t) {
  float fall = ${glsl(POOL_WATER.deep - POOL_WATER.shallow)} / (2.0 * bounds.x);
  float depth = ${glsl((POOL_WATER.deep + POOL_WATER.shallow) / 2)} + fall * from.x;
  float toFloor = depth / max(-ray.y - fall * ray.x, 0.05);
  vec2 heading = vec2(abs(ray.x) < 0.0001 ? 0.0001 : ray.x, abs(ray.z) < 0.0001 ? 0.0001 : ray.z);
  vec2 toWall = (sign(heading) * bounds - from) / heading;
  float reach = max(min(toFloor, min(toWall.x, toWall.y)), 0.0);
  vec3 hit = vec3(from.x, 0.0, from.y) + ray * reach;
  bool onFloor = toFloor <= min(toWall.x, toWall.y);
  bool onEnd = !onFloor && toWall.x < toWall.y;
  float near = 1.0 - smoothstep(0.03, 0.14, foot);
  vec2 face = onFloor ? hit.xz : onEnd ? hit.zy : hit.xy;
  vec3 tile = ${glsl(POOL_WATER.plaster)} * (1.0 - 0.26 * poolGrid(face, near));
  if (!onFloor) tile *= onEnd ? 0.72 : 0.84;
  if (!onFloor) tile = mix(tile, ${glsl(POOL_WATER.band)}, smoothstep(${glsl(-POOL_WATER.bandHeight - 0.02)}, ${glsl(-POOL_WATER.bandHeight)}, hit.y));
  vec2 lit = onFloor ? hit.xz : face + hit.xz * 0.4;
  tile *= 1.0 + ${glsl(POOL_WATER.causticGain)} * (poolCaustic(lit, t * 0.6) * near - 0.12 * near) * mix(0.35, 1.0, uPoolDay);
  vec3 through = exp(-${glsl(POOL_WATER.absorb)} * reach);
  return tile * through + ${glsl(POOL_WATER.scatter)} * (1.0 - through);
}
`;

export function poolMaterial(time: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: POOL_WATER.roughness });
  material.customProgramCacheKey = () => 'pool-water';
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uPoolTime'] = time;
    shader.uniforms['uPoolDay'] = streetLight.uStreetDay;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 poolSpot;
attribute vec2 poolTurn;
varying vec4 vPoolSpot;
varying vec2 vPoolTurn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPoolSpot = poolSpot;
vPoolTurn = poolTurn;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${TANK}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 poolEye = inverseTransformDirection(normalize(-vViewPosition), viewMatrix);
vec2 poolSide = vec2(vPoolTurn.x, vPoolTurn.y);
poolEye.xz = vec2(poolEye.x * poolSide.x - poolEye.z * poolSide.y, poolEye.x * poolSide.y + poolEye.z * poolSide.x);
float poolFoot = length(fwidth(vPoolSpot.xy));
vec2 poolWave = poolSlope(vPoolSpot.xy, uPoolTime) * (1.0 - smoothstep(0.06, 0.4, poolFoot));
vec3 poolRay = refract(normalize(poolEye), normalize(vec3(-poolWave.x, 1.0, -poolWave.y)), 0.7519);
diffuseColor.rgb = poolTank(vPoolSpot.xy, poolRay, vPoolSpot.zw, poolFoot, uPoolTime);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 poolTilt = vec2(poolWave.x * poolSide.x + poolWave.y * poolSide.y, -poolWave.x * poolSide.y + poolWave.y * poolSide.x);
normal = normalize((viewMatrix * vec4(normalize(vec3(-poolTilt.x, 1.0, -poolTilt.y)), 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * ${glsl(POOL_WATER.nightGlow)} * (1.0 - uPoolDay);`);
  };
  return material;
}

export function poolGeometry(pads: readonly GardenPad[]): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], spots: number[] = [], turns: number[] = [];
  for (const { x, z, yaw, width, length } of pads) {
    const c = Math.cos(yaw), s = Math.sin(yaw), u = width / 2, v = length / 2;
    for (const [p, q] of [[-u, v], [u, v], [u, -v], [-u, v], [u, -v], [-u, -v]] as const) {
      positions.push(x + p * c + q * s, 0, z - p * s + q * c);
      normals.push(0, 1, 0);
      spots.push(p, q, u, v);
      turns.push(c, s);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('poolSpot', new THREE.Float32BufferAttribute(spots, 4));
  geometry.setAttribute('poolTurn', new THREE.Float32BufferAttribute(turns, 2));
  return geometry;
}
