import { ROAD_MOTION, rollingTravel } from '../../../sim/road-motion.ts';
import { tyreContact } from '../tyre-contact.ts';
import { SHADOW_TAIL, limitShadowTail } from './canopy-shadows.ts';
import { CHASSIS, wheelAt, type Chassis } from '../../../sim/chassis.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, wrapAngle } from '../../../sim/math.ts';

export interface SplitWheel {
  readonly mesh: THREE.InstancedMesh;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly radius: number;
  readonly front: boolean;
  readonly flatten?: ReturnType<typeof tyreContact>;
}

const WHEEL_STATE = {
  staleSeconds: 2,
} as const;

interface WheelMotion {
  phases: Float64Array;
  x: number; z: number;
  lastYaw: number;
  steer: number;
  lastSeen: number;
}

export interface FleetWheelRig {
  readonly wheels: readonly SplitWheel[];
  begin(seconds: number): number;
  updateCar(index: number, key: unknown, x: number, y: number, z: number, yaw: number, pitch: number, speed: number, dt: number, seconds: number, frame?: Chassis, roll?: number, explicitSteer?: number): void;
  finish(shown: number): void;
}

function mergeWheelList(geometries: readonly THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geometries.length === 0) return null;
  if (geometries.length === 1 && geometries[0]) return geometries[0].clone();
  let anyIndexed = false;
  let allIndexed = true;
  for (const geo of geometries) {
    if (geo.index) anyIndexed = true;
    else allIndexed = false;
  }
  const normalized = geometries.map((geo) => {
    const copy = anyIndexed && !allIndexed && geo.index ? geo.toNonIndexed() : geo.clone();
    return copy;
  });
  const merged = mergeGeometries(normalized, false);
  for (const geo of normalized) geo.dispose();
  return merged;
}

function hasWheelFault(frame: Chassis | undefined): boolean {
  if (!frame) return false;
  for (const w of frame.wheels) {
    if (w.pressure < 1 || w.toe !== 0) return true;
  }
  return false;
}

export function splitQuadrant(geometry: THREE.BufferGeometry, sideX: -1 | 1, sideZ: -1 | 1): THREE.BufferGeometry | null {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = nonIndexed.getAttribute('position');
  const norm = nonIndexed.getAttribute('normal');
  const uv = nonIndexed.getAttribute('uv');
  if (!pos) return null;
  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outUv: number[] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const mx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const mz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    if ((sideX < 0 ? mx >= 0 : mx < 0) || (sideZ < 0 ? mz >= 0 : mz < 0)) continue;
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      outPos.push(pos.getX(idx), pos.getY(idx), pos.getZ(idx));
      if (norm) outNorm.push(norm.getX(idx), norm.getY(idx), norm.getZ(idx));
      if (uv) outUv.push(uv.getX(idx), uv.getY(idx));
    }
  }
  nonIndexed.dispose();
  if (outPos.length === 0) return null;
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  if (outNorm.length > 0) result.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
  if (outUv.length > 0) result.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
  result.computeBoundingBox();
  return result;
}

