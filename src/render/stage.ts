import { reliefRenderer } from './relief.ts';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { SceneAoPass } from './scene-depth.ts';
import { coastGradedOutput } from './coast-grade.ts';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { CameraShutter } from './camera-shutter.ts';
import { SteadyView } from './steady-view.ts';
import { createEdgeAntialias, hdrSampleCounts, supportedSamples } from './antialias.ts';
import { CoastalAir, type CoastalSun } from './coastal-air.ts';
import { skipUnlitDirectLights } from './direct-lights.ts';
import { ExhaustHeat } from './exhaust-heat.ts';
import { barrelStrength, createLensShader, GRADE, guardedHighPass, LENS_ABERRATION, LENS_ASPECT, LENS_BLUR, LENS_DROPS, LENS_DROP_SECONDS, LENS_HEAT_COUNT, LENS_HEAT_STRENGTH, LENS_SATURATION, LENS_TIME, LENS_VIGNETTE, LENS_SPEED_LINES, speedLineStrength } from './lens-pass.ts';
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

export const RENDER = {
  exposure: 1.15,
  near: 0.3,
  far: 1600,
  bloomStrength: 0.19,
  bloomRadius: 0.42,
  bloomThreshold: 1.36,
  aoIntensity: 1.04,
  aoScale: 0.5,
  aoSamples: 8,
  aoDenoiseSamples: 6,
  compileBatchSize: 8,
  compileSliceMs: 6,
  textureWarmSliceMs: 10,
  uniformWarmSliceMs: 5,
  compileMaxPolls: 240,
  vignetteBase: 0.19,
  vignetteSpeedBoost: 0.10,
  nitroVignette: 0.03,
  nitroShutter: 1.25,
  radialBlur: 0.009,
  nitroRadialBlur: 0.004,
  rushAberration: 0.002,
  nitroAberration: 0.001,
} as const;

