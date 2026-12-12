import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';

const NORMALS = {
  minSize: 2,
  fragment: `
varying vec2 vUv;
uniform highp sampler2D cameraDepth;
uniform mat4 inverseProjection;

float readDepth(ivec2 p) {
  return texelFetch(cameraDepth, clamp(p, ivec2(0), textureSize(cameraDepth, 0) - 1), 0).r;
}

vec3 positionAt(ivec2 p, float d) {
  vec2 ndc = (vec2(p) + 0.5) * (2.0 / vec2(textureSize(cameraDepth, 0))) - 1.0;
  vec4 view = inverseProjection * vec4(ndc, d * 2.0 - 1.0, 1.0);
  return view.xyz / view.w;
}

vec3 tangentAt(ivec2 p, ivec2 stepPx, vec3 centre, float d) {
  float left = readDepth(p - stepPx);
  float right = readDepth(p + stepPx);
  float dl = abs(2.0 * left - readDepth(p - 2 * stepPx) - d);
  float dr = abs(2.0 * right - readDepth(p + 2 * stepPx) - d);
  return dl < dr ? centre - positionAt(p - stepPx, left) : positionAt(p + stepPx, right) - centre;
}

void main() {
  ivec2 p = ivec2(vUv * vec2(textureSize(cameraDepth, 0)));
  float d = readDepth(p);
  vec3 centre = positionAt(p, d);
  vec3 x = tangentAt(p, ivec2(1, 0), centre, d);
  vec3 y = tangentAt(p, ivec2(0, 1), centre, d);
  vec3 n = cross(x, y);
  vec3 normal = dot(n,n) > 1e-20 ? normalize(n) : vec3(0.0, 0.0, 1.0);
  gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
}`,
} as const;

export class SceneAoPass extends GTAOPass {
  private readonly scale: number;
  private readonly normals = new THREE.WebGLRenderTarget(NORMALS.minSize, NORMALS.minSize, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
  });
  private readonly reconstruction: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(scene: THREE.Scene, camera: THREE.Camera, depth: THREE.DepthTexture, scale: number) {
    super(scene, camera, NORMALS.minSize, NORMALS.minSize);
    this.scale = scale;
    this.reconstruction = new THREE.ShaderMaterial({
      uniforms: { cameraDepth: { value: depth }, inverseProjection: { value: camera.projectionMatrixInverse } },
      vertexShader: CopyShader.vertexShader, fragmentShader: NORMALS.fragment,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.reconstruction);
    this.setGBuffer(depth, this.normals.texture);
  }

  override render(...args: Parameters<GTAOPass['render']>): void {
    const [renderer] = args;
    renderer.setRenderTarget(this.normals);
    this.quad.render(renderer);
    super.render(...args);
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
    this.normals.dispose();
  }
}
