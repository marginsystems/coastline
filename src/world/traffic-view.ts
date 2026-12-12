import { groundOffset } from './ground-layers.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { baseOf, poseAt, vec, type Pose } from '../../sim/body.ts';
import { frameAlong, type Track, type TrackFrame } from '../../sim/track.ts';
import { TRAFFIC, type Traffic, type VehicleKind } from '../../sim/traffic.ts';
import { trafficTailpipe, type OfferExhaust, type Tailpipe } from '../fx/near-exhaust.ts';
import { loadCoastReflectionMap, vehicleReflections } from '../render/coast-reflections.ts';
import { HEADLIGHT_DAY, headlightShare } from '../render/headlight-daylight.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { contactShadowTexture, headlightBeamTexture, radialGlowTexture } from './textures.ts';
import { TRAFFIC_LAMPS, type TrafficLamps, type TrafficModelName } from './traffic-lamps.ts';
import { TRAFFIC_FINISH, tuneTrafficMaterial } from './traffic-materials.ts';

export const TRAFFIC_LOOK = {
  directory: 'models/traffic',
  models: {
    car: ['sedan', 'wagon', 'hatch', 'pickup', 'taxi', 'police', 'compact'],
    van: ['van', 'ambulance'],
    truck: ['truck'],
    bus: ['bus'],
  },
  paints: [
    0xdadcd8, 0xa8aeb5, 0x4b515a, 0x181b20, 0x1b3358, 0x264b6e,
    0x203c32, 0x7b181c, 0xa48d68, 0x5c6d7e, 0x7a482c, 0x353942,
  ],
  shadowHeight: 0.004,
  shadowScaleWidth: 1.24,
  shadowScaleLength: 1.12,
  shadowOpacity: 0.84,
  beamHeight: 0.005,
  beamWidth: 5.4,
  beamLength: 14,
  beamOpacity: 0.16,
  beamColour: [1, 0.93, 0.82],
  headLampColour: [1.18, 1.08, 0.90],
  headDayScale: 0.32,
  tailIdleColour: [0.82, 0.036, 0.016],
  tailBrakeColour: [2.15, 0.075, 0.028],
  tailBrakeScale: 1.18,
  strobeHz: 6.5,
  strobeRed: [3.2, 0.13, 0.1],
  strobeBlue: [0.14, 0.59, 3.4],
  strobeRest: 0.14,
  strobePhaseByPalette: 0.37,
  brakeDivePitch: 0.024,
  steerRollFactor: 0.16,
} as const;

const SIDES: readonly number[] = [-1, 1];

export function trafficGroundYaw(trackYaw: number, direction: number, steerYaw: number): number {
  return trackYaw + (direction < 0 ? Math.PI : 0) + steerYaw;
}

export function shouldUploadInstances(count: number, previousCount: number): boolean {
  return count > 0 || previousCount > 0;
}

export interface TrafficView {
  readonly group: THREE.Group;
  readonly glass: readonly THREE.Object3D[];
  readonly overlays: readonly THREE.Object3D[];
  update(traffic: Traffic, track: Track, alpha: number, seconds?: number, exhaust?: OfferExhaust): void;
  setEnvironmentLight?(intensity: number): void;
  setDaylight?(day: number): void;
}

interface VehicleModel {
  readonly lamps: TrafficLamps;
  readonly halfWidth: number;
  readonly frontZ: number;
  readonly rearZ: number;
  readonly pipe: Tailpipe;
  readonly parts: THREE.InstancedMesh[];
  painted: THREE.InstancedMesh | null;
  count: number;
  previousCount: number;
}

function partsByMaterial(scene: THREE.Object3D): { merged: Map<THREE.Material, THREE.BufferGeometry>; bounds: THREE.Box3 } {
  scene.updateMatrixWorld(true);
  const pieces = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const bounds = new THREE.Box3();
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const material: THREE.Material | undefined = Array.isArray(child.material) ? child.material[0] : child.material;
    if (!material) return;
    const piece: THREE.BufferGeometry = child.geometry.clone().applyMatrix4(child.matrixWorld);
    piece.computeBoundingBox();
    if (piece.boundingBox) bounds.union(piece.boundingBox);
    const list = pieces.get(material) ?? [];
    list.push(piece);
    pieces.set(material, list);
  });
  const merged = new Map<THREE.Material, THREE.BufferGeometry>();
  for (const [material, list] of pieces) {
    const geometry = list.length === 1 && list[0] ? list[0] : mergeGeometries(list);
    if (geometry) merged.set(material, geometry);
  }
  return { merged, bounds };
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, TRAFFIC.count);
  const shadowed = material.name !== TRAFFIC_FINISH.glass && material.name !== TRAFFIC_FINISH.interior;
  mesh.castShadow = shadowed;
  mesh.receiveShadow = shadowed;
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

