import { groundOffset } from '../ground-layers.ts';
import * as THREE from 'three';
import { skinTone } from '../../character/appearance.ts';
import { createCrowd, loadCast, shirtTint, trouserTint, type CivilianStyle } from './civilian.ts';
import { whenBootSettled } from '../../boot-gate.ts';
import { smoothstep } from '../../../sim/math.ts';
import { createLodFade } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { CoastalPose } from './coastal-people.ts';
import { CABIN } from '../../character/cabin-pose.ts';
import type { NpcProfile } from './npc-profiles.ts';
import { pedestrianMaterial } from './pedestrian-material.ts';
import { buildPedestrianGeometry } from './pedestrian-mesh.ts';
import { crowdSampler, GAIT } from './town-gait.ts';

const PEOPLE = {
  nearMetres: 78,
  nearLowMetres: 58,
  driverMetres: 34,
  driverShin: -1.15,
  shadowMetres: 54,
  shadowFadeMetres: 6,
  cullRadius: 1.12,
  uprightHip: GAIT.hipHeight,
  seatedHip: 0.27,
  downHip: 0.205,
  fall: 1.48,
  strideDrop: 0.011,
  standingRise: 0.004,
  waitLook: 0.42,
  poseScale: [1.0, 0.96, 1.045, 0.98, 1.02],
  shoulderScale: [0.95, 1.03, 1.07, 0.97, 1.01],
  depths: [0.97, 1.03, 1.06, 0.96, 1.01],
  untexturedSkin: 0xd7a887, untexturedDenim: 0x645f61,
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
    void whenBootSettled().then(() => (disposed ? null : loadCast())).then((cast) => {
      if (cast && !disposed) crowd = createCrowd(cast, residents);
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
  const complexion = new THREE.Color(PEOPLE.untexturedSkin), denim = new THREE.Color(PEOPLE.untexturedDenim);
  const samplePose = crowdSampler();
  const update = (attribute: THREE.InstancedBufferAttribute, count: number): void => {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  };
  const paint = (attribute: THREE.InstancedBufferAttribute, index: number, rgb: number, base?: THREE.Color): void => {
    colour.setHex(rgb);
    if (base) colour.multiply(base);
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
    add(
      ped: CoastalPose,
      seed: number,
      time: number,
      pace: number,
      fallen: number,
      style: CivilianStyle,
      distanceSquared: number,
      detail: number,
      flinch = 0,
      profile?: NpcProfile,
      leashHandOut?: THREE.Vector3,
    ) {
      const beach = style === 'seated' || style === 'beach' || profile?.neighborhood === 'beach';
      const driving = style === 'driver';
      const seated = style === 'seated' || driving;
      const packed = Math.imul(seed + 0x521b, 0x5bd1e995) >>> 0;
      const stature = profile?.stature ?? (PEOPLE.poseScale[packed % PEOPLE.poseScale.length] ?? 1);
      const shoulders = PEOPLE.shoulderScale[(packed >>> 3) % PEOPLE.shoulderScale.length] ?? 1;
      const depth = PEOPLE.depths[(packed >>> 11) % PEOPLE.depths.length] ?? 1;
      const pose = samplePose(ped.stride / stature, packed, pace, seated, time);
      const bob = seated ? 0 : pose.rise - PEOPLE.strideDrop * pace + PEOPLE.standingRise * (1 - pace);
      const hip = (seated ? PEOPLE.seatedHip : PEOPLE.uprightHip) + bob;
      const elevation = ped.y + (driving ? CABIN.hipHeight : (hip * (1 - fallen) + PEOPLE.downHip * fallen) * stature);
      const across = driving ? CABIN.wheelX : 0, ahead = driving ? CABIN.hipZ : 0;
      const sine = Math.sin(ped.yaw), cosine = Math.cos(ped.yaw);
      const placeX = ped.x + across * cosine + ahead * sine, placeZ = ped.z - across * sine + ahead * cosine;
      point.set(placeX, elevation, placeZ);
      const inView = frustum.intersectsSphere(body);
      const distance = Math.sqrt(distanceSquared);
      const sides = pedestrianSides(distance, driving ? PEOPLE.driverMetres : pedestrianDetailEnd(detail));
      if (!inView) return false;
      if (crowd && sides.near) {
        const actor = crowd.next(packed, profile?.gender);
        actor.pose(ped, packed, style, time, pace, fallen, distance, stature, flinch, profile);
        if (leashHandOut) actor.handWorld(leashHandOut);
      } else {
        turn.setFromAxisAngle(yAxis, ped.yaw);
        turn.multiply(fall.setFromAxisAngle(xAxis, -fallen * PEOPLE.fall - flinch * 0.18));
        const size = driving ? CABIN.bodyScale : stature;
        actor.compose(point.set(placeX, elevation, placeZ), turn, scale.set(shoulders * size, size, depth * size));
        const batch = far;
        const index = batch.mesh.count++;
        batch.mesh.setMatrixAt(index, actor);
        batch.legs.setXYZW(index, pose.thighL, driving ? PEOPLE.driverShin : pose.shinL, pose.thighR, driving ? PEOPLE.driverShin : pose.shinR);
        const idle = ped.waiting ? Math.sin(time * 1.15 + seed) * 0.045 : 0;
        const left = fallen * 0.47 + idle, right = fallen * 0.61 - idle;
        batch.arms.setXYZW(index, pose.armL + left, pose.elbowL + left, pose.armR + right, pose.elbowR + right);
        const gaze = ped.waiting ? Math.sin(time * 1.1 + (packed & 63)) * PEOPLE.waitLook : pose.armL * 0.12;
        batch.look.setXYZW(index, gaze, beach ? 1 : 0, (packed & 255) / 255, (packed >>> 23) / 511);
        paint(batch.top, index, profile ? profile.shirtHex : shirtTint(style, packed));
        paint(batch.bottom, index, profile ? profile.trouserHex : trouserTint(style, packed), style === 'doctor' || style === 'nurse' || profile ? undefined : denim);
        paint(batch.skin, index, skinTone(packed), complexion);
        if (leashHandOut) {
          leashHandOut.set(ped.x - cosine * 0.25 * stature + sine * 0.26 * stature, ped.y + 0.84 * stature, ped.z + sine * 0.25 * stature + cosine * 0.26 * stature);
        }
      }
      if (!driving && distance < pedestrianContactEnd()) {
        const { width, depth: length, lift } = PEOPLE.contact;
        turn.setFromAxisAngle(yAxis, ped.yaw);
        scale.set(width * stature, 1, (length + 0.49 * fallen) * stature);
        shadow.setMatrixAt(shadow.count++, actor.compose(point.set(ped.x, ped.y + lift, ped.z), turn, scale));
      }
      return true;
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
