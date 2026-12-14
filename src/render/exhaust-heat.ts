import { seenFrom } from './relief.ts';
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from '../../sim/math.ts';

export const EXHAUST_HEAT = {
  plumes: 2,
  idle: 0.24,
  spool: 3.2,
  wetStrength: 0.76,
  startOffset: 0.15,
  idleLength: 0.78,
  speedLength: 1.2,
  throttleLength: 0.4,
  speedRange: [0, 48],
  rise: [0.34, 0.21],
  startRadius: 0.068,
  endRadius: 0.23,
  maxPixels: 4.2,
  minPixels: 3,
  depthFeather: [0.05, 0.34],
  boundsPadding: 1.17,
} as const;

export class ExhaustHeat {
  readonly bounds = Array.from({ length: EXHAUST_HEAT.plumes }, () => new THREE.Vector4());
  readonly segments = Array.from({ length: EXHAUST_HEAT.plumes }, () => new THREE.Vector4());
  readonly shapes = Array.from({ length: EXHAUST_HEAT.plumes }, () => new THREE.Vector4());
  count = 0;
  strength = 0;

  private readonly start = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly cameraAt = new THREE.Vector3();
  private temperature: number = EXHAUST_HEAT.idle;

  update(
    camera: THREE.PerspectiveCamera, model: THREE.Matrix4, pipes: readonly THREE.Vector3[],
    viewHeight: number, amount: number, speed: number, throttle: number, wetness: number, dt: number,
  ): void {
    this.count = 0;
    const load = clamp(throttle, 0, 1);
    this.temperature = damp(this.temperature, lerp(EXHAUST_HEAT.idle, 1, load), EXHAUST_HEAT.spool, dt);
    this.strength = amount * this.temperature * lerp(1, EXHAUST_HEAT.wetStrength, clamp(wetness, 0, 1)) * EXHAUST_HEAT.maxPixels / Math.max(1, viewHeight);
    if (this.strength <= 0) return;

    const speedShare = smoothstep(...EXHAUST_HEAT.speedRange, speed);
    const length = EXHAUST_HEAT.idleLength + EXHAUST_HEAT.speedLength * speedShare + EXHAUST_HEAT.throttleLength * this.temperature;
    const rise = lerp(...EXHAUST_HEAT.rise, speedShare);
    this.cameraAt.setFromMatrixPosition(camera.matrixWorld);
    const yScale = (camera.projectionMatrix.elements[5] ?? 1) * 0.5;
    const aspect = camera.aspect;
    for (const pipe of pipes) {
      const bounds = this.bounds[this.count], segment = this.segments[this.count], shape = this.shapes[this.count];
      if (!bounds || !segment || !shape) break;
      const start = this.start.set(pipe.x, pipe.y, pipe.z - EXHAUST_HEAT.startOffset).applyMatrix4(model);
      const end = this.end.set(pipe.x, pipe.y + rise, pipe.z - length).applyMatrix4(model);
      if ((end.x - start.x) * (this.cameraAt.x - start.x) + (end.z - start.z) * (this.cameraAt.z - start.z) < 0) continue;
      seenFrom(start).applyMatrix4(camera.matrixWorldInverse);
      seenFrom(end).applyMatrix4(camera.matrixWorldInverse);
      const startDepth = -start.z, endDepth = -end.z;
      if (startDepth <= camera.near || endDepth <= camera.near || startDepth >= camera.far || endDepth >= camera.far) continue;
      start.applyMatrix4(camera.projectionMatrix);
      end.applyMatrix4(camera.projectionMatrix);

      const sx = (start.x * 0.5 + 0.5) * aspect, sy = start.y * 0.5 + 0.5;
      const ex = (end.x * 0.5 + 0.5) * aspect, ey = end.y * 0.5 + 0.5;
      const startRadius = EXHAUST_HEAT.startRadius * yScale / startDepth, endRadius = EXHAUST_HEAT.endRadius * yScale / endDepth;
      if (Math.max(endRadius, Math.hypot(ex - sx, ey - sy)) * viewHeight < EXHAUST_HEAT.minPixels) continue;
      const pad = Math.max(startRadius, endRadius) * EXHAUST_HEAT.boundsPadding;
      const left = Math.min(sx, ex) - pad, right = Math.max(sx, ex) + pad;
      const floor = Math.min(sy, ey) - pad, ceiling = Math.max(sy, ey) + pad;
      if (right <= 0 || left >= aspect || ceiling <= 0 || floor >= 1) continue;
      bounds.set(left, floor, right, ceiling);
      segment.set(sx, sy, ex, ey);
      shape.set(startRadius, endRadius, startDepth, endDepth);
      this.count++;
    }
  }
}
