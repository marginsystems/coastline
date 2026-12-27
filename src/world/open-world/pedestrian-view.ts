import { groundOffset } from '../ground-layers.ts';
import * as THREE from 'three';
import { skinTone } from '../../character/appearance.ts';
import { createCrowd, loadCast, shirtTint, trouserTint, type CivilianStyle } from './civilian.ts';
import { whenPeopleMayLoad } from '../../boot-gate.ts';
import { smoothstep } from '../../../sim/math.ts';
import { vehicleSeatLayout } from '../../../sim/vehicle-catalog.ts';
import { createLodFade } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { accessorySamples } from './citizen-accessories.ts';
import type { CoastalPose } from './coastal-people.ts';
import type { GroundContact } from './dog-view.ts';
import type { Physics } from '../../../sim/physics.ts';
import type { GroundProbe } from '../../character/foot-plant.ts';
import { CABIN } from '../../character/cabin-pose.ts';
import { pedestrianMaterial } from './pedestrian-material.ts';
import { buildPedestrianGeometry } from './pedestrian-mesh.ts';
import { PED_RAGDOLL, type PedestrianFallState } from './pedestrian-ragdoll.ts';
import { crowdSampler, GAIT } from './town-gait.ts';

const PEOPLE = {
  nearMetres: 44,
  nearLowMetres: 32,
  driverMetres: 20,
  maxNearSkinned: 12,
  maxNearDrivers: 4,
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
  readonly kit: THREE.InstancedBufferAttribute;
  readonly attributes: readonly THREE.InstancedBufferAttribute[];
}

interface QueuedPed extends CoastalPose {
  seed: number;
  packed: number;
  time: number;
  pace: number;
  fallen: number;
  style: CivilianStyle;
  distanceSquared: number;
  distance: number;
  flinch: number;
  stature: number;
  shoulders: number;
  depth: number;
  elevation: number;
  placeX: number;
  placeZ: number;
  wantNear: boolean;
  useCrowd: boolean;
  allowRagdoll: boolean;
  hasFall: boolean;
  fallData: { vx: number; vy: number; vz: number; spin: number; down: number; duration: number; groundY: number };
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

export function selectNearCrowdIndices(
  entries: readonly { readonly distanceSquared: number; readonly driving: boolean; readonly wantNear: boolean }[],
  count: number,
  maxTotal: number = PEOPLE.maxNearSkinned,
  maxDrivers: number = PEOPLE.maxNearDrivers,
): number[] {
  const candidates: number[] = [];
  for (let i = 0; i < count; i++) {
    if (entries[i]?.wantNear) candidates.push(i);
  }
  candidates.sort((a, b) => (entries[a]?.distanceSquared ?? 0) - (entries[b]?.distanceSquared ?? 0));
  const selected: number[] = [];
  let drivers = 0;
  for (const idx of candidates) {
    if (selected.length >= maxTotal) break;
    const item = entries[idx];
    if (!item) continue;
    if (item.driving) {
      if (drivers >= maxDrivers) continue;
      drivers++;
    }
    selected.push(idx);
  }
  return selected;
}

export function buildPedestrianView(capacity: number, prepare?: (object: THREE.Object3D) => Promise<void>) {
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
    const kit = bind('aKit', 4);
    return { legs, arms, look, top, bottom, skin, kit };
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
    return { mesh, ...attrs, attributes: [mesh.instanceMatrix, attrs.legs, attrs.arms, attrs.look, attrs.top, attrs.bottom, attrs.skin, attrs.kit] };
  };

