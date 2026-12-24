import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { lerp, smoothstep } from '../../sim/math.ts';
import { TOWN_SUN, type TownWeather } from '../../sim/world/town-weather.ts';
import { coastalSunStrength } from './coastal-air.ts';
import { loadCoastReflectionMap } from './coast-reflections.ts';
import { createShadowLight, type Sky } from './sky.ts';
import { skyEnvironment } from './sky-environment.ts';
import { streetLight } from './street-light.ts';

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
  rainDensity: 0.00457,
  environmentIntensity: 2.2,
  environmentUrl: 'hdr/city_night_1k.hdr',
  photoEnvironmentIntensity: 0.035,
  domeRadius: 1450,
  environmentSigma: 0.015,
  shadowHalfExtent: 70,
  shadowDistance: 220,
  exposure: 1.15,
} as const;

const NEON = {
  zenith: [0.007, 0.013, 0.034],
  horizon: [0.058, 0.078, 0.140],
  cityGlow: [0.110, 0.118, 0.200],
  moonIntensity: 0.85,
  moonColour: 0x9fb6ea,
  skyFillColour: 0x7488aa,
  groundFillColour: 0x2e2c36,
  skyFill: 0.78,
  fogColour: 0x2a3850,
  fogDensity: 0.0008,
  rainDensity: 0.00587,
  exposure: 1.55,
} as const;

const DAY = {
  exposure: 1.18,
  sunColour: 0xffe6c8,
  sunIntensity: 10.8,
  stormSunIntensity: 1.2,
  skyColour: 0xc6d3e4,
  skyFill: 1.05,
  groundBounce: 0xba9780,
  stormGroundBounce: 0x85878a,
  stormFill: 1.95,
  sunsetStormFill: 0.78,
  stormSky: 0xd3d9e0,
  streetShadowHalfExtent: 42,
  streetShadowDistance: 150,
  streetShadowBias: -0.00013,
  streetNormalBias: 0.021,
  streetShadowRadius: [1.18, 2.65],
  starCloudFade: [0.43, 0.91],
  probeClouds: 0.16,
  probeDirection: [0.25, 0.86, -0.43],
  probeSigma: 0.04,
  probeBlend: [0.55, 0.94],
  probeIntensity: [0.77, 0.43],
  fog: 0xcbd7e4,
  stormFog: 0x838e98,
  clearDensity: 0.00039,
  stormDensity: 0.00335,
  hdrSunU: 0.5952,
  hdrExposure: 1.25,
  hazeKnee: 0.56,
  hazeHeadroom: 0.36,
  sunsetSunColour: 0xffa46d,
  sunsetSunIntensity: 5.85,
  sunsetSkyColour: 0x5c6da8,
  sunsetSkyFill: 0.62,
  sunsetGroundBounce: 0x75655f,
  sunsetProbe: 0.34,
  probeSwapFloor: 0.6,
  sunsetStormShare: 0.72,
  sunsetFog: 0xe2aa8a,
  sunsetStormFog: 0x454958,
  sunsetExposure: 1.12,
  sunsetDensity: 0.00047,
} as const;

const STARS = {
  edgeSoftening: 0.23,
  outerRadius: 0.48,
  unresolvedPixel: [0.24, 0.88],
  twinkleShare: 0.08,
} as const;

export function townFogDensity({ day, rain }: Pick<TownWeather, 'day' | 'rain'>, sunset = 0, dark: { readonly fogDensity: number; readonly rainDensity: number } = NEON): number {
  const clear = lerp(dark.fogDensity, lerp(DAY.clearDensity, DAY.sunsetDensity, sunset), day);
  return lerp(clear, lerp(dark.rainDensity, DAY.stormDensity, day), rain);
}

export interface NightSky extends Sky {
  readonly fogDensity: number;
  setTownWeather(state: TownWeather, sunset?: number): void;
}

const SKY_VERTEX = `varying vec3 vDirection;
void main(){
  vDirection = position;
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = clip.xyww;
}`;

