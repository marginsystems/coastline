import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { lerp, smoothstep } from '../../sim/math.ts';
import { townSunZ, type TownWeather } from '../../sim/world/town-weather.ts';
import { coastalSunStrength } from './coastal-air.ts';
import { createShadowLight, type Sky } from './sky.ts';
import { skyEnvironment } from './sky-environment.ts';

export const NIGHT = {
  moonDirection: [0.35, 0.5, -0.8],
  moonDisc: [1.5, 1.6, 1.85],
  moonHalo: 0.2,
  moonColour: 0xc9d4ec,
  moonIntensity: 1.5,
  skyFillColour: 0x76839c,
  groundFillColour: 0x2b2926,
  skyFill: 0.3,
  zenith: [0.004, 0.006, 0.013],
  horizon: [0.035, 0.038, 0.052],
  cityGlow: [0.2, 0.125, 0.07],
  fogColour: 0x0f1218,
  fogDensity: 0.0021,
  environmentIntensity: 2.2,
  environmentUrl: 'hdr/city_night_1k.hdr',
  photoEnvironmentIntensity: 0.035,
  domeRadius: 1450,
  environmentSigma: 0.015,
  shadowHalfExtent: 70,
  shadowDistance: 220,
  exposure: 1.15,
} as const;

const DAY = {
  exposure: 0.86,
  sunColour: 0xffe8cc,
  sunIntensity: 2.84,
  stormSunIntensity: 0.89,
  skyColour: 0xc5dbef,
  skyFill: 0.66,
  groundBounce: 0x676454,
  stormGroundBounce: 0x48494a,
  stormFill: 0.83,
  streetShadowHalfExtent: 52,
  streetShadowDistance: 150,
  streetShadowBias: -0.00025,
  streetNormalBias: 0.031,
  streetShadowRadius: [0.9, 1.6],
  starCloudFade: [0.43, 0.91],
  probeClouds: 0.49,
  probeDirection: [0.25, 0.86, -0.43],
  probeSigma: 0.12,
  probeBlend: [0.55, 0.94],
  probeIntensity: [0.39, 0.24],
  fog: 0x87979c,
  stormFog: 0x686e78,
  clearDensity: 0.00128,
  stormDensity: 0.0028,
} as const;

const STARS = {
  edgeSoftening: 0.23,
  outerRadius: 0.48,
  unresolvedPixel: [0.24, 0.88],
  twinkleShare: 0.08,
} as const;

export interface NightSky extends Sky {
  setTownWeather(state: TownWeather): void;
}

