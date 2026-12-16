import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { reliefAt } from '../../sim/world/relief.ts';
import { SHUTTER } from './camera-shutter.ts';
import { finiteRgb } from './lens-pass.ts';

export const STEADY_VIEW = {
  freshShare: 0.1,
  fastShare: 0.34,
  fastPixels: [6, 60],
  contrast: [0.03, 0.14],
  farContrast: [0.014, 0.08],
  darkFloor: 0.1,
  farMetres: [25, 110],
} as const;

const FRAGMENT = `varying vec2 vUv;
uniform sampler2D uView, uPast, uAo;
uniform highp sampler2D uDepth;
uniform mat4 uPastFromClip, uPastVehicleFromClip, uVehicleFromClip;
uniform float uAoIntensity, uFresh;
uniform vec2 uClip;
vec3 pressed(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b))); }
vec3 released(vec3 c){ return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.0005); }
vec3 coded(vec3 c){ return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 decoded(vec3 c){ float base = c.x - c.z; return vec3(base + c.y, c.x + c.z, base - c.y); }
vec3 viewAt(ivec2 p, ivec2 dim, float ao){
  p = clamp(p, ivec2(0), dim - 1);
  vec3 c = texelFetch(uView, p, 0).rgb;
  c = ${finiteRgb('c')} * ao;
  return coded(pressed(c));
}
vec3 pastAt(vec2 uv, vec2 size){
  vec2 spot = uv * size, middle = floor(spot - 0.5) + 0.5, f = spot - middle;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w3 = f * f * (-0.5 + 0.5 * f), w2 = 1.0 - w0 - w1 - w3;
  vec2 w12 = w1 + w2, near = (middle - 1.0) / size, centre = (middle + w2 / w12) / size, far = (middle + 2.0) / size;
  vec4 sum = vec4(texture2D(uPast, centre).rgb, 1.0) * w12.x * w12.y;
  sum += vec4(texture2D(uPast, vec2(centre.x, near.y)).rgb, 1.0) * w12.x * w0.y;
  sum += vec4(texture2D(uPast, vec2(near.x, centre.y)).rgb, 1.0) * w0.x * w12.y;
  sum += vec4(texture2D(uPast, vec2(far.x, centre.y)).rgb, 1.0) * w3.x * w12.y;
  sum += vec4(texture2D(uPast, vec2(centre.x, far.y)).rgb, 1.0) * w12.x * w3.y;
  return coded(pressed(max(sum.rgb / sum.a, 0.0)));
}
void main(){
  ivec2 dim = textureSize(uView, 0), p = ivec2(gl_FragCoord.xy);
  float ao = uAoIntensity > 0.0 ? mix(1.0, texture2D(uAo, vUv).r, uAoIntensity) : 1.0;
  vec3 fresh = viewAt(p, dim, ao);
  gl_FragColor = vec4(released(decoded(fresh)), 1.0);
  if(uFresh >= 1.0) return;
  vec3 low = fresh, high = fresh;
  float depth = texelFetch(uDepth, p, 0).r;
  ivec2 q0 = p + ivec2(-1, 0), q1 = p + ivec2(1, 0), q2 = p + ivec2(0, -1), q3 = p + ivec2(0, 1);
  vec3 n0 = viewAt(q0, dim, ao), n1 = viewAt(q1, dim, ao), n2 = viewAt(q2, dim, ao), n3 = viewAt(q3, dim, ao);
  low = min(low, min(min(n0, n1), min(n2, n3)));
  high = max(high, max(max(n0, n1), max(n2, n3)));
  depth = min(depth, min(
    min(texelFetch(uDepth, clamp(q0, ivec2(0), dim - 1), 0).r, texelFetch(uDepth, clamp(q1, ivec2(0), dim - 1), 0).r),
    min(texelFetch(uDepth, clamp(q2, ivec2(0), dim - 1), 0).r, texelFetch(uDepth, clamp(q3, ivec2(0), dim - 1), 0).r)
  ));
  float metres = uClip.x * uClip.y / max(uClip.y - depth * (uClip.y - uClip.x), 0.0001);
  float distant = smoothstep(${STEADY_VIEW.farMetres.map((value) => value.toFixed(1)).join(', ')}, metres);
  float flicker = smoothstep(mix(${STEADY_VIEW.contrast[0]}, ${STEADY_VIEW.farContrast[0]}, distant), mix(${STEADY_VIEW.contrast[1]}, ${STEADY_VIEW.farContrast[1]}, distant), (high.x - low.x) / (high.x + ${STEADY_VIEW.darkFloor}));
  if(flicker <= 0.0) return;
  vec4 clip = vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
  vec4 local = uVehicleFromClip * clip;
  vec3 body = local.xyz / local.w - vec3(0.0, ${SHUTTER.carCentreY}, 0.0);
  bool onVehicle = all(lessThan(abs(body), vec3(${SHUTTER.carHalfExtents.join(', ')})));
  vec4 past = (onVehicle ? uPastVehicleFromClip : uPastFromClip) * clip;
  if(past.w <= 0.0) return;
  vec2 uv = past.xy / past.w * 0.5 + 0.5;
  if(any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return;
  float travelled = length((uv - vUv) * vec2(dim));
  vec3 kept = clamp(pastAt(uv, vec2(dim)), low, high);
  float share = mix(${STEADY_VIEW.freshShare}, ${STEADY_VIEW.fastShare}, smoothstep(${STEADY_VIEW.fastPixels.map((value) => value.toFixed(1)).join(', ')}, travelled));
  gl_FragColor = vec4(released(decoded(mix(kept, fresh, mix(1.0, share, flicker)))), 1.0);
}`;

