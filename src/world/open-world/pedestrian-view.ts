import { groundOffset } from '../ground-layers.ts';
import * as THREE from 'three';
import { createCrowd, loadCast, type CivilianStyle } from './civilian.ts';
import { smoothstep } from '../../../sim/math.ts';
import { createLodFade } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { CoastalPose } from './coastal-people.ts';
import { pedestrianMaterial } from './pedestrian-material.ts';
import { buildPedestrianGeometry } from './pedestrian-mesh.ts';
import { footPose, GAIT, walkingFoot } from './town-gait.ts';

const PEOPLE = {
  nearMetres: 78,
  nearLowMetres: 58,
  shadowMetres: 54,
  shadowFadeMetres: 6,
  cullRadius: 1.12,
  uprightHip: GAIT.hipHeight,
  seatedHip: 0.27,
  downHip: 0.205,
  fall: 1.48,
  shoulderSwing: 0.32,
  restingElbow: 0.14,
  strideDrop: 0.011,
  standingRise: 0.004,
  waitLook: 0.42,
  poseScale: [1.0, 0.96, 1.045, 0.98, 1.02],
  shoulderScale: [0.95, 1.03, 1.07, 0.97, 1.01],
  depths: [0.97, 1.03, 1.06, 0.96, 1.01],
  skin: [0xc89572, 0x7c503a, 0xd8b090, 0xac7c5c, 0x99654d, 0xdfb494],
  jackets: [0x2a3b4e, 0x5c4434, 0x394f3c, 0x1e242c, 0x867866, 0x7c3e32, 0x435668, 0xc4b69e, 0x546458, 0x8c563a],
  beach: [0xdad0bc, 0x3b7688, 0x96826c, 0xb8684e, 0xe8e0ce, 0x456b56, 0x547292, 0xc89852],
  trousers: [0x28364a, 0x3a3d42, 0x20262e, 0x625a4e, 0x31404c, 0x1c2026, 0x4d565e],
  shorts: [0x58666b, 0x8a785c, 0x3a4b5c, 0x786454, 0x4c524a],
  contact: { size: 32, opacity: 0.58, lift: 0.009, width: 0.9, depth: 1.1 },
} as const;

interface Batch {
  readonly mesh: THREE.InstancedMesh;
  readonly legs: THREE.InstancedBufferAttribute;
  readonly arms: THREE.InstancedBufferAttribute;
  readonly look: THREE.InstancedBufferAttribute;
  readonly top: THREE.InstancedBufferAttribute;
  readonly bottom: THREE.InstancedBufferAttribute;
  readonly skin: THREE.InstancedBufferAttribute;
  readonly attributes: readonly THREE.InstancedBufferAttribute[];
}

function tintAt(colours: readonly number[], code: number): number {
  return colours[code % colours.length] ?? 0x817666;
}

