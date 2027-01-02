import * as THREE from 'three';
import type { Chassis } from '../../../sim/chassis.ts';
import { smoothstep } from '../../../sim/math.ts';
import { headlightShare } from '../../render/headlight-daylight.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { RELIEF_GLSL, RELIEF_UNIFORM } from '../../render/relief.ts';
import { groundOffset } from '../ground-layers.ts';
import { TRAFFIC_LAMPS, type TrafficLamps } from '../traffic-lamps.ts';

type Rgb = readonly [number, number, number];
export type LampEnd = 'head' | 'tail';

export const FLEET_LAMPS = {
  head: { colour: [2.9, 2.65, 2.2], day: 0.2, glare: 1.2 },
  tail: { colour: [0.86, 0.042, 0.019], day: 0.4, glare: 0.62 },
  brake: { colour: [2.15, 0.082, 0.036], glare: 0.86 },
  lens: { fit: [0.9, 0.55], edge: [0.45, 1], hot: 0.55 },
  glare: { core: 38, haze: 5.5, hazeShare: 0.055, lean: 0.24, face: [0.02, 0.6] },
  beam: { width: 8, length: 13, spread: 0.26, widen: 0.17, toe: 0.012, rise: 3.2, across: 48, along: 96, folds: [2, 10], reference: 0.585 },
  headGround: { colour: [1, 0.92, 0.76], gain: 0.085, scale: [1, 1] },
  tailGround: { colour: [0.72, 0.08, 0.04], gain: 0.085, scale: [0.62, 0.24] },
  brakeGround: { colour: [1.4, 0.16, 0.07], scale: [0.74, 0.32] },
  lift: 0.035,
  steepest: 0.35,
  sway: [0.1, 0.16],
  upright: [0.68, 0.9],
  dayFade: 1.15,
  unlit: 1e-4,
  guess: { across: 0.68, height: 0.68, inset: 0.12, size: [0.3, 0.16] },
  crush: 0.36,
  glass: { Headlight: 'head', Taillight: 'tail', BrakeLens: 'tail', ReverseLight: 'tail', PlateLamp: 'tail' },
} as const;

const L = FLEET_LAMPS, SIDES = [-1, 1] as const;

export interface LampSwitches {
  readonly dim: boolean;
  readonly charred?: boolean;
  readonly lightsOff?: boolean;
  readonly headlightsOff?: boolean;
  readonly braking?: boolean;
  readonly structure?: Pick<Chassis, 'debris' | 'crush'>;
}

export interface LampPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly body: THREE.Quaternion;
  readonly heads: boolean;
  readonly tails: boolean;
  readonly braking: boolean;
}

export interface FleetLamps {
  readonly meshes: readonly THREE.InstancedMesh[];
  place(slot: number, pose: LampPose): void;
  show(count: number, changed: boolean): void;
  setDaylight(day: number): void;
}

export function leftEmpty(car: { readonly driverId: number | null; readonly delivery?: object }): boolean {
  return car.driverId === null && !car.delivery;
}

export function lampLit(car: LampSwitches, end: LampEnd): boolean {
  if (car.dim || car.charred) return false;
  if (end === 'head' ? car.lightsOff || car.headlightsOff : car.lightsOff && !car.braking) return false;
  const { structure } = car, panel = end === 'head' ? 'nose' : 'tail';
  return !structure || (!structure.debris[panel] && structure.crush[panel] <= L.crush);
}

export function glowingLens(material: THREE.Material): LampEnd | null {
  if (!(material instanceof THREE.MeshStandardMaterial) || material.emissiveIntensity === 0 || material.emissive.getHex() === 0) return null;
  return Object.entries(L.glass).find(([name]) => name === material.name)?.[1] ?? null;
}

export function switchGlowPerCar(material: THREE.Material): void {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|lamp-switch`;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_COLOR
totalEmissiveRadiance *= vColor.rgb;
#endif`);
  };
}

