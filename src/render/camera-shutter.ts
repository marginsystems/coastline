import { reliefAt } from '../../sim/world/relief.ts';
import * as THREE from 'three';
import { smoothstep } from '../../sim/math.ts';

export const SHUTTER = {
  exposureSeconds: 1 / 48,
  maxInterval: 1 / 12,
  cutTravel: 9,
  cutRotation: Math.PI / 7,
  cutFov: 3,
  engageSpeed: [3, 12],
  maxScreenHeights: 0.024,
  trailFadeFrom: 0.09,
  trailFadeTo: 0.44,
  multiSamplePixels: 0.65,
  depthTolerance: [0.028, 0.14],
  velocitySamples: 4,
  carHalfExtents: [1.14, 1.08, 2.52],
  carCentreY: 0.78,
} as const;

export class CameraShutter {
  readonly previousClipFromClip = new THREE.Matrix4();
  readonly vehicleFromClip = new THREE.Matrix4();
  readonly screenSize = new THREE.Vector2(1, 1);
  private readonly worldFromClip = new THREE.Matrix4();
  private readonly previousViewProjection = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly rise = new THREE.Matrix4();
  private previousGround = 0;
  private previousFov = 0;
  private active = false;

  update(camera: THREE.PerspectiveCamera, vehicle: THREE.Matrix4, seconds: number, speed: number, enabled: boolean): number {
    const engaged = enabled && Math.abs(speed) > SHUTTER.engageSpeed[0] && seconds > 0 && seconds <= SHUTTER.maxInterval;
    const continuous = this.active && engaged
      && camera.position.distanceToSquared(this.position) < SHUTTER.cutTravel ** 2
      && camera.quaternion.angleTo(this.rotation) < SHUTTER.cutRotation
      && Math.abs(camera.fov - this.previousFov) < SHUTTER.cutFov;
    this.active = engaged;
    if (!engaged) return 0;
    this.worldFromClip.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const ground = reliefAt(camera.position.x, camera.position.z);
    const x = vehicle.elements[12] ?? 0, z = vehicle.elements[14] ?? 0;
    this.previousClipFromClip.copy(this.previousViewProjection).multiply(this.rise.makeTranslation(0, ground - this.previousGround, 0)).multiply(this.worldFromClip);
    this.vehicleFromClip.makeTranslation(0, reliefAt(x, z) - ground, 0).multiply(vehicle).invert().multiply(this.worldFromClip);
    this.previousGround = ground;
    this.previousViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.position.copy(camera.position);
    this.rotation.copy(camera.quaternion);
    this.previousFov = camera.fov;
    return continuous ? SHUTTER.exposureSeconds / seconds * smoothstep(...SHUTTER.engageSpeed, Math.abs(speed)) : 0;
  }

  reset(): void { this.active = false; }
}
