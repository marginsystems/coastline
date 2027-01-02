import * as THREE from 'three';
import { releaseAfterUpload } from '../render/texture-release.ts';

const FINISH = {
  file: 'textures/car-finish.bin',
  edge: 1024,
  layers: 2,
  channels: 4,
  tileMetres: 0.55,
  anisotropy: 16,
  wetRate: 1.65,
  dryRate: 0.18,
  airDryRate: 0.012,
  dryCutoff: 0.001,
  grazingStart: 0.05,
  grazingEnd: 0.54,
  grazingFloor: 0.16,
  highlightKnee: 1.32,
  highlightShoulder: 1.05,
  grainTilt: 0.095,
  peelTilt: 0.021,
  beadTilt: 0.77,
  grainRoughness: 0.12,
  wetCoat: 0.98,
  wetPigment: 0.78,
  wetGlassCoat: 0.65,
  wetRoughness: 0.068,
  rainFacing: [-0.35, 0.2],
  rainWarp: 0.024,
  rainFrequency: 3.4,
  pigmentCentre: 210,
  flopPower: 2.6,
  flopTint: 0.62,
  wetSmoothing: 0.035,
  roughnessFloor: 0.12,
  beadTransmission: 0.35,
  beadRoughness: 0.09,
  drySkyShare: 0.55,
  wetSkyBoost: 0.45,
} as const;

export function finishTexture(pixels: Uint8Array<ArrayBuffer>, edge: number): THREE.DataArrayTexture {
  if (pixels.length !== edge * edge * FINISH.channels * FINISH.layers) throw new Error('Invalid car finish dimensions');
  const texture = new THREE.DataArrayTexture(pixels, edge, edge, FINISH.layers);
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = FINISH.anisotropy;
  texture.needsUpdate = true;
  return releaseAfterUpload(texture);
}

async function readFinish(): Promise<THREE.DataArrayTexture> {
  const response = await fetch(FINISH.file);
  if (!response.ok || !response.body) throw new Error('Missing car finish');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).arrayBuffer();
  return finishTexture(new Uint8Array(data), FINISH.edge);
}

let sharedFinish: THREE.IUniform<THREE.DataArrayTexture> | undefined;

function loadFinishMaps(): THREE.IUniform<THREE.DataArrayTexture> {
  if (sharedFinish) return sharedFinish;
  const fallback = finishTexture(new Uint8Array([128, 128, 128, FINISH.pigmentCentre, 128, 128, 0, 255]), 1);
  const maps = { value: fallback };
  sharedFinish = maps;
  void readFinish().then(texture => {
    maps.value = texture;
    fallback.dispose();
  }).catch((error: unknown) => console.warn('Could not load car finish', error));
  return maps;
}

const PANEL = `
varying vec3 vPanelPoint;
#ifndef USE_NORMALMAP_OBJECTSPACE
  uniform mat3 normalMatrix;
#endif
uniform highp sampler2DArray uCarFinish;
uniform float uFilm;
#ifdef METALLIC_FINISH
  uniform float uIntact;
#endif

vec3 panelTilt(vec4 side, vec4 roof, vec4 endPanel, vec3 w) {
  vec2 sx = (side.rg * 255.0 - 128.0) / 127.0;
  vec2 sy = (roof.rg * 255.0 - 128.0) / 127.0;
  vec2 sz = (endPanel.rg * 255.0 - 128.0) / 127.0;
  return normalMatrix * (vec3(0.0, sx.y, sx.x) * w.x + vec3(sy.x, 0.0, sy.y) * w.y + vec3(sz, 0.0) * w.z);
}`;

