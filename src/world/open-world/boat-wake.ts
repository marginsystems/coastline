import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { oceanClock, SEA_LIFT_GLSL } from '../ocean.ts';
import { seaMap } from '../sea-map.ts';

export const WAKE = {
  width: 15,
  length: 46,
  ahead: 4.6,
  columns: 12,
  rows: 40,
  lift: 0.035,
  colour: 0xdfe8e6,
  arms: { from: 0.075, to: 0.43, width: [0.02, 0.1], share: 0.85 },
  churn: { width: [0.085, 0.13], reach: 0.62, share: 0.95 },
  bow: 0.17,
  foamMetres: [5.3, 1.7],
  foamSoft: 0.24,
  opacity: 0.78,
} as const;

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;

export function wakeMesh(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(WAKE.width, WAKE.length, WAKE.columns, WAKE.rows).rotateX(-Math.PI / 2).translate(0, 0, WAKE.ahead - WAKE.length / 2);
}

export function wakeMaterial(clock: THREE.IUniform<number>): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: WAKE.colour, transparent: true, depthWrite: false });
  material.customProgramCacheKey = () => 'boat-wake';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uWakeTime: clock, uSeaMap: { value: seaMap() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aShore;\nuniform float uWakeTime;\nvarying vec2 vWake;\nvarying vec2 vWakeAt;\n${SEA_LIFT_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWake = vec2(uv.x * 2.0 - 1.0, uv.y);
vWakeAt = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xz;
transformed.y += ${glsl(WAKE.lift)} + seaLift(vWakeAt, vWakeAt.y - aShore, uWakeTime);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uSeaMap;\nvarying vec2 vWake;\nvarying vec2 vWakeAt;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float across = abs(vWake.x), aft = vWake.y;
float spread = mix(${glsl(WAKE.arms.from)}, ${glsl(WAKE.arms.to)}, aft) * 2.0;
float armWidth = mix(${glsl(WAKE.arms.width[0])}, ${glsl(WAKE.arms.width[1])}, aft) * 2.0;
float arms = ${glsl(WAKE.arms.share)} * (1.0 - smoothstep(0.0, armWidth, abs(across - spread))) * (1.0 - smoothstep(0.35, 0.95, aft));
float churnWidth = mix(${glsl(WAKE.churn.width[0])}, ${glsl(WAKE.churn.width[1])}, aft) * 2.0;
float churn = ${glsl(WAKE.churn.share)} * (1.0 - smoothstep(0.35 * churnWidth, churnWidth, across)) * smoothstep(${glsl(WAKE.bow)}, ${glsl(WAKE.bow)} + 0.05, aft) * (1.0 - smoothstep(0.2, ${glsl(WAKE.churn.reach)}, aft));
float cover = max(arms, churn) * smoothstep(0.0, 0.04, aft);
float web = 0.6 * texture2D(uSeaMap, vWakeAt / ${glsl(WAKE.foamMetres[0])}).b + 0.4 * texture2D(uSeaMap, vWakeAt.yx / ${glsl(WAKE.foamMetres[1])}).b;
diffuseColor.a = ${glsl(WAKE.opacity)} * smoothstep(1.0 - cover - ${glsl(WAKE.foamSoft)}, 1.0 - cover + ${glsl(WAKE.foamSoft)}, web) * smoothstep(0.03, 0.3, cover);`);
  };
  return material;
}

export function buildWakes(count: number) {
  const geometry = wakeMesh(), shore = new THREE.InstancedBufferAttribute(new Float32Array(count), 1), clock = { value: 0 };
  geometry.setAttribute('aShore', shore.setUsage(THREE.DynamicDrawUsage));
  const material = wakeMaterial(clock), mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'Cabin boat wakes';
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.onBeforeRender = () => { clock.value = oceanClock(); };
  return {
    mesh,
    place(matrix: THREE.Matrix4, shoreZ: number): void {
      shore.setX(mesh.count, shoreZ);
      shore.needsUpdate = true;
      mesh.setMatrixAt(mesh.count++, matrix);
    },
    dispose(): void { material.dispose(); },
  };
}
