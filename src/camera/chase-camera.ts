import * as THREE from 'three';
import type { CarState } from '../../sim/car.ts';
import { clamp, damp, dampAngle, lerp, smoothstep, wrapAngle } from '../../sim/math.ts';
import { VEHICLES, type VehicleKind } from '../../sim/world/vehicle-contact.ts';
import type { Vec3 } from '../../sim/vec.ts';
import { createFreeLook, freeLookYaw, resetFreeLook, stepFreeLook, turnFreeLook } from './free-look.ts';

export const CHASE = {
  distance: 4.55,
  arrival: { seconds: 3.6, pan: -0.48, lift: 0.72, pull: 1.18, look: 1.65, takeover: 0.55, speed: 0.6 },
  roofDistance: 1.54, roofLift: 1.48, roofLook: 0.77,
  distancePerSpeed: 0.012,
  farExtraDistance: 1.05,
  farExtraHeight: 0.38,
  jetExtraDistance: 4.5,
  jetExtraHeight: 1.75,
  jetLookAhead: 8.5,
  ufoExtraDistance: 3.4,
  ufoExtraHeight: 1.5,
  ufoLookAhead: 6.2,
  height: 1.72,
  heightPerSpeed: 0.005,
  lookAhead: 3.4,
  lookHeight: 0.88,
  turnLookSeconds: 0.19,
  turnLookMax: 0.24,
  turnLookSpeed: [5, 15],
  turnLookDampRate: 6.5,
  turnLookReleaseYaw: 0.26,
  hoodLookAhead: 18,
  hoodLookHeight: 0.92,
  hoodFov: 68,
  hoodFovMinSpeed: 10,
  hoodFovMaxSpeed: 72,
  hoodFovSpeedShare: 0.6,
  hoodFovDampRate: 5,
  hoodShakeRadiansPerMetre: 0.072,
  yawRate: 5.8,
  lowSpeedYawRate: 3.8,
  crawlYawRate: 2.3,
  crawlMaxSpeed: 6,
  reverseSpeedThreshold: -0.5,
  velocityYawMinSpeed: 4,
  velocityBlend: 0.64,
  velocityBlendMinSpeed: 10,
  velocityBlendFullSpeed: 24,
  distanceMinSpeed: 12,
  distanceFullSpeed: 48,
  distanceDampRate: 4.5,
  accelDistanceGain: 0.018,
  accelDistanceMin: -0.2,
  accelDistanceMax: 0.34,
  accelDistanceMinSpeed: 12,
  accelDistanceFullSpeed: 30,
  driftBankPerSlip: 0.055,
  maxDriftBank: 0.042,
  bankDampRate: 6,
  driftLookOffset: 1.15,
  driftLookMinSpeed: 10,
  driftLookRate: 5.5,
  freeLookNeutralYaw: 0.05,
  fov: 56,
  fovAtSpeed: 10,
  fovMinSpeed: 14,
  fovMaxSpeed: 78,
  fovDampRate: 4.5,
  boostFov: 5.1,
  boostDistance: 0.68,
  shiftKickMinSpeed: 16,
  shiftKickDistance: 0.22,
  shiftKickFov: 1.35,
  shiftKickDecay: 9.5,
  shiftShake: 0.055,
  shiftShakeMinAccel: 2,
  boostShake: 0.15,
  boostKickDistance: 0.33,
  boostKickFov: 2.5,
  boostKickDecay: 4.8,
  cornerLagMinSpeed: 12,
  cornerLagFullSpeed: 36,
  cornerLagPerAccel: 0.022,
  maxCornerLag: 0.42,
  cornerLagRate: 4.5,
  speedShakeFrom: 46,
  speedShakeTopSpeed: 68,
  speedShakeMax: 0.022,
  shakeDecay: 2.4,
  shakeMetres: 0.3,
  orbitRadius: 7.4,
  orbitHeight: 1.55,
  orbitFov: 40,
  orbitTurnsPerSecond: 0.035,
  orbitOffsetMetres: 2.0,
  confinedLiftPerMetre: 0.7,
  confinedLiftMax: 3,
  liftDampRate: 5,
  blendSeconds: 0.85,
} as const;

