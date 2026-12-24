import { RELIEF_GLSL, RELIEF_UNIFORM } from '../../render/relief.ts';
import * as THREE from 'three';
import { faceToWorld, SHOPFRONT, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import { SHOP_TYPES, type ShopType } from '../../../sim/world/shop-catalog.ts';
import { smoothstep } from '../../../sim/math.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { lampPoolMaterial } from '../coast/lamps.ts';
import { awningFrameShape, SHOP_AWNING } from './shop-awnings.ts';
import { SHOP_SIGN } from './shop-signs.ts';

export const NEON_STREET = {
  tones: [[1, 0.12, 0.46], [0.08, 0.86, 1], [0.6, 0.2, 1], [1, 0.46, 0.08], [0.12, 1, 0.62]],
  tube: { inset: 0.24, margin: 1.1, height: 2.6, outset: 0.43, lift: 0.07, core: 0.028, halo: 0.2, gain: 5.2, haloGain: 0.7 },
  blade: { share: 5, lit: 5, width: 0.98, letter: 0.74, cap: 0.46, outset: 0.86, rise: 1.5, roofClear: 0.8, gain: 3.6 },
  pool: { along: 1.6, minimum: 8, across: 16, outset: 5.2, gain: 2.0 },
  atlas: { columns: 8, cell: 128, letter: 92, cap: 56, font: 78, stroke: 7 },
  air: { haze: 0.0028, shareOfFog: 0.82 },
  visibleFrom: 0.01,
  fade: [0.35, 0.95],
} as const;

export const NEON_WORDS: Readonly<Record<ShopType, string>> = {
  bakery: 'BAKERY', surf: 'SURF', florist: 'FLOWERS', books: 'BOOKS', pharmacy: 'DRUGS', hardware: 'TOOLS',
  boutique: 'FASHION', cafe: 'COFFEE', deli: 'DELI', bikes: 'CYCLES', records: 'RECORDS', icecream: 'GELATO',
  gallery: 'ART', laundromat: 'LAUNDRY', market: 'MARKET',
};

type Tone = readonly [number, number, number];

const LONGEST_WORD = Math.max(...Object.values(NEON_WORDS).map((word) => word.length));
const CELL_HEIGHT = LONGEST_WORD * NEON_STREET.atlas.letter + NEON_STREET.atlas.cap;

export function neonTone(unit: Pick<ShopUnit, 'id' | 'type'>): Tone {
  const { tones } = NEON_STREET;
  return tones[(SHOP_TYPES.indexOf(unit.type) + unit.id) % tones.length] ?? tones[0];
}

export interface NeonBlade {
  readonly unit: ShopUnit;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly height: number;
}

export function fasciaTop(unit: ShopUnit): number {
  return awningFrameShape(unit).mount + SHOP_SIGN.fasciaHeight + SHOPFRONT.fasciaGap - SHOPFRONT.awningMount - SHOP_AWNING.clearance;
}

export function planNeonBlades(units: readonly ShopUnit[]): NeonBlade[] {
  const { blade } = NEON_STREET;
  return units.flatMap((unit) => {
    if (unit.id % blade.share >= blade.lit) return [];
    const height = NEON_WORDS[unit.type].length * blade.letter + blade.cap;
    const bottom = fasciaTop(unit) + blade.rise;
    if (bottom + height > unit.face.block.height - blade.roofClear) return [];
    const side = unit.blade === 0 ? 1 : -unit.blade;
    const spot = faceToWorld(unit.face, unit.u + side * (unit.width / 2 - SHOPFRONT.pierClearance), blade.outset);
    return [{ unit, x: spot.x, y: bottom + height / 2, z: spot.z, yaw: unit.face.yaw + Math.PI / 2, height }];
  });
}

function bladeAtlas(): THREE.CanvasTexture {
  const { columns, cell, letter, cap, font, stroke } = NEON_STREET.atlas;
  const sheet = document.createElement('canvas');
  sheet.width = columns * cell;
  sheet.height = Math.ceil(SHOP_TYPES.length / columns) * CELL_HEIGHT;
  const paint = sheet.getContext('2d');
  if (paint) {
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.lineJoin = 'round';
    paint.font = `bold ${font}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    SHOP_TYPES.forEach((type, index) => {
      const word = NEON_WORDS[type];
      const left = (index % columns) * cell, top = Math.floor(index / columns) * CELL_HEIGHT;
      const height = word.length * letter + cap;
      paint.strokeStyle = '#00ff00';
      paint.lineWidth = stroke;
      paint.strokeRect(left + stroke * 1.5, top + stroke * 1.5, cell - stroke * 3, height - stroke * 3);
      paint.fillStyle = '#ff0000';
      for (let i = 0; i < word.length; i++) paint.fillText(word.charAt(i), left + cell / 2, top + cap / 2 + (i + 0.54) * letter, cell * 0.62);
    });
  }
  const map = new THREE.CanvasTexture(sheet);
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

const FADE_GLSL = `uniform float uAir; float neonAir(float metres){ float depth = metres * uAir; return exp(-depth * depth); }`;

export function neonAirDensity(fogDensity: number): number {
  return Math.min(NEON_STREET.air.haze, fogDensity * NEON_STREET.air.shareOfFog);
}

function tubeMaterial(): THREE.ShaderMaterial {
  const { core, halo, gain, haloGain } = NEON_STREET.tube;
  return new THREE.ShaderMaterial({
    uniforms: { uRelief: RELIEF_UNIFORM, uNight: { value: 0 }, uAir: { value: NEON_STREET.air.haze } },
    vertexShader: `${RELIEF_GLSL}attribute vec2 aSpan; varying vec2 vAt; varying vec2 vSpan; varying vec3 vTone; varying float vMetres;
void main(){
  vAt = position.xy * vec2(aSpan.x, ${NEON_STREET.tube.height.toFixed(2)});
  vSpan = aSpan;
  vTone = instanceColor;
  vec4 view = viewMatrix * modelMatrix * instanceMatrix * vec4(vAt, position.z, 1.0);
  view.xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * instanceMatrix * vec4(vAt, position.z, 1.0)).xz);
  vMetres = -view.z;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `uniform float uNight; varying vec2 vAt; varying vec2 vSpan; varying vec3 vTone; varying float vMetres;
${FADE_GLSL}
void main(){
  float along = max(abs(vAt.x) - vSpan.y * 0.5, 0.0);
  float away = length(vec2(along, vAt.y));
  float soft = max(fwidth(vAt.y), 0.004);
  float tube = 1.0 - smoothstep(${core.toFixed(3)}, ${core.toFixed(3)} + soft, away);
  float edge = 1.0 - smoothstep(0.55, 1.0, max(abs(vAt.y) / ${(NEON_STREET.tube.height / 2).toFixed(2)}, along / ${(NEON_STREET.tube.margin / 2).toFixed(2)}));
  float glow = ${halo.toFixed(2)} / (${halo.toFixed(2)} + away * away * 9.0) * edge;
  vec3 light = mix(vTone, vec3(1.0), 0.42) * tube * ${gain.toFixed(2)} + vTone * glow * ${haloGain.toFixed(2)};
  gl_FragColor = vec4(light * uNight * neonAir(vMetres), 1.0);
}`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
}

function bladeMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  const { columns } = NEON_STREET.atlas;
  const rows = Math.ceil(SHOP_TYPES.length / columns);
  return new THREE.ShaderMaterial({
    uniforms: { uRelief: RELIEF_UNIFORM, uNight: { value: 0 }, uAir: { value: NEON_STREET.air.haze }, uWords: { value: map } },
    vertexShader: `${RELIEF_GLSL}attribute vec2 aWord; varying vec2 vAt; varying vec2 vWord; varying vec3 vTone; varying float vMetres;
void main(){
  vAt = uv;
  vWord = aWord;
  vTone = instanceColor;
  vec4 view = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
  view.xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * instanceMatrix * vec4(position, 1.0)).xz);
  vMetres = -view.z;
  gl_Position = projectionMatrix * view;
}`,
    fragmentShader: `uniform float uNight; uniform sampler2D uWords; varying vec2 vAt; varying vec2 vWord; varying vec3 vTone; varying float vMetres;
${FADE_GLSL}
void main(){
  float across = gl_FrontFacing ? vAt.x : 1.0 - vAt.x;
  vec2 cell = vec2(mod(vWord.x, ${columns.toFixed(1)}), floor(vWord.x / ${columns.toFixed(1)}));
  vec2 at = (cell + vec2(across, (1.0 - vAt.y) * vWord.y)) / vec2(${columns.toFixed(1)}, ${rows.toFixed(1)});
  vec4 ink = texture2D(uWords, at);
  vec4 bloom = textureLod(uWords, at, 4.0);
  vec3 frame = vTone.gbr * 0.55 + vTone * 0.45;
  vec3 light = mix(vTone, vec3(1.0), 0.1) * ink.r * ${NEON_STREET.blade.gain.toFixed(2)} + frame * ink.g * ${(NEON_STREET.blade.gain * 0.7).toFixed(2)};
  light += vTone * bloom.r * 0.75 + frame * bloom.g * 0.28 + vec3(0.012, 0.011, 0.02);
  gl_FragColor = vec4(light * neonAir(vMetres), uNight);
}`,
    side: THREE.DoubleSide,
    transparent: true,
    fog: false,
  });
}