export class MultisampledScenePass extends Pass {
  readonly depth = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
  readonly target: THREE.WebGLRenderTarget;
  skipCopy = false;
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
    this.target = new THREE.WebGLRenderTarget(2, 2, { depthTexture: this.depth, resolveDepthBuffer: true, resolveStencilBuffer: false, type: THREE.HalfFloatType, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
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
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
    renderer.shadowMap.needsUpdate = true;
    renderer.setTransparentSort(groundBeforeGlow);
    renderer.render(this.scene, this.camera);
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
    this.copyMaterial.dispose();
    this.copy.dispose();
  }
}

export interface Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly reflection: PlanarReflection;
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

const shaderSourceIds = new Map<string, number>();

function shaderVariantId(material: THREE.Material): string {
  if (!(material instanceof THREE.ShaderMaterial)) return '';
  const source = `${material.vertexShader}\0${material.fragmentShader}`;
  let id = shaderSourceIds.get(source);
  if (id === undefined) {
    id = shaderSourceIds.size + 1;
    shaderSourceIds.set(source, id);
  }
  return `sh${id}`;
}

export function compileMaterialKey(material: THREE.Material, object: THREE.Mesh): string {
  const has = (k: string): string => (Reflect.get(material, k) ? '1' : '0');
  const inst = object instanceof THREE.InstancedMesh ? `i${object.instanceColor ? 'c' : 'p'}` : object instanceof THREE.SkinnedMesh ? 'k' : 's';
  const morphs = object.geometry.morphAttributes['position']?.length ?? 0;
  const geoFlags = `${object.geometry.hasAttribute('color') ? '1' : '0'}${object.geometry.hasAttribute('normal') ? '1' : '0'}${object.geometry.hasAttribute('uv1') ? '1' : '0'}${object.geometry.hasAttribute('tangent') ? '1' : '0'}`;
  const fog = Reflect.get(material, 'fog') === false ? '0' : '1';
  return `${material.type}:${shaderVariantId(material)}:${material.customProgramCacheKey()}:${inst}:sd${material.side}:m${morphs}:gf${geoFlags}:fg${fog}:${material.toneMapped ? '1' : '0'}${material.depthWrite ? '1' : '0'}${has('wireframe')}:${has('map')}${has('normalMap')}${has('roughnessMap')}${has('metalnessMap')}${has('aoMap')}${has('emissiveMap')}${has('alphaMap')}${has('bumpMap')}${has('displacementMap')}${has('lightMap')}${has('clearcoatMap')}${has('envMap')}${has('flatShading')}${has('vertexColors')}${material.transparent ? 't' : 'o'}${material.alphaTest > 0 ? 'a' : 'n'}${object.receiveShadow ? 'r' : 'x'}`;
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

export interface ShadowCompileTarget {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.Material;
}

function shadowMaterialSide(side: THREE.Side): THREE.Side {
  if (side === THREE.FrontSide) return THREE.BackSide;
  if (side === THREE.BackSide) return THREE.FrontSide;
  return THREE.DoubleSide;
}

export function collectShadowTargets(root: THREE.Object3D): ShadowCompileTarget[] {
  const seen = new Set<string>();
  const targets: ShadowCompileTarget[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.castShadow) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    const inst = object instanceof THREE.InstancedMesh ? (object.instanceColor ? 'ic' : 'ip') : object instanceof THREE.SkinnedMesh ? 'k' : 's';
    const morphs = object.geometry.morphAttributes['position']?.length ?? 0;
    const geoColor = `${object.geometry.hasAttribute('color') ? '1' : '0'}${object.geometry.hasAttribute('normal') ? '1' : '0'}${object.geometry.hasAttribute('uv1') ? '1' : '0'}`;
    for (const mat of mats) {
      const side = mat.shadowSide !== null ? mat.shadowSide : shadowMaterialSide(mat.side);
      const alphaTest = mat.alphaToCoverage ? 0.5 : mat.alphaTest;
      const map: unknown = Reflect.get(mat, 'map');
      const alphaMap: unknown = Reflect.get(mat, 'alphaMap');
      const hasMap = map instanceof THREE.Texture ? `1c${map.channel}` : '0';
      const hasAlpha = alphaMap instanceof THREE.Texture ? `1c${alphaMap.channel}` : '0';
      const hasDisp = Boolean(Reflect.get(mat, 'displacementMap')) && Number(Reflect.get(mat, 'displacementScale') ?? 0) !== 0 ? '1' : '0';
      const custom = object.customDepthMaterial;
      const key = `${inst}:m${morphs}:gc${geoColor}:sd${side}:wf${Reflect.get(mat, 'wireframe') ? '1' : '0'}:at${alphaTest > 0 ? '1' : '0'}:mp${hasMap}:am${hasAlpha}:dm${hasDisp}:rs${object.receiveShadow ? '1' : '0'}:cd${custom ? custom.customProgramCacheKey() : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push({ mesh: object, material: mat });
    }
  });
  return targets;
}

function makeShadowDepthMaterial(mesh: THREE.Mesh, material: THREE.Material): { material: THREE.Material; owned: boolean } {
  if (mesh.customDepthMaterial) return { material: mesh.customDepthMaterial, owned: false };
  const alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest;
  const depth = new THREE.MeshDepthMaterial();
  depth.side = material.shadowSide !== null ? material.shadowSide : shadowMaterialSide(material.side);
  depth.wireframe = Boolean(Reflect.get(material, 'wireframe'));
  depth.alphaTest = alphaTest;
  const map: unknown = Reflect.get(material, 'map');
  const alphaMap: unknown = Reflect.get(material, 'alphaMap');
  if (map instanceof THREE.Texture) depth.map = map;
  if (alphaMap instanceof THREE.Texture) depth.alphaMap = alphaMap;
  const disp: unknown = Reflect.get(material, 'displacementMap');
  if (disp instanceof THREE.Texture) {
    depth.displacementMap = disp;
    depth.displacementScale = Number(Reflect.get(material, 'displacementScale') ?? 1);
    depth.displacementBias = Number(Reflect.get(material, 'displacementBias') ?? 0);
  }
  return { material: depth, owned: true };
}

export function collectCompileTextures(root: THREE.Object3D): THREE.Texture[] {
  const seen = new Set<THREE.Texture>();
  const keys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap', 'lightMap', 'clearcoatMap'] as const;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const mat of mats) {
      for (const k of keys) {
        const value: unknown = Reflect.get(mat, k);
        if (value instanceof THREE.Texture) seen.add(value);
      }
      if (mat instanceof THREE.ShaderMaterial) {
        for (const uniform of Object.values(mat.uniforms)) {
          if (uniform && uniform.value instanceof THREE.Texture) seen.add(uniform.value);
        }
      }
    }
  });
  return [...seen];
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
  const prod = typeof import.meta.env === 'object' && import.meta.env !== null && import.meta.env.PROD === true;
  if (prod) renderer.debug.checkShaderErrors = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  reliefRenderer(renderer, scene);
  const camera = new THREE.PerspectiveCamera(60, 1, RENDER.near, RENDER.far);
  camera.layers.enable(REFLECTED_LAYER);
  camera.layers.enable(UNREFLECTED_LAYER);
  scene.add(camera);

  let tier = FULL_QUALITY;
  const gl = renderer.getContext();
  const sampleCounts = 'getInternalformatParameter' in gl ? hdrSampleCounts(gl) : [];
  const reflection = new PlanarReflection(0);
  const steadyShadows = createSteadyShadows();
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType }));
  const scenePass = new MultisampledScenePass(scene, camera, supportedSamples(tier.msaaSamples, sampleCounts));
  composer.addPass(scenePass);
  const ao = new SceneAoPass(scene, camera, scenePass.depth, RENDER.aoScale);
  ao.sourceTexture = scenePass.target.texture;
  ao.blendIntensity = RENDER.aoIntensity;
  ao.updateGtaoMaterial({ radius: 0.86, distanceExponent: 1.55, thickness: 0.58, scale: 1.44, samples: RENDER.aoSamples, screenSpaceRadius: false });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 0.34, normalPhi: 4, radius: 4, radiusExponent: 1.5, rings: 2, samples: RENDER.aoDenoiseSamples });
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
    scenePass.skipCopy = true;
    ao.enabled = next.ambientOcclusion;
    ao.skipComposite = true;
    ao.needsSwap = false;
    steadyView.aoTexture = ao.aoTexture;
    steadyView.aoIntensity = ao.enabled ? ao.blendIntensity : 0;
    bloom.aoIntensity = 0;
    bloom.enabled = next.bloom;
    setLensUniform('uBloomActive', next.bloom ? 1 : 0);
    setLensUniform('uUseSceneTex', 1);
    setLensUniform('uAoIntensity', 0);
    const useMorphology = next.morphologicalAA && samples === 0;
    if (useMorphology && !morphology) {
      morphology = new SMAAPass();
      composer.insertPass(morphology, composer.passes.indexOf(output));
    }
    if (morphology) morphology.enabled = useMorphology;
    edgeAntialias.enabled = !useMorphology && samples === 0;
    const fuseOutput = !useMorphology && !edgeAntialias.enabled;
    output.enabled = !fuseOutput;
    setLensUniform('uFuseOutput', fuseOutput ? 1 : 0);
    reflection.invalidate();
    resize();
  }

  applyTier(tier);
  window.addEventListener('resize', resize);

  return {
    renderer,
    scene,
    camera,
    reflection,
    resetShutter() {
      shutter.reset();
      steadyView.reset();
    },
    setLens(rush, boosting, forwardSpeed, vehicle, seconds) {
      steadyView.vehicle = vehicle;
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
      steadyShadows.steady(object);
      const hidden: THREE.Object3D[] = [];
      const zeroCount: THREE.InstancedMesh[] = [];
      const reveal = (node: THREE.Object3D): void => {
        let cur: THREE.Object3D | null = node;
        while (cur) {
          if (!cur.visible) {
            cur.visible = true;
            hidden.push(cur);
          }
          cur = cur.parent;
        }
        if (node instanceof THREE.InstancedMesh && node.count === 0) {
          node.count = 1;
          zeroCount.push(node);
        }
      };
      object.traverse(reveal);
      const beforePrograms = new Set<THREE.WebGLProgram>(renderer.info.programs ?? []);
      const shadowTargets = collectShadowTargets(object);
      const ownedDepthMaterials: THREE.Material[] = [];
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(scenePass.target);
        const compiled = renderer.compileAsync(object, camera, scene);
        renderer.setRenderTarget(previous);
        await compiled;
        const view = new THREE.Group();
        const savedFog = scene.fog;
        for (const entry of shadowTargets) {
          const { mesh, material } = entry;
          const { material: depthMat, owned } = makeShadowDepthMaterial(mesh, material);
          if (owned) ownedDepthMaterials.push(depthMat);
          const originalMaterial = mesh.material;
          try {
            scene.fog = null;
            mesh.material = depthMat;
            renderer.setRenderTarget(composer.writeBuffer);
            view.children.push(mesh);
            const shadowCompiled = renderer.compileAsync(view, camera, scene);
            renderer.setRenderTarget(previous);
            await shadowCompiled;
          } finally {
            view.children.length = 0;
            mesh.material = originalMaterial;
            scene.fog = savedFog;
          }
        }
        await renderer.compileAsync(noLights, camera, scene);
        lightsStale = false;
        holdPrograms(renderer);
        const pending = new Set<THREE.WebGLProgram>((renderer.info.programs ?? []).filter((p) => !beforePrograms.has(p)));
        let polls = 0;
        while (pending.size > 0 && polls < RENDER.compileMaxPolls) {
          polls += 1;
          for (const program of pending) {
            if (!programReady(program)) continue;
            program.getUniforms();
            pending.delete(program);
          }
          if (pending.size > 0) await new Promise<void>((resolve) => setTimeout(resolve, 16));
        }
      } finally {
        renderer.setRenderTarget(previous);
        for (const mat of ownedDepthMaterials) mat.dispose();
        for (const inst of zeroCount) inst.count = 0;
        for (const obj of hidden) obj.visible = false;
      }
    },
    async compileInSlices(root, yieldStep, onSlice) {
      steadyShadows.steady(root);
      const targets = collectCompileTargets(root);
      const shadowTargets = collectShadowTargets(root);
      const total = Math.max(1, targets.length + shadowTargets.length);
      const view = new THREE.Group();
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
            renderer.setRenderTarget(scenePass.target);
            view.children.push(...batch);
            renderer.compile(view, camera, scene);
          } finally {
            view.children.length = 0;
            renderer.setRenderTarget(previous);
            for (const inst of zeroCount) inst.count = 0;
            for (const obj of hidden) obj.visible = false;
          }
          if (performance.now() >= sliceEnd) break;
        }
        onSlice?.(Math.min(total, Math.round(cursor * 0.4)), total);
        await yieldStep();
      }
      const ownedDepthMaterials: THREE.Material[] = [];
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
          const savedFog = scene.fog;
          try {
            scene.fog = null;
            mesh.material = depthMat;
            renderer.setRenderTarget(composer.writeBuffer);
            view.children.push(mesh);
            renderer.compile(view, camera, scene);
          } finally {
            view.children.length = 0;
            mesh.material = originalMaterial;
            scene.fog = savedFog;
            renderer.setRenderTarget(previous);
            if (zeroCount && mesh instanceof THREE.InstancedMesh) mesh.count = 0;
            for (const obj of hidden) obj.visible = false;
          }
          if (performance.now() >= sliceEnd) break;
        }
        onSlice?.(Math.min(total, Math.round((cursor + shadowCursor) * 0.45)), total);
        await yieldStep();
      }
      renderer.compile(noLights, camera, scene);
      lightsStale = false;
      if (ao.enabled) {
        ao.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await yieldStep();
      }
      steadyView.render(renderer);
      steadyView.reset();
      await yieldStep();
      if (bloom.enabled) {
        bloom.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await yieldStep();
      }
      setLensUniform('uCoastGrade', renderer.toneMapping === THREE.AgXToneMapping ? 1 : 0);
      const prevLensToScreen = lens.renderToScreen;
      lens.renderToScreen = !output.enabled;
      lens.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
      lens.renderToScreen = prevLensToScreen;
      await yieldStep();
      if (output.enabled) {
        output.render(renderer, composer.writeBuffer, composer.readBuffer, 0.016, false);
        await yieldStep();
      }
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
      for (const depthMat of ownedDepthMaterials) depthMat.dispose();
      const pending = new Set<THREE.WebGLProgram>(renderer.info.programs ?? []);
      const totalPrograms = Math.max(1, pending.size);
      const textureQueue = new Set<THREE.Texture>(loadedDecodedTextures());
      if (buildingSunUniforms.uBuildingSunPages.value) textureQueue.add(buildingSunUniforms.uBuildingSunPages.value);
      if (buildingSunUniforms.uBuildingSunDepth.value) textureQueue.add(buildingSunUniforms.uBuildingSunDepth.value);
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
          program.getUniforms();
          pending.delete(program);
          if (performance.now() >= sliceEnd) break;
        }
        const texEnd = sliceStart + RENDER.textureWarmSliceMs;
        if (performance.now() < texEnd) uploadTextureSlice(texEnd);
        const settled = totalPrograms - pending.size;
        onSlice?.(Math.min(total, Math.round(total * (0.45 + (settled / totalPrograms) * 0.45))), total);
        if (pending.size > 0) await yieldStep();
      }
      for (const program of pending) {
        program.getUniforms();
        await yieldStep();
      }
      while (texCursor < textureList.length) {
        const uploaded = uploadTextureSlice(performance.now() + RENDER.textureWarmSliceMs);
        onSlice?.(Math.min(total, Math.round(total * (0.9 + (texCursor / Math.max(1, textureList.length)) * 0.1))), total);
        if (uploaded && texCursor < textureList.length) await yieldStep();
      }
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
      if (tier.reflectionScale > 0) {
        reflection.update(renderer, scene, camera, deltaSeconds);
      }
      air.update(camera, coastalSun, tier.coastalAirSteps);
      setLensUniform('uCoastGrade', renderer.toneMapping === THREE.AgXToneMapping ? 1 : 0);
      composer.render(deltaSeconds);
      holdPrograms(renderer);
    },
  };
}
