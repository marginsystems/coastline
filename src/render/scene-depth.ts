import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';

export const AO_REACH = { fade: 70, end: 170 } as const;

const VIEW_POSITION = 'vec3 viewPos = getViewPosition(vUv, depth);';
const RAISED = /ao = pow\(ao, scale\);/;

export function reachedOcclusion(shader: string): string {
  if (!shader.includes(VIEW_POSITION) || !RAISED.test(shader)) throw new Error('the occlusion shader no longer has the expected position and result');
  return shader
    .replace(VIEW_POSITION, `${VIEW_POSITION}\n\t\t\tif (-viewPos.z >= ${AO_REACH.end.toFixed(1)}) discard;`)
    .replace(RAISED, `ao = pow(max(ao, 0.0), scale);\n\t\t\tao = mix(ao, 1.0, smoothstep(${AO_REACH.fade.toFixed(1)}, ${AO_REACH.end.toFixed(1)}, -viewPos.z));`);
}

const NORMALS = {
  minSize: 2,
  fragment: `
varying vec2 vUv;
uniform highp sampler2D cameraDepth;
uniform mat4 inverseProjection;

float readDepth(ivec2 p, ivec2 dim) {
  return texelFetch(cameraDepth, clamp(p, ivec2(0), dim - 1), 0).r;
}

vec3 positionAt(ivec2 p, float d, vec2 invDim) {
  vec2 ndc = (vec2(p) + 0.5) * invDim - 1.0;
  vec4 view = inverseProjection * vec4(ndc, d * 2.0 - 1.0, 1.0);
  return view.xyz / view.w;
}

vec3 tangentAt(ivec2 p, ivec2 stepPx, vec3 centre, float d, ivec2 dim, vec2 invDim) {
  float left = readDepth(p - stepPx, dim);
  float right = readDepth(p + stepPx, dim);
  float dl = abs(2.0 * left - readDepth(p - 2 * stepPx, dim) - d);
  float dr = abs(2.0 * right - readDepth(p + 2 * stepPx, dim) - d);
  return dl < dr ? centre - positionAt(p - stepPx, left, invDim) : positionAt(p + stepPx, right, invDim) - centre;
}

void main() {
  ivec2 dim = textureSize(cameraDepth, 0);
  ivec2 p = ivec2(vUv * vec2(dim));
  float d = readDepth(p, dim);
  if (d >= 1.0) {
    gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0);
    return;
  }
  vec2 invDim = 2.0 / vec2(dim);
  vec3 centre = positionAt(p, d, invDim);
  vec3 x = tangentAt(p, ivec2(1, 0), centre, d, dim, invDim);
  vec3 y = tangentAt(p, ivec2(0, 1), centre, d, dim, invDim);
  vec3 n = cross(x, y);
  vec3 normal = dot(n,n) > 1e-20 ? normalize(n) : vec3(0.0, 0.0, 1.0);
  gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
}`,
} as const;

const AO_COMPOSITE = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tAo;
uniform float intensity;

