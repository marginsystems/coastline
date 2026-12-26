import * as THREE from 'three';
import type { CarState } from '../../sim/car.ts';
import { clamp, lerp, smoothstep } from '../../sim/math.ts';
import { neonBounceUniforms } from '../render/neon-bounce.ts';
import { RELIEF_UNIFORM } from '../render/relief.ts';
import { streetLight } from '../render/street-light.ts';
import { streetProbeUniforms } from '../render/street-probes.ts';
import type { CarVisual } from '../world/car-model.ts';
import { between, seededRandom } from '../world/random.ts';
import { createRainHeadlamps } from './rain-headlamps.ts';
import { SPRAY_FRAGMENT, SPRAY_OPTICS, SPRAY_VERTEX } from './tyre-spray-shader.ts';
import type { ExhaustKey, ExhaustPose } from './near-exhaust.ts';
import { VAPOUR } from './vehicle-vapour.ts';

export const TYRE_SPRAY = {
  capacity: 896, reserveForHero: 192, trafficDrops: 2,
  trafficRange: [12, 34], trafficRate: 1.4, trafficScale: 0.74,
  retainedLevel: [0.38, 0.94], retainedShare: 0.54,
  seed: 0x715ea,
  maxStep: 0.1,
  packetsPerMetre: 2.5,
  maxRate: 84,
  leadAxleShare: 0.68,
  contactBehind: [0.05, 0.22],
  contactOut: [0.035, 0.13],
  drops: 4,
  dropCarry: [0.32, 0.69],
  dropRise: [0.85, 3.5],
  dropSpread: [0.8, 5.4],
  dropLife: [0.21, 0.34],
  dropDiameter: [0.007, 0.017],
  dropAlpha: [0.26, 0.65],
  mistCarry: [0.37, 0.54],
  mistRise: [0.48, 1.42],
  mistSpread: [0.85, 2.6],
  mistLife: [0.31, 0.51],
  mistDiameter: [1.35, 2.15],
  mistAlpha: [0.18, 0.28],
} as const;

const S = TYRE_SPRAY;
type SprayCar = Pick<CarState, 'vx' | 'vz' | 'yawRate'>;
export type RoadExposure = (x: number, y: number, z: number) => number;
type TrafficWheel = { readonly key: ExhaustKey; readonly pose: ExhaustPose; readonly distance2: number };

export function sprayWater(rain: number, retained: number): number {
  return Math.max(rain, S.retainedShare * smoothstep(...S.retainedLevel, retained));
}

type SpraySource = Pick<CarVisual, 'root' | 'wheels' | 'localToWorld'>;

function createLampSampler() {
  const beams = createRainHeadlamps();
  const positions = Array.from({ length: SPRAY_OPTICS.lamps }, () => new THREE.Vector4());
  const colours = Array.from({ length: SPRAY_OPTICS.lamps }, () => new THREE.Color(0));
  const lamps: THREE.PointLight[] = [];
  const point = new THREE.Vector3();
  let source: THREE.Group | null = null;
  return {
    uniforms: { ...beams.uniforms, uLamp: { value: positions }, uLampColour: { value: colours } },
    sample(root: THREE.Group | null) {
      beams.sample(root ?? undefined);
      if (root !== source) {
        source = root;
        lamps.length = 0;
        root?.traverse((child) => {
          if (child instanceof THREE.PointLight && lamps.length < SPRAY_OPTICS.lamps) lamps.push(child);
        });
      }
      for (let i = 0; i < colours.length; i++) {
        const lamp = lamps[i], colour = colours[i], position = positions[i];
        if (!colour || !position) continue;
        if (!lamp?.visible || !root?.visible || lamp.intensity <= 0) {
          colour.setRGB(0, 0, 0);
          continue;
        }
        point.setFromMatrixPosition(lamp.matrixWorld);
        position.set(point.x, point.y, point.z, lamp.distance * lamp.distance);
        colour.copy(lamp.color).multiplyScalar(lamp.intensity);
      }
    },
  };
}

