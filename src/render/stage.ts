import { createSliceYielder } from '../boot-progress.ts';
import { PacificReflection } from './pacific-reflection.ts';
import { cacheViewLights } from './view-lights.ts';
import { withSharedTransforms } from './shared-transforms.ts';
import { reliefRenderer } from './relief.ts';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { SceneAoPass } from './scene-depth.ts';
import { coastGradedOutput } from './coast-grade.ts';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { CameraShutter } from './camera-shutter.ts';
import { SteadyView } from './steady-view.ts';
import { createEdgeAntialias, createMorphologyAntialias, hdrSampleCounts, morphologyInsertIndex, supportedSamples } from './antialias.ts';
import { CoastalAir, type CoastalSun } from './coastal-air.ts';
import { applyDynamicToTier, DYNAMIC_LEVELS, DynamicScaleGovernor, type DynamicLevel } from './dynamic-scale.ts';
import { skipUnlitDirectLights } from './direct-lights.ts';
import { skipEmptyDraws } from './empty-draws.ts';
import { ExhaustHeat } from './exhaust-heat.ts';
import { LensRain } from './lens-rain.ts';
import { barrelStrength, createLensShader, GRADE, guardedHighPass, LENS_ABERRATION, LENS_ASPECT, LENS_BLUR, LENS_DROPS, LENS_WATER, LENS_HEAT_COUNT, LENS_HEAT_STRENGTH, LENS_SATURATION, LENS_TIME, LENS_VIGNETTE, LENS_SPEED_LINES, peripheralBlurStrength, speedLineStrength } from './lens-pass.ts';
import { budgetedPixelRatio, FULL_QUALITY, type QualityTier } from './quality.ts';
import { PlanarReflection, REFLECTED_LAYER, UNREFLECTED_LAYER } from './reflection.ts';
import { stableShadowReceivers } from './stable-shadows.ts';
import { groundBeforeGlow } from './transparent-order.ts';
import { holdPrograms } from '../three-kit/held-programs.ts';
import { nextPoseTick } from '../three-kit/pose-once.ts';
import { createSteadyShadows } from '../three-kit/steady-shadows.ts';
import { bindTextureTranscoder } from '../world/model-loader.ts';
import { loadedDecodedTextures } from '../world/surfaces.ts';
import { buildingSunUniforms } from './building-sun.ts';
import { streetProbeUniforms } from './street-probes.ts';
import { collectFirstDraws, drawForFirstTime, drawInBatches, drawsSettled, programsHeld, sceneBuffer, warmupScene } from './first-draws.ts';
import {
  collectCompileTargets,
  collectCompileTextures,
  collectShadowTargets,
  kickScopedCompile,
  makeShadowDepthMaterial,
  type ScopedCompileRenderer,
  type ShadowCompileTarget,
} from './stage-compile.ts';

export {
  collectCompileTargets,
  collectCompileTextures,
  collectShadowTargets,
  kickScopedCompile,
  type ScopedCompileRenderer,
  type ShadowCompileTarget,
};

export const RENDER = {
  exposure: 1.15,
  near: 0.3,
  far: 1600,
  bloomStrength: 0.19,
  bloomRadius: 0.42,
  bloomThreshold: 1.36,
  aoIntensity: 0.92,
  aoRadius: 0.64,
  aoThickness: 0.34,
  aoDenoiseRadius: 3,
  aoScale: 0.4,
  aoSamples: 4,
  aoDenoiseSamples: 3,
  compileBatchSize: 8,
  compileSliceMs: 6,
  textureWarmSliceMs: 10,
  uniformWarmSliceMs: 5,
  compileMaxPolls: 240,
  vignetteBase: 0.21,
  vignetteSpeedBoost: 0.14,
  nitroVignette: 0.06,
  nitroShutter: 1.55,
  radialBlur: 0.038,
  nitroRadialBlur: 0.024,
  rushAberration: 0.0042,
  nitroAberration: 0.0032,
} as const;

