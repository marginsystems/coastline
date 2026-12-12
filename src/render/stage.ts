import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { coastGradedOutput } from './coast-grade.ts';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { CameraShutter } from './camera-shutter.ts';
import { createEdgeAntialias, hdrSampleCounts, supportedSamples } from './antialias.ts';
import { CoastalAir, type CoastalSun } from './coastal-air.ts';
import { skipUnlitDirectLights } from './direct-lights.ts';
import { ExhaustHeat } from './exhaust-heat.ts';
import { barrelStrength, createLensShader, GRADE, guardedHighPass, LENS_ABERRATION, LENS_ASPECT, LENS_BLUR, LENS_DROPS, LENS_DROP_SECONDS, LENS_HEAT_COUNT, LENS_HEAT_STRENGTH, LENS_SATURATION, LENS_TIME, LENS_VIGNETTE, LENS_SPEED_LINES, speedLineStrength } from './lens-pass.ts';
import { budgetedPixelRatio, FULL_QUALITY, type QualityTier } from './quality.ts';
import { COLOR_ONLY_RESOLVE, PlanarReflection, REFLECTED_LAYER, UNREFLECTED_LAYER } from './reflection.ts';
import { stableShadowReceivers } from './stable-shadows.ts';
import { holdPrograms } from '../three-kit/held-programs.ts';
import { nextPoseTick } from '../three-kit/pose-once.ts';
import { createSteadyShadows } from '../three-kit/steady-shadows.ts';

export const RENDER = {
  exposure: 1.15,
  near: 0.3,
  far: 1600,
  bloomStrength: 0.36,
  bloomRadius: 0.56,
  bloomThreshold: 1.08,
  aoIntensity: 0.9,
  aoScale: 0.5,
  aoSamples: 6,
  aoDenoiseSamples: 6,
  reflectionFrameInterval: 3,
  compileBatchSize: 3,
  textureWarmBatch: 4,
  uniformWarmBatch: 2,
  vignetteBase: 0.32,
  vignetteSpeedBoost: 0.10,
  nitroVignette: 0.03,
  nitroShutter: 1.25,
  radialBlur: 0.009,
  nitroRadialBlur: 0.004,
  rushAberration: 0.002,
  nitroAberration: 0.001,
} as const;

class SceneAoPass extends GTAOPass {
  readonly hidden: THREE.Object3D[] = [];
  private readonly toggled: THREE.Object3D[] = [];

  override render(...args: Parameters<GTAOPass['render']>): void {
    this.toggled.length = 0;
    for (let i = 0; i < this.hidden.length; i++) {
      const object = this.hidden[i];
      if (!object || !object.visible) continue;
      object.visible = false;
      this.toggled.push(object);
    }
    super.render(...args);
    for (let i = 0; i < this.toggled.length; i++) {
      const object = this.toggled[i];
      if (object) object.visible = true;
    }
    this.toggled.length = 0;
  }

  override setSize(width: number, height: number): void {
    super.setSize(Math.max(2, Math.round(width * RENDER.aoScale)), Math.max(2, Math.round(height * RENDER.aoScale)));
  }
}

class MultisampledScenePass extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly source: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly copyMaterial: THREE.ShaderMaterial;
  private readonly copy: FullScreenQuad;

  constructor(scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(2, 2, { ...COLOR_ONLY_RESOLVE, type: THREE.HalfFloatType, samples, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.copyMaterial = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: this.source, opacity: { value: 1 } },
      vertexShader: CopyShader.vertexShader,
      fragmentShader: CopyShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.copy = new FullScreenQuad(this.copyMaterial);
  }

  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    this.target.dispose();
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height);
  }

  override render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const direct = this.target.samples === 0;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(direct ? readBuffer : this.target);
    renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(this.scene, this.camera);
    if (!direct) {
      this.source.value = this.target.texture;
      renderer.setRenderTarget(readBuffer);
      this.copy.render(renderer);
    }
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.target.dispose();
    this.copyMaterial.dispose();
    this.copy.dispose();
  }
}

