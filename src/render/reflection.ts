import { BELOW_GROUND } from './relief.ts';
import * as THREE from 'three';

export const REFLECTED_LAYER = 0;
export const UNREFLECTED_LAYER = 1;
export const REFLECTION_MSAA_SAMPLES = 4;
export const COLOR_ONLY_RESOLVE: Pick<THREE.RenderTargetOptions, 'resolveDepthBuffer' | 'resolveStencilBuffer'> = { resolveDepthBuffer: false, resolveStencilBuffer: false };
export const REFLECTION = { keepWarmSeconds: 2.5 } as const;

const WATER_VISIBILITY = { onset: 0.012, full: 0.12 } as const;
const MIRROR_FILTER = { anisotropy: 16, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter } as const;

const WET_REUSE = {
  minDynamicLevel: 2,
  maxFrameSeconds: 1 / 16,
  maxTravelSquared: 1.25 ** 2,
  minOrientationDot: Math.cos(THREE.MathUtils.degToRad(.45)),
  projectionTolerance: .004,
} as const;

const MAX_REUSE_FRAME_SECONDS = 1 / 45;
const MAX_REUSE_TRANSLATION_SQUARED = 0.18 ** 2;
const MIN_REUSE_ORIENTATION_DOT = Math.cos(THREE.MathUtils.degToRad(0.125));

function projectionMatches(previous: THREE.Matrix4, current: THREE.Matrix4, limited: boolean): boolean {
  if (!limited) return previous.equals(current);
  for (let i = 0; i < previous.elements.length; i++) {
    const a = previous.elements[i], b = current.elements[i];
    if (a === undefined || b === undefined || Math.abs(a - b) > WET_REUSE.projectionTolerance) return false;
  }
  return true;
}

export class PlanarReflection {
  readonly target: THREE.WebGLRenderTarget;
  readonly textureMatrix = new THREE.Matrix4();
  readonly strength: THREE.IUniform<number> = { value: 0 };
  private coverage = 1;
  private raining = false;
  private idleSeconds = 0;
  private readonly desired: { width: number; height: number; samples: number };
  private readonly mirrored = new THREE.PerspectiveCamera();
  private readonly eye = new THREE.Vector3();
  private readonly rotation = new THREE.Matrix4();
  private readonly ahead = new THREE.Vector3();
  private readonly eyeOrientation = new THREE.Quaternion();
  private readonly renderedEye = new THREE.Vector3();
  private readonly renderedOrientation = new THREE.Quaternion();
  private canReuse = false;

  constructor(samples = REFLECTION_MSAA_SAMPLES) {
    this.desired = { width: 2, height: 2, samples };
    this.target = new THREE.WebGLRenderTarget(2, 2, { ...COLOR_ONLY_RESOLVE, ...MIRROR_FILTER, type: THREE.HalfFloatType, samples });
    this.mirrored.layers.set(REFLECTED_LAYER);
    this.mirrored.userData[BELOW_GROUND] = true;
  }

  get desiredSize(): { readonly width: number; readonly height: number; readonly samples: number } {
    return this.desired;
  }

  private restoreTarget(): void {
    if (this.target.samples !== this.desired.samples) {
      this.target.samples = this.desired.samples;
      this.target.dispose();
    }
    if (this.target.width !== this.desired.width || this.target.height !== this.desired.height) {
      this.target.setSize(this.desired.width, this.desired.height);
    }
  }

  setSamples(samples: number): void {
    this.desired.samples = samples;
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    this.target.dispose();
    this.invalidate();
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.desired.width = w;
    this.desired.height = h;
    if (this.coverage > 0) {
      this.target.setSize(w, h);
    } else if (this.idleSeconds >= REFLECTION.keepWarmSeconds) {
      this.target.setSize(1, 1);
    }
    this.invalidate();
  }

  setWater(rain: number, retained: number): void {
    this.raining = rain > WATER_VISIBILITY.onset;
    this.coverage = THREE.MathUtils.smoothstep(Math.max(rain, retained), WATER_VISIBILITY.onset, WATER_VISIBILITY.full);
    if (!this.coverage) {
      this.invalidate();
      return;
    }
    this.idleSeconds = 0;
    this.restoreTarget();
  }

  get needsCapture(): boolean {
    return this.coverage > 0 && this.strength.value === 0;
  }

  invalidate(): void {
    this.strength.value = 0;
    this.canReuse = false;
  }

  update(renderer: Pick<THREE.WebGLRenderer, 'getRenderTarget' | 'setRenderTarget' | 'clear' | 'render'>,
    scene: THREE.Scene, camera: THREE.PerspectiveCamera, deltaSeconds: number, dynamicLevel = 0): void {
    if (!this.coverage) {
      this.idleSeconds += deltaSeconds;
      if (this.idleSeconds >= REFLECTION.keepWarmSeconds) {
        this.target.setSize(1, 1);
      }
      return;
    }
    this.idleSeconds = 0;
    this.restoreTarget();
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (this.eye.y <= 0) {
      this.invalidate();
      return;
    }
    this.strength.value = this.coverage;
    camera.getWorldQuaternion(this.eyeOrientation);
    const resting = !this.raining && deltaSeconds <= MAX_REUSE_FRAME_SECONDS;
    const limited = this.raining && dynamicLevel >= WET_REUSE.minDynamicLevel && deltaSeconds <= WET_REUSE.maxFrameSeconds;
    if (this.canReuse && (resting || limited)
      && this.eye.distanceToSquared(this.renderedEye) <= (limited ? WET_REUSE.maxTravelSquared : MAX_REUSE_TRANSLATION_SQUARED)
      && Math.abs(this.eyeOrientation.dot(this.renderedOrientation)) >= (limited ? WET_REUSE.minOrientationDot : MIN_REUSE_ORIENTATION_DOT)
      && projectionMatches(this.mirrored.projectionMatrix, camera.projectionMatrix, limited)) {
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