export interface NeonStreet {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  setNight(amount: number, fogDensity: number): void;
  dispose(): void;
}

export function buildNeonStreet(units: readonly ShopUnit[]): NeonStreet {
  const { tube, pool, atlas } = NEON_STREET;
  const group = new THREE.Group();
  group.name = 'Malibu neon street';
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), place = new THREE.Vector3(), size = new THREE.Vector3();
  const tint = new THREE.Color();

  const spans = new Float32Array(units.length * 2);
  const tubePlane = new THREE.PlaneGeometry(1, 1);
  const tubes = new THREE.InstancedMesh(tubePlane, tubeMaterial(), units.length);
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 4, 4).rotateX(-Math.PI / 2), lampPoolMaterial([1, 1, 1], true), units.length);
  units.forEach((unit, index) => {
    const lit = Math.max(0.5, unit.width - tube.inset);
    spans.set([lit + tube.margin, lit], index * 2);
    turn.setFromAxisAngle(up, unit.face.yaw);
    tint.setRGB(...neonTone(unit));
    const bar = faceToWorld(unit.face, unit.u, tube.outset);
    tubes.setMatrixAt(index, matrix.compose(place.set(bar.x, fasciaTop(unit) + tube.lift, bar.z), turn, size.set(1, 1, 1)));
    tubes.setColorAt(index, tint);
    const spill = faceToWorld(unit.face, unit.u, pool.outset);
    pools.setMatrixAt(index, matrix.compose(place.set(spill.x, TOWN.curbHeight + groundLift('contact'), spill.z), turn, size.set(Math.max(pool.minimum, unit.width * pool.along), 1, pool.across)));
    pools.setColorAt(index, tint);
  });
  tubePlane.setAttribute('aSpan', new THREE.InstancedBufferAttribute(spans, 2));
  pools.layers.set(UNREFLECTED_LAYER);
  onGround(pools, 'contact');
  pools.name = 'Malibu neon spill';

  const plan = planNeonBlades(units);
  const words = new Float32Array(plan.length * 2);
  const bladePlane = new THREE.PlaneGeometry(1, 1);
  const map = bladeAtlas();
  const blades = new THREE.InstancedMesh(bladePlane, bladeMaterial(map), plan.length);
  plan.forEach((blade, index) => {
    const letters = NEON_WORDS[blade.unit.type].length;
    words.set([SHOP_TYPES.indexOf(blade.unit.type), (letters * atlas.letter + atlas.cap) / CELL_HEIGHT], index * 2);
    turn.setFromAxisAngle(up, blade.yaw);
    blades.setMatrixAt(index, matrix.compose(place.set(blade.x, blade.y, blade.z), turn, size.set(NEON_STREET.blade.width, blade.height, 1)));
    blades.setColorAt(index, tint.setRGB(...neonTone(blade.unit)));
  });
  bladePlane.setAttribute('aWord', new THREE.InstancedBufferAttribute(words, 2));

  const meshes = [tubes, blades, pools];
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
  }
  return {
    group,
    overlays: meshes,
    setNight(amount, fogDensity) {
      const glow = smoothstep(...NEON_STREET.fade, amount);
      for (const mesh of meshes) mesh.visible = glow > NEON_STREET.visibleFrom;
      for (const material of [tubes.material, blades.material]) {
        const { uNight, uAir } = material.uniforms;
        if (uNight) uNight.value = glow;
        if (uAir) uAir.value = neonAirDensity(fogDensity);
      }
      const spill = pools.material.uniforms.uGain;
      if (spill) spill.value = pool.gain * glow;
    },
    dispose() {
      map.dispose();
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  };
}