export interface Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly reflection: PlanarReflection;
  hideFromAo(object: THREE.Object3D): void;
  clearAoHidden(): void;
  resetShutter(): void;
  setLens(rush: number, boosting: boolean, forwardSpeed: number, vehicle: THREE.Matrix4, seconds: number): void;
  setLensDrops(amount: number): void;
  setMotionEffects(on: boolean): void;
  setRenderScale(scale: number): void;
  setExhaustHeat(model: THREE.Matrix4, pipes: readonly THREE.Vector3[], viewHeight: number, speed: number, throttle: number, wetness: number, dt: number): void;
  setCoastalSun(sun: CoastalSun | undefined): void;
  setExposure(exposure: number): void;
  setSaturation(saturation: number): void;
  applyTier(tier: QualityTier): void;
  compile(object: THREE.Object3D): Promise<void>;
  compileInSlices(root: THREE.Object3D, yieldStep: () => Promise<void>, onSlice?: (done: number, total: number) => void): Promise<void>;
  primeNextFrame(): void;
  detailViewportSize(): { width: number; height: number };
  drawnSize(): { width: number; height: number };
  render(deltaSeconds: number): void;
}

export function compileMaterialKey(material: THREE.Material, object: THREE.Mesh): string {
  const has = (k: string): string => (Reflect.get(material, k) ? '1' : '0');
  const inst = object instanceof THREE.InstancedMesh ? `i${object.instanceColor ? 'c' : 'p'}` : object instanceof THREE.SkinnedMesh ? 'k' : 's';
  const morphs = object.geometry.morphAttributes['position']?.length ?? 0;
  const geoColor = object.geometry.hasAttribute('color') ? '1' : '0';
  return `${material.type}:${material.customProgramCacheKey()}:${inst}:sd${material.side}:m${morphs}:gc${geoColor}:${has('map')}${has('normalMap')}${has('roughnessMap')}${has('metalnessMap')}${has('aoMap')}${has('emissiveMap')}${has('alphaMap')}${has('envMap')}${has('flatShading')}${has('vertexColors')}${material.transparent ? 't' : 'o'}${material.alphaTest > 0 ? 'a' : 'n'}${object.receiveShadow ? 'r' : 'x'}`;
}

export function collectCompileTargets(root: THREE.Object3D): THREE.Mesh[] {
  const seen = new Set<string>();
  const targets: THREE.Mesh[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    const key = mats.map((m) => compileMaterialKey(m, object)).join('|');
    if (seen.has(key)) return;
    seen.add(key);
    targets.push(object);
  });
  return targets;
}