const DETAIL = `
vec3 panelN = normalize(transpose(normalMatrix) * nonPerturbedNormal);
vec3 panelW = panelN * panelN;
panelW *= panelW;
panelW /= dot(panelW, vec3(1.0));
vec3 tile = vPanelPoint / ${FINISH.tileMetres};
vec3 beadTilt = vec3(0.0);
float beadCover = 0.0;
float film = uFilm * smoothstep(${FINISH.rainFacing[0]}, ${FINISH.rainFacing[1]}, panelN.y);
if (uFilm > 0.0) {
  vec3 waterTile = tile + ${FINISH.rainWarp} * sin(${FINISH.rainFrequency} * tile.yzx + tile.zxy);
  vec4 side = texture(uCarFinish, vec3(waterTile.zy, 1.0));
  vec4 roof = texture(uCarFinish, vec3(waterTile.xz, 1.0));
  vec4 rear = texture(uCarFinish, vec3(waterTile.xy, 1.0));
  beadCover = film * dot(vec3(side.b, roof.b, rear.b), panelW);
  beadTilt = panelTilt(side, roof, rear, panelW) * film * ${FINISH.beadTilt};
}
vec3 surfaceTilt = beadTilt;
#ifdef METALLIC_FINISH
  vec4 flakeSide = texture(uCarFinish, vec3(tile.zy, 0.0));
  vec4 flakeRoof = texture(uCarFinish, vec3(tile.xz, 0.0));
  vec4 flakeRear = texture(uCarFinish, vec3(tile.xy, 0.0));
  vec4 grain = flakeSide * panelW.x + flakeRoof * panelW.y + flakeRear * panelW.z;
  vec3 grainTilt = panelTilt(flakeSide, flakeRoof, flakeRear, panelW) * uIntact;
  float paintViewDot = saturate(abs(dot(nonPerturbedNormal, normalize(vViewPosition))));
  float paintFlop = pow(max(1.0 - paintViewDot, 0.0), ${FINISH.flopPower});
  float pigment = mix(1.0, grain.a * (255.0 / ${FINISH.pigmentCentre.toFixed(1)}), uIntact);
  diffuseColor.rgb *= pigment * mix(1.0, ${FINISH.flopTint}, paintFlop) * mix(1.0, ${FINISH.wetPigment}, film);
  float grainRough = (grain.b * 255.0 - 128.0) / 127.0;
  roughnessFactor = clamp(roughnessFactor + uIntact * grainRough * ${FINISH.grainRoughness} - film * ${FINISH.wetSmoothing}, ${FINISH.roughnessFloor}, 1.0);
  normal = normalize(normal + grainTilt * ${FINISH.grainTilt} + beadTilt * ${FINISH.beadTransmission});
  surfaceTilt += grainTilt * ${FINISH.peelTilt} * (1.0 - film);
#else
  normal = normalize(normal + beadTilt);
#endif
#ifdef USE_CLEARCOAT
  clearcoatNormal = normalize(clearcoatNormal + surfaceTilt);
#endif`;

const COAT = `
#ifdef USE_CLEARCOAT
  #ifdef METALLIC_FINISH
    material.clearcoat = uIntact * mix(material.clearcoat, ${FINISH.wetCoat}, film);
  #else
    material.clearcoat = mix(material.clearcoat, max(material.clearcoat, ${FINISH.wetGlassCoat}), film);
  #endif
  material.clearcoatRoughness = mix(material.clearcoatRoughness, min(1.0, ${FINISH.wetRoughness} + geometryRoughness), film);
  material.clearcoatRoughness = min(1.0, material.clearcoatRoughness + ${FINISH.beadRoughness} * beadCover);
#endif`;

const HIGHLIGHT = `
float skyRetention = mix(${FINISH.grazingFloor}, 1.0, smoothstep(${FINISH.grazingStart}, ${FINISH.grazingEnd}, paintViewDot));
reflectedLight.indirectSpecular *= skyRetention;
#ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect *= mix(skyRetention, 1.0, ${FINISH.drySkyShare} + film * ${FINISH.wetSkyBoost});
#endif
vec3 paintHighlight = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
#ifdef USE_CLEARCOAT
  paintHighlight += (clearcoatSpecularDirect + clearcoatSpecularIndirect) * material.clearcoat;
#endif
float paintPeak = max(paintHighlight.r, max(paintHighlight.g, paintHighlight.b));
if (paintPeak > ${FINISH.highlightKnee}) {
  float excess = paintPeak - ${FINISH.highlightKnee};
  float retained = (${FINISH.highlightKnee} + excess / (1.0 + excess / ${FINISH.highlightShoulder})) / paintPeak;
  reflectedLight.directSpecular *= retained;
  reflectedLight.indirectSpecular *= retained;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect *= retained;
    clearcoatSpecularIndirect *= retained;
  #endif
}`;

export function carFinish(materials: readonly THREE.MeshStandardMaterial[], maps = loadFinishMaps()) {
  const film = { value: 0 };
  const intact = { value: 1 };
  for (const material of materials) {
    const paint = material.name === 'Paint';
    if (!paint && material.name !== 'Glass') continue;
    const variant = paint ? 'paint' : 'glass';
    const previous = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}|panel-finish:${variant}`;
    material.onBeforeCompile = (shader, renderer) => {
      previous.call(material, shader, renderer);
      shader.uniforms.uCarFinish = maps;
      shader.uniforms.uFilm = film;
      if (paint) shader.uniforms.uIntact = intact;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPanelPoint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanelPoint = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${paint ? '#define METALLIC_FINISH' : ''}\n${PANEL}`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>\n${DETAIL}`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${COAT}`);
      if (paint) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${HIGHLIGHT}`);
    };
  }
  return {
    setWrecked(wrecked: boolean) {
      intact.value = wrecked ? 0 : 1;
      if (wrecked) film.value = 0;
    },
    update(exposedRain: number, speed: number, dt: number) {
      const target = THREE.MathUtils.clamp(exposedRain, 0, 1) * intact.value;
      const rate = target > film.value ? FINISH.wetRate : FINISH.dryRate + FINISH.airDryRate * Math.abs(speed);
      film.value = THREE.MathUtils.damp(film.value, target, rate, dt);
      if (target === 0 && film.value < FINISH.dryCutoff) film.value = 0;
    },
  };
}
