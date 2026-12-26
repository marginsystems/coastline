import * as THREE from 'three';
import { smoothstep } from '../../sim/math.ts';
import { LENS_RAIN } from './lens-rain.ts';
import { CameraShutter, SHUTTER } from './camera-shutter.ts';
import { COAST_GRADE_GLSL } from './coast-grade.ts';
import { COASTAL_AIR_FRAGMENT, CoastalAir } from './coastal-air.ts';
import { EXHAUST_HEAT, ExhaustHeat } from './exhaust-heat.ts';

export interface LensShader {
  readonly uniforms: { [name: string]: THREE.IUniform };
  readonly vertexShader: string;
  readonly fragmentShader: string;
}

export const SPEED_LINES = {
  startSpeed: 38,
  fullSpeed: 60,
  brightness: 0.075,
  sideStart: 0.28,
  sideFull: 0.49,
  raysPerSlope: 32,
  rayHalfWidth: 0.035,
  pulsesPerScreen: 4,
  cyclesPerSecond: 2,
} as const;

export function speedLineStrength(forwardSpeed: number, tierScale: number): number {
  return tierScale * SPEED_LINES.brightness * smoothstep(SPEED_LINES.startSpeed, SPEED_LINES.fullSpeed, forwardSpeed);
}

export const LENS_SPEED_LINES = 'uSpeedLines';
const STREET_LENS = { narrowFov: 40, wideFov: 78, mildBarrel: 0.018, wideBarrel: 0.048 } as const;
const EDGE_BLUR = {
  start: 0.24,
  full: 0.58,
  focusY: 0.45,
  horizWeight: 1.42,
  vertWeight: 0.74,
  minSpeed: 10,
  fullSpeed: 54,
} as const;

export function peripheralBlurStrength(rush: number, forwardSpeed: number, boosting: boolean, baseBlur: number, nitroBlur: number): number {
  const speedShare = smoothstep(EDGE_BLUR.minSpeed, EDGE_BLUR.fullSpeed, Math.max(0, forwardSpeed));
  const combined = Math.max(rush, speedShare * 0.85);
  return combined * baseBlur + (boosting ? nitroBlur : 0);
}

export function barrelStrength(verticalFov: number): number {
  return STREET_LENS.mildBarrel + (STREET_LENS.wideBarrel - STREET_LENS.mildBarrel) * smoothstep(STREET_LENS.narrowFov, STREET_LENS.wideFov, verticalFov);
}

export const LENS_BLUR = 'uBlur';
export const LENS_ABERRATION = 'uAberration';
export const LENS_VIGNETTE = 'uVignette';
export const LENS_SATURATION = 'uSaturation';
export const LENS_GRAIN = 'uGrain';
export const LENS_TIME = 'uTime';
export const LENS_DROPS = 'uDrops';
export const LENS_WATER = 'uLensWater';
export const LENS_ASPECT = 'uAspect';
export const LENS_HEAT_COUNT = 'uHeatCount';
export const LENS_HEAT_STRENGTH = 'uHeatStrength';
export const GRADE = {
  saturation: 0.94,
  grain: 0.005,
  grainSeedWrapSeconds: 97,
  edgeContrast: [0.09, 0.42],
  impulseFilter: 0.60,
  aliasFilter: 0.34,
} as const;
export const HDR_CEILING = 16;
export const BLOOM_TEXEL_READ = 'vec4 texel = texture2D( tDiffuse, vUv );';
export const finiteChannel = (channel: string, ceiling: number): string => `( ${channel} >= 0.0 ? min( ${channel}, ${ceiling.toFixed(1)} ) : 0.0 )`;
export const finiteRgb = (name: string, ceiling: number = HDR_CEILING): string => `vec3( ${finiteChannel(`${name}.r`, ceiling)}, ${finiteChannel(`${name}.g`, ceiling)}, ${finiteChannel(`${name}.b`, ceiling)} )`;
export const BLOOM_FINITE_GUARD = `texel = vec4( ${finiteRgb('texel')}, ${finiteChannel('texel.a', 1)} );`;

export const BLOOM_AO_APPLY = 'if ( uAoIntensity > 0.0 ) texel.rgb *= mix( vec3( 1.0 ), texture2D( uAoTex, vUv ).rgb, uAoIntensity );';
const BLOOM_AO_HEADER = 'uniform sampler2D uAoTex;\nuniform float uAoIntensity;\n';
const BLOOM_LUMINANCE = 'float v = luminance( texel.xyz );';
const BLOOM_EXCESS = 'texel.rgb *= clamp((v - luminosityThreshold) / max(v, 0.00001), 0.0, 1.0);';

