import * as THREE from 'three';
import { smoothstep } from '../../sim/math.ts';

export const COASTAL_AIR = {
  horizon: [0, 0.19],
  highSun: [0.26, 0.58],
  overcast: [0.54, 0.88],
  maxMetres: 68,
  density: 0.00051,
  samples: 8,
  forward: 0.17, sunScatter: 0.15,
  extinction: [0.00030, 0.00025, 0.00021],
  marineLayer: [0.30, 0.44, 0.59],
} as const;

export interface CoastalSun {
  readonly direction: THREE.Vector3;
  readonly light: THREE.DirectionalLight;
  strength: number;
  sunset?: number;
}

export function coastalSunStrength(elevation: number, clouds: number, rain: number): number {
  return smoothstep(...COASTAL_AIR.horizon, elevation) * (1 - smoothstep(...COASTAL_AIR.highSun, elevation))
    * (1 - smoothstep(...COASTAL_AIR.overcast, clouds)) * (1 - rain);
}

export class CoastalAir {
  readonly clearShadow = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  readonly uniforms = {
    uAirSteps: { value: 0 },
    uAirStrength: { value: 0 },
    uAirColour: { value: new THREE.Vector3(1.0, 0.80, 0.59) },
    uAirOrigin: { value: new THREE.Vector3() },
    uAirLightOrigin: { value: new THREE.Vector3() },
    uAirSun: { value: new THREE.Vector3() },
    uAirWorld: { value: new THREE.Matrix4() },
    uAirLight: { value: new THREE.Matrix4() },
    uAirShadow: { value: this.clearShadow },
  };

  constructor() {
    this.clearShadow.compareFunction = THREE.LessEqualCompare;
    this.clearShadow.needsUpdate = true;
  }

  update(camera: THREE.Camera, sun: CoastalSun | undefined, steps: number): void {
    const u = this.uniforms;
    const shadow = sun?.light.shadow.map?.depthTexture;
    u.uAirSteps.value = 0;
    u.uAirShadow.value = this.clearShadow;
    if (!sun || !shadow || !sun.light.castShadow || sun.strength <= 0 || steps <= 0) return;
    u.uAirSteps.value = steps;
    const sunset = Math.max(0, Math.min(1, sun.sunset ?? 0));
    u.uAirStrength.value = sun.strength * (1 + sunset * 0.72);
    u.uAirColour.value.set(1.0, 0.80 - sunset * 0.24, 0.59 - sunset * 0.31);
    u.uAirShadow.value = shadow;
    u.uAirSun.value.copy(sun.direction);
    u.uAirOrigin.value.setFromMatrixPosition(camera.matrixWorld);
    u.uAirWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    u.uAirLight.value = sun.light.shadow.matrix;
    u.uAirLightOrigin.value.copy(u.uAirOrigin.value).applyMatrix4(sun.light.shadow.matrix);
  }
}

export const COASTAL_AIR_FRAGMENT = `
uniform int uAirSteps;
uniform float uAirStrength;
uniform vec3 uAirColour, uAirOrigin, uAirLightOrigin, uAirSun;
uniform mat4 uAirWorld, uAirLight;
uniform highp sampler2DShadow uAirShadow;
vec3 coastalScatter(vec2 uv, vec3 radiance, float depth){
  if(depth >= 1.0) return radiance;
  vec4 hit = uAirWorld * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 delta = hit.xyz / max(hit.w, 0.00001) - uAirOrigin;
  float metres = length(delta);
  vec3 ray = delta / max(metres, 0.001);
  float alignment = max(dot(ray, uAirSun), 0.0);
  float facing = alignment * alignment;
  facing *= facing;
  float path = max(0.0, min(metres, 750.0) - 14.0);
  float layer = 1.0 - smoothstep(0.01, 0.28, ray.y);
  vec3 transmission = exp(-vec3(${COASTAL_AIR.extinction.join(', ')}) * path * layer * min(uAirStrength, 1.0));
  vec3 inscatter = vec3(${COASTAL_AIR.marineLayer.join(', ')}) * (1.0 - ${COASTAL_AIR.forward} * alignment) + uAirColour * facing * ${COASTAL_AIR.sunScatter};
  radiance = mix(inscatter, radiance, transmission);
  if(facing <= 0.045) return radiance;
  float stride = min(metres, ${COASTAL_AIR.maxMetres.toFixed(1)}) / float(max(uAirSteps, 1));
  vec3 start = uAirLightOrigin;
  vec3 stepLight = (uAirLight * vec4(ray * stride, 0.0)).xyz;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float litMetres = 0.0;
  for(int i = 0; i < ${COASTAL_AIR.samples}; i++){
    if(i >= uAirSteps) break;
    vec3 p = start + stepLight * (float(i) + jitter);
    vec3 border = min(p, 1.0 - p);
    float coverage = smoothstep(0.0, 0.07, min(min(border.x, border.y), border.z));
    litMetres += stride * coverage * texture(uAirShadow, p);
  }
  return radiance + uAirColour * (litMetres * ${COASTAL_AIR.density} * uAirStrength * facing);
}`;