export async function loadTrafficView(coastReflections = false): Promise<TrafficView> {
  const coastMap = coastReflections ? loadCoastReflectionMap() : null;
  const group = new THREE.Group();
  const loader = new GLTFLoader();
  const kinds: VehicleKind[] = ['car', 'van', 'truck', 'bus'];
  const looks = new Map<VehicleKind, VehicleModel[]>();
  const glass: THREE.Object3D[] = [];
  const overlays: THREE.Object3D[] = [];
  const finishes: { material: THREE.MeshStandardMaterial; strength: number }[] = [];
  const files = await Promise.all(kinds.map((kind) => Promise.all(TRAFFIC_LOOK.models[kind].map((name: TrafficModelName) => loader.loadAsync(`${TRAFFIC_LOOK.directory}/${name}.glb`).then((gltf) => ({ name, gltf }))))));
  for (const [at, kind] of kinds.entries()) {
    const loaded = files[at] ?? [];
    looks.set(kind, loaded.map(({ name, gltf }) => {
      const { merged, bounds } = partsByMaterial(gltf.scene);
      const halfWidth = Math.max(0.75, (bounds.max.x - bounds.min.x) / 2);
      const frontZ = Math.max(1.5, bounds.max.z);
      const rearZ = Math.min(-1.5, bounds.min.z);
      const model: VehicleModel = { lamps: TRAFFIC_LAMPS[name], halfWidth, frontZ, rearZ, pipe: trafficTailpipe(halfWidth, rearZ), parts: [], painted: null, count: 0, previousCount: 0 };
      for (const [material, geometry] of merged) {
        if (material.name === TRAFFIC_FINISH.interior) {
          geometry.dispose();
          continue;
        }
        const finish = tuneTrafficMaterial(material);
        if (finish.strength > 0 && material instanceof THREE.MeshStandardMaterial) finishes.push({ material, strength: finish.strength });
        const mesh = instanced(geometry, material);
        if (finish.painted) model.painted = mesh;
        if (material.name === TRAFFIC_FINISH.glass) glass.push(mesh);
        model.parts.push(mesh);
        group.add(mesh);
      }
      return model;
    }));
  }

  const setEnvironmentLight = coastMap ? vehicleReflections(coastMap, finishes).setEnvironmentLight : null;
  const maxLights = TRAFFIC.count * 2;
  const maxStrobes = maxLights * 2;
  const shadowMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: TRAFFIC_LOOK.shadowOpacity, depthWrite: false, ...groundOffset('contact') }),
    TRAFFIC.count,
  );
  const beamMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(TRAFFIC_LOOK.beamWidth, TRAFFIC_LOOK.beamLength).rotateX(-Math.PI / 2).rotateY(Math.PI),
    new THREE.MeshBasicMaterial({ map: headlightBeamTexture(), color: new THREE.Color().setRGB(...TRAFFIC_LOOK.beamColour), transparent: true, opacity: TRAFFIC_LOOK.beamOpacity, blending: THREE.AdditiveBlending, depthWrite: false, ...groundOffset('contact') }),
    TRAFFIC.count,
  );
  const glowMap = radialGlowTexture();
  const lampGeometry = new THREE.PlaneGeometry(1, 1);
  const beamMaterial = beamMesh.material;
  const headLampMaterial = new THREE.MeshBasicMaterial({ map: glowMap, color: new THREE.Color().setRGB(...TRAFFIC_LOOK.headLampColour), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const headLampMesh = new THREE.InstancedMesh(lampGeometry, headLampMaterial, maxLights);
  const tailLampMesh = new THREE.InstancedMesh(
    lampGeometry,
    new THREE.MeshBasicMaterial({ map: glowMap, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    maxLights,
  );
  const strobeMesh = new THREE.InstancedMesh(
    lampGeometry,
    new THREE.MeshBasicMaterial({ map: glowMap, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    maxStrobes,
  );
  for (const overlay of [shadowMesh, beamMesh, headLampMesh, tailLampMesh, strobeMesh]) {
    overlay.frustumCulled = false;
    overlay.count = 0;
    group.add(overlay);
    overlays.push(overlay);
  }
  shadowMesh.layers.set(UNREFLECTED_LAYER);
  beamMesh.layers.set(UNREFLECTED_LAYER);

  const paints = TRAFFIC_LOOK.paints.map((colour) => new THREE.Color(colour));
  const tailIdle = new THREE.Color().setRGB(...TRAFFIC_LOOK.tailIdleColour);
  const tailBrake = new THREE.Color().setRGB(...TRAFFIC_LOOK.tailBrakeColour);
  const strobeRed = new THREE.Color().setRGB(...TRAFFIC_LOOK.strobeRed);
  const strobeBlue = new THREE.Color().setRGB(...TRAFFIC_LOOK.strobeBlue);
  const dimRed = strobeRed.clone().multiplyScalar(TRAFFIC_LOOK.strobeRest);
  const dimBlue = strobeBlue.clone().multiplyScalar(TRAFFIC_LOOK.strobeRest);
  const matrix = new THREE.Matrix4(), auxMatrix = new THREE.Matrix4();
  const position = new THREE.Vector3(), localPoint = new THREE.Vector3(), auxScale = new THREE.Vector3(1, 1, 1);
  const rotation = new THREE.Quaternion(), groundRotation = new THREE.Quaternion(), tilt = new THREE.Quaternion(), flip = new THREE.Quaternion();
  const bodySuspension = new THREE.Quaternion();
  const suspensionEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const scale = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const flipY = new THREE.Quaternion().setFromAxisAngle(up, Math.PI);
  const pose: Pose = { position: vec(0, 0, 0), rotation: { x: 0, y: 0, z: 0, w: 1 } };
  const frame: TrackFrame = { x: 0, z: 0, tx: 0, tz: 1, nx: 1, nz: 0 };
  let previousShadow = 0, previousBeam = 0, previousHead = 0, previousTail = 0, previousStrobe = 0;
  let headScale = 1;

  const placeStrobe = (lens: readonly [number, number, number, number, number], facing: THREE.Quaternion, leftColour: THREE.Color, rightColour: THREE.Color, at: number): number => {
    const [x, y, z, width, height] = lens;
    localPoint.set(-x, y, z).applyQuaternion(rotation).add(position);
    auxScale.set(width, height, 1);
    auxMatrix.compose(localPoint, facing, auxScale);
    strobeMesh.setMatrixAt(at, auxMatrix);
    strobeMesh.setColorAt(at, leftColour);
    localPoint.set(x, y, z).applyQuaternion(rotation).add(position);
    auxMatrix.compose(localPoint, facing, auxScale);
    strobeMesh.setMatrixAt(at + 1, auxMatrix);
    strobeMesh.setColorAt(at + 1, rightColour);
    return at + 2;
  };

  return {
    group,
    glass,
    overlays,
    ...(setEnvironmentLight ? { setEnvironmentLight } : {}),
    setDaylight(day) {
      beamMaterial.opacity = TRAFFIC_LOOK.beamOpacity * headlightShare(day, HEADLIGHT_DAY.beamShare);
      headLampMaterial.opacity = headlightShare(day, HEADLIGHT_DAY.glareShare * 0.72);
      headScale = 1 - day * (1 - TRAFFIC_LOOK.headDayScale);
    },
    update(traffic, track, alpha, seconds = 0, exhaust) {
      for (const models of looks.values()) for (const model of models) model.count = 0;
      let shadowCount = 0, beamCount = 0, headCount = 0, tailCount = 0, strobeCount = 0;

      for (const vehicle of traffic.vehicles) {
        const models = looks.get(vehicle.kind) ?? [];
        const model = models[vehicle.palette % (models.length || 1)];
        if (!model) continue;
        poseAt(vehicle.body, alpha, pose);
        const base = baseOf(pose, vehicle.body.half);
        frameAlong(track, base.z, frame);
        position.set(frame.x + frame.nx * base.x, base.y, frame.z + frame.nz * base.x);
        const trackYaw = Math.atan2(frame.tx, frame.tz);
        const facing = trafficGroundYaw(trackYaw, vehicle.direction, vehicle.steerYaw);
        if (vehicle.flying) {
          rotation.setFromAxisAngle(up, trackYaw);
          rotation.multiply(tilt.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w));
          if (vehicle.direction < 0) rotation.multiply(flipY);
        } else {
          groundRotation.setFromAxisAngle(up, facing);
          rotation.copy(groundRotation);
          const pitch = vehicle.braking ? TRAFFIC_LOOK.brakeDivePitch : 0;
          const roll = -vehicle.steerYaw * TRAFFIC_LOOK.steerRollFactor;
          if (pitch !== 0 || Math.abs(roll) > 0.001) {
            suspensionEuler.set(pitch, 0, roll);
            rotation.multiply(bodySuspension.setFromEuler(suspensionEuler));
          }
        }
        matrix.compose(position, rotation, scale);
        for (const part of model.parts) part.setMatrixAt(model.count, matrix);
        const paint = paints[Math.floor(vehicle.palette / models.length) % paints.length];
        if (model.painted && paint) model.painted.setColorAt(model.count, paint);
        model.count += 1;

        if (vehicle.flying) continue;
        if (exhaust && vehicle.wreckSeconds <= 0) {
          exhaust(vehicle, { x: position.x, y: position.y, z: position.z, yaw: facing, speed: vehicle.speed }, model.pipe);
        }

        if (shadowCount < TRAFFIC.count) {
          auxScale.set(model.halfWidth * 2 * TRAFFIC_LOOK.shadowScaleWidth, 1, (model.frontZ - model.rearZ) * TRAFFIC_LOOK.shadowScaleLength);
          localPoint.set(position.x, TRAFFIC_LOOK.shadowHeight, position.z);
          auxMatrix.compose(localPoint, groundRotation, auxScale);
          shadowMesh.setMatrixAt(shadowCount, auxMatrix);
          shadowCount += 1;
        }
        if (beamCount < TRAFFIC.count) {
          localPoint.set(0, TRAFFIC_LOOK.beamHeight, model.frontZ + TRAFFIC_LOOK.beamLength / 2).applyQuaternion(groundRotation).add(position);
          localPoint.y = TRAFFIC_LOOK.beamHeight;
          auxScale.set(1, 1, 1);
          auxMatrix.compose(localPoint, groundRotation, auxScale);
          beamMesh.setMatrixAt(beamCount, auxMatrix);
          beamCount += 1;
        }

        const [headX, headY, headZ, headWidth, headHeight] = model.lamps.head;
        const [tailX, tailY, tailZ, tailWidth, tailHeight] = model.lamps.tail;
        const brake = vehicle.braking ? TRAFFIC_LOOK.tailBrakeScale : 1;
        flip.copy(rotation).multiply(flipY);
        for (const side of SIDES) {
          if (headCount < maxLights) {
            localPoint.set(side * headX, headY, headZ).applyQuaternion(rotation).add(position);
            auxScale.set(headWidth * headScale, headHeight * headScale, 1);
            auxMatrix.compose(localPoint, rotation, auxScale);
            headLampMesh.setMatrixAt(headCount, auxMatrix);
            headCount += 1;
          }
          if (tailCount < maxLights) {
            localPoint.set(side * tailX, tailY, tailZ).applyQuaternion(rotation).add(position);
            auxScale.set(tailWidth * brake, tailHeight * brake, 1);
            auxMatrix.compose(localPoint, flip, auxScale);
            tailLampMesh.setMatrixAt(tailCount, auxMatrix);
            tailLampMesh.setColorAt(tailCount, vehicle.braking ? tailBrake : tailIdle);
            tailCount += 1;
          }
        }

        const emergency = model.lamps.emergency;
        if (emergency && strobeCount + 4 <= maxStrobes) {
          const flash = Math.floor(seconds * TRAFFIC_LOOK.strobeHz + vehicle.palette * TRAFFIC_LOOK.strobePhaseByPalette) % 2 === 0;
          const primary = flash ? strobeRed : dimRed;
          const secondary = emergency.secondary === 'blue' ? (flash ? dimBlue : strobeBlue) : (flash ? dimRed : strobeRed);
          strobeCount = placeStrobe(emergency.front, rotation, primary, secondary, strobeCount);
          strobeCount = placeStrobe(emergency.rear, flip, primary, secondary, strobeCount);
        }
      }

      for (const models of looks.values()) {
        for (const model of models) {
          if (shouldUploadInstances(model.count, model.previousCount)) {
            for (const part of model.parts) {
              part.count = model.count;
              part.instanceMatrix.needsUpdate = true;
            }
            if (model.painted?.instanceColor) model.painted.instanceColor.needsUpdate = true;
          }
          model.previousCount = model.count;
        }
      }
      shadowMesh.count = shadowCount;
      if (shouldUploadInstances(shadowCount, previousShadow)) shadowMesh.instanceMatrix.needsUpdate = true;
      previousShadow = shadowCount;
      beamMesh.count = beamCount;
      if (shouldUploadInstances(beamCount, previousBeam)) beamMesh.instanceMatrix.needsUpdate = true;
      previousBeam = beamCount;
      headLampMesh.count = headCount;
      if (shouldUploadInstances(headCount, previousHead)) headLampMesh.instanceMatrix.needsUpdate = true;
      previousHead = headCount;
      tailLampMesh.count = tailCount;
      if (shouldUploadInstances(tailCount, previousTail)) {
        tailLampMesh.instanceMatrix.needsUpdate = true;
        if (tailLampMesh.instanceColor) tailLampMesh.instanceColor.needsUpdate = true;
      }
      previousTail = tailCount;
      strobeMesh.count = strobeCount;
      if (shouldUploadInstances(strobeCount, previousStrobe)) {
        strobeMesh.instanceMatrix.needsUpdate = true;
        if (strobeMesh.instanceColor) strobeMesh.instanceColor.needsUpdate = true;
      }
      previousStrobe = strobeCount;
    },
  };
}
