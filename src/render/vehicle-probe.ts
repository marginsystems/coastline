import { withSharedTransforms } from './shared-transforms.ts';
import * as THREE from 'three';
import { UNREFLECTED_LAYER } from './reflection.ts';

const PROBE = {
  layer: 2,
  size: 256,
  near: 0.16,
  far: 1600,
  height: 0.86,
  refreshTravel: 95,
  faceStride: 4,
  viewRadius: 3.4,
  moveThreshold: 0.35,
  verticalThreshold: 0.25,
  idleRefreshSeconds: 8,
  keySteps: { daylight: 50, rain: 20, sunset: 50 },
  keyBase: 100,
} as const;

export function probeEnvironmentKey(daylight: number, rain: number, sunset: number): number {
  const { keyBase, keySteps } = PROBE;
  return (Math.round(daylight * keySteps.daylight) * keyBase + Math.round(rain * keySteps.rain)) * keyBase + Math.round(sunset * keySteps.sunset);
}

export type ProbeRenderer = Pick<
  THREE.WebGLRenderer,
  'coordinateSystem' | 'getRenderTarget' | 'getActiveCubeFace' | 'getActiveMipmapLevel' | 'setRenderTarget' | 'clear' | 'render' | 'compileAsync' | 'shadowMap'
>;

