import * as THREE from 'three';
import { damp } from '../../sim/math.ts';
import type { BuildingSolid } from '../../sim/world/storefront.ts';

export const RAIN = {
  drops: 9000,
  box: [70, 34, 70],
  fall: [-3.5, -17, 1.5],
  streakSeconds: 0.028,
  opacity: 0.26,
  velocityStreakShare: 0.45,
  maxCameraSpeed: 65,
  teleportMetres: 18,
  minDeltaSeconds: 1e-4,
  maxDeltaSeconds: 0.25,
  velocityDampRate: 8,
  visibleThreshold: 0.01,
} as const;

export interface Rain {
  readonly object: THREE.LineSegments;
  update(camera: THREE.Camera, seconds: number, strength: number): void;
  dispose(): void;
}

export function createRain(colour: readonly [number, number, number], density = 1, roofs: readonly BuildingSolid[] = []): Rain {
  const positions = new Float32Array(RAIN.drops * 6);
  const ends = new Float32Array(RAIN.drops * 2);
  const seeds = new Float32Array(RAIN.drops * 2);
  for (let i = 0; i < RAIN.drops; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random(), seed = Math.random();
    positions.set([x, y, z, x, y, z], i * 6);
    ends.set([0, 1], i * 2);
    seeds.set([seed, seed], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const uniforms = {
    uTime: { value: 0 },
    uCamera: { value: new THREE.Vector3() },
    uVelocity: { value: new THREE.Vector3() },
    uVelocityShare: { value: RAIN.velocityStreakShare },
    uBox: { value: new THREE.Vector3(...RAIN.box) },
    uFall: { value: new THREE.Vector3(...RAIN.fall) },
    uStreak: { value: RAIN.streakSeconds },
    uOpacity: { value: RAIN.opacity as number },
    uColour: { value: new THREE.Color().setRGB(...colour) },
    uRoofBounds: { value: roofs.map((roof) => new THREE.Vector4(roof.minX, roof.minZ, roof.maxX, roof.maxZ)) },
    uRoofHeight: { value: roofs.map((roof) => roof.maxY) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    defines: { RAIN_ROOFS: roofs.length },
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute float aEnd; attribute float aSeed;
uniform float uTime; uniform vec3 uCamera; uniform vec3 uVelocity; uniform float uVelocityShare; uniform vec3 uBox; uniform vec3 uFall; uniform float uStreak;
varying float vAlpha;
varying vec3 vRainWorld;
void main(){
  vec3 fall = uFall * (0.7 + 0.6 * aSeed);
  vec3 drop = position * uBox + fall * uTime;
  drop.x += sin(uTime * 0.41 + position.z * 3.0) * 0.65;
  vec3 world = uCamera + mod(drop - uCamera + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 streak = fall - uVelocity * uVelocityShare;
  world -= streak * uStreak * mix(0.55, 1.4, aSeed) * aEnd;
  vRainWorld = world;
  float reach = distance(world, uCamera);
  vAlpha = (1.0 - aEnd * 0.84) * mix(0.45, 1.0, aSeed) * smoothstep(0.6, 2.7, reach) * (1.0 - smoothstep(17.0, uBox.x * 0.5, reach));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`,
    fragmentShader: `uniform float uOpacity; uniform vec3 uColour;
varying float vAlpha; varying vec3 vRainWorld;
#if RAIN_ROOFS > 0
uniform vec4 uRoofBounds[RAIN_ROOFS];
uniform float uRoofHeight[RAIN_ROOFS];
#endif
void main(){
  #if RAIN_ROOFS > 0
  for (int i = 0; i < RAIN_ROOFS; i++) {
    vec4 bounds = uRoofBounds[i];
    if (vRainWorld.y < uRoofHeight[i] && all(greaterThan(vRainWorld.xz, bounds.xy)) && all(lessThan(vRainWorld.xz, bounds.zw))) discard;
  }
  #endif
  gl_FragColor = vec4(uColour, vAlpha * uOpacity);
}`,
  });
  geometry.setDrawRange(0, Math.round(RAIN.drops * Math.max(0, Math.min(1, density))) * 2);
  const object = new THREE.LineSegments(geometry, material);
  object.frustumCulled = false;
  const current = new THREE.Vector3();
  const previous = new THREE.Vector3();
  let lastSeconds = Number.NaN;
  return {
    object,
    update(camera, seconds, strength) {
      current.setFromMatrixPosition(camera.matrixWorld);
      const dt = seconds - lastSeconds;
      if (Number.isFinite(dt) && dt > RAIN.minDeltaSeconds && dt < RAIN.maxDeltaSeconds) {
        const dx = current.x - previous.x, dy = current.y - previous.y, dz = current.z - previous.z;
        const jump = Math.hypot(dx, dy, dz);
        if (jump <= RAIN.teleportMetres) {
          const speed = jump / dt;
          const cap = speed > RAIN.maxCameraSpeed ? RAIN.maxCameraSpeed / speed : 1;
          uniforms.uVelocity.value.set(
            damp(uniforms.uVelocity.value.x, (dx / dt) * cap, RAIN.velocityDampRate, dt),
            damp(uniforms.uVelocity.value.y, (dy / dt) * cap, RAIN.velocityDampRate, dt),
            damp(uniforms.uVelocity.value.z, (dz / dt) * cap, RAIN.velocityDampRate, dt),
          );
        } else {
          uniforms.uVelocity.value.set(0, 0, 0);
        }
      } else {
        uniforms.uVelocity.value.set(0, 0, 0);
      }
      previous.copy(current);
      lastSeconds = seconds;
      uniforms.uTime.value = seconds;
      uniforms.uCamera.value.copy(current);
      uniforms.uOpacity.value = RAIN.opacity * strength;
      object.visible = strength > RAIN.visibleThreshold;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