export function buildWheelRigFromPieces(
  wheelSources: readonly { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material; readonly front?: boolean }[],
  capacity: number,
  group: THREE.Group,
  seeThrough: boolean,
): FleetWheelRig {
  const wheels: SplitWheel[] = [];
  const staticMeshes: THREE.InstancedMesh[] = [];
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const src of wheelSources) {
    const list = byMaterial.get(src.material) ?? [];
    list.push(src.geometry);
    byMaterial.set(src.material, list);
  }
  const addCenteredWheel = (geo: THREE.BufferGeometry, material: THREE.Material, front: boolean): void => {
    geo.computeBoundingBox();
    const box = geo.boundingBox;
    if (!box) return;
    const cx = (box.min.x + box.max.x) * 0.5;
    const cy = (box.min.y + box.max.y) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    const radius = Math.max(0.24, (box.max.y - box.min.y) * 0.5);
    geo.translate(-cx, -cy, -cz);
    const mesh = new THREE.InstancedMesh(geo, material, capacity);
    mesh.castShadow = !seeThrough;
    mesh.receiveShadow = !seeThrough;
    if (mesh.castShadow) limitShadowTail(mesh, SHADOW_TAIL.prop);
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    wheels.push({ mesh, cx, cy, cz, radius, front, flatten: tyreContact(mesh, radius, capacity) });
  };

  let allMerged = true;
  for (const [material, list] of byMaterial) {
    const merged = mergeWheelList(list);
    if (!merged) {
      allMerged = false;
      continue;
    }
    const mesh = new THREE.InstancedMesh(merged, material, capacity);
    mesh.castShadow = !seeThrough;
    mesh.receiveShadow = !seeThrough;
    if (mesh.castShadow) limitShadowTail(mesh, SHADOW_TAIL.prop);
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    staticMeshes.push(mesh);
  }

  for (const src of wheelSources) {
    src.geometry.computeBoundingBox();
    const b = src.geometry.boundingBox;
    if (!b) continue;
    const spansBothSides = b.min.x < -0.25 && b.max.x > 0.25 && b.min.z < -0.25 && b.max.z > 0.25;
    if (spansBothSides) {
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const quad = splitQuadrant(src.geometry, sx, sz);
          if (quad) addCenteredWheel(quad, src.material, sz > 0);
        }
      }
      src.geometry.dispose();
    } else {
      const front = src.front ?? ((b.min.z + b.max.z) * 0.5 > 0);
      addCenteredWheel(src.geometry, src.material, front);
    }
  }

  const useStaticFastPath = allMerged && staticMeshes.length > 0 && staticMeshes.length < wheels.length;
  if (!useStaticFastPath) {
    for (const mesh of staticMeshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    staticMeshes.length = 0;
  }

  const wheelbase = Math.max(1, ...wheels.map(w => w.cz)) - Math.min(-1, ...wheels.map(w => w.cz));
  const state = new Map<unknown, WheelMotion>();
  const carPos = new THREE.Vector3();
  const carRot = new THREE.Quaternion();
  const carEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const wheelOffset = new THREE.Vector3();
  const steerQuat = new THREE.Quaternion();
  const spinQuat = new THREE.Quaternion();
  const finalQuat = new THREE.Quaternion();
  const wheelMat = new THREE.Matrix4();
  const axisX = new THREE.Vector3(1, 0, 0);
  const axisY = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1), axisZ = new THREE.Vector3(0, 0, 1);
  const slotKey: unknown[] = new Array(capacity).fill(null);
  const slotX = new Float64Array(capacity).fill(NaN);
  const slotY = new Float64Array(capacity).fill(NaN);
  const slotZ = new Float64Array(capacity).fill(NaN);
  const slotYaw = new Float64Array(capacity).fill(NaN);
  const slotPitch = new Float64Array(capacity).fill(NaN);
  const slotRoll = new Float64Array(capacity).fill(NaN);
  const slotMotion: (WheelMotion | undefined)[] = new Array(capacity);
  const slotSteer = new Float64Array(capacity).fill(NaN);
  const slotFault = new Uint8Array(capacity);
  const slotFrame: (Chassis | undefined)[] = new Array(capacity).fill(undefined);
  let lastSeconds = -1;
  let previousShown = -1;
  let dirty = false;

  return {
    wheels,
    begin(seconds) {
      dirty = false;
      const dt = lastSeconds < 0 ? 1 / 60 : clamp(seconds - lastSeconds, 0, 0.1);
      lastSeconds = seconds;
      for (const [key, motion] of state) {
        if (seconds - motion.lastSeen > WHEEL_STATE.staleSeconds) state.delete(key);
      }
      return dt;
    },
    updateCar(index, key, x, y, z, yaw, pitch, speed, dt, seconds, frame, roll = 0, explicitSteer) {
      if (wheels.length === 0) return;
      let motion = state.get(key);
      if (!motion) {
        motion = { x, z, phases: new Float64Array(wheels.length), lastYaw: yaw, steer: 0, lastSeen: seconds };
        state.set(key, motion);
      }
      const dyaw = wrapAngle(yaw - motion.lastYaw);
      const travel = rollingTravel(x - motion.x, z - motion.z, yaw, motion.lastYaw, speed, seconds - motion.lastSeen);
      motion.x = x; motion.z = z;
      motion.lastYaw = yaw;
      motion.lastSeen = seconds;
      if (explicitSteer !== undefined && Number.isFinite(explicitSteer)) {
        motion.steer = clamp(explicitSteer, -ROAD_MOTION.maxSteer, ROAD_MOTION.maxSteer);
      } else {
        const inferred = Math.abs(travel) > ROAD_MOTION.minDistance ? Math.atan(wheelbase * dyaw / travel) : 0;
        motion.steer += (clamp(inferred, -0.58, 0.58) - motion.steer) * Math.min(1, dt * 10);
      }
      if (travel !== 0) {
        const curvature = Math.tan(motion.steer) / wheelbase;
        for (let j = 0; j < wheels.length; j++) {
          const w = wheels[j];
          if (!w) continue;
          const radial = 1 - w.cx * curvature;
          const scale = w.front ? Math.hypot(radial, wheelbase * curvature) : radial;
          motion.phases[j] = wrapAngle((motion.phases[j] ?? 0) + travel * scale / w.radius);
        }
      }
      slotMotion[index] = motion;

      const faulted = hasWheelFault(frame) ? 1 : 0;
      slotFrame[index] = frame;
      if (
        !faulted &&
        slotFault[index] === 0 &&
        slotKey[index] === key &&
        slotX[index] === x &&
        slotY[index] === y &&
        slotZ[index] === z &&
        slotYaw[index] === yaw &&
        slotPitch[index] === pitch &&
        slotRoll[index] === roll &&
        travel === 0 &&
        slotSteer[index] === motion.steer
      ) return;
      slotKey[index] = faulted ? null : key;
      slotX[index] = x;
      slotY[index] = y;
      slotZ[index] = z;
      slotYaw[index] = yaw;
      slotPitch[index] = pitch;
      slotRoll[index] = roll;
      slotSteer[index] = motion.steer;
      slotFault[index] = faulted;
      dirty = true;
    },
    finish(shown) {
      if (!dirty && shown === previousShown) return;
      previousShown = shown;
      let staticCount = 0;
      let movingCount = 0;
      for (let i = 0; i < shown; i++) {
        const x = slotX[i] ?? 0;
        const y = slotY[i] ?? 0;
        const z = slotZ[i] ?? 0;
        const yaw = slotYaw[i] ?? 0;
        const pitch = slotPitch[i] ?? 0;
        const roll = slotRoll[i] ?? 0;
        const phases = slotMotion[i]?.phases;
        const steer = slotSteer[i] ?? 0;
        const faulted = slotFault[i] !== 0;
        carPos.set(x, y, z);
        carRot.setFromEuler(carEuler.set(pitch, yaw, roll));
        if (useStaticFastPath && !faulted && !phases?.[0] && steer === 0) {
          wheelMat.compose(carPos, carRot, one);
          for (const mesh of staticMeshes) mesh.setMatrixAt(staticCount, wheelMat);
          staticCount++;
        } else {
          const frame = slotFrame[i];
          const tangent = Math.tan(steer);
          let j = 0;
          for (const w of wheels) {
            const fault = frame && wheelAt(frame, w.cx, w.cz);
            const drop = (1 - (fault?.pressure ?? 1)) * CHASSIS.sink;
            const toe = fault?.toe ?? 0;
            wheelOffset.set(w.cx, w.cy - drop, w.cz).applyQuaternion(carRot).add(carPos);
            spinQuat.setFromAxisAngle(axisX, phases?.[j++] ?? 0);
            steerQuat.setFromAxisAngle(axisY, (w.front ? Math.atan2(tangent, 1 - w.cx * tangent / wheelbase) : 0) + toe);
            finalQuat.copy(carRot).multiply(steerQuat);
            if (toe) finalQuat.multiply(steerQuat.setFromAxisAngle(axisZ, toe * 0.74));
            w.flatten?.(drop, movingCount);
            wheelMat.compose(wheelOffset, finalQuat.multiply(spinQuat), one);
            w.mesh.setMatrixAt(movingCount, wheelMat);
          }
          movingCount++;
        }
      }
      for (const mesh of staticMeshes) {
        mesh.count = staticCount;
        if (staticCount > 0) {
          mesh.instanceMatrix.clearUpdateRanges();
          mesh.instanceMatrix.addUpdateRange(0, staticCount * 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
      for (const w of wheels) {
        w.mesh.count = movingCount;
        if (movingCount > 0) {
          w.mesh.instanceMatrix.clearUpdateRanges();
          w.mesh.instanceMatrix.addUpdateRange(0, movingCount * 16);
          w.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    },
  };
}
