import { groundOffset } from '../ground-layers.ts';
import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import { createLodFade, type LodSide } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { CoastalPose } from './coastal-people.ts';
import { pedestrianMaterial } from './pedestrian-material.ts';
import { buildPedestrianGeometry } from './pedestrian-mesh.ts';
import { footPose, GAIT, walkingFoot } from './town-gait.ts';

type VisitorStyle = 'street' | 'beach' | 'seated' | 'balcony';

const PEOPLE = {
  nearMetres: 34,
  nearLowMetres: 22,
  shadowMetres: 43,
  lodFadeMetres: 8,
  shadowFadeMetres: 6,
  cullRadius: 1.08,
  uprightHip: GAIT.hipHeight,
  seatedHip: 0.27,
  downHip: 0.205,
  fall: 1.48,
  shoulderSwing: 0.38,
  restingElbow: 0.17,
  strideDrop: 0.013,
  standingRise: 0.023,
  waitLook: 0.57,
  poseScale: [1, 0.94, 1.059, 0.97, 1.019],
  shoulderScale: [0.91, 1.034, 1.09, 0.955, 1.006],
  depths: [0.96, 1.035, 1.09, 0.94, 1.014],
  skin: [0xc08f6e, 0x704633, 0xcfa685, 0xa57455, 0x976149, 0xd8a98b],
  jackets: [0x5e7275, 0x75493e, 0x69704d, 0x404e62, 0x8f8272, 0x635664, 0x996955],
  beach: [0xaca488, 0x5b8590, 0x827464, 0x9d705d, 0xc0b8a6, 0x616f60, 0x748091],
  trousers: [0x525964, 0x55564e, 0x343d45, 0x636256, 0x4e5752, 0x3d3f43],
  shorts: [0x6c7777, 0x86795f, 0x56606b, 0x806a5d, 0x625e55],
  contact: { size: 16, opacity: 0.38, lift: 0.009, width: 0.78, depth: 0.84 },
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

export function pedestrianSides(distance: number, low: number, high = low): { readonly near: boolean; readonly far: boolean } {
  return { near: distance < high, far: distance >= low - PEOPLE.lodFadeMetres };
}

export function pedestrianDetailEnd(detail: number): number {
  return (detail >= 70 ? PEOPLE.nearMetres : PEOPLE.nearLowMetres) + PEOPLE.lodFadeMetres / 2;
}

export function pedestrianContactEnd(): number {
  return PEOPLE.shadowMetres + PEOPLE.shadowFadeMetres / 2;
}

export function buildPedestrianView(capacity: number) {
  const bodyFade = createLodFade(PEOPLE.lodFadeMetres, pedestrianDetailEnd(0));
  const contactFade = createLodFade(PEOPLE.shadowFadeMetres, pedestrianContactEnd());
  const materials: Record<LodSide, THREE.MeshStandardMaterial> = { near: pedestrianMaterial(), far: pedestrianMaterial() };
  bodyFade.apply(materials.near, 'near');
  bodyFade.apply(materials.far, 'far');
  const make = (detailed: boolean, name: string): Batch => {
    const geometry = buildPedestrianGeometry(detailed);
    const attribute = (key: string, size: number): THREE.InstancedBufferAttribute => {
      const value = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(key, value);
      return value;
    };
    const legs = attribute('aLegs', 4), arms = attribute('aArms', 4), look = attribute('aLook', 4);
    const top = attribute('aTopTint', 3), bottom = attribute('aBottomTint', 3), skin = attribute('aSkinTint', 3);
    const mesh = new THREE.InstancedMesh(geometry, materials[detailed ? 'near' : 'far'], capacity);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.layers.set(UNREFLECTED_LAYER);
    return { mesh, legs, arms, look, top, bottom, skin, attributes: [mesh.instanceMatrix, legs, arms, look, top, bottom, skin] };
  };
  const near = make(true, 'Malibu pedestrian near mesh'), far = make(false, 'Malibu pedestrian far mesh');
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
  const objects = [near.mesh, far.mesh, shadow];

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
      bodyFade.follow(x, z);
      contactFade.follow(x, z);
      frustum.setFromProjectionMatrix(cameraMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const object of objects) object.count = 0;
    },
    add(ped: CoastalPose, seed: number, time: number, pace: number, fallen: number, style: VisitorStyle, distanceSquared: number, detail: number) {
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
      if (!frustum.intersectsSphere(body)) return;
      bodyFade.setEnds(pedestrianDetailEnd(detail));
      const distance = Math.sqrt(distanceSquared);
      const sides = pedestrianSides(distance, bodyFade.extent.low.x, bodyFade.extent.high.x);
      turn.setFromAxisAngle(yAxis, ped.yaw);
      turn.multiply(fall.setFromAxisAngle(xAxis, -fallen * PEOPLE.fall));
      actor.compose(point.set(ped.x, elevation, ped.z), turn, scale.set(shoulders * stature, stature, depth * stature));
      walkingFoot(ped.stride, -1, pace, bob, left);
      walkingFoot(ped.stride, 1, pace, bob, right);
      if (seated) {
        left.kneeY = 0.092; left.kneeZ = 0.417; left.y = -0.206; left.z = 0.71;
        right.kneeY = 0.025; right.kneeZ = 0.426; right.y = -0.212; right.z = 0.772;
      }
      const write = (batch: Batch): void => {
        const index = batch.mesh.count++;
        batch.mesh.setMatrixAt(index, actor);
        batch.legs.setXYZW(index, Math.atan2(-left.kneeZ, -left.kneeY), Math.atan2(left.kneeZ - left.z, left.kneeY - left.y),
          Math.atan2(-right.kneeZ, -right.kneeY), Math.atan2(right.kneeZ - right.z, right.kneeY - right.y));
        const armSwing = Math.sin(spin) * pace * PEOPLE.shoulderSwing;
        const idle = ped.waiting ? Math.sin(time * 1.46 + seed) * 0.07 : 0;
        const leftArm = seated ? -0.63 : armSwing + fallen * 0.47 + idle;
        const rightArm = seated ? -0.45 : -armSwing + fallen * 0.61 - idle;
        batch.arms.setXYZW(index, leftArm, leftArm - (seated ? 0.67 : PEOPLE.restingElbow),
          rightArm, rightArm - (seated ? 0.76 : PEOPLE.restingElbow));
        const gaze = ped.waiting ? Math.sin(time * 1.45 + (packed & 63)) * PEOPLE.waitLook : armSwing * 0.14;
        batch.look.setXYZW(index, gaze, beach ? 1 : 0, (packed & 255) / 255, (packed >>> 23) / 511);
        paint(batch.top, index, tintAt(beach ? PEOPLE.beach : PEOPLE.jackets, packed >>> 8));
        paint(batch.bottom, index, tintAt(beach ? PEOPLE.shorts : PEOPLE.trousers, packed >>> 17));
        paint(batch.skin, index, tintAt(PEOPLE.skin, packed >>> 5));
      };
      if (sides.near) write(near);
      if (sides.far) write(far);
      if (distance < pedestrianContactEnd()) {
        const { width, depth: length, lift } = PEOPLE.contact;
        turn.setFromAxisAngle(yAxis, ped.yaw);
        scale.set(width * stature, 1, (length + 0.49 * fallen) * stature);
        shadow.setMatrixAt(shadow.count++, actor.compose(point.set(ped.x, ped.y + lift, ped.z), turn, scale));
      }
    },
    finish() {
      for (const batch of [near, far]) {
        batch.mesh.visible = batch.mesh.count > 0;
        if (!batch.mesh.visible) continue;
        for (const attribute of batch.attributes) update(attribute, batch.mesh.count);
      }
      shadow.visible = shadow.count > 0;
      if (shadow.visible) update(shadow.instanceMatrix, shadow.count);
    },
    dispose() {
      for (const object of objects) {
        object.geometry.dispose();
        object.dispose();
      }
      materials.near.dispose();
      materials.far.dispose();
      shadowMaterial.dispose();
      texture.dispose();
    },
  };
}
