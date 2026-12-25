import { RELIEF_GLSL, RELIEF_UNIFORM } from '../../render/relief.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { faceToWorld, SHOPFRONT, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import { SHOP_TYPES, type ShopType } from '../../../sim/world/shop-catalog.ts';
import { smoothstep } from '../../../sim/math.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { rigidFixture } from './instance-views.ts';
import { lampPoolMaterial } from '../coast/lamps.ts';
import { awningFrameShape, SHOP_AWNING } from './shop-awnings.ts';
import { SHOP_SIGN } from './shop-signs.ts';

export const NEON_STREET = {
  tones: [[1, 0.12, 0.46], [0.08, 0.86, 1], [0.6, 0.2, 1], [1, 0.46, 0.08], [0.12, 1, 0.62]],
  tube: { inset: 0.24, margin: 1.1, height: 2.6, outset: 0.43, lift: 0.07, core: 0.028, halo: 0.2, gain: 5.2, haloGain: 0.7 },
  blade: { share: 5, lit: 5, width: 0.98, letter: 0.74, cap: 0.46, outset: 0.99, rise: 1.5, roofClear: 0.8, gain: 3.6, apart: 3, corner: 0.36 },
  cabinet: { depth: 0.22, roughness: 0.46, metalness: 0.12, seam: 0.74, streak: 0.16, enamel: [0x17343f, 0x54191f, 0x1c3a2a, 0x26272d, 0x5c3416, 0x2b2347], glass: 0xe9e2d0 },
  arm: { at: 0.36, thickness: 0.07, plate: [0.2, 0.3, 0.04], colour: 0x3b3f42 },
  pool: { along: 1.6, minimum: 8, across: 16, outset: 5.2, gain: 1.2 },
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
  readonly along: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly height: number;
}

export function fasciaTop(unit: ShopUnit): number {
  return awningFrameShape(unit).mount + SHOP_SIGN.fasciaHeight + SHOPFRONT.fasciaGap - SHOPFRONT.awningMount - SHOP_AWNING.clearance;
}

function bladeAlong(unit: ShopUnit, side: number): number {
  const limit = unit.face.span / 2 - NEON_STREET.blade.corner;
  return Math.max(-limit, Math.min(limit, unit.u + side * (unit.width / 2 + SHOPFRONT.unitMargin)));
}

export function planNeonBlades(units: readonly ShopUnit[]): NeonBlade[] {
  const { blade } = NEON_STREET;
  const hung = new Map<ShopUnit, NeonBlade>();
  const hang = (unit: ShopUnit, sides: readonly number[]): void => {
    if (unit.id % blade.share >= blade.lit) return;
    const height = NEON_WORDS[unit.type].length * blade.letter + blade.cap;
    const bottom = fasciaTop(unit) + blade.rise;
    if (bottom + height > unit.face.block.height - blade.roofClear) return;
    for (const side of sides) {
      const along = bladeAlong(unit, side);
      const { x, z } = faceToWorld(unit.face, along, blade.outset);
      if ([...hung.values()].some((other) => Math.hypot(other.x - x, other.z - z) < blade.apart)) continue;
      hung.set(unit, { unit, along, x, y: bottom + height / 2, z, yaw: unit.face.yaw + Math.PI / 2, height });
      return;
    }
  };
  for (const unit of units) if (unit.blade !== 0) hang(unit, [-unit.blade, unit.blade]);
  for (const unit of units) if (unit.blade === 0) hang(unit, [1, -1]);
  return units.flatMap((unit) => hung.get(unit) ?? []);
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

function cabinetMaterial(map: THREE.Texture, night: THREE.IUniform<number>, air: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const { cabinet, blade, atlas: { columns } } = NEON_STREET;
  const rows = Math.ceil(SHOP_TYPES.length / columns);
  const glass = new THREE.Color(cabinet.glass);
  const material = new THREE.MeshStandardMaterial({ roughness: cabinet.roughness, metalness: cabinet.metalness });
  material.customProgramCacheKey = () => 'malibu-neon-cabinet';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uNeonNight: night, uAir: air, uWords: { value: map } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWord; attribute vec3 aTone; attribute float aFace; varying vec3 vPane; varying vec2 vWord; varying vec3 vTone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPane = vec3(uv, aFace); vWord = aWord; vTone = aTone;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uNeonNight; uniform sampler2D uWords; varying vec3 vPane; varying vec2 vWord; varying vec3 vTone;
${FADE_GLSL}
vec2 neonCell(){
  vec2 cell = vec2(mod(vWord.x, ${columns.toFixed(1)}), floor(vWord.x / ${columns.toFixed(1)}));
  return (cell + vec2(vPane.x, (1.0 - vPane.y) * vWord.y)) / vec2(${columns.toFixed(1)}, ${rows.toFixed(1)});
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float neonFace = step(0.5, vPane.z);
  vec4 neonInk = texture2D(uWords, neonCell()) * neonFace;
  float neonTube = clamp(neonInk.r + neonInk.g, 0.0, 1.0);
  vec2 neonRim = min(vPane.xy, 1.0 - vPane.xy) * vec2(1.0, vWord.y * ${(CELL_HEIGHT / NEON_STREET.atlas.cell).toFixed(2)});
  float neonSeam = neonFace * (1.0 - smoothstep(0.018, 0.034, min(neonRim.x, neonRim.y)));
  float neonWash = ${cabinet.streak.toFixed(2)} * smoothstep(0.35, 1.0, vPane.y) * (0.5 + 0.5 * sin(vPane.x * 41.0 + vWord.x * 7.0) * sin(vPane.x * 17.0));
  diffuseColor.rgb *= mix(1.0, ${cabinet.seam.toFixed(2)}, neonSeam) * (1.0 - neonWash);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${glass.r.toFixed(3)}, ${glass.g.toFixed(3)}, ${glass.b.toFixed(3)}), neonTube);`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
  vec4 neonBloom = textureLod(uWords, neonCell(), 4.0) * neonFace;
  vec3 neonFrame = vTone.gbr * 0.55 + vTone * 0.45;
  vec3 neonLight = mix(vTone, vec3(1.0), 0.1) * neonInk.r * ${blade.gain.toFixed(2)} + neonFrame * neonInk.g * ${(blade.gain * 0.7).toFixed(2)};
  neonLight += vTone * neonBloom.r * 0.75 + neonFrame * neonBloom.g * 0.28;
  gl_FragColor.rgb += neonLight * uNeonNight * neonAir(vViewPosition.z);`);
  };
  return material;
}