export const HOOD_MOUNT = {
  forward: [0, 1.1, 0.78],
  rear: [0, 1.15, -2.35],
} as const;

interface Pose {
  readonly position: THREE.Vector3;
  readonly target: THREE.Vector3;
  fov: number;
}

const createPose = (): Pose => ({ position: new THREE.Vector3(), target: new THREE.Vector3(), fov: CHASE.fov });

export type CameraMode = 'orbit' | 'chase';
export type ChaseView = 'chase' | 'far' | 'hood';

const VIEWS: readonly ChaseView[] = ['chase', 'far', 'hood'];
const VIEW_LABELS: Record<ChaseView, string> = { chase: 'Chase', far: 'Far Chase', hood: 'Hood' };

export const chaseViewLabel = (view: ChaseView): string => VIEW_LABELS[view];

export class ChaseCamera {
  private yaw = 0;
  private distance: number = CHASE.distance;
  private fov: number = CHASE.fov;
  private bank = 0;
  private trauma = 0;
  private shakeScale = 1;
  private fovOffset = 0;
  private seconds = 0;
  private mode: CameraMode = 'orbit';
  private view: ChaseView = 'far';
  private blend = 1;
  private placed = false;
  private readonly wanted = createPose();
  private readonly from = createPose();
  private readonly shown = createPose();
  confine: ((position: THREE.Vector3) => number) | null = null;
  private lift = 0;
  private driftLookX = 0;
  private driftLookZ = 0;
  private lastGear = 0;
  private wasBoosting = false;
  private shiftKick = 0;
  private boostKick = 0;
  private cornerLag = 0;
  private turnLook = 0;
  private readonly look = createFreeLook();
  private lookingBack = false;
  private reveal = 0;
  private accelerate = false;

  arrival(): void {
    this.reveal = 1;
    this.accelerate = false;
  }

  turn(pixelsX: number, pixelsY: number): void {
    if (pixelsX || pixelsY) this.accelerate = true;
    if (this.mode === 'chase') turnFreeLook(this.look, pixelsX, pixelsY);
  }

  lookBack(held: boolean): void {
    this.lookingBack = held;
  }

