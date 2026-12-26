import * as THREE from 'three';
import type { RoadIndex } from '../../sim/world/roads.ts';
import type { RoofHeightGrid } from '../../sim/world/roof-cover.ts';
import { NEON_BOUNCE_SHADER } from '../render/neon-bounce-shader.ts';
import { neonBounceUniforms } from '../render/neon-bounce.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { RELIEF_GLSL, RELIEF_UNIFORM } from '../render/relief.ts';
import { createRainHeadlamps, RAIN_HEADLAMPS } from './rain-headlamps.ts';
import { RAIN_ROAD, stampRainRoads } from './rain-road.ts';

const RAIN_STREAKS = {
  count: 9984,
  spanXZ: 36,
  spanY: 18,
  fallSpeed: [7.6, 10.5],
  windX: 2.4,
  windZ: 1.1,
  near: [1.8, 3.5],
  far: [11, 17.4],
  sheltered: [2.4, 5.5],
  nearClip: 0.3,
  exposure: 0.019,
  maxHeightFraction: 0.052,
  halfWidth: [0.0065, 0.011],
  minPixels: 1.3,
  maxWidthFraction: 0.00185,
  opacity: [0.21, 0.39],
  cameraDamping: 24,
  maxInterval: 0.2,
  cutSpeed: 110,
  tint: { day: 0xb6cada, sunset: 0xf2b58e, night: 0x647a97 },
  neonGain: 0.89, irradiance: 1.3,
  carHalfWidth: 0.98,
  carHalfLength: 2.3,
  carHeight: 1.7,
  cabinHalfLength: 1.4,
  hoodHeight: 0.83,
  threshold: 0.005,
} as const;

const SPLASH = {
  gravity: 9.81,
  launch: [0.65, 0.98],
  spread: 0.4,
  ground: 0.015,
  radius: 0.013,
  minPixels: 1.28,
  maxRadiusFraction: 0.0017,
  opacity: [0.52, 0.79],
} as const;