function cabinetGeometry(): THREE.BoxGeometry {
  const box = new THREE.BoxGeometry(1, 1, 1), normals = box.getAttribute('normal');
  box.setAttribute('aFace', new THREE.Float32BufferAttribute(Array.from({ length: normals.count }, (_, i) => Math.abs(normals.getZ(i))), 1));
  return box;
}

function armGeometry(reach: number): THREE.BufferGeometry {
  const { thickness, plate: [width, height, depth] } = NEON_STREET.arm;
  return mergeGeometries([
    new THREE.BoxGeometry(thickness, thickness, reach).translate(0, 0, reach / 2),
    new THREE.BoxGeometry(width, height, depth).translate(0, 0, depth / 2),
  ]);
}

export interface NeonStreet {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  setNight(amount: number, fogDensity: number): void;
  dispose(): void;
}

export function buildNeonStreet(units: readonly ShopUnit[]): NeonStreet {
  const { tube, pool, atlas, blade, cabinet, arm } = NEON_STREET;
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
  const words = new Float32Array(plan.length * 2), tones = new Float32Array(plan.length * 3);
  const box = cabinetGeometry();
  const map = bladeAtlas();
  const night: THREE.IUniform<number> = { value: 0 }, air: THREE.IUniform<number> = { value: NEON_STREET.air.haze };
  const cabinets = new THREE.InstancedMesh(box, cabinetMaterial(map, night, air), plan.length);
  cabinets.name = 'Malibu neon cabinets';
  const reach = blade.outset - blade.width / 2 + arm.thickness;
  const steel = new THREE.MeshStandardMaterial({ color: arm.colour, roughness: 0.62, metalness: 0.5 });
  const arms = new THREE.InstancedMesh(armGeometry(reach), steel, plan.length * 2);
  arms.name = 'Malibu neon sign arms';
  plan.forEach((sign, index) => {
    const letters = NEON_WORDS[sign.unit.type].length;
    words.set([SHOP_TYPES.indexOf(sign.unit.type), (letters * atlas.letter + atlas.cap) / CELL_HEIGHT], index * 2);
    tones.set(neonTone(sign.unit), index * 3);
    turn.setFromAxisAngle(up, sign.yaw);
    cabinets.setMatrixAt(index, matrix.compose(place.set(sign.x, sign.y, sign.z), turn, size.set(blade.width, sign.height, cabinet.depth)));
    cabinets.setColorAt(index, tint.setHex(cabinet.enamel[sign.unit.id % cabinet.enamel.length] ?? cabinet.enamel[0]));
    const wall = faceToWorld(sign.unit.face, sign.along, 0);
    turn.setFromAxisAngle(up, sign.unit.face.yaw);
    for (const [end, side] of [-1, 1].entries()) {
      arms.setMatrixAt(index * 2 + end, matrix.compose(place.set(wall.x, sign.y + side * sign.height * arm.at, wall.z), turn, size.set(1, 1, 1)));
    }
  });
  box.setAttribute('aWord', new THREE.InstancedBufferAttribute(words, 2));
  box.setAttribute('aTone', new THREE.InstancedBufferAttribute(tones, 3));
  cabinets.frustumCulled = false;
  for (const solid of [cabinets, rigidFixture(arms)]) {
    solid.castShadow = solid.receiveShadow = true;
    group.add(solid);
  }

  const meshes = [tubes, pools];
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
      const { uNight, uAir } = tubes.material.uniforms;
      if (uNight) uNight.value = glow;
      if (uAir) uAir.value = neonAirDensity(fogDensity);
      night.value = glow;
      air.value = neonAirDensity(fogDensity);
      const spill = pools.material.uniforms.uGain;
      if (spill) spill.value = pool.gain * glow;
    },
    dispose() {
      map.dispose();
      for (const mesh of [...meshes, cabinets, arms]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  };
}