export function collectCompileTextures(root: THREE.Object3D): THREE.Texture[] {
  const seen = new Set<THREE.Texture>();
  const keys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap'] as const;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const mat of mats) {
      for (const k of keys) {
        const value: unknown = Reflect.get(mat, k);
        if (value instanceof THREE.Texture) seen.add(value);
      }
    }
  });
  return [...seen];
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  THREE.ShaderChunk.lights_fragment_begin = skipUnlitDirectLights(THREE.ShaderChunk.lights_fragment_begin);
  THREE.ShaderChunk.shadowmap_pars_fragment = stableShadowReceivers(THREE.ShaderChunk.shadowmap_pars_fragment);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, RENDER.near, RENDER.far);
  camera.layers.enable(REFLECTED_LAYER);
  camera.layers.enable(UNREFLECTED_LAYER);
  scene.add(camera);

  let tier = FULL_QUALITY;
  const gl = renderer.getContext();
  const sampleCounts = 'getInternalformatParameter' in gl ? hdrSampleCounts(gl) : [];
  const reflection = new PlanarReflection(0);
  const steadyShadows = createSteadyShadows();
  let frameCounter = 0;
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType }));
  const scenePass = new MultisampledScenePass(scene, camera, supportedSamples(tier.msaaSamples, sampleCounts));
  composer.addPass(scenePass);
  const ao = new SceneAoPass(scene, camera, 2, 2);
  ao.blendIntensity = RENDER.aoIntensity;
  ao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 1.6, scale: 1.25, samples: RENDER.aoSamples, screenSpaceRadius: false });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1.5, rings: 2, samples: RENDER.aoDenoiseSamples });
  composer.addPass(ao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(2, 2), RENDER.bloomStrength, RENDER.bloomRadius, RENDER.bloomThreshold);
  bloom.materialHighPassFilter.fragmentShader = guardedHighPass(bloom.materialHighPassFilter.fragmentShader);
  bloom.materialHighPassFilter.needsUpdate = true;
  composer.addPass(bloom);
  const air = new CoastalAir();
  let coastalSun: CoastalSun | undefined;
  const heat = new ExhaustHeat();
  const shutter = new CameraShutter();
  const lens = new ShaderPass(new THREE.ShaderMaterial(createLensShader(heat, ao.depthTexture, camera.near, camera.far, shutter, air)));
  composer.addPass(lens);
  const output = coastGradedOutput();
  composer.addPass(output);
  let morphology: SMAAPass | undefined;
  const edgeAntialias = createEdgeAntialias();
  composer.addPass(edgeAntialias);

  let nativePixelRatio = 1;
  let renderScale = 1;
  let viewWidth = 1;
  let viewHeight = 1;
  let gradeSeconds = 0;
  let dropSeconds = 0;
  let motionEffects = true;
  let lightsStale = false;
  const noLights = new THREE.Object3D();

  const setLensUniform = (name: string, value: number): void => {
    const uniform = lens.uniforms[name];
    if (uniform) uniform.value = value;
  };

  function resize(): void {
    const width = Math.max(1, window.innerWidth), height = Math.max(1, window.innerHeight);
    viewWidth = width;
    viewHeight = height;
    nativePixelRatio = budgetedPixelRatio(tier, window.devicePixelRatio, width, height);
    const pixelRatio = nativePixelRatio * renderScale;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);
    if (!tier.morphologicalAA) morphology?.setSize(1, 1);
    reflection.setSize(width * pixelRatio * Math.max(tier.reflectionScale, 0.05), height * pixelRatio * Math.max(tier.reflectionScale, 0.05));
    setLensUniform(LENS_ASPECT, width / height);
    renderer.getDrawingBufferSize(shutter.screenSize);
    shutter.reset();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function applyTier(next: QualityTier): void {
    tier = next;
    const samples = supportedSamples(next.msaaSamples, sampleCounts);
    scenePass.setSamples(samples);
    ao.enabled = next.ambientOcclusion;
    bloom.enabled = next.bloom;
    const useMorphology = next.morphologicalAA && samples === 0;
    if (useMorphology && !morphology) {
      morphology = new SMAAPass();
      composer.insertPass(morphology, composer.passes.indexOf(output));
    }
    if (morphology) morphology.enabled = useMorphology;
    edgeAntialias.enabled = !useMorphology && samples === 0;
    reflection.strength.value = next.reflectionScale > 0 ? 1 : 0;
    resize();
  }

  applyTier(tier);
  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    reflection,
    hideFromAo(object) { ao.hidden.push(object); },
    clearAoHidden() { ao.hidden.length = 0; },
    resetShutter() { shutter.reset(); },
    setLens(rush, boosting, forwardSpeed, vehicle, seconds) {
      setLensUniform('uBarrel', barrelStrength(camera.fov));
      const shutterScale = shutter.update(camera, vehicle, seconds, forwardSpeed, tier.shutter && motionEffects);
      setLensUniform('uShutter', shutterScale * (boosting ? RENDER.nitroShutter : 1));
      setLensUniform(LENS_SPEED_LINES, speedLineStrength(forwardSpeed, motionEffects ? tier.speedLines : 0));
      const radial = rush * RENDER.radialBlur + (boosting ? RENDER.nitroRadialBlur : 0);
      setLensUniform(LENS_BLUR, motionEffects && !tier.shutter && forwardSpeed > 0 ? radial : 0);
      setLensUniform(LENS_ABERRATION, rush * RENDER.rushAberration + (boosting ? RENDER.nitroAberration : 0));
      setLensUniform(LENS_VIGNETTE, RENDER.vignetteBase + rush * RENDER.vignetteSpeedBoost + (boosting ? RENDER.nitroVignette : 0));
    },
    setLensDrops(amount) { setLensUniform(LENS_DROPS, amount); },
    setMotionEffects(on) {
      motionEffects = on;
      if (!on) shutter.reset();
    },
    setRenderScale(scale) {
      if (scale === renderScale) return;
      renderScale = scale;
      resize();
    },
    setExhaustHeat(model, pipes, viewHeight, speed, throttle, wetness, dt) {
      heat.update(camera, model, pipes, viewHeight, tier.ambientOcclusion ? tier.exhaustHeat : 0, speed, throttle, wetness, dt);
      setLensUniform(LENS_HEAT_COUNT, heat.count);
      setLensUniform(LENS_HEAT_STRENGTH, heat.strength);
    },
    setCoastalSun(sun) { coastalSun = sun; },
    setExposure(exposure) { renderer.toneMappingExposure = exposure; },
    setSaturation(saturation) { setLensUniform(LENS_SATURATION, saturation); },
    applyTier,
    async compile(object) {
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(scenePass.target);
      const compiled = renderer.compileAsync(object, camera, scene);
      renderer.setRenderTarget(previous);
      await compiled;
      await renderer.compileAsync(noLights, camera, scene);
      lightsStale = false;
    },
    async compileInSlices(root, yieldStep, onSlice) {
      steadyShadows.steady(root);
      const textures = collectCompileTextures(root);
      for (let i = 0; i < textures.length; i += RENDER.textureWarmBatch) {
        const end = Math.min(textures.length, i + RENDER.textureWarmBatch);
        for (let j = i; j < end; j++) {
          const tex = textures[j];
          if (tex) renderer.initTexture(tex);
        }
        await yieldStep();
      }
      const targets = collectCompileTargets(root);
      const total = Math.max(1, targets.length);
      for (let i = 0; i < targets.length; i += RENDER.compileBatchSize) {
        const batch = targets.slice(i, i + RENDER.compileBatchSize);
        const hidden: THREE.Object3D[] = [];
        const zeroCount: THREE.InstancedMesh[] = [];
        for (const item of batch) {
          let cur: THREE.Object3D | null = item;
          while (cur) {
            if (!cur.visible) {
              cur.visible = true;
              hidden.push(cur);
            }
            cur = cur.parent;
          }
          if (item instanceof THREE.InstancedMesh && item.count === 0) {
            item.count = 1;
            zeroCount.push(item);
          }
        }
        const previous = renderer.getRenderTarget();
        try {
          renderer.setRenderTarget(scenePass.target);
          const jobs = batch.map((item) => renderer.compileAsync(item, camera, scene));
          renderer.setRenderTarget(previous);
          await Promise.all(jobs);
        } finally {
          renderer.setRenderTarget(previous);
          for (const inst of zeroCount) inst.count = 0;
          for (const obj of hidden) obj.visible = false;
        }
        onSlice?.(Math.min(targets.length, i + batch.length), total);
        await yieldStep();
      }
      await renderer.compileAsync(noLights, camera, scene);
      lightsStale = false;
      await yieldStep();
      holdPrograms(renderer);
      const programs = renderer.info.programs ?? [];
      for (let i = 0; i < programs.length; i += RENDER.uniformWarmBatch) {
        const end = Math.min(programs.length, i + RENDER.uniformWarmBatch);
        for (let j = i; j < end; j++) programs[j]?.getUniforms();
        await yieldStep();
      }
      if (bloom.enabled) {
        bloom.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await yieldStep();
      }
      lens.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
      await yieldStep();
      output.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
      await yieldStep();
      if (edgeAntialias.enabled) {
        edgeAntialias.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await yieldStep();
      }
      if (morphology?.enabled) {
        morphology.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await yieldStep();
      }
      renderer.setRenderTarget(null);
      holdPrograms(renderer);
    },
    primeNextFrame() {
      steadyShadows.steady(scene);
      holdPrograms(renderer);
    },
    detailViewportSize() {
      return { width: Math.round(viewWidth * nativePixelRatio), height: Math.round(viewHeight * nativePixelRatio) };
    },
    drawnSize() {
      return { width: canvas.width, height: canvas.height };
    },
    render(deltaSeconds) {
      nextPoseTick();
      steadyShadows.sweep(scene);
      camera.updateMatrixWorld();
      gradeSeconds = (gradeSeconds + deltaSeconds) % GRADE.grainSeedWrapSeconds;
      setLensUniform(LENS_TIME, gradeSeconds);
      dropSeconds += deltaSeconds;
      setLensUniform(LENS_DROP_SECONDS, dropSeconds);
      if (lightsStale) {
        lightsStale = false;
        renderer.compile(noLights, camera, scene);
      }
      renderer.shadowMap.needsUpdate = false;
      frameCounter += 1;
      if (tier.reflectionScale > 0 && frameCounter > 1 && (frameCounter === 2 || frameCounter % RENDER.reflectionFrameInterval === 0)) {
        reflection.update(renderer, scene, camera, deltaSeconds);
      }
      air.update(camera, coastalSun, tier.coastalAirSteps);
      composer.render(deltaSeconds);
      holdPrograms(renderer);
    },
  };
}
