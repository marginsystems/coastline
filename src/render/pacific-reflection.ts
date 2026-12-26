import * as THREE from 'three';
import { COLOR_ONLY_RESOLVE, REFLECTED_LAYER } from './reflection.ts';
import { reliefAt } from '../../sim/world/relief.ts';

export const PACIFIC_LAYER = 3;
export const PACIFIC = {
  fade: 172,
  reach: 242,
  strip: 48,
  wash: 6,
  vertical: 0.5,
  clipMargin: 0.018,
  minHeight: 0.025,
  fullHeight: 0.21,
  anisotropy: 16,
  keepWarmSeconds: 2.5,
} as const;

type Shore = readonly { readonly x: number; readonly z: number }[];
type CaptureRenderer = Pick<THREE.WebGLRenderer, 'render' | 'clear' | 'getRenderTarget' | 'setRenderTarget' | 'getActiveCubeFace' | 'getActiveMipmapLevel'>;
type TargetSize = Pick<THREE.WebGLRenderTarget, 'width' | 'height' | 'samples'>;

export class PacificReflection {
  readonly target = new THREE.WebGLRenderTarget(1, 1, {
    ...COLOR_ONLY_RESOLVE, type: THREE.HalfFloatType, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: PACIFIC.anisotropy,
  });
  readonly uniforms = {
    tPacific: { value: null as THREE.Texture | null },
    uPacificMatrix: { value: new THREE.Matrix4() },
    uPacificStrength: { value: 0 },
  };
  private readonly strips: THREE.Box3[] = [];
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly view = new THREE.Frustum();
  private readonly clip = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly plane = new THREE.Plane();
  private readonly plane4 = new THREE.Vector4();
  private readonly corner = new THREE.Vector4();
  private readonly point = new THREE.Vector3();
  private readonly shift = new THREE.Matrix4();
  private readonly box = new THREE.Box3();
  private level = 0;
  private nearest = Infinity;
  private idleSeconds = 0;

  constructor() {
    this.camera.layers.set(REFLECTED_LAYER);
    this.camera.layers.enable(PACIFIC_LAYER);
    this.target.texture.name = 'Pacific reflection';
  }

  setCoast(level: number, shore: Shore): void {
    this.invalidate();
    this.level = level;
    this.nearest = Infinity;
    this.strips.length = 0;
    let strip = new THREE.Box3();
    for (const { x, z } of shore) {
      this.nearest = Math.min(this.nearest, z - PACIFIC.wash);
      strip.expandByPoint(this.point.set(x, level - PACIFIC.vertical, z - PACIFIC.wash));
      strip.expandByPoint(this.point.set(x, level + PACIFIC.vertical, z));
      if (x - strip.min.x >= PACIFIC.strip) {
        this.strips.push(strip);
        strip = new THREE.Box3(new THREE.Vector3(x, level - PACIFIC.vertical, z - PACIFIC.wash), new THREE.Vector3(x, level + PACIFIC.vertical, z));
      }
    }
    if (strip.max.x > strip.min.x) this.strips.push(strip);
  }

  invalidate(): void {
    this.uniforms.uPacificStrength.value = 0;
    this.uniforms.tPacific.value = null;
  }

  private strength(observer: THREE.PerspectiveCamera, lift: number): number {
    const { eye } = this;
    const height = THREE.MathUtils.smoothstep(eye.y + lift - this.level, PACIFIC.minHeight, PACIFIC.fullHeight);
    if (height === 0 || eye.z < this.nearest - PACIFIC.reach) return 0;
    this.view.setFromProjectionMatrix(this.clip.multiplyMatrices(observer.projectionMatrix, observer.matrixWorldInverse));
    let distance: number = PACIFIC.reach;
    for (const strip of this.strips) {
      if (strip.min.x > eye.x + PACIFIC.reach) break;
      if (strip.max.x < eye.x - PACIFIC.reach || strip.min.z > eye.z + PACIFIC.reach) continue;
      this.box.copy(strip);
      this.box.min.y -= lift;
      this.box.max.y -= lift;
      this.box.max.z = eye.z + PACIFIC.reach;
      if (!this.view.intersectsBox(this.box)) continue;
      distance = Math.min(distance, this.box.distanceToPoint(eye));
      if (distance <= PACIFIC.fade) return height;
    }
    return height * (1 - THREE.MathUtils.smoothstep(distance, PACIFIC.fade, PACIFIC.reach));
  }

  private reflect(observer: THREE.PerspectiveCamera, sea: number): boolean {
    const { camera, eye, ahead, plane, plane4, corner } = this;
    observer.getWorldDirection(ahead);
    camera.position.set(eye.x, 2 * sea - eye.y, eye.z);
    camera.up.setFromMatrixColumn(observer.matrixWorld, 1).normalize();
    camera.up.y *= -1;
    ahead.y *= -1;
    camera.lookAt(ahead.add(camera.position));
    camera.near = observer.near;
    camera.far = observer.far;
    camera.updateMatrixWorld();
    const projection = camera.projectionMatrix.copy(observer.projectionMatrix);
    const e = projection.elements;
    e[8] = -e[8];
    plane.normal.set(0, 1, 0);
    plane.constant = PACIFIC.clipMargin - sea;
    plane.applyMatrix4(camera.matrixWorldInverse);
    plane4.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set(Math.sign(plane4.x), Math.sign(plane4.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse.copy(projection).invert());
    const span = plane4.dot(corner);
    if (span <= 1e-6) return false;
    plane4.multiplyScalar(2 / span);
    e[2] = plane4.x;
    e[6] = plane4.y;
    e[10] = plane4.z + 1;
    e[14] = plane4.w;
    camera.projectionMatrixInverse.copy(projection).invert();
    this.uniforms.uPacificMatrix.value.set(
      0.5, 0, 0, 0.5,
      0, 0.5, 0, 0.5,
      0, 0, 0.5, 0.5,
      0, 0, 0, 1,
    ).multiply(projection).multiply(camera.matrixWorldInverse).multiply(this.shift.makeTranslation(0, sea, 0));
    return true;
  }

  update(renderer: CaptureRenderer, scene: THREE.Scene, observer: THREE.PerspectiveCamera, size: TargetSize, dt: number): void {
    this.invalidate();
    const { eye, target } = this;
    eye.setFromMatrixPosition(observer.matrixWorld);
    const lift = reliefAt(eye.x, eye.z);
    const sea = this.level - lift;
    const strength = this.strength(observer, lift);
    if (strength === 0 || !this.reflect(observer, sea)) {
      this.idleSeconds += dt;
      if (this.idleSeconds >= PACIFIC.keepWarmSeconds || target.samples !== size.samples || target.width !== size.width || target.height !== size.height) {
        target.setSize(1, 1);
      }
      return;
    }
    this.idleSeconds = 0;
    if (target.samples !== size.samples) {
      target.samples = size.samples;
      target.dispose();
    }
    target.setSize(size.width, size.height);
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, this.camera);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
    }
    this.uniforms.tPacific.value = target.texture;
    this.uniforms.uPacificStrength.value = strength;
  }

  dispose(): void {
    this.setCoast(0, []);
    this.target.dispose();
  }
}