export function uploadRange(attribute: THREE.BufferAttribute | THREE.InstancedBufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

export function trafficLampsFor(url: string, halfWidth: number, front: number, rear: number): Pick<TrafficLamps, 'head' | 'tail'> {
  const model = /([a-z]+)(?:-far)?\.glb$/.exec(url)?.[1];
  const known = Object.entries(TRAFFIC_LAMPS).find(([name]) => name === model)?.[1];
  if (known) return known;
  const { across, height, inset, size: [width, tall] } = L.guess;
  return { head: [halfWidth * across, height, front - inset, width, tall], tail: [halfWidth * across, height, rear + inset, width, tall] };
}

export function beamStrength(across: number, ahead: number): number {
  const { width, length, spread, widen, toe, rise, reference } = L.beam, share = ahead / length, side = across / (width / 2);
  if (share <= 0 || share >= 1 || Math.abs(side) >= 1) return 0;
  const reach = spread + ahead * widen, centre = reference + ahead * toe;
  const lobes = SIDES.reduce((sum, lamp) => sum + Math.exp(-(((across - lamp * centre) / reach) ** 2)), 0);
  return lobes * (1 - Math.exp(-ahead * ahead / rise)) * (1 - share) ** 2 * (1 - side * side) ** 2;
}

export function beamTexture(): THREE.DataTexture {
  const { width, length, across, along } = L.beam, pixels = new Uint16Array(across * along * 4), one = THREE.DataUtils.toHalfFloat(1);
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      const strength = THREE.DataUtils.toHalfFloat(beamStrength(((i + 0.5) / across - 0.5) * width, (1 - (j + 0.5) / along) * length));
      pixels.set([strength, strength, strength, one], (j * across + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(pixels, across, along, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function lampGeometry(): THREE.BufferGeometry {
  const corners = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...corners, ...corners], 3));
  geometry.setAttribute('aGlare', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 1, 1, 1], 1));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return geometry;
}

const glsl = (value: number): string => value.toFixed(4);

