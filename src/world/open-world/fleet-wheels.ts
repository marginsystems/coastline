import { tyreContact } from '../tyre-contact.ts';
import { CHASSIS, wheelAt, type Chassis } from '../../../sim/chassis.ts';
import * as THREE from 'three';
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
  spin: number;
  lastYaw: number;
  steer: number;
  lastSeen: number;
}

export interface FleetWheelRig {
  readonly wheels: readonly SplitWheel[];
  begin(seconds: number): number;
  updateCar(index: number, key: unknown, x: number, y: number, z: number, yaw: number, pitch: number, speed: number, dt: number, seconds: number, frame?: Chassis): void;
  finish(shown: number): void;
}

function splitQuadrant(geometry: THREE.BufferGeometry, sideX: -1 | 1, sideZ: -1 | 1): THREE.BufferGeometry | null {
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
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    wheels.push({ mesh, cx, cy, cz, radius, front, flatten: tyreContact(mesh, radius, capacity) });
  };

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
  let lastSeconds = -1;

  return {
    wheels,
    begin(seconds) {
      const dt = lastSeconds < 0 ? 1 / 60 : clamp(seconds - lastSeconds, 0, 0.1);
      lastSeconds = seconds;
      for (const [key, motion] of state) {
        if (seconds - motion.lastSeen > WHEEL_STATE.staleSeconds) state.delete(key);
      }
      return dt;
    },
    updateCar(index, key, x, y, z, yaw, pitch, speed, dt, seconds, frame) {
      if (wheels.length === 0) return;
      let motion = state.get(key);
      if (!motion) {
        motion = { spin: 0, lastYaw: yaw, steer: 0, lastSeen: seconds };
        state.set(key, motion);
      }
      const dyaw = wrapAngle(yaw - motion.lastYaw);
      motion.lastYaw = yaw;
      motion.lastSeen = seconds;
      const targetSteer = dt > 1e-4 && Math.abs(speed) > 0.4 ? clamp((dyaw / dt) * 0.42, -0.45, 0.45) : 0;
      motion.steer += (targetSteer - motion.steer) * Math.min(1, dt * 10);
      const radiusRef = wheels[0]?.radius ?? 0.31;
      motion.spin = wrapAngle(motion.spin + (speed * dt) / radiusRef);

      carPos.set(x, y, z);
      carRot.setFromEuler(carEuler.set(pitch, yaw, 0));

      for (const w of wheels) {
        const fault = frame && wheelAt(frame, w.cx, w.cz);
        const drop = (1 - (fault?.pressure ?? 1)) * CHASSIS.sink;
        const toe = fault?.toe ?? 0;
        wheelOffset.set(w.cx, w.cy - drop, w.cz).applyQuaternion(carRot).add(carPos);
        spinQuat.setFromAxisAngle(axisX, motion.spin);
        steerQuat.setFromAxisAngle(axisY, (w.front ? motion.steer : 0) + toe);
        finalQuat.copy(carRot).multiply(steerQuat);
        if (toe) finalQuat.multiply(steerQuat.setFromAxisAngle(axisZ, toe * 0.74));
        w.flatten?.(drop, index);
        wheelMat.compose(wheelOffset, finalQuat.multiply(spinQuat), one);
        w.mesh.setMatrixAt(index, wheelMat);
      }
    },
    finish(shown) {
      for (const w of wheels) {
        w.mesh.count = shown;
        w.mesh.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