void main() {
  vec4 scene = texture2D(tScene, vUv);
  vec4 ao = texture2D(tAo, vUv);
  gl_FragColor = vec4(scene.rgb * mix(vec3(1.0), ao.rgb, intensity), scene.a * ao.a);
}`;

export class SceneAoPass extends GTAOPass {
  sourceTexture: THREE.Texture | null = null;
  skipComposite = false;
  private readonly scale: number;
  private readonly normals = new THREE.WebGLRenderTarget(NORMALS.minSize, NORMALS.minSize, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
  });
  private readonly reconstruction: THREE.ShaderMaterial;
  private readonly composite: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly savedClearColor = new THREE.Color();

  constructor(scene: THREE.Scene, camera: THREE.Camera, depth: THREE.DepthTexture, scale: number) {
    super(scene, camera, NORMALS.minSize, NORMALS.minSize);
    this.scale = scale;
    this.gtaoMaterial.fragmentShader = reachedOcclusion(this.gtaoMaterial.fragmentShader);
    this.gtaoRenderTarget.dispose();
    this.pdRenderTarget.dispose();
    this.gtaoRenderTarget = new THREE.WebGLRenderTarget(NORMALS.minSize, NORMALS.minSize, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.pdRenderTarget = new THREE.WebGLRenderTarget(NORMALS.minSize, NORMALS.minSize, { type: THREE.UnsignedByteType, depthBuffer: false });
    if (this.pdMaterial.uniforms.tDiffuse) this.pdMaterial.uniforms.tDiffuse.value = this.gtaoRenderTarget.texture;
    this.reconstruction = new THREE.ShaderMaterial({
      uniforms: { cameraDepth: { value: depth }, inverseProjection: { value: camera.projectionMatrixInverse } },
      vertexShader: CopyShader.vertexShader, fragmentShader: NORMALS.fragment,
      depthTest: false, depthWrite: false,
    });
    this.composite = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tAo: { value: this.pdRenderTarget.texture }, intensity: { value: 1 } },
      vertexShader: CopyShader.vertexShader, fragmentShader: AO_COMPOSITE,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.quad = new FullScreenQuad(this.reconstruction);
    this.setGBuffer(depth, this.normals.texture);
  }

  get aoTexture(): THREE.Texture {
    return this.pdRenderTarget.texture;
  }

  private drawPass(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null, clearWhite: boolean): void {
    renderer.getClearColor(this.savedClearColor);
    const savedAlpha = renderer.getClearAlpha();
    const savedAutoClear = renderer.autoClear;
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    if (clearWhite) {
      renderer.setClearColor(0xffffff, 1);
      renderer.clear();
    }
    this.quad.material = material;
    this.quad.render(renderer);
    renderer.autoClear = savedAutoClear;
    renderer.setClearColor(this.savedClearColor, savedAlpha);
  }

  override render(...args: Parameters<GTAOPass['render']>): void {
    const [renderer, writeBuffer, readBuffer] = args;
    this.quad.material = this.reconstruction;
    renderer.setRenderTarget(this.normals);
    this.quad.render(renderer);
    if (this.output !== GTAOPass.OUTPUT.Default) {
      super.render(...args);
      return;
    }
    const camera = this.camera as THREE.PerspectiveCamera;
    if (this.gtaoMaterial.uniforms.cameraNear) this.gtaoMaterial.uniforms.cameraNear.value = camera.near;
    if (this.gtaoMaterial.uniforms.cameraFar) this.gtaoMaterial.uniforms.cameraFar.value = camera.far;
    (this.gtaoMaterial.uniforms.cameraProjectionMatrix?.value as THREE.Matrix4 | undefined)?.copy(camera.projectionMatrix);
    (this.gtaoMaterial.uniforms.cameraProjectionMatrixInverse?.value as THREE.Matrix4 | undefined)?.copy(camera.projectionMatrixInverse);
    (this.gtaoMaterial.uniforms.cameraWorldMatrix?.value as THREE.Matrix4 | undefined)?.copy(camera.matrixWorld);
    this.drawPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget, true);
    (this.pdMaterial.uniforms.cameraProjectionMatrixInverse?.value as THREE.Matrix4 | undefined)?.copy(camera.projectionMatrixInverse);
    this.drawPass(renderer, this.pdMaterial, this.pdRenderTarget, true);
    if (this.skipComposite) return;
    if (this.composite.uniforms.tScene) this.composite.uniforms.tScene.value = this.sourceTexture ?? readBuffer.texture;
    if (this.composite.uniforms.tAo) this.composite.uniforms.tAo.value = this.pdRenderTarget.texture;
    if (this.composite.uniforms.intensity) this.composite.uniforms.intensity.value = this.blendIntensity;
    this.drawPass(renderer, this.composite, this.renderToScreen ? null : writeBuffer, false);
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(NORMALS.minSize, Math.round(width * this.scale));
    const h = Math.max(NORMALS.minSize, Math.round(height * this.scale));
    this.normals.setSize(w, h);
    super.setSize(w, h);
  }

  override dispose(): void {
    super.dispose();
    this.quad.dispose();
    this.reconstruction.dispose();
    this.composite.dispose();
    this.normals.dispose();
  }
}