export class SteadyView extends Pass {
  sourceTexture: THREE.Texture | null = null;
  aoTexture: THREE.Texture | null = null;
  aoIntensity = 0;
  vehicle: THREE.Matrix4 | null = null;
  onResolved: (() => void) | null = null;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly targets = [0, 1].map(() => new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
  private readonly uniforms = {
    uView: { value: null as THREE.Texture | null }, uPast: { value: null as THREE.Texture | null }, uAo: { value: null as THREE.Texture | null },
    uDepth: { value: null as THREE.Texture | null }, uAoIntensity: { value: 0 }, uFresh: { value: 1 }, uClip: { value: new THREE.Vector2(0.3, 1600) },
    uPastFromClip: { value: new THREE.Matrix4() }, uPastVehicleFromClip: { value: new THREE.Matrix4() }, uVehicleFromClip: { value: new THREE.Matrix4() },
  };
  private readonly quad: FullScreenQuad;
  private readonly worldFromClip = new THREE.Matrix4();
  private readonly pastProjection = new THREE.Matrix4();
  private readonly pastVehicle = new THREE.Matrix4();
  private readonly liftedVehicle = new THREE.Matrix4();
  private readonly rise = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private pastGround = 0;
  private turn = 0;
  private fresh = true;

  constructor(camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture) {
    super();
    this.needsSwap = false;
    this.camera = camera;
    this.uniforms.uDepth.value = depth;
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: CopyShader.vertexShader, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));
  }

  get texture(): THREE.Texture | null { return this.targets[this.turn]?.texture ?? null; }

  reset(): void { this.fresh = true; }

  track(): boolean {
    const { camera, uniforms } = this;
    const cut = this.fresh || camera.position.distanceToSquared(this.position) > SHUTTER.cutTravel ** 2 || camera.quaternion.angleTo(this.rotation) > SHUTTER.cutRotation;
    const ground = reliefAt(camera.position.x, camera.position.z);
    this.worldFromClip.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    uniforms.uPastFromClip.value.copy(this.pastProjection).multiply(this.rise.makeTranslation(0, ground - this.pastGround, 0)).multiply(this.worldFromClip);
    const vehicle = this.vehicle;
    if (vehicle) {
      const x = vehicle.elements[12] ?? 0, z = vehicle.elements[14] ?? 0;
      this.liftedVehicle.makeTranslation(0, reliefAt(x, z) - ground, 0).multiply(vehicle);
      uniforms.uVehicleFromClip.value.copy(this.liftedVehicle).invert().multiply(this.worldFromClip);
      uniforms.uPastVehicleFromClip.value.multiplyMatrices(this.pastProjection, this.pastVehicle).multiply(uniforms.uVehicleFromClip.value);
      this.pastVehicle.copy(this.liftedVehicle);
    }
    this.pastGround = ground;
    this.pastProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.position.copy(camera.position);
    this.rotation.copy(camera.quaternion);
    this.fresh = false;
    return !cut;
  }

  override render(renderer: THREE.WebGLRenderer): void {
    const { uniforms } = this, past = this.targets[this.turn];
    this.turn = 1 - this.turn;
    const next = this.targets[this.turn];
    if (!past || !next) return;
    uniforms.uFresh.value = this.track() ? 0 : 1;
    uniforms.uView.value = this.sourceTexture;
    uniforms.uPast.value = past.texture;
    uniforms.uAo.value = this.aoTexture;
    uniforms.uAoIntensity.value = this.aoIntensity;
    uniforms.uClip.value.set(this.camera.near, this.camera.far);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(next);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
    this.onResolved?.();
  }

  override setSize(width: number, height: number): void {
    for (const target of this.targets) target.setSize(width, height);
    this.reset();
  }

  override dispose(): void {
    for (const target of this.targets) target.dispose();
    this.quad.material.dispose();
    this.quad.dispose();
  }
}
