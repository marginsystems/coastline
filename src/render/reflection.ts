import * as THREE from 'three';

export const REFLECTED_LAYER = 0;
export const UNREFLECTED_LAYER = 1;
export const REFLECTION_MSAA_SAMPLES = 4;
export const COLOR_ONLY_RESOLVE: Pick<THREE.RenderTargetOptions, 'resolveDepthBuffer' | 'resolveStencilBuffer'> = { resolveDepthBuffer: false, resolveStencilBuffer: false };

const MAX_REUSE_FRAME_SECONDS = 1 / 45;
const MAX_REUSE_TRANSLATION_SQUARED = 0.18 ** 2;
const MIN_REUSE_ORIENTATION_DOT = Math.cos(THREE.MathUtils.degToRad(0.125));

export class PlanarReflection {
  readonly target: THREE.WebGLRenderTarget;
  readonly textureMatrix = new THREE.Matrix4();
  readonly strength: THREE.IUniform<number> = { value: 1 };
  private readonly mirrored = new THREE.PerspectiveCamera();
  private readonly eye = new THREE.Vector3();
  private readonly rotation = new THREE.Matrix4();
  private readonly ahead = new THREE.Vector3();
  private readonly eyeOrientation = new THREE.Quaternion();
  private readonly renderedEye = new THREE.Vector3();
  private readonly renderedOrientation = new THREE.Quaternion();
  private canReuse = false;

  constructor(samples = REFLECTION_MSAA_SAMPLES) {
    this.target = new THREE.WebGLRenderTarget(2, 2, { ...COLOR_ONLY_RESOLVE, type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples });
    this.mirrored.layers.set(REFLECTED_LAYER);
  }

  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    this.target.dispose();
    this.invalidate();
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(2, Math.floor(width)), Math.max(2, Math.floor(height)));
    this.invalidate();
  }

  invalidate(): void {
    this.canReuse = false;
  }

  update(renderer: Pick<THREE.WebGLRenderer, 'getRenderTarget' | 'setRenderTarget' | 'clear' | 'render'>,
    scene: THREE.Scene, camera: THREE.PerspectiveCamera, deltaSeconds: number): void {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (this.eye.y <= 0) {
      this.invalidate();
      return;
    }
    camera.getWorldQuaternion(this.eyeOrientation);
    if (this.canReuse && deltaSeconds <= MAX_REUSE_FRAME_SECONDS
      && this.eye.distanceToSquared(this.renderedEye) <= MAX_REUSE_TRANSLATION_SQUARED
      && Math.abs(this.eyeOrientation.dot(this.renderedOrientation)) >= MIN_REUSE_ORIENTATION_DOT
      && this.mirrored.projectionMatrix.equals(camera.projectionMatrix)) {
      this.canReuse = false;
      return;
    }
    this.canReuse = true;
    this.renderedEye.copy(this.eye);
    this.renderedOrientation.copy(this.eyeOrientation);
    this.rotation.extractRotation(camera.matrixWorld);
    this.ahead.set(0, 0, -1).applyMatrix4(this.rotation).add(this.eye);
    const mirrored = this.mirrored;
    mirrored.position.set(this.eye.x, -this.eye.y, this.eye.z);
    mirrored.up.set(0, 1, 0).applyMatrix4(this.rotation);
    mirrored.up.y *= -1;
    mirrored.lookAt(this.ahead.x, -this.ahead.y, this.ahead.z);
    mirrored.near = camera.near;
    mirrored.far = camera.far;
    mirrored.updateMatrixWorld();
    mirrored.projectionMatrix.copy(camera.projectionMatrix);
    mirrored.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirrored.projectionMatrix).multiply(mirrored.matrixWorldInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, mirrored);
    renderer.setRenderTarget(previous);
  }
}