const SKY_FRAGMENT = `uniform vec3 uMoon; uniform float uTime; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uDisc; uniform float uHalo;
uniform vec3 uSun; uniform float uDay; uniform float uClouds; uniform float uTwilight; uniform float uTown; uniform float uSunset;
uniform sampler2D uDaySky; uniform float uDaySkyReady; uniform bool uProbe;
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
  float stormDeck = smoothstep(0.56, 0.94, uClouds);
  float cloudFloor = mix(0.5, mix(0.77, 0.24, smoothstep(0.18, 0.92, uClouds)), uTown);
  float cloud = smoothstep(cloudFloor, cloudFloor + 0.32, cells) * smoothstep(mix(-0.02, -0.04, uTown), 0.26, dir.y);
  if(uTown > 0.5) {
    vec3 skyDay = mix(vec3(0.06, 0.29, 0.76), vec3(0.72, 0.82, 0.90), pow(max(low, 0.0), 2.15));
    if(uDaySkyReady > 0.5) {
      float sunAz = atan(uSun.z, uSun.x);
      float dirAz = atan(dir.z, dir.x);
      float skyU = fract((dirAz - sunAz) / 6.2831853 + ${DAY.hdrSunU});
      float skyV = clamp(asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265 + 0.5, 0.002, 0.998);
      vec3 photoSky = texture2D(uDaySky, vec2(skyU, skyV)).rgb * ${DAY.hdrExposure};
      float photoLum = dot(photoSky, vec3(0.2126, 0.7152, 0.0722));
      float openSky = smoothstep(0.04, 0.48, rise) * (1.0 - stormDeck);
      photoSky = max(vec3(0.0), mix(vec3(photoLum), photoSky, 1.16 + 0.18 * openSky));
      photoSky *= mix(vec3(1.0), vec3(0.70, 0.91, 1.04), openSky);
      photoSky *= 1.0 / (1.0 + max(photoLum - 2.4, 0.0) * 0.22);
      photoSky *= mix(vec3(1.01, 1.02, 1.04), vec3(1.12, 0.99, 0.85), uTwilight * 0.55);
      vec3 overcastPhoto = vec3(dot(photoSky, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.56, 0.62, 0.70);
      skyDay = mix(photoSky, overcastPhoto, stormDeck * 0.78);
    }
    if(uSunset > 0.001) {
      vec3 sunsetZenith = vec3(0.055, 0.085, 0.24);
      vec3 sunsetMid = vec3(0.46, 0.24, 0.34);
      vec3 sunsetHorizon = vec3(1.18, 0.48, 0.20);
      vec3 sunsetSky = mix(sunsetZenith, sunsetMid, pow(max(low, 0.0), 1.45));
      sunsetSky = mix(sunsetSky, sunsetHorizon, pow(max(low, 0.0), 4.6));
      float cloudLuma = dot(skyDay, vec3(0.2126, 0.7152, 0.0722));
      vec3 cloudUnderlit = mix(vec3(0.22, 0.14, 0.22), vec3(1.15, 0.54, 0.24), smoothstep(0.32, 0.98, cloudLuma));
      vec3 gradedSunset = mix(sunsetSky, cloudUnderlit, smoothstep(0.18, 0.82, cloudLuma) * 0.48);
      vec3 stormySunset = vec3(cloudLuma * 0.55) * vec3(0.56, 0.44, 0.52);
      gradedSunset = mix(gradedSunset, stormySunset, stormDeck * 0.74);
      skyDay = mix(skyDay, gradedSunset, uSunset);
    }
    float dirHoriz = length(dir.xz);
    float sunHoriz = length(uSun.xz);
    vec2 dirXz = dirHoriz > 0.0001 ? dir.xz / dirHoriz : vec2(1.0, 0.0);
    vec2 sunXz = sunHoriz > 0.0001 ? uSun.xz / sunHoriz : vec2(1.0, 0.0);
    float sunForward = max(0.0, dot(dirXz, sunXz) * 0.62 + 0.38);
    float warmBand = (0.34 + uTwilight * 0.55 + uSunset * 0.50) * pow(max(low, 0.0), mix(4.2, 3.2, uSunset)) * sunForward;
    vec3 horizonGlow = mix(vec3(0.58, 0.29, 0.09), vec3(1.15, 0.40, 0.12), uSunset);
    skyDay += horizonGlow * warmBand * (1.0 - stormDeck * 0.72);
    colour = mix(colour, skyDay, uDay);
    float sunAngle = acos(clamp(dot(dir, uSun), -1.0, 1.0));
    float sun = (1.0 - smoothstep(0.004, 0.007, sunAngle)) * smoothstep(-0.04, 0.02, uSun.y);
    float sunHaze = exp(-sunAngle * mix(5.8, 3.8, uSunset)) * mix(0.26, 0.54, uSunset) + exp(-sunAngle * 16.0) * mix(0.57, 0.90, uSunset);
    float sunClear = mix(1.0 - cloud * 0.72, 1.0 - stormDeck * 0.82, uDaySkyReady);
    vec3 sunTint = mix(vec3(1.0, 0.84, 0.54), vec3(1.0, 0.54, 0.24), uSunset) * uDay * sunClear;
    colour += sunTint * sunHaze;
    if(!uProbe && uDaySkyReady > 0.5){
      float luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
      float excess = max(luma - ${DAY.hazeKnee}, 0.0);
      colour *= 1.0 - excess * excess / ((excess + ${DAY.hazeHeadroom}) * max(luma, 0.0001));
    }
    if (!uProbe) colour += sunTint * sun * 16.0;
  }
  float nightWeight = 1.0 - uDay;
  float angle = 0.0;
  float moonVisible = 0.0;
  if(uDay < 0.999){
    vec3 grid = dir * 220.0;
    vec3 cell = floor(grid);
    float seed = skyHash3(cell);
    float starPixel = max(length(dFdx(grid)), length(dFdy(grid)));
    float starEdge = min(${STARS.outerRadius}, 0.4 + starPixel * ${STARS.edgeSoftening});
    float coverage = 1.0 - smoothstep(${STARS.unresolvedPixel.join(', ')}, starPixel);
    float star = step(0.988, seed) * (1.0 - smoothstep(0.0, starEdge, length(fract(grid) - 0.5))) * coverage;
    float twinkle = 0.75 + ${STARS.twinkleShare} * sin(uTime * (1.0 + seed * 4.0) + seed * 60.0);
    float cloudCover = mix(1.0, 1.0 - smoothstep(${DAY.starCloudFade[0]}, ${DAY.starCloudFade[1]}, uClouds), uTown);
    colour += vec3(0.9, 0.95, 1.0) * star * twinkle * 4.0 * nightWeight * (1.0 - cloud) * cloudCover * smoothstep(0.03, 0.22, dir.y);
    angle = acos(clamp(dot(dir, uMoon), -1.0, 1.0));
    moonVisible = mix(1.0, smoothstep(-0.06, 0.05, uMoon.y), uTown) * nightWeight;
    float halo = exp(-angle * 9.0);
    colour += vec3(0.75, 0.82, 1.0) * halo * uHalo * moonVisible * (1.0 - cloud * 0.5);
  }
  vec3 sunlitCloud = mix(vec3(0.98, 0.93, 0.84), vec3(0.46, 0.50, 0.56), smoothstep(0.50, 0.88, uClouds));
  float synthCloudMix = mix(cloud * 0.82, cloud * stormDeck * 0.78, uDaySkyReady);
  colour = mix(colour, sunlitCloud, synthCloudMix * uDay);
  if(uDay < 0.999){
    colour += vec3(0.1, 0.11, 0.16) * cloud * (0.5 + 1.5 * exp(-angle * 3.0)) * nightWeight;
    float disc = 1.0 - smoothstep(0.03, 0.034, angle);
    float craters = 0.8 + 0.2 * skyNoise(dir.xy * 70.0 + dir.z * 31.0);
    colour += uDisc * disc * craters * moonVisible * (1.0 - cloud * 0.7);
  }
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

export function daySkyFill(clouds: number, sunset: number): number {
  return lerp(lerp(DAY.skyFill, DAY.sunsetSkyFill, sunset), lerp(DAY.stormFill, DAY.sunsetStormFill, sunset), clouds * clouds);
}

export function createNightSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer, initiallyActive = true, lighting: 'circuit' | 'town' = 'circuit'): NightSky {
  const town = lighting === 'town';
  const dark = town ? { ...NIGHT, ...NEON } : NIGHT;
  const direction = new THREE.Vector3(...NIGHT.moonDirection).normalize();
  const fallbackDaySky = new THREE.DataTexture(new Uint8Array([120, 168, 224, 255]), 1, 1);
  fallbackDaySky.needsUpdate = true;
  const uniforms = {
    uMoon: { value: direction.clone() },
    uTime: { value: 0 },
    uZenith: { value: new THREE.Vector3(...dark.zenith) },
    uHorizon: { value: new THREE.Vector3(...dark.horizon) },
    uGlow: { value: new THREE.Vector3(...dark.cityGlow) },
    uDisc: { value: new THREE.Vector3(...NIGHT.moonDisc) },
    uHalo: { value: NIGHT.moonHalo },
    uSun: { value: new THREE.Vector3(0, -1, 0) },
    uDay: { value: 0 },
    uClouds: { value: 0 },
    uTwilight: { value: 0 },
    uTown: { value: 0 },
    uSunset: { value: 0 },
    uDaySky: { value: fallbackDaySky as THREE.Texture },
    uDaySkyReady: { value: 0 },
    uProbe: { value: false },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, fog: false });
  const geometry = new THREE.SphereGeometry(1, 48, 24);
  const dome = new THREE.Mesh(geometry, material);
  dome.scale.setScalar(NIGHT.domeRadius);
  dome.frustumCulled = false;
  dome.renderOrder = 100;
  scene.add(dome);

  const skyOnly = new THREE.Scene();
  const probe = new THREE.Mesh(geometry, material);
  probe.scale.setScalar(100);
  skyOnly.add(probe);
  let pmrem: THREE.PMREMGenerator | null = null;
  let nightEnv: THREE.Texture | null = town ? null : skyEnvironment(renderer, skyOnly, NIGHT.environmentSigma, 1, 400);
  let dayEnv: THREE.Texture | null = null;
  let sunsetEnv: THREE.Texture | null = null;
  let dayPhoto: THREE.Texture | null = null;
  let nightPhotoRequested = false;
  const bakeDayEnvironment = (photo: THREE.Texture | null, sunset = 0): THREE.Texture => {
    const daylight = material.clone();
    daylight.uniforms.uProbe = { value: true };
    daylight.uniforms.uTown = { value: 1 };
    daylight.uniforms.uDay = { value: 1 };
    daylight.uniforms.uClouds = { value: DAY.probeClouds };
    daylight.uniforms.uTwilight = { value: lerp(0.35, 0.95, sunset) };
    daylight.uniforms.uSunset = { value: sunset };
    daylight.uniforms.uSun = { value: new THREE.Vector3(...TOWN_SUN).normalize() };
    daylight.uniforms.uDaySky = { value: photo ?? fallbackDaySky };
    daylight.uniforms.uDaySkyReady = { value: photo ? 1 : 0 };
    probe.material = daylight;
    const baked = skyEnvironment(renderer, skyOnly, DAY.probeSigma, 1, 400);
    probe.material = material;
    daylight.dispose();
    return baked;
  };
  if (town) {
    dayEnv = bakeDayEnvironment(null, 0);
  }
  let nightIntensity: number = NIGHT.environmentIntensity;
  let probeDay = town ? 1 : 0;
  let probeClouds = 0;
  let probeSunset = 0;
  let active = initiallyActive;
  let disposed = false;
  const background = new THREE.Color(0x000000);
  const fog = new THREE.FogExp2(dark.fogColour, dark.fogDensity);
  const ensureNightEnvironment = (): void => {
    if (!nightEnv && !disposed) {
      nightEnv = skyEnvironment(renderer, skyOnly, NIGHT.environmentSigma, 1, 400);
    }
    if (nightPhotoRequested || disposed) return;
    nightPhotoRequested = true;
    void loadNightPhoto().then((photo) => {
      if (!photo) return;
      if (disposed) {
        photo.dispose();
        pmrem?.dispose();
        pmrem = null;
        return;
      }
      pmrem ??= new THREE.PMREMGenerator(renderer);
      const previous = nightEnv;
      nightEnv = pmrem.fromEquirectangular(photo).texture;
      nightIntensity = NIGHT.photoEnvironmentIntensity;
      applyEnvironment();
      previous?.dispose();
      photo.dispose();
      pmrem.dispose();
      pmrem = null;
    });
  };
  const moon = createShadowLight(scene, {
    direction: NIGHT.moonDirection, colour: dark.moonColour, intensity: dark.moonIntensity,
    halfExtent: town ? DAY.streetShadowHalfExtent : NIGHT.shadowHalfExtent, distance: town ? DAY.streetShadowDistance : NIGHT.shadowDistance,
  });
  if (town) {
    moon.light.shadow.bias = DAY.streetShadowBias;
    moon.light.shadow.normalBias = DAY.streetNormalBias;
  }
  const shadowSunDirection = new THREE.Vector3(...TOWN_SUN).normalize();
  const coastalSun = { light: moon.light, direction: shadowSunDirection, strength: 0, sunset: 0 };
  const fill = new THREE.HemisphereLight(dark.skyFillColour, dark.groundFillColour, dark.skyFill);
  scene.add(fill);

  const applyEnvironment = (): void => {
    if (!active) return;
    const dayMix = dayEnv ? smoothstep(...DAY.probeBlend, probeDay) : 0;
    if (dayMix > 0 && dayEnv) {
      if (probeSunset > 0.5 && !sunsetEnv && !disposed) {
        sunsetEnv = bakeDayEnvironment(dayPhoto, DAY.sunsetProbe);
      }
      scene.environment = probeSunset > 0.5 && sunsetEnv ? sunsetEnv : dayEnv;
      const daylight = lerp(...DAY.probeIntensity, probeClouds);
      const swap = lerp(DAY.probeSwapFloor, 1, smoothstep(0, 0.5, Math.abs(probeSunset * 2 - 1)));
      scene.environmentIntensity = daylight * dayMix * (1 - probeSunset * 0.14) * swap;
    } else {
      ensureNightEnvironment();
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

  if (town) {
    void loadCoastReflectionMap().then((photo) => {
      if (!photo || disposed) return;
      dayPhoto = photo;
      uniforms.uDaySky.value = photo;
      uniforms.uDaySkyReady.value = 1;
      const previous = dayEnv;
      dayEnv = bakeDayEnvironment(photo, 0);
      if (sunsetEnv) {
        const previousSunset = sunsetEnv;
        sunsetEnv = bakeDayEnvironment(photo, DAY.sunsetProbe);
        previousSunset.dispose();
      }
      applyEnvironment();
      previous?.dispose();
    });
  } else {
    ensureNightEnvironment();
  }
  const moonColour = new THREE.Color(dark.moonColour), sunColour = new THREE.Color(DAY.sunColour), sunsetSunColour = new THREE.Color(DAY.sunsetSunColour);
  const dayFog = new THREE.Color(DAY.fog), sunsetFog = new THREE.Color(DAY.sunsetFog), nightFog = new THREE.Color(dark.fogColour), stormFog = new THREE.Color(DAY.stormFog), sunsetStormFog = new THREE.Color(DAY.sunsetStormFog);
  const dayFill = new THREE.Color(DAY.skyColour), sunsetFill = new THREE.Color(DAY.sunsetSkyColour), nightFill = new THREE.Color(dark.skyFillColour);
  const dayBounce = new THREE.Color(DAY.groundBounce), sunsetBounce = new THREE.Color(DAY.sunsetGroundBounce), stormBounce = new THREE.Color(DAY.stormGroundBounce), stormSky = new THREE.Color(DAY.stormSky);
  const nightBounce = new THREE.Color(dark.groundFillColour), daylightBounce = new THREE.Color();
  const activeSunColour = new THREE.Color(), activeSkyFill = new THREE.Color(), activeFog = new THREE.Color(), activeStormFog = new THREE.Color();
  let exposure: number = dark.exposure;

  return {
    dome,
    ...(lighting === 'town' ? { coastalSun } : {}),
    get exposure() { return exposure; },
    get fogDensity() { return fog.density; },
    setTownWeather(state, sunset = 0) {
      const chosen = Math.max(0, Math.min(1, sunset));
      const s = chosen * (1 - DAY.sunsetStormShare * state.clouds * state.clouds * state.rain);
      uniforms.uTown.value = 1;
      uniforms.uSun.value.set(state.sunX ?? TOWN_SUN[0], state.sunY ?? TOWN_SUN[1], state.sunZ ?? TOWN_SUN[2]).normalize();
      coastalSun.strength = coastalSunStrength(shadowSunDirection.y, state.clouds, state.rain) * state.day;
      coastalSun.sunset = s;
      uniforms.uMoon.value.copy(uniforms.uSun.value).negate();
      uniforms.uDay.value = state.day;
      uniforms.uClouds.value = state.clouds;
      uniforms.uTwilight.value = Math.max(state.dusk, s);
      uniforms.uSunset.value = s;
      probeDay = state.day;
      streetLight.uStreetDay.value = state.day;
      probeClouds = state.clouds;
      probeSunset = chosen;
      applyEnvironment();
      moon.direction.copy(shadowSunDirection);
      const clearSun = lerp(DAY.sunIntensity, DAY.sunsetSunIntensity, s);
      moon.light.intensity = lerp(dark.moonIntensity * (1 - state.clouds * 0.5), lerp(clearSun, DAY.stormSunIntensity, state.clouds * state.clouds), state.day);
      activeSunColour.copy(sunColour).lerp(sunsetSunColour, s);
      moon.light.color.copy(moonColour).lerp(activeSunColour, state.day);
      moon.light.shadow.radius = lerp(...DAY.streetShadowRadius, state.clouds * state.clouds);
      fill.intensity = lerp(dark.skyFill, daySkyFill(state.clouds, s), state.day);
      activeSkyFill.copy(dayFill).lerp(stormSky, state.clouds * state.clouds).lerp(sunsetFill, s);
      fill.color.copy(nightFill).lerp(activeSkyFill, state.day);
      daylightBounce.copy(dayBounce).lerp(sunsetBounce, s).lerp(stormBounce, state.clouds);
      fill.groundColor.copy(nightBounce).lerp(daylightBounce, state.day);
      activeFog.copy(dayFog).lerp(sunsetFog, s);
      activeStormFog.copy(stormFog).lerp(sunsetStormFog, s);
      fog.color.copy(nightFog).lerp(activeFog, state.day).lerp(activeStormFog, state.rain * state.day);
      fog.density = townFogDensity(state, s, dark);
      exposure = lerp(dark.exposure, lerp(DAY.exposure, DAY.sunsetExposure, s), state.day);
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
      if (scene.environment === nightEnv || scene.environment === dayEnv || scene.environment === sunsetEnv) scene.environment = null;
      nightEnv?.dispose();
      dayEnv?.dispose();
      sunsetEnv?.dispose();
      nightEnv = dayEnv = sunsetEnv = null;
      pmrem?.dispose();
      pmrem = null;
      moon.light.shadow.map?.dispose();
      fallbackDaySky.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