const SKY_VERTEX = `varying vec3 vDirection;
void main(){
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAGMENT = `uniform vec3 uMoon; uniform float uTime; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uDisc; uniform float uHalo;
uniform vec3 uSun; uniform float uDay; uniform float uClouds; uniform float uTwilight; uniform float uTown;
varying vec3 vDirection;
float skyHash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skyHash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float skyNoise(vec2 p){
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(skyHash2(cell), skyHash2(cell + vec2(1.0, 0.0)), f.x), mix(skyHash2(cell + vec2(0.0, 1.0)), skyHash2(cell + vec2(1.0, 1.0)), f.x), f.y);
}
void main(){
  vec3 dir = normalize(vDirection);
  float rise = clamp(dir.y, 0.0, 1.0);
  float low = max(1.0 - rise, 0.0);
  vec3 colour = mix(uZenith, uHorizon, pow(max(low, 0.0), 3.0));
  colour += uGlow * pow(max(low, 0.0), 12.0);
  vec2 drift = dir.xz / max(dir.y + 0.35, 0.05) * 1.6 + vec2(uTime * 0.004, 0.0);
  float cells = skyNoise(drift) * 0.6 + skyNoise(drift * 2.3 + 7.0) * 0.4;
  if(uTown > 0.5) cells = mix(cells, skyNoise(drift * 5.7 - 12.0), 0.13);
  float cloudFloor = mix(0.5, mix(0.67, 0.25, uClouds), uTown);
  float cloud = smoothstep(cloudFloor, cloudFloor + 0.35, cells) * smoothstep(mix(-0.02, -0.08, uTown), 0.25, dir.y);
  if(uTown > 0.5) {
    vec3 skyDay = mix(vec3(0.12, 0.34, 0.63), vec3(0.55, 0.67, 0.76), pow(max(low, 0.0), 2.2));
    float warmBand = uTwilight * pow(max(low, 0.0), 7.0) * max(0.0, dot(dir.xz, uSun.xz));
    skyDay += vec3(0.32, 0.126, 0.027) * warmBand;
    colour = mix(colour, skyDay, uDay);
    float sunAngle = acos(clamp(dot(dir, uSun), -1.0, 1.0));
    float sun = (1.0 - smoothstep(0.013, 0.022, sunAngle)) * smoothstep(-0.04, 0.02, uSun.y);
    colour += vec3(1.0, 0.78, 0.47) * (sun * 4.1 + exp(-sunAngle * 7.0) * 0.39) * uDay * (1.0 - cloud * 0.85);
  }
  vec3 grid = dir * 220.0;
  vec3 cell = floor(grid);
  float seed = skyHash3(cell);
  float starPixel = max(length(dFdx(grid)), length(dFdy(grid)));
  float starEdge = min(${STARS.outerRadius}, 0.4 + starPixel * ${STARS.edgeSoftening});
  float coverage = 1.0 - smoothstep(${STARS.unresolvedPixel.join(', ')}, starPixel);
  float star = step(0.988, seed) * (1.0 - smoothstep(0.0, starEdge, length(fract(grid) - 0.5))) * coverage;
  float twinkle = 0.75 + ${STARS.twinkleShare} * sin(uTime * (1.0 + seed * 4.0) + seed * 60.0);
  float cloudCover = mix(1.0, 1.0 - smoothstep(${DAY.starCloudFade[0]}, ${DAY.starCloudFade[1]}, uClouds), uTown);
  colour += vec3(0.9, 0.95, 1.0) * star * twinkle * 4.0 * (1.0 - uDay) * (1.0 - cloud) * cloudCover * smoothstep(0.03, 0.22, dir.y);
  float angle = acos(clamp(dot(dir, uMoon), -1.0, 1.0));
  float moonVisible = mix(1.0, smoothstep(-0.06, 0.05, uMoon.y), uTown) * (1.0 - uDay);
  float halo = exp(-angle * 9.0);
  colour += vec3(0.75, 0.82, 1.0) * halo * uHalo * moonVisible * (1.0 - cloud * 0.5);
  vec3 silverCloud = vec3(0.66, 0.7, 0.74) * mix(1.0, 0.42, uClouds);
  colour = mix(colour, silverCloud, cloud * uDay * 0.91);
  colour += vec3(0.1, 0.11, 0.16) * cloud * (0.5 + 1.5 * exp(-angle * 3.0)) * (1.0 - uDay);
  float disc = 1.0 - smoothstep(0.03, 0.034, angle);
  float craters = 0.8 + 0.2 * skyNoise(dir.xy * 70.0 + dir.z * 31.0);
  colour += uDisc * disc * craters * moonVisible * (1.0 - cloud * 0.7);
  gl_FragColor = vec4(colour, 1.0);
}`;

let nightPhoto: Promise<THREE.DataTexture | null> | undefined;

export function loadNightPhoto(): Promise<THREE.DataTexture | null> {
  nightPhoto ??= new HDRLoader().loadAsync(NIGHT.environmentUrl).then((photo) => {
    photo.mapping = THREE.EquirectangularReflectionMapping;
    return photo;
  }).catch((error: unknown) => {
    console.warn('Could not load the night photo.', error);
    nightPhoto = undefined;
    return null;
  });
  return nightPhoto;
}

export function createNightSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer, initiallyActive = true, lighting: 'circuit' | 'town' = 'circuit'): NightSky {
  const direction = new THREE.Vector3(...NIGHT.moonDirection).normalize();
  const uniforms = {
    uMoon: { value: direction.clone() },
    uTime: { value: 0 },
    uZenith: { value: new THREE.Vector3(...NIGHT.zenith) },
    uHorizon: { value: new THREE.Vector3(...NIGHT.horizon) },
    uGlow: { value: new THREE.Vector3(...NIGHT.cityGlow) },
    uDisc: { value: new THREE.Vector3(...NIGHT.moonDisc) },
    uHalo: { value: NIGHT.moonHalo },
    uSun: { value: new THREE.Vector3(0, -1, 0) },
    uDay: { value: 0 },
    uClouds: { value: 0 },
    uTwilight: { value: 0 },
    uTown: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false, fog: false });
  const geometry = new THREE.SphereGeometry(1, 48, 24);
  const dome = new THREE.Mesh(geometry, material);
  dome.scale.setScalar(NIGHT.domeRadius);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  const skyOnly = new THREE.Scene();
  const probe = new THREE.Mesh(geometry, material);
  probe.scale.setScalar(100);
  skyOnly.add(probe);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let nightEnv: THREE.Texture | null = skyEnvironment(renderer, skyOnly, NIGHT.environmentSigma, 1, 400);
  let dayEnv: THREE.Texture | null = null;
  if (lighting === 'town') {
    const daylight = material.clone();
    daylight.uniforms.uTown = { value: 1 };
    daylight.uniforms.uDay = { value: 1 };
    daylight.uniforms.uClouds = { value: DAY.probeClouds };
    daylight.uniforms.uSun = { value: new THREE.Vector3(...DAY.probeDirection).normalize() };
    probe.material = daylight;
    dayEnv = skyEnvironment(renderer, skyOnly, DAY.probeSigma, 1, 400);
    probe.material = material;
    daylight.dispose();
  }
  let nightIntensity: number = NIGHT.environmentIntensity;
  let probeDay = 0;
  let probeClouds = 0;
  let active = initiallyActive;
  let disposed = false;
  let pmremDisposed = false;
  const background = new THREE.Color(0x000000);
  const fog = new THREE.FogExp2(NIGHT.fogColour, NIGHT.fogDensity);
  const town = lighting === 'town';
  const moon = createShadowLight(scene, {
    direction: NIGHT.moonDirection, colour: NIGHT.moonColour, intensity: NIGHT.moonIntensity,
    halfExtent: town ? DAY.streetShadowHalfExtent : NIGHT.shadowHalfExtent, distance: town ? DAY.streetShadowDistance : NIGHT.shadowDistance,
  });
  if (town) {
    moon.light.shadow.bias = DAY.streetShadowBias;
    moon.light.shadow.normalBias = DAY.streetNormalBias;
  }
  const coastalSun = { light: moon.light, direction: uniforms.uSun.value, strength: 0 };
  const fill = new THREE.HemisphereLight(NIGHT.skyFillColour, NIGHT.groundFillColour, NIGHT.skyFill);
  scene.add(fill);

  const applyEnvironment = (): void => {
    if (!active) return;
    const dayMix = dayEnv ? smoothstep(...DAY.probeBlend, probeDay) : 0;
    if (dayMix > 0 && dayEnv) {
      scene.environment = dayEnv;
      const daylight = lerp(...DAY.probeIntensity, probeClouds);
      scene.environmentIntensity = daylight * dayMix;
    } else {
      scene.environment = nightEnv;
      scene.environmentIntensity = nightIntensity * (dayEnv ? 1 - smoothstep(0, DAY.probeBlend[0], probeDay) : 1);
    }
  };
  const applyActive = (next: boolean): void => {
    active = next;
    dome.visible = next;
    moon.light.visible = next;
    fill.visible = next;
    if (!next) return;
    applyEnvironment();
    scene.background = background;
    scene.fog = fog;
  };
  applyActive(initiallyActive);

  void loadNightPhoto().then((photo) => {
    if (!photo) return;
    if (disposed) {
      photo.dispose();
      if (!pmremDisposed) {
        pmremDisposed = true;
        pmrem.dispose();
      }
      return;
    }
    const previous = nightEnv;
    nightEnv = pmrem.fromEquirectangular(photo).texture;
    nightIntensity = NIGHT.photoEnvironmentIntensity;
    applyEnvironment();
    previous?.dispose();
    photo.dispose();
    if (!pmremDisposed) {
      pmremDisposed = true;
      pmrem.dispose();
    }
  });
  const moonColour = new THREE.Color(NIGHT.moonColour), sunColour = new THREE.Color(DAY.sunColour);
  const dayFog = new THREE.Color(DAY.fog), nightFog = new THREE.Color(NIGHT.fogColour), stormFog = new THREE.Color(DAY.stormFog);
  const dayFill = new THREE.Color(DAY.skyColour), nightFill = new THREE.Color(NIGHT.skyFillColour);
  const dayBounce = new THREE.Color(DAY.groundBounce), stormBounce = new THREE.Color(DAY.stormGroundBounce);
  const nightBounce = new THREE.Color(NIGHT.groundFillColour), daylightBounce = new THREE.Color();
  let exposure: number = NIGHT.exposure;

  return {
    dome,
    ...(lighting === 'town' ? { coastalSun } : {}),
    get exposure() { return exposure; },
    setTownWeather(state) {
      uniforms.uTown.value = 1;
      uniforms.uSun.value.set(-Math.cos(state.angle), Math.sin(state.angle) * 0.82, townSunZ(state.day)).normalize();
      coastalSun.strength = coastalSunStrength(uniforms.uSun.value.y, state.clouds, state.rain);
      uniforms.uMoon.value.copy(uniforms.uSun.value).negate();
      uniforms.uDay.value = state.day;
      uniforms.uClouds.value = state.clouds;
      uniforms.uTwilight.value = state.dusk;
      probeDay = state.day;
      probeClouds = state.clouds;
      applyEnvironment();
      const sun = uniforms.uSun.value, blend = state.day * 2 - 1;
      moon.direction.set(sun.x * blend, Math.max(Math.abs(sun.y), 0.2), sun.z * blend - (1 - Math.abs(blend)) * 0.5).normalize();
      moon.light.intensity = lerp(NIGHT.moonIntensity * (1 - state.clouds * 0.5), lerp(DAY.sunIntensity, DAY.stormSunIntensity, state.clouds * state.clouds), state.day);
      moon.light.color.copy(moonColour).lerp(sunColour, state.day);
      moon.light.shadow.radius = lerp(...DAY.streetShadowRadius, state.clouds * state.clouds);
      fill.intensity = lerp(NIGHT.skyFill, lerp(DAY.skyFill, DAY.stormFill, state.clouds * state.clouds), state.day);
      fill.color.copy(nightFill).lerp(dayFill, state.day);
      daylightBounce.copy(dayBounce).lerp(stormBounce, state.clouds);
      fill.groundColor.copy(nightBounce).lerp(daylightBounce, state.day);
      fog.color.copy(nightFog).lerp(dayFog, state.day).lerp(stormFog, state.rain * state.day);
      fog.density = lerp(NIGHT.fogDensity, DAY.clearDensity, state.day) + state.rain * (DAY.stormDensity - DAY.clearDensity);
      exposure = lerp(NIGHT.exposure, DAY.exposure, state.day);
    },
    follow: moon.follow,
    update(camera, seconds) {
      dome.position.setFromMatrixPosition(camera.matrixWorld);
      uniforms.uTime.value = seconds;
    },
    setShadowMapSize: moon.setMapSize,
    setShelter() {
      return;
    },
    setActive(next) {
      applyActive(next);
    },
    dispose() {
      disposed = true;
      scene.remove(dome, moon.light, moon.light.target, fill);
      if (scene.environment === nightEnv || scene.environment === dayEnv) scene.environment = null;
      nightEnv?.dispose();
      dayEnv?.dispose();
      nightEnv = dayEnv = null;
      if (!pmremDisposed) {
        pmremDisposed = true;
        pmrem.dispose();
      }
      moon.light.shadow.map?.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
