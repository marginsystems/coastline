import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { buildDogGeometry, createDogSkeleton, DOG_SHAPES, dogPlan, type DogBreed, type LegPlan } from './dog-mesh.ts';

export const DOG_GAIT = {
  strideShare: 1.22,
  runStride: 0.27,
  walkDuty: 0.62, trotDuty: 0.5, runDuty: 0.36, runFull: 4,
  foreGlide: 0.45, hindGlide: 0.15,
  roll: 0.5,
  liftShare: 0.13,
  bounce: 0.022,
  trotFrom: 0.7, trotFull: 1.5,
  flexFore: 1.05, flexHind: 0.7,
  wagRate: 9, wagWalk: 0.34, wagSit: 0.5,
  turnLead: 0.2, turnMax: 0.5,
  pantRate: 13,
  sitFootReach: 0.2,
  sitHockAngle: -1.28,
  braceDrop: 0.045, bracePitch: 0.06, braceStance: 0.065,
  focusLead: 0.42, alertTail: 0.29, barkBeats: 2,
} as const;

export interface DogPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly stride: number;
  readonly sit: number;
  readonly turnRate: number;
  readonly excitement: number;
  readonly bark: number;
  readonly tension?: number;
  readonly focusYaw?: number;
  readonly seed: number;
}

interface Place {
  y: number;
  z: number;
}

const TROT = [0, 0.5, 0.5, 0] as const;
const WALK = [0.25, 0.75, 0, 0.5] as const;

export const dogStride = (breed: DogBreed, speed: number): number => DOG_SHAPES[breed].tall * (DOG_GAIT.strideShare + Math.max(0, speed - 1.4) * DOG_GAIT.runStride);

export interface FootStep {
  readonly z: number;
  readonly lift: number;
  readonly flex: number;
}

export function dogDuty(speed: number): number {
  const trot = lerp(DOG_GAIT.walkDuty, DOG_GAIT.trotDuty, smoothstep(DOG_GAIT.trotFrom, DOG_GAIT.trotFull, speed));
  return lerp(trot, DOG_GAIT.runDuty, smoothstep(DOG_GAIT.trotFull, DOG_GAIT.runFull, speed));
}

export function dogFootStep(phase: number, stride: number, duty: number, lift: number, weight: number): FootStep {
  const p = phase - Math.floor(phase), reach = stride * duty * weight;
  if (p < duty) return { z: reach * (0.5 - p / duty), lift: 0, flex: 0 };
  const swing = (p - duty) / (1 - duty), arc = Math.sin(swing * Math.PI);
  return { z: reach * (smoothstep(0, 1, swing) - 0.5), lift: arc * lift * weight, flex: arc * (1 - swing * 0.6) * weight };
}

const angleOf = (y: number, z: number): number => Math.atan2(z, y);

export function createFurMaterial(): THREE.MeshStandardMaterial {
  const size = 64, data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number): number => {
    const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const smooth = (x: number, y: number, across: number, down: number): number => {
    const u = x / size * across, v = y / size * down, i = Math.floor(u), j = Math.floor(v), s = smoothstep(0, 1, u - i), t = smoothstep(0, 1, v - j);
    const cell = (a: number, b: number): number => hash((i + a) % across + across, (j + b) % down + down * 3);
    return lerp(lerp(cell(0, 0), cell(1, 0), s), lerp(cell(0, 1), cell(1, 1), s), t);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sway = smooth(x, y, 4, 4) * 5;
      const strand = smooth((x + sway) % size, y, 32, 6) * 0.55 + smooth((x + sway) % size, y, 16, 3) * 0.3 + smooth(x, y, 5, 4) * 0.15;
      const value = Math.round(172 + strand * 83);
      data.set([value, value, value, 255], (y * size + x) * 4);
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ name: 'Dog coat', vertexColors: true, map, bumpMap: map, bumpScale: 0.5, roughness: 0.86 });
}