export function createTyreSpray(map: THREE.Texture) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(quad.getIndex());
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  const stride = 12;
  const data = new Float32Array(S.capacity * stride);
  const buffer = new THREE.InstancedInterleavedBuffer(data, stride).setUsage(THREE.DynamicDrawUsage);
  const contact = new THREE.InterleavedBufferAttribute(buffer, 4, 0);
  const flow = new THREE.InterleavedBufferAttribute(buffer, 4, 4);
  const shape = new THREE.InterleavedBufferAttribute(buffer, 4, 8);
  geometry.setAttribute('aContact', contact);
  geometry.setAttribute('aFlow', flow);
  geometry.setAttribute('aShape', shape);
  geometry.instanceCount = 0;
  const lamps = createLampSampler();
  const motion = new THREE.Vector3();
  const material = new THREE.ShaderMaterial({
    name: 'Tyre spray',
    uniforms: {
      ...streetLight, ...streetProbeUniforms, ...neonBounceUniforms, ...lamps.uniforms,
      uRelief: RELIEF_UNIFORM, uMist: { value: map }, uMotion: { value: motion },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: SPRAY_VERTEX,
    fragmentShader: SPRAY_FRAGMENT,
  });
  const object = new THREE.Mesh(geometry, material);
  object.name = 'Tyre spray';
  object.frustumCulled = false;

  const point = new THREE.Vector3();
  const random = seededRandom(S.seed);
  const debts: number[] = [];
  let source: THREE.Group | null = null;
  let frameSource: THREE.Group | null = null;
  let count = 0;
  const trafficDebt = new Map<ExhaustKey, number>();

  function jet(vx: number, vz: number, outX: number, outZ: number, speed: number, pressure: number, amount: number, age: number, drops: number): void {
    for (let j = 0; j <= drops; j++) {
      const mist = j === drops;
      const back = age + between(random, ...S.contactBehind) / speed;
      const lateral = between(random, ...S.contactOut);
      const carry = mist ? between(random, ...S.mistCarry) : between(random, ...S.dropCarry);
      const spread = pressure * (mist ? between(random, ...S.mistSpread) : between(random, ...S.dropSpread));
      const rise = pressure * (mist ? between(random, ...S.mistRise) : between(random, ...S.dropRise));
      const life = mist ? between(random, ...S.mistLife) : Math.min(between(random, ...S.dropLife), 2 * rise / SPRAY_OPTICS.gravity);
      if (age >= life) continue;
      const diameter = mist ? between(random, ...S.mistDiameter) : between(random, ...S.dropDiameter);
      const alpha = mist ? between(random, ...S.mistAlpha) : between(random, ...S.dropAlpha);
      contact.setXYZW(count, point.x - vx * back + outX * lateral, point.y, point.z - vz * back + outZ * lateral, age);
      flow.setXYZW(count, vx * carry + outX * spread, rise, vz * carry + outZ * spread, life);
      shape.setXYZW(count, diameter, alpha * amount, random(), Number(mist));
      count++;
    }
  }

  return {
    object,
    emit(car: SprayCar, visual: SpraySource, demand: number, dt: number, follow: boolean) {
      frameSource = visual.root;
      if (follow) motion.set(car.vx, 0, car.vz);
      else motion.set(0, 0, 0);
      if (source !== frameSource || demand <= 0) debts.length = 0;
      source = frameSource;
      if (demand <= 0 || dt <= 0 || !source.visible) return;
      const amount = Math.sqrt(clamp(demand, 0, 1));
      const step = Math.min(dt, S.maxStep);
      const rightX = Math.cos(source.rotation.y), rightZ = -Math.sin(source.rotation.y);
      const reversing = car.vz * rightX - car.vx * rightZ < 0;
      for (let i = 0; i < visual.wheels.length; i++) {
        const wheel = visual.wheels[i];
        if (!wheel) continue;
        visual.localToWorld(wheel.x, 0, wheel.z, point);
        const vx = car.vx + car.yawRate * (point.z - source.position.z);
        const vz = car.vz - car.yawRate * (point.x - source.position.x);
        const speed = Math.hypot(vx, vz);
        if (speed < VAPOUR.spraySpeed[0]) continue;
        const pressure = lerp(0.32, 1, smoothstep(...VAPOUR.spraySpeed, speed));
        const share = wheel.rear === reversing ? S.leadAxleShare : 1;
        const rate = Math.min(S.maxRate, speed * S.packetsPerMetre) * share * lerp(0.45, 1, amount);
        let debt = (debts[i] ?? i / visual.wheels.length) + rate * step;
        while (debt >= 1 && count + S.drops < S.capacity) {
          debt -= 1;
          const age = debt / rate;
          const side = Math.sign(wheel.x) || (random() < 0.5 ? -1 : 1);
          const outX = side * rightX, outZ = side * rightZ;
          jet(vx, vz, outX, outZ, speed, pressure, amount, age, S.drops);
        }
        debts[i] = debt % 1;
      }
    },
    traffic(candidates: readonly TrafficWheel[], dt: number, water: number, exposure: RoadExposure) {
      if (water <= 0 || dt <= 0) {
        trafficDebt.clear();
        return;
      }
      for (const key of trafficDebt.keys()) {
        if (!candidates.some(candidate => candidate.key === key)) trafficDebt.delete(key);
      }
      for (const { key, pose, distance2 } of candidates) {
        const speed = Math.abs(pose.speed);
        if (!pose.axle || speed <= VAPOUR.spraySpeed[0]) continue;
        const visibility = 1 - smoothstep(...S.trafficRange, Math.sqrt(distance2));
        const pressure = smoothstep(...VAPOUR.spraySpeed, speed);
        const amount = Math.sqrt(pressure * water * exposure(pose.x, pose.y, pose.z)) * visibility * S.trafficScale;
        if (amount <= 0) continue;
        const rate = Math.min(S.maxRate, speed * S.trafficRate);
        let debt = (trafficDebt.get(key) ?? random()) + rate * Math.min(dt, S.maxStep);
        const fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
        const along = pose.speed < 0 ? pose.axle.front : pose.axle.rear;
        while (debt >= 1 && count + 2 * (S.trafficDrops + 1) <= S.capacity - S.reserveForHero) {
          debt -= 1;
          for (let side = -1; side <= 1; side += 2) {
            const across = side * pose.axle.halfTrack;
            point.set(pose.x + fx * along + fz * across, pose.y, pose.z + fz * along - fx * across);
            jet(fx * pose.speed, fz * pose.speed, side * fz, -side * fx, speed, pressure, amount, debt / rate, S.trafficDrops);
          }
        }
        trafficDebt.set(key, debt % 1);
      }
    },
    update(dt: number) {
      if (!frameSource) {
        debts.length = 0;
        motion.set(0, 0, 0);
      }
      let alive = 0;
      for (let i = 0; i < count; i++) {
        const age = contact.getW(i) + (i < geometry.instanceCount ? dt : 0);
        if (age >= flow.getW(i)) continue;
        if (alive !== i) data.copyWithin(alive * stride, i * stride, (i + 1) * stride);
        contact.setW(alive, age);
        alive++;
      }
      count = geometry.instanceCount = alive;
      if (alive > 0) {
        lamps.sample(frameSource);
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, alive * stride);
        buffer.needsUpdate = true;
      }
      frameSource = null;
    },
    clear() {
      trafficDebt.clear();
      count = geometry.instanceCount = 0;
      source = frameSource = null;
      debts.length = 0;
      motion.set(0, 0, 0);
      lamps.sample(null);
    },
  };
}