function lampMaterial(opacity: number): THREE.ShaderMaterial {
  const { lens, glare } = L;
  return new THREE.ShaderMaterial({
    uniforms: { uRelief: RELIEF_UNIFORM, uGain: { value: opacity } },
    vertexShader: `${RELIEF_GLSL}attribute float aGlare;
varying vec2 vLocal;
varying vec3 vTint;
varying float vGlare;
void main() {
  mat4 pose = modelViewMatrix * instanceMatrix;
  pose[3].xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * instanceMatrix[3]).xz);
  vec4 centre = vec4(pose[3].xyz, 1.0);
  float away = max(length(centre.xyz), 0.001), size = length(pose[2].xyz);
  vec3 toEye = -centre.xyz / away;
  float facing = dot(pose[2].xyz / max(size, 0.00001), toEye);
  float seen = smoothstep(${glsl(glare.face[0])}, ${glsl(glare.face[1])}, facing);
  vec4 flare = centre;
  flare.xyz += toEye * min(${glsl(glare.lean)}, away * 0.3);
  flare.xy += position.xy * size;
  vec4 glass = pose * vec4(position.xy, 0.0, 1.0);
  vLocal = position.xy * 2.0;
  vGlare = aGlare;
  vTint = instanceColor * mix(smoothstep(0.0, 0.12, facing), seen, aGlare);
  gl_Position = projectionMatrix * mix(glass, flare, aGlare);
}`,
    fragmentShader: `uniform float uGain;
varying vec2 vLocal;
varying vec3 vTint;
varying float vGlare;
void main() {
  float r2 = dot(vLocal, vLocal);
  float light;
  if (vGlare > 0.5) {
    float edge = max(1.0 - r2, 0.0);
    light = (exp(-${glsl(glare.core)} * r2) + ${glsl(glare.hazeShare)} * exp(-${glsl(glare.haze)} * r2)) * edge * edge;
  } else {
    vec2 q = vLocal * vLocal;
    light = (1.0 - smoothstep(${glsl(lens.edge[0])}, ${glsl(lens.edge[1])}, dot(q, q))) * mix(1.0, exp(-2.0 * r2), ${glsl(lens.hot)});
  }
  gl_FragColor = vec4(vTint * uGain * light, 1.0);
}`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  return mesh;
}

const colourOf = ([r, g, b]: Rgb): THREE.Color => new THREE.Color().setRGB(r, g, b);

export function buildFleetLamps(capacity: number, lamps: Pick<TrafficLamps, 'head' | 'tail'>, opacity: number): FleetLamps {
  const geometry = lampGeometry(), glow = { head: lampMaterial(opacity), tail: lampMaterial(opacity) };
  const heads = instanced(geometry, glow.head, capacity * 2), tails = instanced(geometry, glow.tail, capacity * 2);
  const plane = new THREE.PlaneGeometry(1, 1, ...L.beam.folds).rotateX(-Math.PI / 2), map = beamTexture();
  const ground = (): THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> => {
    const material = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, ...groundOffset('contact') });
    const mesh = new THREE.InstancedMesh(plane, material, capacity);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.layers.set(UNREFLECTED_LAYER);
    return mesh;
  };
  const beams = ground(), washes = ground();
  const tint = { head: colourOf(L.head.colour), tail: colourOf(L.tail.colour), brake: colourOf(L.brake.colour), beam: colourOf(L.headGround.colour), wash: colourOf(L.tailGround.colour), brakeWash: colourOf(L.brakeGround.colour) };
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3(), slope = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), shade = new THREE.Color();
  const lens = (mesh: THREE.InstancedMesh, slot: number, pose: LampPose, end: 'head' | 'tail', lit: boolean, colour: THREE.Color, glare: number): void => {
    const [x, y, z, width, height] = lamps[end], [fitX, fitY] = L.lens.fit;
    for (const [i, side] of SIDES.entries()) {
      at.set(side * x, y, z).applyQuaternion(pose.body);
      at.set(at.x + pose.x, at.y + pose.y, at.z + pose.z);
      size.set(lit ? width * fitX : 0, lit ? height * fitY : 0, (lit ? glare : L.unlit) * (end === 'head' ? 1 : -1));
      mesh.setMatrixAt(slot * 2 + i, matrix.compose(at, pose.body, size));
      mesh.setColorAt(slot * 2 + i, colour);
    }
  };
  const patch = (mesh: THREE.InstancedMesh, slot: number, pose: LampPose, lit: boolean, colour: THREE.Color, [wide, long]: readonly [number, number], z: number): void => {
    const upright = smoothstep(...L.upright, 1 - 2 * (pose.body.x ** 2 + pose.body.z ** 2));
    const back = z < 0, length = L.beam.length * long, pitch = Math.max(-L.steepest, Math.min(L.steepest, pose.pitch)) * smoothstep(...L.sway, Math.abs(pose.pitch));
    slope.setFromEuler(euler.set(pitch, pose.yaw, 0));
    at.set(0, L.lift, z + (back ? -length : length) / 2).applyQuaternion(slope);
    at.set(at.x + pose.x, at.y + pose.y, at.z + pose.z);
    if (back) slope.setFromEuler(euler.set(-pitch, pose.yaw + Math.PI, 0));
    mesh.setMatrixAt(slot, matrix.compose(at, slope, lit && upright > 0 ? size.set(L.beam.width * wide, 1, length) : size.set(0, 0, 0)));
    mesh.setColorAt(slot, shade.copy(colour).multiplyScalar(upright));
  };
  let night = 0;
  return {
    meshes: [heads, tails, beams, washes],
    place(slot, pose) {
      lens(heads, slot, pose, 'head', pose.heads, tint.head, L.head.glare);
      lens(tails, slot, pose, 'tail', pose.tails, pose.braking ? tint.brake : tint.tail, pose.braking ? L.brake.glare : L.tail.glare);
      patch(beams, slot, pose, pose.heads, tint.beam, L.headGround.scale, lamps.head[2]);
      patch(washes, slot, pose, pose.tails, pose.braking ? tint.brakeWash : tint.wash, pose.braking ? L.brakeGround.scale : L.tailGround.scale, lamps.tail[2]);
    },
    show(count, changed) {
      for (const [mesh, each] of [[heads, 2], [tails, 2], [beams, 1], [washes, 1]] as const) {
        const onGround = each === 1, filled = count * each;
        mesh.count = onGround && night <= 0 ? 0 : filled;
        if (!changed || filled === 0) continue;
        uploadRange(mesh.instanceMatrix, filled);
        if (mesh.instanceColor) uploadRange(mesh.instanceColor, filled);
      }
    },
    setDaylight(day) {
      night = Math.max(0, Math.min(1, 1 - day * L.dayFade));
      for (const [material, share] of [[glow.head, L.head.day], [glow.tail, L.tail.day]] as const) if (material.uniforms.uGain) material.uniforms.uGain.value = opacity * headlightShare(day, share);
      beams.material.opacity = L.headGround.gain * opacity * night;
      washes.material.opacity = L.tailGround.gain * opacity * night;
    },
  };
}