export class MultisampledScenePass extends Pass {
  readonly depth = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  readonly target: THREE.WebGLRenderTarget;
  readonly warmup: THREE.WebGLRenderTarget;
  skipCopy = false;
  shadowStride = 1;
  lastCalls = 0;
  lastTriangles = 0;
  private shadowFrame = 0;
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
    this.target = sceneBuffer(samples, this.depth);
    this.warmup = sceneBuffer(samples, new THREE.DepthTexture(2, 2, THREE.UnsignedIntType));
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
    for (const buffer of [this.target, this.warmup]) {
      buffer.samples = samples;
      buffer.dispose();
    }
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height);
  }

  invalidateShadow(): void {
    this.shadowFrame = 0;
  }

  override render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
    const stride = Math.max(1, this.shadowStride);
    renderer.shadowMap.needsUpdate = (this.shadowFrame % stride) === 0;
    this.shadowFrame += 1;
    renderer.setTransparentSort(groundBeforeGlow);
    renderer.render(this.scene, this.camera);
    this.lastCalls = renderer.info.render.calls;
    this.lastTriangles = renderer.info.render.triangles;
    renderer.setTransparentSort(null);
    if (!this.skipCopy) {
      this.source.value = this.target.texture;
      renderer.setRenderTarget(readBuffer);
      this.copy.render(renderer);
    }
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.target.dispose();
    this.warmup.dispose();
    this.copyMaterial.dispose();
    this.copy.dispose();
  }
}

export interface Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly reflection: PlanarReflection;
  readonly pacific: PacificReflection;
  resetShutter(): void;
  setLens(rush: number, boosting: boolean, forwardSpeed: number, vehicle: THREE.Matrix4, seconds: number): void;
  setLensDrops(amount: number): void;
  setMotionEffects(on: boolean): void;
  setRenderScale(scale: number): void;
  setAutoScale(enabled: boolean): void;
  activeQuality(): QualityTier;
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
  sceneStats(): { readonly calls: number; readonly triangles: number; readonly dynamicLevel: number; readonly msaaSamples: number; readonly shadowStride: number; readonly lateShaders: number };
  render(deltaSeconds: number): void;
}

class FusedBloomPass extends UnrealBloomPass {
  skipBlend = false;
  sourceTexture: THREE.Texture | null = null;
  aoTexture: THREE.Texture | null = null;
  aoIntensity = 0;
  private readonly quad = new FullScreenQuad();
  private readonly savedClearColor = new THREE.Color();
  private readonly dirX = new THREE.Vector2(1, 0);
  private readonly dirY = new THREE.Vector2(0, 1);

  get outputTexture(): THREE.Texture | null {
    return this.renderTargetsHorizontal[0]?.texture ?? null;
  }

  override setSize(width: number, height: number): void {
    super.setSize(Math.max(2, Math.round(width * 0.25)), Math.max(2, Math.round(height * 0.25)));
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean): void {
    if (!this.skipBlend) {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      return;
    }
    renderer.getClearColor(this.savedClearColor);
    const savedAlpha = renderer.getClearAlpha();
    const savedAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    if (maskActive) renderer.state.buffers.stencil.setTest(false);
    const highUniforms = this.materialHighPassFilter.uniforms;
    if (highUniforms['tDiffuse']) highUniforms['tDiffuse'].value = this.sourceTexture ?? readBuffer.texture;
    if (highUniforms['luminosityThreshold']) highUniforms['luminosityThreshold'].value = this.threshold;
    if (highUniforms['uAoTex']) highUniforms['uAoTex'].value = this.aoTexture;
    if (highUniforms['uAoIntensity']) highUniforms['uAoIntensity'].value = this.aoIntensity;
    this.quad.material = this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);
    this.quad.render(renderer);