  cycleView(): ChaseView {
    const next = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length] ?? 'chase';
    this.view = next;
    return next;
  }

  setMode(mode: CameraMode, car: CarState): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (this.placed) {
      this.from.position.copy(this.shown.position);
      this.from.target.copy(this.shown.target);
      this.from.fov = this.shown.fov;
      this.blend = 0;
    } else {
      this.blend = 1;
    }
    resetFreeLook(this.look);
    if (mode === 'chase') this.resetChase(car);
  }

  snapAfterRespawn(car: CarState): void {
    this.reveal = 0;
    this.resetChase(car);
    resetFreeLook(this.look);
    this.trauma = 0;
    this.blend = 1;
  }

  private resetChase(car: CarState): void {
    this.yaw = car.yaw;
    this.distance = CHASE.distance + (this.view === 'far' ? CHASE.farExtraDistance : 0);
    this.fov = CHASE.fov;
    this.bank = 0;
    this.driftLookX = 0;
    this.driftLookZ = 0;
    this.lastGear = car.gear;
    this.wasBoosting = car.boosting;
    this.shiftKick = 0;
    this.boostKick = 0;
    this.cornerLag = 0;
    this.turnLook = 0;
    this.lift = 0;
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount * this.shakeScale);
  }

  setShakeScale(scale: number): void {
    this.shakeScale = scale;
    if (scale === 0) this.trauma = 0;
  }

  setFovOffset(degrees: number): void {
    this.fovOffset = degrees;
  }

  update(camera: THREE.PerspectiveCamera, car: CarState, x: number, z: number, yaw: number, dt: number, altitude = 0, hoodMount?: Vec3, kind: VehicleKind = 'coupe'): void {
    if (car.speed > CHASE.arrival.speed || this.lookingBack || this.mode !== 'chase' || this.view !== 'far') this.accelerate = true;
    this.reveal = Math.max(0, this.reveal - dt / (this.accelerate ? CHASE.arrival.takeover : CHASE.arrival.seconds));
    this.placed = true;
    this.seconds += dt;
    if (this.mode === 'chase') this.chase(car, x, z, yaw, dt, VEHICLES[kind].height - VEHICLES.coupe.height, kind);
    else this.orbit(x, z, yaw);
    const hood = this.mode === 'chase' && this.view === 'hood';
    if (hood && hoodMount) this.wanted.position.set(hoodMount.x, hoodMount.y - altitude, hoodMount.z);
    this.blend = Math.min(1, this.blend + dt / CHASE.blendSeconds);
    const mix = smoothstep(0, 1, this.blend);
    this.shown.position.lerpVectors(this.from.position, this.wanted.position, mix);
    this.shown.target.lerpVectors(this.from.target, this.wanted.target, mix);
    this.shown.fov = lerp(this.from.fov, this.wanted.fov, mix);

    this.trauma = Math.max(0, this.trauma - CHASE.shakeDecay * dt);
    const speedRumble = this.mode === 'chase' ? smoothstep(CHASE.speedShakeFrom, CHASE.speedShakeTopSpeed, car.speed) * CHASE.speedShakeMax * this.shakeScale : 0;
    const shake = this.trauma * this.trauma * CHASE.shakeMetres + speedRumble;
    const shakeMovement = hood ? 0 : shake;
    const t = this.seconds;
    camera.position.set(
      this.shown.position.x + Math.sin(t * 61) * shakeMovement,
      this.shown.position.y + altitude + Math.sin(t * 47 + 1.3) * shakeMovement,
      this.shown.position.z + Math.sin(t * 53 + 2.1) * shakeMovement,
    );
    camera.lookAt(this.shown.target.x, this.shown.target.y + altitude, this.shown.target.z);
    if (hood) {
      const angle = shake * CHASE.hoodShakeRadiansPerMetre;
      camera.rotateX(Math.sin(t * 47 + 1.3) * angle);
      camera.rotateY(Math.sin(t * 61) * angle);
    }
    const targetBank = this.mode === 'chase' && this.view !== 'hood' ? clamp(-car.slip * CHASE.driftBankPerSlip, -CHASE.maxDriftBank, CHASE.maxDriftBank) : 0;
    this.bank = damp(this.bank, targetBank, CHASE.bankDampRate, dt);
    camera.rotateZ(this.bank + Math.sin(t * 39) * shake * 0.06);
    if (Math.abs(camera.fov - (this.shown.fov + this.fovOffset)) > 0.01) {
      camera.fov = this.shown.fov + this.fovOffset;
      camera.updateProjectionMatrix();
    }
  }

  private chase(car: CarState, x: number, z: number, yaw: number, dt: number, roof: number, kind: VehicleKind = 'coupe'): void {
    if (car.gear > this.lastGear && car.forwardSpeed > CHASE.shiftKickMinSpeed) {
      this.shiftKick = Math.min(1, this.shiftKick + 1);
      if (car.longAccel > CHASE.shiftShakeMinAccel) this.shake(CHASE.shiftShake);
    }
    this.lastGear = car.gear;
    if (car.boosting && !this.wasBoosting) {
      this.boostKick = 1;
      this.shake(CHASE.boostShake);
    }
    this.wasBoosting = car.boosting;
    this.shiftKick = damp(this.shiftKick, 0, CHASE.shiftKickDecay, dt);
    this.boostKick = damp(this.boostKick, 0, CHASE.boostKickDecay, dt);
    const kickFov = this.shiftKick * CHASE.shiftKickFov + this.boostKick * CHASE.boostKickFov;
    const kickDistance = this.shiftKick * CHASE.shiftKickDistance + this.boostKick * CHASE.boostKickDistance;
    if (this.view === 'hood') {
      const lookYaw = yaw + (this.lookingBack ? Math.PI : 0);
      const sin = Math.sin(lookYaw), cos = Math.cos(lookYaw);
      const carSin = Math.sin(yaw), carCos = Math.cos(yaw);
      const wantedFov = CHASE.hoodFov + CHASE.fovAtSpeed * CHASE.hoodFovSpeedShare * smoothstep(CHASE.hoodFovMinSpeed, CHASE.hoodFovMaxSpeed, car.speed) + (car.boosting ? CHASE.boostFov : 0) + kickFov;
      this.fov = damp(this.fov, wantedFov, CHASE.hoodFovDampRate, dt);
      this.cornerLag = damp(this.cornerLag, 0, CHASE.cornerLagRate, dt);
      this.turnLook = damp(this.turnLook, 0, CHASE.turnLookDampRate, dt);
      const [, height, offset] = this.lookingBack ? HOOD_MOUNT.rear : HOOD_MOUNT.forward;
      this.wanted.position.set(x + carSin * offset, height + (this.lookingBack ? roof : 0), z + carCos * offset);
      this.wanted.target.set(x + sin * CHASE.hoodLookAhead, CHASE.hoodLookHeight, z + cos * CHASE.hoodLookAhead);
      this.wanted.fov = this.fov;
      return;
    }
    const reversing = car.forwardSpeed < CHASE.reverseSpeedThreshold;
    const velocityYaw = car.speed > CHASE.velocityYawMinSpeed && !reversing ? Math.atan2(car.vx, car.vz) : yaw;
    const speedBlend = smoothstep(CHASE.velocityBlendMinSpeed, CHASE.velocityBlendFullSpeed, car.speed);
    const crawlBlend = smoothstep(0, CHASE.crawlMaxSpeed, car.speed);
    const target = yaw + wrapAngle(velocityYaw - yaw) * speedBlend * CHASE.velocityBlend;
    const followRate = reversing ? CHASE.crawlYawRate : lerp(CHASE.crawlYawRate, lerp(CHASE.lowSpeedYawRate, CHASE.yawRate, speedBlend), crawlBlend);
    this.yaw = dampAngle(this.yaw, target, followRate, dt);
    const isJet = kind === 'jet';
    const isUfo = kind === 'ufo';
    const extraDist = (this.view === 'far' ? CHASE.farExtraDistance : 0) + (isJet ? CHASE.jetExtraDistance : isUfo ? CHASE.ufoExtraDistance : 0);
    const extraHeight = (this.view === 'far' ? CHASE.farExtraHeight : 0) + (isJet ? CHASE.jetExtraHeight : isUfo ? CHASE.ufoExtraHeight : 0);
    const accelPull = clamp(car.longAccel * CHASE.accelDistanceGain, CHASE.accelDistanceMin, CHASE.accelDistanceMax) * smoothstep(CHASE.accelDistanceMinSpeed, CHASE.accelDistanceFullSpeed, car.speed);
    const speedStretch = car.speed * CHASE.distancePerSpeed * smoothstep(CHASE.distanceMinSpeed, CHASE.distanceFullSpeed, car.speed);
    const wantedDistance = CHASE.distance + extraDist + roof * CHASE.roofDistance + speedStretch + accelPull + (car.boosting ? CHASE.boostDistance : 0) + kickDistance;
    this.distance = damp(this.distance, wantedDistance, CHASE.distanceDampRate, dt);
    const wantedFov = CHASE.fov + CHASE.fovAtSpeed * smoothstep(CHASE.fovMinSpeed, CHASE.fovMaxSpeed, car.speed) + (car.boosting ? CHASE.boostFov : 0) + kickFov;
    this.fov = damp(this.fov, wantedFov, CHASE.fovDampRate, dt);
    stepFreeLook(this.look, this.lookingBack, car.speed, dt);
    const opening = smoothstep(0, 1, this.reveal);
    const viewYaw = this.yaw + freeLookYaw(this.look) + CHASE.arrival.pan * opening;
    const sin = Math.sin(viewYaw), cos = Math.cos(viewYaw);
    const reach = (this.distance + CHASE.arrival.pull * opening) * Math.cos(this.look.pitch);
    const wantCornerLag = !this.lookingBack && Math.abs(this.look.yaw) < CHASE.freeLookNeutralYaw
      ? clamp(car.latAccel * CHASE.cornerLagPerAccel, -CHASE.maxCornerLag, CHASE.maxCornerLag) * smoothstep(CHASE.cornerLagMinSpeed, CHASE.cornerLagFullSpeed, car.speed)
      : 0;
    this.cornerLag = damp(this.cornerLag, wantCornerLag, CHASE.cornerLagRate, dt);
    this.wanted.position.set(x - sin * reach - cos * this.cornerLag, CHASE.height + extraHeight + CHASE.arrival.lift * opening + roof * CHASE.roofLift + car.speed * CHASE.heightPerSpeed + this.distance * Math.sin(this.look.pitch), z - cos * reach + sin * this.cornerLag);
    const pushed = this.confine ? this.confine(this.wanted.position) : 0;
    this.lift = damp(this.lift, Math.min(CHASE.confinedLiftMax, pushed * CHASE.confinedLiftPerMetre), CHASE.liftDampRate, dt);
    this.wanted.position.y += this.lift;
    let wantDriftX = 0, wantDriftZ = 0;
    if (car.drifting && car.speed > CHASE.driftLookMinSpeed && !this.lookingBack && Math.abs(this.look.yaw) < CHASE.freeLookNeutralYaw) {
      const driftWeight = clamp(Math.abs(car.slip), 0, 1) * CHASE.driftLookOffset;
      wantDriftX = (car.vx / car.speed - sin) * driftWeight;
      wantDriftZ = (car.vz / car.speed - cos) * driftWeight;
    }
    this.driftLookX = damp(this.driftLookX, wantDriftX, CHASE.driftLookRate, dt);
    this.driftLookZ = damp(this.driftLookZ, wantDriftZ, CHASE.driftLookRate, dt);
    const turn = !this.lookingBack && !reversing && !car.drifting
      ? clamp(car.yawRate * CHASE.turnLookSeconds, -CHASE.turnLookMax, CHASE.turnLookMax) * smoothstep(...CHASE.turnLookSpeed, car.forwardSpeed)
      : 0;
    this.turnLook = damp(this.turnLook, turn, CHASE.turnLookDampRate, dt);
    const lookShare = this.lookingBack ? 0 : 1 - smoothstep(CHASE.freeLookNeutralYaw, CHASE.turnLookReleaseYaw, Math.abs(this.look.yaw));
    const aimYaw = viewYaw + this.turnLook * lookShare;
    const ahead = lerp(isJet ? CHASE.jetLookAhead : isUfo ? CHASE.ufoLookAhead : CHASE.lookAhead, CHASE.arrival.look, opening);
    this.wanted.target.set(x + Math.sin(aimYaw) * ahead + this.driftLookX, CHASE.lookHeight + roof * CHASE.roofLook, z + Math.cos(aimYaw) * ahead + this.driftLookZ);
    this.wanted.fov = this.fov;
  }

  private orbit(x: number, z: number, yaw: number): void {
    const angle = yaw + Math.PI * 0.8 + this.seconds * CHASE.orbitTurnsPerSecond * Math.PI * 2;
    this.wanted.position.set(x + Math.sin(angle) * CHASE.orbitRadius, CHASE.orbitHeight + Math.sin(this.seconds * 0.21) * 0.5, z + Math.cos(angle) * CHASE.orbitRadius);
    const towardX = x - this.wanted.position.x, towardZ = z - this.wanted.position.z;
    const reach = Math.hypot(towardX, towardZ) || 1;
    this.wanted.target.set(x + (towardZ / reach) * CHASE.orbitOffsetMetres, 0.68, z - (towardX / reach) * CHASE.orbitOffsetMetres);
    this.wanted.fov = CHASE.orbitFov;
  }
}