export interface RainStreaks {
  readonly mesh: THREE.Mesh;
  setRoofGrid(grid: RoofHeightGrid | null, index?: RoadIndex): void;
  update(cameraPosition: THREE.Vector3, seconds: number, intensity: number, sunset: number, shelter?: number, night?: number, hero?: THREE.Group): void;
  dispose(): void;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const range = ([lo, hi]: readonly [number, number]) => `${lo.toFixed(4)}, ${hi.toFixed(4)}`;

const VERTEX_SHADER = `
${RELIEF_GLSL}
${NEON_BOUNCE_SHADER}
attribute vec3 aDropOffset;
attribute vec4 aDropSeed;
uniform vec3 uRainOrigin;
uniform vec3 uRainVelocity;
uniform vec2 uRainViewport;
uniform float uRainTime;
uniform float uRainIntensity;
uniform vec3 uRainTint;
uniform sampler2D uRoofMap;
uniform vec4 uRoofExtent;
uniform float uRoofMaxY;
uniform float uRainShelter;
${RAIN_HEADLAMPS}
uniform vec3 uCarOrigin;
uniform vec2 uCarForward;
varying vec2 vDropCoord;
varying float vDropGap;
varying vec4 vDropColour;

bool underCar(vec3 centre) {
  if (dot(uCarForward, uCarForward) < 0.5) return false;
  vec3 d = centre - uCarOrigin;
  if (d.y < -0.1 || d.y > ${RAIN_STREAKS.carHeight}) return false;
  float along = abs(dot(d.xz, uCarForward));
  float across = abs(dot(d.xz, vec2(uCarForward.y, -uCarForward.x)));
  float reach = d.y < ${RAIN_STREAKS.hoodHeight} ? ${RAIN_STREAKS.carHalfLength} : ${RAIN_STREAKS.cabinHalfLength};
  return along < reach && across < ${RAIN_STREAKS.carHalfWidth};
}

float exposureAt(vec3 centre, bool impact) {
  vec2 uv = (centre.xz - uRoofExtent.xy) / uRoofExtent.zw;
  float roofY = 0.0;
  if (uRoofMaxY > 0.0 && all(greaterThanEqual(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
    vec2 pixel = uv * vec2(textureSize(uRoofMap, 0));
    vec3 cover = floor(texelFetch(uRoofMap, ivec2(pixel), 0).rgb * 255.0 + 0.5);
    roofY = dot(cover.rg, vec2(256.0, 1.0)) * uRoofMaxY / 65535.0;
    if (impact) {
      ivec2 cell = ivec2(fract(pixel) * vec2(${RAIN_ROAD.columns.toFixed(1)}, ${RAIN_ROAD.rows.toFixed(1)}));
      int bit = cell.y * ${RAIN_ROAD.columns} + cell.x;
      return roofY == 0.0 && (int(cover.b) & (1 << bit)) != 0 ? 1.0 : 0.0;
    }
  }
  return impact ? 0.0 : smoothstep(0.09, 0.23, centre.y - roofY);
}

vec3 rainLight(vec3 centre) {
  vec3 light = uRainTint * ${RAIN_STREAKS.irradiance};
  light += headlampScatter(centre);
  if (uNeonBounce > 0.001) {
    vec4 glow, heading;
    float fade = sampleNeonVolume(centre, glow, heading);
    vec3 energy = glow.rgb * glow.rgb * uNeonParams.y;
    light += ${RAIN_STREAKS.neonGain} * uNeonBounce * fade * energy / (1.0 + energy);
  }
  return light;
}

void main() {
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  float start = aDropSeed.w * 0.75;
  float alpha = smoothstep(start, start + 0.25, uRainIntensity) * mix(0.4, 1.0, uRainIntensity);
  if (alpha <= 0.0) return;
  float speed = mix(${range(RAIN_STREAKS.fallSpeed)}, aDropSeed.x);
  vec3 velocity = vec3(${RAIN_STREAKS.windX}, -speed, ${RAIN_STREAKS.windZ});
  vec3 span = vec3(${RAIN_STREAKS.spanXZ.toFixed(1)}, ${RAIN_STREAKS.spanY.toFixed(1)}, ${RAIN_STREAKS.spanXZ.toFixed(1)});
  vec3 rel = mod(aDropOffset + velocity * uRainTime - uRainOrigin + span * 0.5, span) - span * 0.5;
  vec3 centre = uRainOrigin + rel;
  bool impact = centre.y < 0.0;
  vec3 travel;
  if (impact) {
    float age = -centre.y / speed;
    float launch = mix(${range(SPLASH.launch)}, aDropSeed.y);
    float life = 0.5 * ${SPLASH.gravity} * age / launch;
    if (life >= 1.0) return;
    centre.xz -= velocity.xz * age;
    centre.y = ${SPLASH.ground} + age * launch * (1.0 - life);
    float angle = aDropSeed.z * 6.2831853;
    travel = vec3(cos(angle), 0.0, sin(angle)) * ${SPLASH.spread} * age;
    alpha *= mix(${range(SPLASH.opacity)}, aDropSeed.x) * (1.0 - smoothstep(0.48, 1.0, life));
  } else {
    travel = (velocity - uRainVelocity) * ${RAIN_STREAKS.exposure};
    alpha *= mix(${range(RAIN_STREAKS.opacity)}, aDropSeed.y);
  }
  float dist = length(centre.xz - uRainOrigin.xz);
  alpha *= smoothstep(${range(RAIN_STREAKS.near)}, dist) * (1.0 - smoothstep(${range(RAIN_STREAKS.far)}, dist));
  alpha *= 1.0 - uRainShelter * (1.0 - smoothstep(${range(RAIN_STREAKS.sheltered)}, dist));
  alpha *= 1.0 - smoothstep(0.43, 0.5, abs(rel.y) / span.y);
  if (alpha <= 0.0 || underCar(centre)) return;

  vec3 world = centre;
  world.y += reliefLift(world.xz);
  vec3 view = (viewMatrix * vec4(world, 1.0)).xyz;
  if (view.z >= -${RAIN_STREAKS.nearClip}) return;
  vec4 clip = projectionMatrix * vec4(view, 1.0);
  if (any(greaterThan(abs(clip.xy), vec2(clip.w * 1.1)))) return;
  alpha *= exposureAt(centre, impact);
  if (alpha <= 0.0) return;
  float px = 0.5 * uRainViewport.y * projectionMatrix[1][1] / clip.w;
  vec3 drift = mat3(viewMatrix) * travel;
  vec2 path = (drift.xy + view.xy * drift.z / clip.w) * px;
  float run = length(path);
  vec2 axis = run > 0.001 ? path / run : vec2(0.0, 1.0);
  float radius;
  float extent;
  vDropCoord = position.xy * 2.0;
  if (impact) {
    float raw = px * ${SPLASH.radius};
    radius = clamp(raw, ${SPLASH.minPixels}, max(${SPLASH.minPixels}, uRainViewport.y * ${SPLASH.maxRadiusFraction}));
    alpha *= min(raw / radius, 1.0);
    extent = run + radius;
    vDropGap = run / radius;
    vDropCoord.y *= vDropGap + 1.0;
  } else {
    float raw = px * mix(${range(RAIN_STREAKS.halfWidth)}, aDropSeed.z);
    radius = clamp(raw, ${RAIN_STREAKS.minPixels}, max(${RAIN_STREAKS.minPixels}, uRainViewport.y * ${RAIN_STREAKS.maxWidthFraction}));
    extent = clamp(run * 0.5, radius, max(radius, 0.5 * ${RAIN_STREAKS.maxHeightFraction} * uRainViewport.y));
    alpha *= min(raw / radius, 1.0) / sqrt(max(1.0, run / (px * speed * ${RAIN_STREAKS.exposure})));
    vDropGap = -1.0;
  }
  vec2 offset = axis * position.y * extent + vec2(axis.y, -axis.x) * position.x * radius;
  clip.xy += 4.0 * offset / uRainViewport * clip.w;
  gl_Position = clip;
  vDropColour = vec4(rainLight(centre), alpha);
}`;

const FRAGMENT_SHADER = `
varying vec2 vDropCoord;
varying float vDropGap;
varying vec4 vDropColour;
void main() {
  float alpha = vDropColour.a;
  if (vDropGap >= 0.0) {
    vec2 bead = vec2(vDropCoord.x, abs(vDropCoord.y) - vDropGap);
    alpha *= 1.0 - smoothstep(0.1, 1.0, length(bead));
  } else {
    float across = 1.0 - smoothstep(0.0, 1.0, abs(vDropCoord.x));
    float along = smoothstep(-1.0, -0.1, vDropCoord.y) * (1.0 - smoothstep(0.5, 1.0, vDropCoord.y));
    alpha *= across * along;
  }
  gl_FragColor = vec4(vDropColour.rgb, alpha);
}`;

function createGeometry() {
  const base = new THREE.PlaneGeometry();
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(base.getIndex());
  geometry.setAttribute('position', base.getAttribute('position'));
  base.dispose();

  const random = seeded(7331);
  const offsets = new Float32Array(RAIN_STREAKS.count * 3);
  const seeds = new Float32Array(RAIN_STREAKS.count * 4);
  for (let i = 0; i < RAIN_STREAKS.count; i++) {
    offsets[i * 3] = (random() - 0.5) * RAIN_STREAKS.spanXZ;
    offsets[i * 3 + 1] = random() * RAIN_STREAKS.spanY;
    offsets[i * 3 + 2] = (random() - 0.5) * RAIN_STREAKS.spanXZ;
    for (let j = 0; j < 4; j++) seeds[i * 4 + j] = random();
  }
  geometry.setAttribute('aDropOffset', new THREE.InstancedBufferAttribute(offsets, 3));
  geometry.setAttribute('aDropSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = RAIN_STREAKS.count;
  return geometry;
}

function roofTexture(data: Uint8Array, size: number) {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

const saturate = (value: number) => Math.max(0, Math.min(1, value));

export function createRainStreaks(): RainStreaks {
  const geometry = createGeometry();
  const fallbackRoof = roofTexture(new Uint8Array([0, 0, 0, 255]), 1);
  let ownedRoofTexture: THREE.DataTexture | null = null;
  const stepVelocity = new THREE.Vector3();
  const headlamps = createRainHeadlamps();
  const coolRain = new THREE.Color(RAIN_STREAKS.tint.day);
  const sunsetRain = new THREE.Color(RAIN_STREAKS.tint.sunset);
  const nightRain = new THREE.Color(RAIN_STREAKS.tint.night);
  const uniforms = {
    ...neonBounceUniforms,
    uRelief: RELIEF_UNIFORM,
    uRainOrigin: { value: new THREE.Vector3() },
    uRainVelocity: { value: new THREE.Vector3() },
    uRainViewport: { value: new THREE.Vector2(1920, 1080) },
    uRainTime: { value: 0 },
    uRainIntensity: { value: 0 },
    uRainTint: { value: coolRain.clone() },
    uRoofMap: { value: fallbackRoof },
    uRoofExtent: { value: new THREE.Vector4(0, 0, 1, 1) },
    uRoofMaxY: { value: 0 },
    uRainShelter: { value: 0 },
    ...headlamps.uniforms,
    uCarOrigin: { value: new THREE.Vector3() },
    uCarForward: { value: new THREE.Vector2() },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Malibu coastal rain streaks';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 6;
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.onBeforeRender = renderer => {
    const target = renderer.getRenderTarget();
    if (target) uniforms.uRainViewport.value.set(target.width, target.height);
    else renderer.getDrawingBufferSize(uniforms.uRainViewport.value);
  };

  return {
    mesh,
    setRoofGrid(grid, index) {
      ownedRoofTexture?.dispose();
      ownedRoofTexture = null;
      if (!grid) {
        uniforms.uRoofMap.value = fallbackRoof;
        uniforms.uRoofMaxY.value = 0;
        return;
      }
      const data = index ? stampRainRoads(grid, index.roads) : grid.data;
      ownedRoofTexture = roofTexture(data, grid.size);
      uniforms.uRoofMap.value = ownedRoofTexture;
      uniforms.uRoofExtent.value.set(grid.minX, grid.minZ, grid.spanX, grid.spanZ);
      uniforms.uRoofMaxY.value = grid.maxHeight;
    },
    update(cameraPosition, seconds, intensity, sunset, shelter = 0, night = 0, hero) {
      const clamped = saturate(intensity);
      const dt = seconds - uniforms.uRainTime.value;
      const velocity = uniforms.uRainVelocity.value;
      if (mesh.visible && clamped > RAIN_STREAKS.threshold && dt > 0 && dt <= RAIN_STREAKS.maxInterval) {
        stepVelocity.subVectors(cameraPosition, uniforms.uRainOrigin.value).divideScalar(dt);
        if (stepVelocity.lengthSq() > RAIN_STREAKS.cutSpeed ** 2) velocity.setScalar(0);
        else velocity.lerp(stepVelocity, -Math.expm1(-dt * RAIN_STREAKS.cameraDamping));
      } else {
        velocity.setScalar(0);
      }
      mesh.visible = clamped > RAIN_STREAKS.threshold;
      uniforms.uRainOrigin.value.copy(cameraPosition);
      uniforms.uRainTime.value = seconds;
      uniforms.uRainIntensity.value = clamped;
      if (!mesh.visible) return;
      uniforms.uRainShelter.value = saturate(shelter);
      uniforms.uRainTint.value.copy(coolRain).lerp(sunsetRain, saturate(sunset)).lerp(nightRain, saturate(night));
      headlamps.sample(hero);
      if (hero?.visible) {
        uniforms.uCarOrigin.value.setFromMatrixPosition(hero.matrixWorld);
        uniforms.uCarForward.value.set(hero.matrixWorld.elements[8], hero.matrixWorld.elements[10]).normalize();
      } else {
        uniforms.uCarForward.value.setScalar(0);
      }
    },
    dispose() {
      ownedRoofTexture?.dispose();
      fallbackRoof.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