    let inputTarget = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const blur = this.separableBlurMaterials[i];
      const horiz = this.renderTargetsHorizontal[i];
      const vert = this.renderTargetsVertical[i];
      if (!blur || !horiz || !vert) continue;
      this.quad.material = blur;
      if (blur.uniforms['colorTexture']) blur.uniforms['colorTexture'].value = inputTarget.texture;
      if (blur.uniforms['direction']) blur.uniforms['direction'].value = this.dirX;
      renderer.setRenderTarget(horiz);
      this.quad.render(renderer);
      if (blur.uniforms['colorTexture']) blur.uniforms['colorTexture'].value = horiz.texture;
      if (blur.uniforms['direction']) blur.uniforms['direction'].value = this.dirY;
      renderer.setRenderTarget(vert);
      this.quad.render(renderer);
      inputTarget = vert;
    }

    const compUniforms = this.compositeMaterial.uniforms;
    if (compUniforms['bloomStrength']) compUniforms['bloomStrength'].value = this.strength;
    if (compUniforms['bloomRadius']) compUniforms['bloomRadius'].value = this.radius;
    if (compUniforms['bloomTintColors']) compUniforms['bloomTintColors'].value = this.bloomTintColors;
    const out = this.renderTargetsHorizontal[0];
    if (out) {
      this.quad.material = this.compositeMaterial;
      renderer.setRenderTarget(out);
      this.quad.render(renderer);
    }
    if (maskActive) renderer.state.buffers.stencil.setTest(true);
    renderer.setClearColor(this.savedClearColor, savedAlpha);
    renderer.autoClear = savedAutoClear;
  }

  override dispose(): void {
    super.dispose();
    this.quad.dispose();
  }
}

function isTextureReadyForUpload(texture: THREE.Texture): boolean {
  const image: unknown = texture.image;
  if (image === undefined || image === null) return false;
  if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) {
    return image.complete && image.naturalWidth > 0;
  }
  return true;
}