export function guardedHighPass(fragmentShader: string): string {
  const read = fragmentShader.indexOf(BLOOM_TEXEL_READ);
  if (read < 0 || fragmentShader.indexOf(BLOOM_LUMINANCE) < read) {
    throw new Error('the bloom high pass no longer reads and measures tDiffuse in order');
  }
  const finite = fragmentShader.includes(BLOOM_FINITE_GUARD) ? fragmentShader :
    `${BLOOM_AO_HEADER}${fragmentShader.replace(BLOOM_TEXEL_READ, `${BLOOM_TEXEL_READ}\n${BLOOM_AO_APPLY}\n${BLOOM_FINITE_GUARD}`)}`;
  return finite.includes(BLOOM_EXCESS) ? finite :
    finite.replace(BLOOM_LUMINANCE, `${BLOOM_LUMINANCE}\n${BLOOM_EXCESS}`);
}

export function createLensShader(heat = new ExhaustHeat(), depth: THREE.DepthTexture | null = null, near = 0.3, far = 1600, shutter = new CameraShutter(), air = new CoastalAir()): LensShader {
  return {
    uniforms: { tDiffuse: { value: null }, [LENS_BLUR]: { value: 0 }, [LENS_SPEED_LINES]: { value: 0 }, [LENS_ABERRATION]: { value: 0 }, [LENS_VIGNETTE]: { value: 0.5 }, [LENS_SATURATION]: { value: GRADE.saturation }, [LENS_GRAIN]: { value: GRADE.grain }, [LENS_TIME]: { value: 0 }, [LENS_DROPS]: { value: 0 }, [LENS_WATER]: { value: null }, [LENS_ASPECT]: { value: 1 },
      [LENS_HEAT_COUNT]: { value: 0 }, [LENS_HEAT_STRENGTH]: { value: 0 },
      uBarrel: { value: 0 }, uShutter: { value: 0 }, uPreviousClip: { value: shutter.previousClipFromClip },
      uVehicleFromClip: { value: shutter.vehicleFromClip }, uScreenSize: { value: shutter.screenSize },
      ...air.uniforms,
      uHeatBounds: { value: heat.bounds }, uHeatSegments: { value: heat.segments }, uHeatShapes: { value: heat.shapes },
      uHeatDepth: { value: depth }, uHeatClip: { value: new THREE.Vector2(near, far) },
      uFuseOutput: { value: 0 }, uCoastGrade: { value: 0 },
      uBloomTex: { value: null }, uBloomActive: { value: 0 },
      uSceneTex: { value: null }, uUseSceneTex: { value: 0 },
      uAoTex: { value: null }, uAoIntensity: { value: 0 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `#include <packing>
uniform sampler2D tDiffuse; uniform float uSpeedLines; uniform float uBlur; uniform float uAberration; uniform float uVignette; uniform float uSaturation; uniform float uGrain; uniform float uTime; uniform float uDrops; uniform sampler2D uLensWater; uniform float uAspect; varying vec2 vUv;
uniform sampler2D uHeatDepth; uniform vec2 uHeatClip; uniform int uHeatCount; uniform float uHeatStrength;
uniform vec4 uHeatBounds[${EXHAUST_HEAT.plumes}], uHeatSegments[${EXHAUST_HEAT.plumes}], uHeatShapes[${EXHAUST_HEAT.plumes}];
uniform float uBarrel, uShutter, uFuseOutput, uCoastGrade, uBloomActive, uUseSceneTex, uAoIntensity;
uniform sampler2D uBloomTex, uSceneTex, uAoTex;
uniform mat4 uPreviousClip, uVehicleFromClip;
uniform vec2 uScreenSize;
bool insideVehicleMask(vec2 uv, float depth){
  if(depth >= 1.0) return false;
  vec4 clip = vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  vec4 local = uVehicleFromClip * clip;
  if(local.w <= 0.0) return false;
  vec3 body = local.xyz / max(local.w, 0.000001) - vec3(0.0, ${SHUTTER.carCentreY}, 0.0);
  return all(lessThan(abs(body), vec3(${SHUTTER.carHalfExtents.join(', ')})));
}
vec2 shutterTrail(vec2 uv, float depth){
  if(depth >= 1.0) return vec2(0.0);
  vec4 clip = vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  vec4 previous = uPreviousClip * clip;
  if(previous.w <= 0.0) return vec2(0.0);
  vec2 pixels = ((previous.xy / max(previous.w, 0.000001)) * 0.5 + 0.5 - uv) * uScreenSize * uShutter;
  float limit = uScreenSize.y * ${SHUTTER.maxScreenHeights};
  return pixels * min(1.0, limit / max(length(pixels), 0.001)) / uScreenSize;
}
vec2 heatDisplacement(vec2 uv){
  vec2 p = vec2(uv.x * uAspect, uv.y);
  vec2 offset = vec2(0.0);
  for(int i = 0; i < ${EXHAUST_HEAT.plumes}; i++){
    if(i >= uHeatCount) break;
    vec4 bounds = uHeatBounds[i];
    if(p.x < bounds.x || p.y < bounds.y || p.x > bounds.z || p.y > bounds.w) continue;
    vec4 segment = uHeatSegments[i], shape = uHeatShapes[i];
    vec2 axis = segment.zw - segment.xy;
    float t = clamp(dot(p - segment.xy, axis) / max(dot(axis, axis), 0.000001), 0.0, 1.0);
    vec2 spread = p - segment.xy - axis * t;
    float radius = mix(shape.x, shape.y, t);
    float haze = 1.0 - smoothstep(radius * 0.21, radius, length(spread));
    if(haze <= 0.0) continue;
    float roadDepth = -perspectiveDepthToViewZ(texture2D(uHeatDepth, uv).r, uHeatClip.x, uHeatClip.y);
    float plumeDepth = 1.0 / mix(1.0 / max(shape.z, 0.01), 1.0 / max(shape.w, 0.01), t);
    float visible = smoothstep(${EXHAUST_HEAT.depthFeather[0]}, ${EXHAUST_HEAT.depthFeather[1]}, roadDepth - plumeDepth);
    float envelope = mix(0.73, 1.0, smoothstep(0.0, 0.29, t)) * (1.0 - smoothstep(0.37, 1.0, t));
    float flow = t * 27.0 - uTime * 16.0 + float(i) * 2.1;
    float curl = sin(flow + spread.y * 160.0) * 0.69 + cos(flow * 1.48 + spread.x * 230.0) * 0.31;
    offset += vec2(curl, cos(flow * 0.71 + spread.x * 190.0) * 0.52) * haze * envelope * visible;
  }
  offset /= max(1.0, length(offset));
  return offset * vec2(1.0 / max(uAspect, 0.01), 1.0) * uHeatStrength;
}
${COASTAL_AIR_FRAGMENT}
${COAST_GRADE_GLSL}
float dropHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float speedLine(vec2 uv){
  vec2 offset = uv - 0.5;
  float edge = abs(offset.x);
  float slope = offset.y / (max(edge, ${SPEED_LINES.sideStart}) * max(uAspect, 0.01));
  float ray = slope * ${SPEED_LINES.raysPerSlope.toFixed(1)};
  float footprint = max(fwidth(ray), 0.0001);
  float seed = dropHash(vec2(floor(ray), sign(offset.x)));
  float width = ${SPEED_LINES.rayHalfWidth};
  float crossSection = 1.0 - smoothstep(0.0, max(width, footprint), abs(fract(ray) - 0.5));
  float phase = fract(edge * ${SPEED_LINES.pulsesPerScreen.toFixed(1)} - uTime * ${SPEED_LINES.cyclesPerSecond.toFixed(1)} + seed);
  float pulse = smoothstep(0.1, 0.28, phase) * (1.0 - smoothstep(0.28, 0.58, phase));
  return smoothstep(${SPEED_LINES.sideStart}, ${SPEED_LINES.sideFull}, edge) * crossSection * min(1.0, width / footprint) * pulse * seed;
}
vec3 rawScene(vec2 uv){
  return uUseSceneTex > 0.5 ? texture2D(uSceneTex, uv).rgb : texture2D(tDiffuse, uv).rgb;
}
vec3 sceneTap(vec2 uv){
  vec3 tap = rawScene(uv);
  if(uAoIntensity > 0.0) tap *= mix(vec3(1.0), texture2D(uAoTex, uv).rgb, uAoIntensity);
  return ${finiteRgb('tap')};
}
vec3 lensTap(vec2 uv){
  vec3 tap = sceneTap(uv);
  if(uBloomActive > 0.5){
    vec3 bloomTap = texture2D(uBloomTex, uv).rgb;
    tap += ${finiteRgb('bloomTap')};
  }
  return tap;
}
vec3 throughWater(vec3 scene, vec2 uv, float height) {
  vec2 texel = 1.0 / vec2(textureSize(uLensWater, 0));
  vec2 gradient = vec2(
    texture2D(uLensWater, vUv + vec2(texel.x, 0.0)).r - texture2D(uLensWater, vUv - vec2(texel.x, 0.0)).r,
    texture2D(uLensWater, vUv + vec2(0.0, texel.y)).r - texture2D(uLensWater, vUv - vec2(0.0, texel.y)).r
  );
  vec2 pixel = vec2(1.0 / max(uAspect, 0.01), 1.0);
  gradient *= ${255 / (2 * LENS_RAIN.heightCodes)} * vec2(pixel.x * texel.y / texel.x, 1.0);
  vec3 n = normalize(vec3(-gradient, 1.0));
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), n, 0.75);
  float rise = smoothstep(0.0, 0.58, height);
  float shift = mix(${LENS_RAIN.minShift}, ${LENS_RAIN.maxShift}, rise);
  vec2 focus = uv + pixel * ray.xy * (2.1 * shift);
  vec2 blur = pixel * ${LENS_RAIN.softFocus} * (0.62 + 0.38 * rise);
  vec3 behind = (lensTap(focus + blur * vec2(0.0, 1.0))
    + lensTap(focus + blur * vec2(0.866, -0.5))
    + lensTap(focus + blur * vec2(-0.866, -0.5))) / 3.0;
  float rim = smoothstep(0.075, 0.53, 1.0 - n.z);
  vec2 catchlight = uv + pixel * vec2(n.x * 0.047, ${LENS_RAIN.skyReach} + n.y * 0.075);
  vec3 sheen = (lensTap(catchlight - blur) + lensTap(catchlight + blur)) * 0.5;
  float glint = smoothstep(0.49, 0.86, dot(n.xy, vec2(-0.42, 0.91)));
  float caustic = smoothstep(0.36, 0.82, -n.y) * rise;
  vec3 water = behind * (1.0 - rim * ${LENS_RAIN.rimShade} + caustic * ${LENS_RAIN.caustic})
    + sheen * (glint * ${LENS_RAIN.glint} + rim * 0.09);
  return mix(scene, water, ${LENS_RAIN.transmission});
}
vec3 resolveDetail(vec2 uv, vec3 centre) {
  vec2 pixel = 1.0 / max(uScreenSize, vec2(1.0));
  vec3 a = sceneTap(uv - vec2(pixel.x, 0.0));
  vec3 b = sceneTap(uv + vec2(pixel.x, 0.0));
  vec3 c = sceneTap(uv - vec2(0.0, pixel.y));
  vec3 d = sceneTap(uv + vec2(0.0, pixel.y));
  const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
  vec4 ring = vec4(dot(luma, a), dot(luma, b), dot(luma, c), dot(luma, d));
  float y = dot(luma, centre);
  float highest = max(max(ring.x, ring.y), max(ring.z, ring.w));
  float lowest = min(min(ring.x, ring.y), min(ring.z, ring.w));
  float span = max(highest, y) - min(lowest, y);
  float base = max(highest, y) + 0.048;
  float edge = smoothstep(${GRADE.edgeContrast.join(', ')}, span / base);
  float stray = smoothstep(0.08, 0.58, abs(y - clamp(y, lowest, highest)) / base);
  vec3 horizontal = 0.5 * (a + b), vertical = 0.5 * (c + d);
  vec2 delta = abs(ring.xz - y) + abs(ring.yw - y) + 0.004;
  float along = delta.y / (delta.x + delta.y);
  vec3 average = mix(vertical, horizontal, along);
  float amount = ${GRADE.aliasFilter} * edge;
  amount = mix(amount, ${GRADE.impulseFilter}, stray);
  return mix(centre, average, amount);
}
void main(){
  float reach = length(vUv - 0.5);
  float height = uDrops > 0.0 ? texture2D(uLensWater, vUv).r : 0.0;
  vec2 zone = (vUv - 0.5) * vec2(uAspect, 1.0);
  zone.y = max(0.0, abs(zone.y + ${LENS_RAIN.lowerClearance}) - ${LENS_RAIN.lowerClearance});
  float wet = smoothstep(0.0, 0.145, height) * smoothstep(${LENS_RAIN.clearRadius.join(', ')}, length(zone));
  vec2 centre = vUv - 0.5;
  vec2 sensor = 2.0 * centre * vec2(uAspect, 1.0);
  float radius2 = dot(sensor, sensor) / (uAspect * uAspect + 1.0);
  vec2 sceneUv = 0.5 + centre * ((1.0 + uBarrel * radius2) / (1.0 + uBarrel));
  vec2 fromCentre = sceneUv - 0.5;
  if(uHeatCount > 0) fromCentre += heatDisplacement(sceneUv);
  vec2 source = 0.5 + fromCentre;
  vec2 sideVec = (source - vec2(0.5, ${EDGE_BLUR.focusY})) * vec2(${EDGE_BLUR.horizWeight}, ${EDGE_BLUR.vertWeight});
  float sideReach = length(sideVec);
  float edgeMask = uBlur > 0.0 && sideReach > ${EDGE_BLUR.start} ? smoothstep(${EDGE_BLUR.start}, ${EDGE_BLUR.full}, sideReach) * (1.0 - wet) : 0.0;
  vec3 baseColour = sceneTap(source);
  vec3 colour = (edgeMask > 0.35 && uBlur > 0.012) ? baseColour : resolveDetail(source, baseColour);
  if(uBloomActive > 0.5){
    vec3 bloomTap = texture2D(uBloomTex, source).rgb;
    colour += ${finiteRgb('bloomTap')};
  }
  float sourceDepth = (uShutter > 0.0 || edgeMask > 0.0 || uAirSteps > 0) ? texture2D(uHeatDepth, source).x : 1.0;
  bool onVehicle = (uShutter > 0.0 || edgeMask > 0.0) && insideVehicleMask(source, sourceDepth);
  if((uShutter > 0.0 || edgeMask > 0.0) && !onVehicle){
    vec2 trail = uShutter > 0.0 ? shutterTrail(source, sourceDepth) * (1.0 - wet) * smoothstep(${SHUTTER.trailFadeFrom}, ${SHUTTER.trailFadeTo}, reach) : vec2(0.0);
    vec2 sideTrail = edgeMask > 0.0 ? -(source - vec2(0.5, ${EDGE_BLUR.focusY})) * vec2(1.18, 0.72) * uBlur * edgeMask : vec2(0.0);
    vec2 combinedTrail = trail + sideTrail;
    if(length(combinedTrail * uScreenSize) > ${SHUTTER.multiSamplePixels}){
      bool checkDepth = length(trail * uScreenSize) > 0.01 && sourceDepth < 1.0;
      float centreZ = checkDepth ? -perspectiveDepthToViewZ(sourceDepth, uHeatClip.x, uHeatClip.y) : 0.0;
      float total = 1.0;
      for(int i = 1; i < ${SHUTTER.velocitySamples}; i++){
        float frac = float(i) / ${(SHUTTER.velocitySamples - 1).toFixed(1)};
        vec2 tap = clamp(source + combinedTrail * frac, vec2(0.0), vec2(1.0));
        float sideWeight = edgeMask > 0.0 ? mix(1.0, 0.42, frac) : 1.0;
        float weight = sideWeight;
        if(checkDepth){
          float tapDepth = texture2D(uHeatDepth, tap).x;
          float tapZ = -perspectiveDepthToViewZ(tapDepth, uHeatClip.x, uHeatClip.y);
          float difference = abs(tapZ - centreZ) / max(1.0, centreZ);
          float depthWeight = tapDepth < 1.0 ? 1.0 - smoothstep(${SHUTTER.depthTolerance.join(', ')}, difference) : 0.0;
          weight = depthWeight * sideWeight;
        }
        if(weight > 0.0) colour += lensTap(tap) * weight;
        total += weight;
      }
      colour /= total;
    }
  }
  if(uAberration > 0.0 && reach > 0.14){
    vec2 shift = fromCentre * reach * uAberration;
    colour.r = mix(colour.r, lensTap(source + shift).r, 0.5);
    colour.b = mix(colour.b, lensTap(source - shift).b, 0.5);
  }
  if(uAirSteps > 0) colour = coastalScatter(source, colour, sourceDepth);
  if(wet > 0.0) colour = mix(colour, throughWater(colour, source, height), wet);
  colour *= mix(1.0, 1.0 - smoothstep(0.3, 0.95, reach), uVignette);
  if(uSpeedLines > 0.0) colour += vec3(uSpeedLines * speedLine(vUv));
  float luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
  colour = max(mix(vec3(luma), colour, uSaturation), 0.0);
  float grain = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  colour *= 1.0 + grain * uGrain;
  gl_FragColor = vec4(colour, 1.0);
  if(uFuseOutput > 0.5){
    #ifdef TONE_MAPPING
      gl_FragColor.rgb = toneMapping(gl_FragColor.rgb);
    #endif
    if(uCoastGrade > 0.5) gl_FragColor.rgb = coastGrade(gl_FragColor.rgb);
    gl_FragColor = linearToOutputTexel(gl_FragColor);
  }
}`,
  };
}