export class VehicleProbe {
  private readonly target = new THREE.WebGLCubeRenderTarget(PROBE.size, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
  });
  private readonly camera = new THREE.CubeCamera(PROBE.near, PROBE.far, this.target);
  private readonly renderer: ProbeRenderer;
  private readonly scene: THREE.Scene;
  private readonly included: THREE.Object3D[] = [];
  private readonly viewProjection = new THREE.Matrix4();
  private readonly view = new THREE.Frustum();
  private readonly carBounds = new THREE.Sphere(new THREE.Vector3(), PROBE.viewRadius);
  private face = 0;
  private faceCooldown = 0;
  private nextCapture = Number.NEGATIVE_INFINITY;
  private lastCaptureSeconds = Number.NEGATIVE_INFINITY;
  private lastEnvironmentKey = Number.NaN;
  private interval = 0;
  private ready = false;
  private readonly filter: Pick<THREE.PMREMGenerator, 'fromCubemap' | 'dispose'>;
  private filtered: THREE.WebGLRenderTarget | null = null;

  constructor(
    renderer: ProbeRenderer,
    scene: THREE.Scene,
    venue: THREE.Group,
    dome: THREE.Mesh,
    filter: Pick<THREE.PMREMGenerator, 'fromCubemap' | 'dispose'>,
  ) {
    this.renderer = renderer;
    this.filter = filter;
    this.scene = scene;
    this.camera.layers.set(PROBE.layer);
    this.camera.coordinateSystem = renderer.coordinateSystem;
    this.camera.updateCoordinateSystem();
    dome.layers.enable(PROBE.layer);
    this.included.push(dome);
    const include = (object: THREE.Object3D): void => {
      if (object instanceof THREE.Light) object.layers.enable(PROBE.layer);
      if (!(object instanceof THREE.Mesh) || object.layers.isEnabled(UNREFLECTED_LAYER)) return;
      if (object.name === 'Malibu hills' || object.name === 'Malibu distant ranges') return;
      if (object instanceof THREE.InstancedMesh && object.name !== 'Skyline facades') return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      if (object.name === 'Skyline facades' || object.name === 'Santa Monica Mountains' || materials.every((material) => material instanceof THREE.MeshStandardMaterial)) {
        object.layers.enable(PROBE.layer);
        this.included.push(object);
      }
    };
    venue.traverse(include);
    scene.traverse((object) => { if (object instanceof THREE.Light) object.layers.enable(PROBE.layer); });
  }

  setInterval(seconds: number): void {
    if (seconds === this.interval) return;
    this.interval = seconds;
    this.invalidate();
  }

  async compile(): Promise<void> {
    const camera = this.camera.children[0];
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const { renderer } = this;
    const previous = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMip = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(this.target, 0);
    const compiled = this.included.map((object) => renderer.compileAsync(object, camera, this.scene));
    renderer.setRenderTarget(previous, previousFace, previousMip);
    await Promise.all(compiled);
  }

  private filterCapture(): THREE.Texture {
    this.filtered = this.filter.fromCubemap(this.target.texture, this.filtered);
    return this.filtered.texture;
  }

  prime(): THREE.Texture | null {
    if (this.interval <= 0) return null;
    const sky = this.scene.environment;
    const image = sky?.image;
    if (sky?.mapping === THREE.CubeUVReflectionMapping && sky.type === THREE.HalfFloatType &&
        image && typeof image === 'object' && 'height' in image && image.height === PROBE.size * 4) return sky;
    const { renderer } = this;
    const previous = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMip = renderer.getActiveMipmapLevel();
    for (let face = 0; face < this.camera.children.length; face++) {
      renderer.setRenderTarget(this.target, face);
      renderer.clear();
    }
    renderer.setRenderTarget(previous, previousFace, previousMip);
    return this.filterCapture();
  }

  invalidate(): void {
    this.face = 0;
    this.faceCooldown = 0;
    this.nextCapture = Number.NEGATIVE_INFINITY;
    this.lastCaptureSeconds = Number.NEGATIVE_INFINITY;
    this.lastEnvironmentKey = Number.NaN;
    this.ready = false;
  }

  async captureAll(x: number, y: number, z: number, seconds: number, mirror: THREE.IUniform<number>, environmentKey: number, yieldStep: () => Promise<void>): Promise<THREE.Texture | null> {
    if (this.interval <= 0) return null;
    this.camera.position.set(x, y + PROBE.height, z);
    this.camera.updateMatrixWorld(true);
    const { renderer } = this;
    for (let i = 0; i < this.camera.children.length; i++) {
      const faceCam = this.camera.children[i];
      if (!(faceCam instanceof THREE.PerspectiveCamera)) continue;
      const previous = renderer.getRenderTarget();
      const previousFace = renderer.getActiveCubeFace();
      const previousMip = renderer.getActiveMipmapLevel();
      const shadowUpdate = renderer.shadowMap.needsUpdate;
      const mirrorStrength = mirror.value;
      try {
        renderer.shadowMap.needsUpdate = i === 0;
        mirror.value = 0;
        renderer.setRenderTarget(this.target, i);
        renderer.clear();
        withSharedTransforms(this.scene, () => renderer.render(this.scene, faceCam));
      } finally {
        mirror.value = mirrorStrength;
        renderer.shadowMap.needsUpdate = shadowUpdate;
        renderer.setRenderTarget(previous, previousFace, previousMip);
      }
      await yieldStep();
    }
    const reflection = this.filterCapture();
    this.face = 0;
    this.faceCooldown = 0;
    this.nextCapture = seconds + this.interval;
    this.lastCaptureSeconds = seconds;
    this.lastEnvironmentKey = environmentKey;
    this.ready = true;
    return reflection;
  }

  update(x: number, y: number, z: number, seconds: number, mirror: THREE.IUniform<number>, observer: THREE.PerspectiveCamera | null, environmentKey = 0): THREE.Texture | null {
    if (this.interval <= 0) return null;
    const previousReflection = this.ready ? this.filtered?.texture ?? null : null;
    if (observer) {
      this.viewProjection.multiplyMatrices(observer.projectionMatrix, observer.matrixWorldInverse);
      this.view.setFromProjectionMatrix(this.viewProjection, observer.coordinateSystem);
      this.carBounds.center.set(x, y + PROBE.height, z);
      if (!this.view.intersectsSphere(this.carBounds)) {
        this.face = 0;
        return previousReflection;
      }
    }
    if (this.face === 0) {
      const travelled = Math.hypot(x - this.camera.position.x, z - this.camera.position.z);
      const lifted = Math.abs(y + PROBE.height - this.camera.position.y);
      const envChanged = environmentKey !== this.lastEnvironmentKey;
      const moved = travelled >= PROBE.moveThreshold || lifted >= PROBE.verticalThreshold;
      if (this.ready && !envChanged) {
        if (!moved && seconds - this.lastCaptureSeconds < PROBE.idleRefreshSeconds) return previousReflection;
        if (seconds < this.nextCapture && travelled < PROBE.refreshTravel) return previousReflection;
      }
      this.camera.position.set(x, y + PROBE.height, z);
      this.camera.updateMatrixWorld(true);
    }

    if (this.face > 0 && this.ready) {
      if (this.faceCooldown > 0) {
        this.faceCooldown -= 1;
        return previousReflection;
      }
      this.faceCooldown = PROBE.faceStride - 1;
    }

    const camera = this.camera.children[this.face];
    if (!(camera instanceof THREE.PerspectiveCamera)) return null;
    const { renderer } = this;
    const previous = renderer.getRenderTarget();
    const previousFace = renderer.getActiveCubeFace();
    const previousMip = renderer.getActiveMipmapLevel();
    const shadowUpdate = renderer.shadowMap.needsUpdate;
    const mirrorStrength = mirror.value;
    try {
      renderer.shadowMap.needsUpdate = false;
      mirror.value = 0;
      renderer.setRenderTarget(this.target, this.face);
      renderer.clear();
      renderer.render(this.scene, camera);
    } finally {
      mirror.value = mirrorStrength;
      renderer.shadowMap.needsUpdate = shadowUpdate;
      renderer.setRenderTarget(previous, previousFace, previousMip);
    }

    this.face = (this.face + 1) % this.camera.children.length;
    if (this.face === 0) {
      const reflection = this.filterCapture();
      this.nextCapture = seconds + this.interval;
      this.lastCaptureSeconds = seconds;
      this.lastEnvironmentKey = environmentKey;
      this.ready = true;
      return reflection;
    }
    return previousReflection;
  }

  dispose(): void {
    this.filtered?.dispose();
    this.filter.dispose();
    this.target.dispose();
  }
}