export function programReady(program: THREE.WebGLProgram): boolean {
  const check: unknown = Reflect.get(program, 'isReady');
  return typeof check === 'function' ? Boolean(check.call(program)) : true;
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  THREE.ShaderChunk.lights_fragment_begin = skipUnlitDirectLights(THREE.ShaderChunk.lights_fragment_begin);
  THREE.ShaderChunk.shadowmap_pars_fragment = stableShadowReceivers(THREE.ShaderChunk.shadowmap_pars_fragment);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  bindTextureTranscoder(renderer);
  skipEmptyDraws(renderer);
  const prod = typeof import.meta.env === 'object' && import.meta.env !== null && import.meta.env.PROD === true;
  if (prod) renderer.debug.checkShaderErrors = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;
  reliefRenderer(renderer, scene);
  const prepareLights = cacheViewLights(renderer, scene);
  let lateShaders = 0;
  const camera = new THREE.PerspectiveCamera(60, 1, RENDER.near, RENDER.far);
  camera.layers.enable(REFLECTED_LAYER);
  camera.layers.enable(UNREFLECTED_LAYER);
  scene.add(camera);

  let tier = FULL_QUALITY;
  const gl = renderer.getContext();
  const sampleCounts = 'getInternalformatParameter' in gl ? hdrSampleCounts(gl) : [];
  const pacific = new PacificReflection();
  const reflection = new PlanarReflection(supportedSamples(tier.msaaSamples, sampleCounts));
  const steadyShadows = createSteadyShadows();
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType }));
  const scenePass = new MultisampledScenePass(scene, camera, supportedSamples(tier.msaaSamples, sampleCounts));
  composer.addPass(scenePass);
  const ao = new SceneAoPass(scene, camera, scenePass.depth, RENDER.aoScale);
  ao.sourceTexture = scenePass.target.texture;
  ao.blendIntensity = RENDER.aoIntensity;
  ao.updateGtaoMaterial({ radius: RENDER.aoRadius, distanceExponent: 1.55, thickness: RENDER.aoThickness, scale: 1.44, samples: RENDER.aoSamples, screenSpaceRadius: false });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 0.34, normalPhi: 4, radius: RENDER.aoDenoiseRadius, radiusExponent: 1.5, rings: 2, samples: RENDER.aoDenoiseSamples });
  composer.addPass(ao);
  const steadyView = new SteadyView(camera, scenePass.depth);
  steadyView.sourceTexture = scenePass.target.texture;
  composer.addPass(steadyView);
  const bloom = new FusedBloomPass(new THREE.Vector2(2, 2), RENDER.bloomStrength, RENDER.bloomRadius, RENDER.bloomThreshold);
  bloom.skipBlend = true;
  bloom.materialHighPassFilter.uniforms['uAoTex'] = { value: ao.aoTexture };
  bloom.materialHighPassFilter.uniforms['uAoIntensity'] = { value: 0 };
  bloom.materialHighPassFilter.fragmentShader = guardedHighPass(bloom.materialHighPassFilter.fragmentShader);
  bloom.materialHighPassFilter.needsUpdate = true;
  composer.addPass(bloom);
  const air = new CoastalAir();
  let coastalSun: CoastalSun | undefined;
  const heat = new ExhaustHeat();
  const shutter = new CameraShutter();
  const lens = new ShaderPass(new THREE.ShaderMaterial(createLensShader(heat, ao.depthTexture, camera.near, camera.far, shutter, air)));
  const bloomTexUniform = lens.uniforms['uBloomTex'];
  if (bloomTexUniform) bloomTexUniform.value = bloom.outputTexture;
  const sceneTexUniform = lens.uniforms['uSceneTex'];
  const showSteadyView = (): void => {
    bloom.sourceTexture = steadyView.texture;
    if (sceneTexUniform) sceneTexUniform.value = steadyView.texture;
  };
  steadyView.onResolved = showSteadyView;
  composer.addPass(lens);
  const output = coastGradedOutput();
  composer.addPass(output);
  let morphology: SMAAPass | undefined;
  const edgeAntialias = createEdgeAntialias();
  composer.addPass(edgeAntialias);

  let nativePixelRatio = 1;
  let renderScale = 1;
  let dynamicScale = 1;
  let dynamicLevel: DynamicLevel = DYNAMIC_LEVELS[0] ?? {
    scale: 1, msaaSamples: 4, shadowStride: 1, grassDensity: 1, treeDetailMetres: 112, hillOakMetres: 1600,
    townDetailMetres: 190, coastalAirSteps: 8, ambientOcclusion: true, trafficExhaustMetres: 34,
  };
  let activeTier: QualityTier = tier;
  let autoScaleWanted = true;
  let lastRenderAt = 0;
  let viewWidth = 1;
  let viewHeight = 1;
  let gradeSeconds = 0;
  const lensRain = new LensRain();
  const water = lens.uniforms[LENS_WATER];
  if (water) water.value = lensRain.texture;
  let lensExposure = 0;
  let airSpeed = 0;
  let motionEffects = true;
  let lightsStale = false;
  let compileChain: Promise<void> = Promise.resolve();
  const governor = new DynamicScaleGovernor();
  const noLights = new THREE.Object3D();
  const drawFirst = (meshes: readonly THREE.Mesh[], onBatch?: (share: number) => void): Promise<void> => {
    const draws = collectFirstDraws(meshes, (material) => programsHeld(renderer, material));
    return drawInBatches(draws, scene, camera, {
      draw: (stand) => drawForFirstTime(renderer, scenePass.warmup, camera, stand),
      settled: () => drawsSettled(gl),
      now: () => performance.now(),
      unseen: () => document.hidden,
    }, (done) => onBatch?.(done / draws.length));
  };

  const setLensUniform = (name: string, value: number): void => {
    const uniform = lens.uniforms[name];
    if (uniform) uniform.value = value;
  };

  function syncAntialias(samples: number): void {
    const useMorphology = tier.morphologicalAA && samples === 0;
    if (useMorphology && !morphology) {
      morphology = createMorphologyAntialias();
      composer.insertPass(morphology, morphologyInsertIndex(composer.passes, output));
    }
    if (morphology) morphology.enabled = useMorphology;
    edgeAntialias.enabled = !useMorphology && samples === 0;
    const fuseOutput = !useMorphology && !edgeAntialias.enabled;
    output.enabled = !fuseOutput;
    setLensUniform('uFuseOutput', fuseOutput ? 1 : 0);
  }

  function syncDynamicLevel(next: DynamicLevel): void {
    const scaleChanged = next.scale !== dynamicScale;
    const samples = supportedSamples(Math.min(tier.msaaSamples, next.msaaSamples), sampleCounts);
    const samplesChanged = scenePass.target.samples !== samples;
    dynamicLevel = next;
    dynamicScale = next.scale;
    activeTier = applyDynamicToTier(tier, next);
    scenePass.shadowStride = next.shadowStride;
    ao.enabled = activeTier.ambientOcclusion;
    steadyView.aoIntensity = ao.enabled ? ao.blendIntensity : 0;
    if (samplesChanged) {
      scenePass.setSamples(samples);
      reflection.setSamples(samples);
      syncAntialias(samples);
    }
    if (scaleChanged || samplesChanged) resize();
  }

  function resize(): void {
    const width = Math.max(1, window.innerWidth), height = Math.max(1, window.innerHeight);
    viewWidth = width;
    viewHeight = height;
    nativePixelRatio = budgetedPixelRatio(tier, window.devicePixelRatio, width, height);
    const pixelRatio = nativePixelRatio * renderScale * dynamicScale;
    const drawnWidth = Math.max(1, Math.floor(width * pixelRatio));
    const drawnHeight = Math.max(1, Math.floor(height * pixelRatio));
    renderer.setPixelRatio(1);
    renderer.setSize(drawnWidth, drawnHeight, false);
    composer.setPixelRatio(1);
    composer.setSize(drawnWidth, drawnHeight);
    if (!tier.morphologicalAA) morphology?.setSize(1, 1);
    reflection.setSize(drawnWidth * Math.max(tier.reflectionScale, 0.05), drawnHeight * Math.max(tier.reflectionScale, 0.05));
    setLensUniform(LENS_ASPECT, width / height);
    renderer.getDrawingBufferSize(shutter.screenSize);
    shutter.reset();
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function applyTier(next: QualityTier): void {
    tier = next;
    activeTier = applyDynamicToTier(tier, dynamicLevel);
    const samples = supportedSamples(Math.min(next.msaaSamples, dynamicLevel.msaaSamples), sampleCounts);
    scenePass.setSamples(samples);
    reflection.setSamples(samples);
    scenePass.shadowStride = dynamicLevel.shadowStride;
    scenePass.invalidateShadow();
    scenePass.skipCopy = true;
    ao.enabled = activeTier.ambientOcclusion;
    ao.skipComposite = true;
    ao.needsSwap = false;
    steadyView.aoTexture = ao.aoTexture;
    steadyView.aoIntensity = ao.enabled ? ao.blendIntensity : 0;
    bloom.aoIntensity = 0;
    bloom.enabled = next.bloom;
    setLensUniform('uBloomActive', next.bloom ? 1 : 0);
    setLensUniform('uUseSceneTex', 1);
    setLensUniform('uAoIntensity', 0);
    syncAntialias(samples);
    reflection.invalidate();
    if (tier.reflectionScale <= 0) pacific.target.setSize(1, 1);
    pacific.invalidate();
    resize();
  }

  applyTier(tier);
  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    reflection,
    pacific,
    resetShutter() {
      shutter.reset();
      steadyView.reset();
    },
    setLens(rush, boosting, forwardSpeed, vehicle, seconds) {
      steadyView.vehicle = vehicle;
      airSpeed = forwardSpeed;
      setLensUniform('uBarrel', barrelStrength(camera.fov));
      const shutterScale = shutter.update(camera, vehicle, seconds, forwardSpeed, tier.shutter && motionEffects);
      setLensUniform('uShutter', shutterScale * (boosting ? RENDER.nitroShutter : 1));
      setLensUniform(LENS_SPEED_LINES, speedLineStrength(forwardSpeed, motionEffects ? tier.speedLines : 0));
      const radial = peripheralBlurStrength(rush, forwardSpeed, boosting, RENDER.radialBlur, RENDER.nitroRadialBlur);
      setLensUniform(LENS_BLUR, motionEffects && forwardSpeed > 0 ? radial : 0);
      setLensUniform(LENS_ABERRATION, rush * RENDER.rushAberration + (boosting ? RENDER.nitroAberration : 0));
      setLensUniform(LENS_VIGNETTE, RENDER.vignetteBase + rush * RENDER.vignetteSpeedBoost + (boosting ? RENDER.nitroVignette : 0));
    },
    setLensDrops(amount) { lensExposure = amount; },
    setMotionEffects(on) {
      motionEffects = on;
      if (!on) shutter.reset();
    },
    setRenderScale(scale) {
      if (scale === renderScale) return;
      renderScale = scale;
      governor.setEnabled(autoScaleWanted && renderScale >= 1);
      syncDynamicLevel(governor.effectiveFor(Math.round(viewWidth * nativePixelRatio) * Math.round(viewHeight * nativePixelRatio)));
      resize();
    },
    setAutoScale(enabled) {
      autoScaleWanted = enabled;
      if (governor.setEnabled(enabled && renderScale >= 1)) {
        syncDynamicLevel(governor.effectiveFor(Math.round(viewWidth * nativePixelRatio) * Math.round(viewHeight * nativePixelRatio)));
      }
    },
    activeQuality() {
      return activeTier;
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
    compile(object) {
      const run = async (): Promise<void> => {
        steadyShadows.steady(object);
        const beforePrograms = new Set<THREE.WebGLProgram>(renderer.info.programs ?? []);
        const compiles: Promise<unknown>[] = [];
        const ownedDepthMaterials: THREE.Material[] = [];
        try {
          kickScopedCompile(
            renderer, scene, camera, object, scenePass.target, composer.writeBuffer, noLights,
            compiles, ownedDepthMaterials,
          );
          lightsStale = false;
          await Promise.all(compiles);
          holdPrograms(renderer);
          const pending = new Set<THREE.WebGLProgram>((renderer.info.programs ?? []).filter((p) => !beforePrograms.has(p)));
          let polls = 0;
          while (pending.size > 0 && polls < RENDER.compileMaxPolls) {
            polls += 1;
            for (const program of pending) {
              if (!programReady(program)) continue;
              prepareLights(program.getUniforms());
              pending.delete(program);
            }
            if (pending.size > 0) await new Promise<void>((resolve) => setTimeout(resolve, 16));
          }
          await drawFirst(collectCompileTargets(object));
        } finally {
          await Promise.allSettled(compiles);
          for (const mat of ownedDepthMaterials) mat.dispose();
        }
      };
      const next = compileChain.then(run, run);
      compileChain = next.catch(() => undefined);
      return next;
    },
    async compileInSlices(root, yieldStep, onSlice) {
      const pause = createSliceYielder(RENDER.compileSliceMs, yieldStep);
      steadyShadows.steady(root);
      const targets = collectCompileTargets(root);
      const shadowTargets = collectShadowTargets(root);
      const total = Math.max(1, targets.length + shadowTargets.length);
      const view = new THREE.Group();
      const lighting = warmupScene(scene, camera);
      let cursor = 0;
      while (cursor < targets.length) {
        const sliceEnd = performance.now() + RENDER.compileSliceMs;
        while (cursor < targets.length) {
          const batch = targets.slice(cursor, cursor + RENDER.compileBatchSize);
          cursor += batch.length;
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
            renderer.setRenderTarget(scenePass.warmup);
            view.children.push(...batch);
            renderer.compile(view, camera, lighting);
          } finally {
            view.children.length = 0;
            renderer.setRenderTarget(previous);
            for (const inst of zeroCount) inst.count = 0;
            for (const obj of hidden) obj.visible = false;
          }
          if (performance.now() >= sliceEnd) break;
        }
        onSlice?.(Math.min(total, Math.round(cursor * 0.4)), total);
        await pause();
      }
      const ownedDepthMaterials: THREE.Material[] = [];
      lighting.fog = null;
      let shadowCursor = 0;
      while (shadowCursor < shadowTargets.length) {
        const sliceEnd = performance.now() + RENDER.compileSliceMs;
        while (shadowCursor < shadowTargets.length) {
          const entry = shadowTargets[shadowCursor++];
          if (!entry) break;
          const { mesh, material } = entry;
          const { material: depthMat, owned } = makeShadowDepthMaterial(mesh, material);
          if (owned) ownedDepthMaterials.push(depthMat);
          const originalMaterial = mesh.material;
          const hidden: THREE.Object3D[] = [];
          let zeroCount = false;
          let cur: THREE.Object3D | null = mesh;
          while (cur) {
            if (!cur.visible) {
              cur.visible = true;
              hidden.push(cur);
            }
            cur = cur.parent;
          }
          if (mesh instanceof THREE.InstancedMesh && mesh.count === 0) {
            mesh.count = 1;
            zeroCount = true;
          }
          const previous = renderer.getRenderTarget();
          try {
            mesh.material = depthMat;
            renderer.setRenderTarget(composer.writeBuffer);
            view.children.push(mesh);
            renderer.compile(view, camera, lighting);
          } finally {
            view.children.length = 0;
            mesh.material = originalMaterial;
            renderer.setRenderTarget(previous);
            if (zeroCount && mesh instanceof THREE.InstancedMesh) mesh.count = 0;
            for (const obj of hidden) obj.visible = false;
          }
          if (performance.now() >= sliceEnd) break;
        }
        onSlice?.(Math.min(total, Math.round((cursor + shadowCursor) * 0.45)), total);
        await pause();
      }
      renderer.compile(noLights, camera, scene);
      lightsStale = false;
      renderer.setRenderTarget(null);
      holdPrograms(renderer);
      for (const depthMat of ownedDepthMaterials) depthMat.dispose();
      const pending = new Set<THREE.WebGLProgram>(renderer.info.programs ?? []);
      const totalPrograms = Math.max(1, pending.size);
      const textureQueue = new Set<THREE.Texture>(loadedDecodedTextures());
      if (buildingSunUniforms.uBuildingSunPages.value) textureQueue.add(buildingSunUniforms.uBuildingSunPages.value);
      if (buildingSunUniforms.uBuildingSunDepth.value) textureQueue.add(buildingSunUniforms.uBuildingSunDepth.value);
      if (streetProbeUniforms.uStreetProbes.value) textureQueue.add(streetProbeUniforms.uStreetProbes.value);
      for (const tex of collectCompileTextures(root)) textureQueue.add(tex);
      const uploadedTextures = new Set<THREE.Texture>();
      const textureList = [...textureQueue];
      let texCursor = 0;
      const uploadTextureSlice = (sliceEnd: number): boolean => {
        let uploaded = false;
        while (texCursor < textureList.length) {
          const tex = textureList[texCursor++];
          if (!tex || uploadedTextures.has(tex) || !isTextureReadyForUpload(tex)) continue;
          uploadedTextures.add(tex);
          renderer.initTexture(tex);
          uploaded = true;
          if (performance.now() >= sliceEnd) break;
        }
        return uploaded;
      };
      let polls = 0;
      while (pending.size > 0 && polls < RENDER.compileMaxPolls) {
        polls += 1;
        const sliceStart = performance.now();
        const sliceEnd = sliceStart + RENDER.uniformWarmSliceMs;
        for (const program of pending) {
          if (!programReady(program)) continue;
          prepareLights(program.getUniforms());
          pending.delete(program);
          if (performance.now() >= sliceEnd) break;
        }
        const texEnd = sliceStart + RENDER.textureWarmSliceMs;
        if (performance.now() < texEnd) uploadTextureSlice(texEnd);
        const settled = totalPrograms - pending.size;
        onSlice?.(Math.min(total, Math.round(total * (0.45 + (settled / totalPrograms) * 0.15))), total);
        if (pending.size > 0) await yieldStep();
      }
      for (const program of pending) {
        prepareLights(program.getUniforms());
        await pause();
      }
      renderer.initRenderTarget(scenePass.target);
      if (ao.enabled) {
        ao.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await pause();
      }
      steadyView.render(renderer);
      steadyView.reset();
      await pause();
      if (bloom.enabled) {
        bloom.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await pause();
      }
      setLensUniform('uCoastGrade', renderer.toneMapping === THREE.AgXToneMapping ? 1 : 0);
      const prevLensToScreen = lens.renderToScreen;
      lens.renderToScreen = !output.enabled;
      lens.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
      lens.renderToScreen = prevLensToScreen;
      await pause();
      if (output.enabled) {
        output.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await pause();
      }
      if (edgeAntialias.enabled) {
        edgeAntialias.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await pause();
      }
      if (morphology?.enabled) {
        morphology.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await pause();
      }
      renderer.setRenderTarget(null);
      while (texCursor < textureList.length) {
        const uploaded = uploadTextureSlice(performance.now() + RENDER.textureWarmSliceMs);
        onSlice?.(Math.min(total, Math.round(total * (0.6 + (texCursor / Math.max(1, textureList.length)) * 0.05))), total);
        if (uploaded && texCursor < textureList.length) await pause();
      }
      await drawFirst(targets, (share) => onSlice?.(Math.min(total, Math.round(total * (0.65 + share * 0.35))), total));
      holdPrograms(renderer);
    },
    primeNextFrame() {
      scenePass.invalidateShadow();
      steadyShadows.steady(scene);
      holdPrograms(renderer);
    },
    detailViewportSize() {
      return { width: Math.round(viewWidth * nativePixelRatio), height: Math.round(viewHeight * nativePixelRatio) };
    },
    drawnSize() {
      return { width: canvas.width, height: canvas.height };
    },
    sceneStats() {
      return {
        calls: scenePass.lastCalls,
        triangles: scenePass.lastTriangles,
        dynamicLevel: governor.activeLevel,
        msaaSamples: scenePass.target.samples,
        shadowStride: scenePass.shadowStride,
        lateShaders,
      };
    },
    render(deltaSeconds) {
      const prepared = renderer.info.programs?.length ?? 0;
      const now = performance.now();
      const wallMs = lastRenderAt > 0 ? now - lastRenderAt : 0;
      lastRenderAt = now;
      if (wallMs > 0) {
        const nativePixels = Math.round(viewWidth * nativePixelRatio) * Math.round(viewHeight * nativePixelRatio);
        const decision = governor.observe(wallMs, nativePixels);
        if (decision.changed) syncDynamicLevel(decision);
      }
      nextPoseTick();
      steadyShadows.sweep(scene);
      camera.updateMatrixWorld();
      gradeSeconds = (gradeSeconds + deltaSeconds) % GRADE.grainSeedWrapSeconds;
      setLensUniform(LENS_TIME, gradeSeconds);
      const wetLens = lensRain.update(deltaSeconds, camera.aspect, lensExposure, motionEffects ? airSpeed : 0);
      setLensUniform(LENS_DROPS, wetLens ? 1 : 0);
      if (lightsStale) {
        lightsStale = false;
        renderer.compile(noLights, camera, scene);
      }
      renderer.shadowMap.needsUpdate = false;
      withSharedTransforms(scene, () => {
        if (tier.reflectionScale > 0) {
          reflection.update(renderer, scene, camera, deltaSeconds, governor.activeLevel);
          pacific.update(renderer, scene, camera, reflection.target, deltaSeconds);
        }
        air.update(camera, coastalSun, activeTier.coastalAirSteps);
        setLensUniform('uCoastGrade', renderer.toneMapping === THREE.AgXToneMapping ? 1 : 0);
        composer.render(deltaSeconds);
      });
      lateShaders += (renderer.info.programs?.length ?? 0) - prepared;
      holdPrograms(renderer);
    },
  };
}