export function createDogRig(breed: DogBreed, geometry: THREE.BufferGeometry, material: THREE.Material) {
  const shape = DOG_SHAPES[breed], plan = dogPlan(shape);
  const { root: hips, bones, skeleton } = createDogSkeleton(plan);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = `Coastline dog ${breed}`;
  mesh.add(hips);
  mesh.bind(skeleton);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, shape.tall * 0.6, 0), 1);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  receiveBuildingSun(mesh);
  const bodyHome = plan.joints.body, chestHome = plan.joints.chest;
  const span = Math.hypot(plan.fore.upper[2] - bodyHome[2], plan.fore.upper[1] - bodyHome[1]);
  const sitHip = plan.rump + shape.tall * 0.03;
  const sitPitch = -Math.asin(clamp((plan.fore.upper[1] * 0.98 - sitHip) / span, 0, 0.95)) + angleOf(plan.fore.upper[2] - bodyHome[2], plan.fore.upper[1] - bodyHome[1]);
  const sitZ = plan.fore.foot[2] - span * Math.cos(Math.asin(clamp((plan.fore.upper[1] * 0.98 - sitHip) / span, 0, 0.95)));
  const legs = ([
    ['foreUpperL', 'foreLowerL', 'forePawL', plan.fore, 'chest'], ['foreUpperR', 'foreLowerR', 'forePawR', plan.fore, 'chest'],
    ['hindUpperL', 'hindLowerL', 'hindPawL', plan.hind, 'body'], ['hindUpperR', 'hindLowerR', 'hindPawR', plan.hind, 'body'],
  ] as const).map(([upper, lower, paw, leg, owner]) => ({ upper: bones[upper], lower: bones[lower], paw: bones[paw], leg, front: owner === 'chest', home: bones[upper].position.z }));
  const turned = (angle: number, y: number, z: number): Place => ({ y: y * Math.cos(angle) - z * Math.sin(angle), z: y * Math.sin(angle) + z * Math.cos(angle) });

  const reach = (bone: (typeof legs)[number], joint: Place, pitch: number, foot: Place, footAngle: number): void => {
    const { upper, lower, ankle, foot: home }: LegPlan = bone.leg;
    const lift = turned(footAngle, ankle[1] - home[1], ankle[2] - home[2]);
    const dy = foot.y + lift.y - joint.y, dz = foot.z + lift.z - joint.z;
    const a = Math.hypot(lower[1] - upper[1], lower[2] - upper[2]), b = Math.hypot(ankle[1] - lower[1], ankle[2] - lower[2]);
    const d = clamp(Math.hypot(dy, dz), Math.abs(a - b) + 1e-3, a + b - 1e-3);
    const bend = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1)) * (bone.front ? 1 : -1);
    const aim = angleOf(dy, dz), first = aim + bend;
    const kneeY = a * Math.cos(first), kneeZ = a * Math.sin(first);
    const second = angleOf(Math.cos(aim) * d - kneeY, Math.sin(aim) * d - kneeZ);
    const upperTurn = first - angleOf(lower[1] - upper[1], lower[2] - upper[2]) - pitch;
    const lowerTurn = second - angleOf(ankle[1] - lower[1], ankle[2] - lower[2]) - pitch - upperTurn;
    bone.upper.rotation.x = upperTurn;
    bone.lower.rotation.x = lowerTurn;
    bone.paw.rotation.x = footAngle - pitch - upperTurn - lowerTurn;
  };

  return {
    mesh,
    collar(target: THREE.Vector3): THREE.Vector3 {
      const neck = plan.joints.neck;
      return bones.neck.localToWorld(target.set(0, plan.collar[1] - neck[1] + shape.neck[2] * 0.6, plan.collar[2] - neck[2] - shape.neck[2] * 0.55));
    },
    pose(dog: DogPose, time: number) {
      mesh.position.set(dog.x, dog.y, dog.z);
      mesh.rotation.y = dog.yaw;
      const clock = time + (dog.seed % 97) * 0.37, { sit } = dog;
      const move = smoothstep(0.05, 0.75, dog.speed) * (1 - sit);
      const stride = dogStride(breed, dog.speed), trot = smoothstep(DOG_GAIT.trotFrom, DOG_GAIT.trotFull, dog.speed);
      const bounce = Math.cos(dog.stride * Math.PI * 4 + 0.6) * DOG_GAIT.bounce * shape.tall * 1.75 * move * lerp(0.4, 1, trot);
      const breath = Math.sin(clock * 2.6) * 0.0025 * (1 - move);
      const brace = (dog.tension ?? 0) * (1 - sit);
      const pitch = lerp(0, sitPitch, sit) + DOG_GAIT.bracePitch * brace;
      const bodyY = lerp(bodyHome[1] - 0.014 * shape.tall * move + bounce, sitHip, sit) + breath - DOG_GAIT.braceDrop * shape.tall * brace;
      const bodyZ = lerp(bodyHome[2], sitZ, sit);
      bones.body.position.set(0, bodyY, bodyZ);
      const lead = clamp(dog.turnRate * DOG_GAIT.turnLead, -DOG_GAIT.turnMax, DOG_GAIT.turnMax);
      bones.body.rotation.set(pitch, 0, Math.sin(dog.stride * Math.PI * 2) * 0.02 * move);
      bones.chest.rotation.set(0, lead * 0.3, 0);
      const chest = turned(pitch, chestHome[1] - bodyHome[1], chestHome[2] - bodyHome[2]);
      const duty = dogDuty(dog.speed);
      legs.forEach((bone, i) => {
        const offset = lerp(WALK[i] ?? 0, TROT[i] ?? 0, trot), { upper, foot } = bone.leg;
        const step = dogFootStep(dog.stride + offset, stride, duty, shape.tall * DOG_GAIT.liftShare, move);
        const glide = step.z * (bone.front ? DOG_GAIT.foreGlide : DOG_GAIT.hindGlide), roll = -step.z / shape.tall * DOG_GAIT.roll * 2;
        bone.upper.position.z = bone.home + glide;
        const from = bone.front ? chestHome : bodyHome;
        const arm = turned(pitch, upper[1] - from[1], upper[2] - from[2] + glide);
        const joint = bone.front ? { y: bodyY + chest.y + arm.y, z: bodyZ + chest.z + arm.z } : { y: bodyY + arm.y, z: bodyZ + arm.z };
        const home = bone.front ? foot[2] : lerp(foot[2], sitZ + shape.tall * DOG_GAIT.sitFootReach, sit);
        const angle = bone.front ? roll + step.flex * DOG_GAIT.flexFore : lerp(roll * 0.6 + step.flex * DOG_GAIT.flexHind, DOG_GAIT.sitHockAngle, sit);
        const spread = DOG_GAIT.braceStance * shape.tall * brace * (1 - move) * (bone.front ? 1 : -1);
        reach(bone, joint, pitch, { y: step.lift, z: home + step.z + spread }, angle);
      });
      const curious = Math.sin(clock * 0.7) * Math.sin(clock * 0.31 + 1) * (1 - move * 0.7) * (1 - brace);
      const focus = (dog.focusYaw ?? 0) * DOG_GAIT.focusLead;
      const yap = dog.bark > 0 ? Math.max(0, Math.cos((1 - dog.bark) * Math.PI * 2 * (DOG_GAIT.barkBeats - 0.25))) : 0;
      bones.neck.rotation.set(-pitch * 0.62 - bounce * 1.4 + move * 0.1 - yap * 0.12, lead * 0.5 + curious * 0.28 + focus, 0);
      bones.head.rotation.set(-pitch * 0.38 + bounce * 1.2 - move * 0.06 + Math.sin(clock * 0.9) * 0.04 - yap * 0.16, lead * 0.4 + curious * 0.34 + focus, curious * 0.1);
      const panting = Math.max(0, Math.sin(clock * 0.23 + 0.4)) * (0.5 + 0.5 * Math.sin(clock * DOG_GAIT.pantRate));
      bones.jaw.rotation.x = 0.05 + panting * 0.1 + smoothstep(1.6, 3.2, dog.speed) * 0.16 + yap * 0.42;
      const wag = lerp(DOG_GAIT.wagWalk, DOG_GAIT.wagSit, sit) * (0.35 + 0.65 * dog.excitement), beat = clock * DOG_GAIT.wagRate * (0.7 + 0.5 * dog.excitement);
      bones.tail0.rotation.set(pitch * 0.55 + DOG_GAIT.alertTail * brace, Math.sin(beat) * wag, 0);
      bones.tail1.rotation.set(0, Math.sin(beat - 0.7) * wag * 0.8, 0);
      bones.tail2.rotation.set(0, Math.sin(beat - 1.4) * wag * 0.8, 0);
      mesh.updateMatrixWorld(true);
    },
    dispose() {
      skeleton.dispose();
      mesh.removeFromParent();
    },
  };
}

export type DogRig = ReturnType<typeof createDogRig>;
export const dogGeometry = (breed: DogBreed): THREE.BufferGeometry => buildDogGeometry(DOG_SHAPES[breed]);