function contactTexture(): THREE.DataTexture {
  const size = PEOPLE.contact.size;
  const rgba = new Uint8Array(size * size * 4);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((x + 0.5) / size * 2 - 1, (z + 0.5) / size * 2 - 1);
    rgba[(z * size + x) * 4 + 3] = Math.round((1 - smoothstep(0.06, 0.98, radius)) * 255);
  }
  const texture = new THREE.DataTexture(rgba, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function pedestrianSides(distance: number, end: number): { readonly near: boolean; readonly far: boolean } {
  return { near: distance < end, far: distance >= end };
}

export function pedestrianDetailEnd(detail: number): number {
  return detail >= 70 ? PEOPLE.nearMetres : PEOPLE.nearLowMetres;
}

export function pedestrianContactEnd(): number {
  return PEOPLE.shadowMetres + PEOPLE.shadowFadeMetres / 2;
}

export function buildPedestrianView(capacity: number) {
  const contactFade = createLodFade(PEOPLE.shadowFadeMetres, pedestrianContactEnd());
  const residents = new THREE.Group();
  let crowd: ReturnType<typeof createCrowd> | undefined;
  const farMat = pedestrianMaterial();

  const attachInstanceAttributes = (geometry: THREE.BufferGeometry) => {
    const bind = (key: string, size: number): THREE.InstancedBufferAttribute => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(key, attr);
      return attr;
    };
    const legs = bind('aLegs', 4);
    const arms = bind('aArms', 4);
    const look = bind('aLook', 4);
    const top = bind('aTopTint', 3);
    const bottom = bind('aBottomTint', 3);
    const skin = bind('aSkinTint', 3);
    return { legs, arms, look, top, bottom, skin };
  };

  const make = (name: string): Batch => {
    const geometry = buildPedestrianGeometry(false);
    const attrs = attachInstanceAttributes(geometry);
    const mesh = new THREE.InstancedMesh(geometry, farMat, capacity);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.layers.set(UNREFLECTED_LAYER);
    return { mesh, ...attrs, attributes: [mesh.instanceMatrix, attrs.legs, attrs.arms, attrs.look, attrs.top, attrs.bottom, attrs.skin] };
  };

  const far = make('Malibu distant pedestrians');
  let disposed = false;
  if (typeof document !== 'undefined') {
    void loadCast().then((cast) => {
      if (!disposed) crowd = createCrowd(cast, residents);
    });
  }

  const texture = contactTexture();
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, opacity: PEOPLE.contact.opacity, depthWrite: false,
    ...groundOffset('contact'),
  });
  contactFade.apply(shadowMaterial, 'near');
  const shadow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowMaterial, capacity);
  shadow.name = 'Malibu pedestrian ground contact';
  shadow.count = 0;
  shadow.visible = false;
  shadow.frustumCulled = false;
  shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadow.layers.set(UNREFLECTED_LAYER);
  const objects = [residents, far.mesh, shadow];

  const yAxis = new THREE.Vector3(0, 1, 0), xAxis = new THREE.Vector3(1, 0, 0);
  const actor = new THREE.Matrix4(), point = new THREE.Vector3(), scale = new THREE.Vector3();
  const turn = new THREE.Quaternion(), fall = new THREE.Quaternion();
  const cameraMatrix = new THREE.Matrix4(), frustum = new THREE.Frustum(), body = new THREE.Sphere(point, PEOPLE.cullRadius);
  const colour = new THREE.Color();
  const left = footPose(), right = footPose();
  const update = (attribute: THREE.InstancedBufferAttribute, count: number): void => {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  };
  const paint = (attribute: THREE.InstancedBufferAttribute, index: number, rgb: number): void => {
    colour.setHex(rgb);
    attribute.setXYZ(index, colour.r, colour.g, colour.b);
  };

  return {
    objects,
    begin(camera: THREE.Camera, x: number, z: number) {
      contactFade.follow(x, z);
      frustum.setFromProjectionMatrix(cameraMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      crowd?.begin();
      far.mesh.count = shadow.count = 0;
    },
    add(ped: CoastalPose, seed: number, time: number, pace: number, fallen: number, style: CivilianStyle, distanceSquared: number, detail: number) {
      const beach = style === 'seated' || style === 'beach';
      const seated = style === 'seated';
      const packed = Math.imul(seed + 0x521b, 0x5bd1e995) >>> 0;
      const stature = PEOPLE.poseScale[packed % PEOPLE.poseScale.length] ?? 1;
      const shoulders = PEOPLE.shoulderScale[(packed >>> 3) % PEOPLE.shoulderScale.length] ?? 1;
      const depth = PEOPLE.depths[(packed >>> 11) % PEOPLE.depths.length] ?? 1;
      const spin = ped.stride * Math.PI * 2 / GAIT.stride;
      const bob = seated ? 0 : (Math.abs(Math.sin(spin)) * GAIT.bounce - PEOPLE.strideDrop) * pace
        + PEOPLE.standingRise * (1 - pace);
      const hip = (seated ? PEOPLE.seatedHip : PEOPLE.uprightHip) + bob;
      const elevation = ped.y + (hip * (1 - fallen) + PEOPLE.downHip * fallen) * stature;
      point.set(ped.x, elevation, ped.z);
      const inView = frustum.intersectsSphere(body);
      const distance = Math.sqrt(distanceSquared);
      const sides = pedestrianSides(distance, pedestrianDetailEnd(detail));
      if (!inView) return;
      if (crowd && sides.near) {
        crowd.next(packed).pose(ped, packed, style, time, pace, fallen, distance, stature);
      } else {
        turn.setFromAxisAngle(yAxis, ped.yaw);
        turn.multiply(fall.setFromAxisAngle(xAxis, -fallen * PEOPLE.fall));
        actor.compose(point.set(ped.x, elevation, ped.z), turn, scale.set(shoulders * stature, stature, depth * stature));
        walkingFoot(ped.stride, -1, pace, bob, left);
        walkingFoot(ped.stride, 1, pace, bob, right);
        if (seated) {
          left.kneeY = 0.092; left.kneeZ = 0.417; left.y = -0.206; left.z = 0.71;
          right.kneeY = 0.025; right.kneeZ = 0.426; right.y = -0.212; right.z = 0.772;
        }
        const batch = far;
        const index = batch.mesh.count++;
        batch.mesh.setMatrixAt(index, actor);
        batch.legs.setXYZW(index, Math.atan2(-left.kneeZ, -left.kneeY), Math.atan2(left.kneeZ - left.z, left.kneeY - left.y),
          Math.atan2(-right.kneeZ, -right.kneeY), Math.atan2(right.kneeZ - right.z, right.kneeY - right.y));
        const armSwing = Math.sin(spin) * pace * PEOPLE.shoulderSwing;
        const idle = ped.waiting ? Math.sin(time * 1.15 + seed) * 0.045 : 0;
        const leftArm = seated ? -0.63 : armSwing + fallen * 0.47 + idle;
        const rightArm = seated ? -0.45 : -armSwing + fallen * 0.61 - idle;
        batch.arms.setXYZW(index, leftArm, leftArm - (seated ? 0.67 : PEOPLE.restingElbow),
          rightArm, rightArm - (seated ? 0.76 : PEOPLE.restingElbow));
        const gaze = ped.waiting ? Math.sin(time * 1.1 + (packed & 63)) * PEOPLE.waitLook : armSwing * 0.12;
        batch.look.setXYZW(index, gaze, beach ? 1 : 0, (packed & 255) / 255, (packed >>> 23) / 511);
        paint(batch.top, index, tintAt(beach ? PEOPLE.beach : PEOPLE.jackets, packed >>> 8));
        paint(batch.bottom, index, tintAt(beach ? PEOPLE.shorts : PEOPLE.trousers, packed >>> 17));
        paint(batch.skin, index, tintAt(PEOPLE.skin, packed >>> 5));
      }
      if (distance < pedestrianContactEnd()) {
        const { width, depth: length, lift } = PEOPLE.contact;
        turn.setFromAxisAngle(yAxis, ped.yaw);
        scale.set(width * stature, 1, (length + 0.49 * fallen) * stature);
        shadow.setMatrixAt(shadow.count++, actor.compose(point.set(ped.x, ped.y + lift, ped.z), turn, scale));
      }
    },
    finish() {
      crowd?.finish();
      far.mesh.visible = far.mesh.count > 0;
      if (far.mesh.visible) for (const attribute of far.attributes) update(attribute, far.mesh.count);
      shadow.visible = shadow.count > 0;
      if (shadow.visible) update(shadow.instanceMatrix, shadow.count);
    },
    dispose() {
      disposed = true;
      crowd?.dispose();
      for (const object of [far.mesh, shadow]) {
        object.geometry.dispose();
        object.dispose();
      }
      farMat.dispose();
      shadowMaterial.dispose();
      texture.dispose();
    },
  };
}