  const far = make('Malibu distant pedestrians');
  let disposed = false;
  if (typeof document !== 'undefined') {
    void whenPeopleMayLoad().then(() => (disposed ? null : loadCast())).then((cast) => {
      if (!cast || disposed) return;
      crowd = createCrowd(cast, residents);
      if (!prepare) return;
      crowd.rehearse();
      void prepare(residents).catch((error: unknown) => console.error(error));
      void prepare(accessorySamples());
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
  const cabin = new THREE.Euler(0, 0, 0, 'YXZ');
  const cameraMatrix = new THREE.Matrix4(), frustum = new THREE.Frustum(), body = new THREE.Sphere(point, PEOPLE.cullRadius);
  const colour = new THREE.Color();
  const complexion = new THREE.Color(PEOPLE.untexturedSkin), denim = new THREE.Color(PEOPLE.untexturedDenim);
  const samplePose = crowdSampler();
  const queued: QueuedPed[] = [];
  const nearCandidates: number[] = [];
  let queuedCount = 0;
  let frameDt = 1 / 60;
  let frameGround: GroundProbe | null = null;
  let framePhysics: Physics | null = null;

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
    begin(camera: THREE.Camera, x: number, z: number, dt = 1 / 60, ground: GroundProbe | null = null, physics: Physics | null = null) {
      contactFade.follow(x, z);
      frustum.setFromProjectionMatrix(cameraMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      crowd?.begin();
      far.mesh.count = shadow.count = 0;
      queuedCount = 0;
      frameDt = dt;
      frameGround = ground;
      framePhysics = physics;
    },
    add(ped: CoastalPose, seed: number, time: number, pace: number, fallen: number, style: CivilianStyle, distanceSquared: number, detail: number, flinch = 0) {
      if (queuedCount >= capacity) return;
      const driving = style === 'driver';
      const seated = style === 'seated' || driving;
      const packed = Math.imul(seed + 0x521b, 0x5bd1e995) >>> 0;
      const stature = ped.look?.stature ?? PEOPLE.poseScale[packed % PEOPLE.poseScale.length] ?? 1;
      const shoulders = PEOPLE.shoulderScale[(packed >>> 3) % PEOPLE.shoulderScale.length] ?? 1;
      const depth = PEOPLE.depths[(packed >>> 11) % PEOPLE.depths.length] ?? 1;
      const hip = seated ? PEOPLE.seatedHip : PEOPLE.uprightHip;
      if (driving) {
        const seat = vehicleSeatLayout(ped.vehicleKind ?? 'sedan');
        turn.setFromEuler(cabin.set(ped.pitch ?? 0, ped.yaw, ped.roll ?? 0));
        point.set(seat.seatX, seat.hipHeight, seat.hipZ).applyQuaternion(turn);
        point.x += ped.x; point.y += ped.y; point.z += ped.z;
      } else point.set(ped.x, ped.y + (hip * (1 - fallen) + PEOPLE.downHip * fallen) * stature, ped.z);
      if (!frustum.intersectsSphere(body)) return;
      const distance = Math.sqrt(distanceSquared);
      const wantNear = Boolean(crowd) && pedestrianSides(distance, driving ? PEOPLE.driverMetres : pedestrianDetailEnd(detail)).near;
      let slot = queued[queuedCount];
      if (!slot) {
        slot = {
          x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false,
          seed: 0, packed: 0, time: 0, pace: 0, fallen: 0, style: 'street',
          distanceSquared: 0, distance: 0, flinch: 0, stature: 1, shoulders: 1, depth: 1,
          elevation: 0, placeX: 0, placeZ: 0, wantNear: false, useCrowd: false, allowRagdoll: false,
          hasFall: false,
          fallData: { vx: 0, vy: 0, vz: 0, spin: 0, down: 0, duration: 0, groundY: 0 },
        };
        queued[queuedCount] = slot;
      }
      slot.x = ped.x;
      slot.y = ped.y;
      slot.z = ped.z;
      slot.yaw = ped.yaw;
      slot.stride = ped.stride;
      slot.walking = ped.walking;
      slot.waiting = ped.waiting;
      slot.vehicleKind = ped.vehicleKind;
      slot.pitch = ped.pitch;
      slot.roll = ped.roll;
      slot.look = ped.look;
      slot.accessory = ped.accessory;
      slot.dog = ped.dog;
      slot.action = ped.action;
      slot.seed = seed;
      slot.packed = packed;
      slot.time = time;
      slot.pace = pace;
      slot.fallen = fallen;
      slot.style = style;
      slot.distanceSquared = distanceSquared;
      slot.distance = distance;
      slot.flinch = flinch;
      slot.stature = stature;
      slot.shoulders = shoulders;
      slot.depth = depth;
      slot.elevation = point.y;
      slot.placeX = point.x;
      slot.placeZ = point.z;
      slot.wantNear = wantNear;
      slot.useCrowd = false;
      slot.allowRagdoll = false;
      if (ped.fall && ped.fall.down > 0) {
        slot.hasFall = true;
        slot.fallData.vx = ped.fall.vx;
        slot.fallData.vy = ped.fall.vy;
        slot.fallData.vz = ped.fall.vz;
        slot.fallData.spin = ped.fall.spin;
        slot.fallData.down = ped.fall.down;
        slot.fallData.duration = ped.fall.duration;
        slot.fallData.groundY = ped.fall.groundY;
        slot.fall = slot.fallData;
      } else {
        slot.hasFall = false;
        slot.fall = undefined;
      }
      queuedCount++;
    },
    finish(company?: (contact: GroundContact) => void) {
      if (crowd && queuedCount > 0) {
        nearCandidates.length = 0;
        for (let i = 0; i < queuedCount; i++) {
          if (queued[i]?.wantNear) nearCandidates.push(i);
        }
        const priorityOf = (idx: number): number => {
          const q = queued[idx];
          if (!q) return Infinity;
          return q.hasFall ? q.distanceSquared - 1e7 : q.distanceSquared;
        };
        for (let i = 1; i < nearCandidates.length; i++) {
          const key = nearCandidates[i] ?? 0;
          const keyPri = priorityOf(key);
          let j = i - 1;
          while (j >= 0 && priorityOf(nearCandidates[j] ?? 0) > keyPri) {
            nearCandidates[j + 1] = nearCandidates[j] ?? 0;
            j--;
          }
          nearCandidates[j + 1] = key;
        }
        let usedTotal = 0;
        let usedDrivers = 0;
        let activeRagdolls = 0;
        for (let i = 0; i < nearCandidates.length; i++) {
          if (usedTotal >= PEOPLE.maxNearSkinned) break;
          const slot = queued[nearCandidates[i] ?? 0];
          if (!slot) continue;
          if (slot.style === 'driver') {
            if (usedDrivers >= PEOPLE.maxNearDrivers) continue;
            usedDrivers++;
          }
          slot.useCrowd = true;
          if (slot.hasFall && activeRagdolls < PED_RAGDOLL.maxActive) {
            slot.allowRagdoll = true;
            activeRagdolls++;
          }
          usedTotal++;
        }
      }
      const contactEnd = pedestrianContactEnd();
      for (let i = 0; i < queuedCount; i++) {
        const entry = queued[i];
        if (!entry) continue;
        const driving = entry.style === 'driver';
        if (entry.useCrowd && crowd) {
          crowd.next(entry.packed, entry.look?.body).pose(
            entry, entry.packed, entry.style, entry.time, entry.pace, entry.fallen, entry.distance, entry.stature, entry.flinch,
            frameDt, frameGround, framePhysics, entry.allowRagdoll,
          );
        } else if (far.mesh.count < capacity) {
          const beach = entry.style === 'seated' || entry.style === 'beach';
          const seated = entry.style === 'seated' || driving;
          const pose = samplePose(entry.stride / entry.stature, entry.packed, entry.pace, seated, entry.time);
          const bob = seated ? 0 : pose.rise - PEOPLE.strideDrop * entry.pace + PEOPLE.standingRise * (1 - entry.pace);
          const elevation = driving
            ? entry.elevation
            : entry.y + (((seated ? PEOPLE.seatedHip : PEOPLE.uprightHip) + bob) * (1 - entry.fallen) + PEOPLE.downHip * entry.fallen) * entry.stature;
          if (driving) turn.setFromEuler(cabin.set(entry.pitch ?? 0, entry.yaw, entry.roll ?? 0));
          else turn.setFromAxisAngle(yAxis, entry.yaw);
          turn.multiply(fall.setFromAxisAngle(xAxis, -entry.fallen * PEOPLE.fall - entry.flinch * 0.18));
          const size = driving ? CABIN.bodyScale : entry.stature;
          actor.compose(point.set(entry.placeX, elevation, entry.placeZ), turn, scale.set(entry.shoulders * size, size, entry.depth * size));
          const index = far.mesh.count++;
          far.mesh.setMatrixAt(index, actor);
          far.legs.setXYZW(index, pose.thighL, driving ? PEOPLE.driverShin : pose.shinL, pose.thighR, driving ? PEOPLE.driverShin : pose.shinR);
          const idle = entry.waiting ? Math.sin(entry.time * 1.15 + entry.seed) * 0.045 : 0;
          const left = entry.fallen * 0.47 + idle, right = entry.fallen * 0.61 - idle;
          far.arms.setXYZW(index, pose.armL + left, pose.elbowL + left, pose.armR + right, pose.elbowR + right);
          const gaze = entry.waiting ? Math.sin(entry.time * 1.1 + (entry.packed & 63)) * PEOPLE.waitLook : pose.armL * 0.12;
          far.look.setXYZW(index, gaze, beach ? 1 : 0, (entry.packed & 255) / 255, (entry.packed >>> 23) / 511);
          paint(far.top, index, shirtTint(entry.style, entry.packed, entry.look));
          paint(far.bottom, index, trouserTint(entry.style, entry.packed, entry.look), entry.style === 'doctor' || entry.style === 'nurse' ? undefined : denim);
          paint(far.skin, index, skinTone(entry.packed), complexion);
          const { accessory } = entry;
          far.kit.setXYZW(index, accessory === 'cap' ? 1 : accessory === 'sunhat' ? 2 : 0, accessory === 'sunglasses' ? 1 : 0, entry.look?.age === 'elder' ? 1 : 0, accessory === 'backpack' ? 1 : 0);
        }
        if (!driving && entry.distance < contactEnd && shadow.count < capacity) {
          const { width, depth: length, lift } = PEOPLE.contact;
          turn.setFromAxisAngle(yAxis, entry.yaw);
          scale.set(width * entry.stature, 1, (length + 0.49 * entry.fallen) * entry.stature);
          shadow.setMatrixAt(shadow.count++, actor.compose(point.set(entry.x, entry.y + lift, entry.z), turn, scale));
        }
      }
      company?.((x, y, z, yaw, width, length) => {
        if (shadow.count >= capacity) return;
        turn.setFromAxisAngle(yAxis, yaw);
        shadow.setMatrixAt(shadow.count++, actor.compose(point.set(x, y + PEOPLE.contact.lift, z), turn, scale.set(width, 1, length)));
      });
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
