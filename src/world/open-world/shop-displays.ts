import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { vitrineBayKey } from '../../../sim/world/commercial-interiors.ts';
import { faceToWorld, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import { loadDecodedTexture } from '../surfaces.ts';
import { bicycleDisplay } from './shop-fitting.ts';
import { ATLAS_TILE } from './shop-interiors.ts';

export const SHOP_DISPLAY = {
  url: 'textures/shop-displays.webp',
  width: 1.92,
  height: 2.08,
  maxPerCase: 2,
  clearance: 0.34,
  spacing: 2.44,
  offset: 0.19,
  lift: 0.045,
  walnut: 0x66422b,
  brass: 0xb49763,
  ebony: 0x211b19,
  grille: 0x363439,
  groove: 0x141318,
  paper: 0xeee6d5,
  glow: 0.38,
  displayLight: 0.26,
  speakerTile: 15,
  sleeveStride: 0.202,
  leather: [0x743a26, 0xc17e43, 0x282222],
  ceramic: [0xf8efe3, 0x62877f, 0xb95331],
  coffee: 0x362114,
} as const;

type Kind = 'bicycle' | 'cabinet' | 'vinyl' | 'hifi' | 'leather' | 'coffee' | 'sill';
type Vec3 = readonly [number, number, number];
type Crop = readonly [number, number, number, number];

interface Display {
  x: number;
  z: number;
  matrix: THREE.Matrix4;
  attributes: number[][];
}

export function displayPlacements(units: readonly ShopUnit[], openVitrines?: ReadonlyMap<string, number>): Map<Kind, Display[]> {
  const d = SHOP_DISPLAY;
  const result = new Map<Kind, Display[]>([['bicycle', []], ['cabinet', []], ['vinyl', []], ['hifi', []], ['leather', []], ['coffee', []]]);
  if (openVitrines) result.set('sill', []);
  for (const unit of units) {
    let serial = unit.variant;
    for (const bay of unit.bays) {
      const { vitrine } = bay;
      if (!vitrine) continue;
      const isOpen = openVitrines?.has(vitrineBayKey(unit.id, bay.column)) ?? false;
      const count = !isOpen && unit.type === 'records' ? Math.min(d.maxPerCase, Math.max(1, Math.round(vitrine.width / d.spacing))) : 1;
      const width = vitrine.width / count;
      for (let i = 0; i < count; i++, serial++) {
        const flip = serial % 2;
        const kind: Kind = unit.type === 'bikes'
          ? 'bicycle'
          : isOpen
            ? 'sill'
            : unit.type === 'records' ? (flip ? 'hifi' : 'vinyl')
              : unit.type === 'boutique' ? 'leather' : unit.type === 'cafe' ? 'coffee' : 'cabinet';
        const scale = Math.min(1, (width - d.clearance) / d.width, (unit.head - unit.sill - d.lift * 2) / d.height);
        const free = Math.max(0, width - d.width * scale - d.clearance);
        const shift = count === 1 ? (flip - 0.5) * free * 0.64 : 0;
        const u = vitrine.u + (i - (count - 1) / 2) * width + shift;
        const { x, z } = faceToWorld(unit.face, u, d.offset);
        const matrix = new THREE.Matrix4().makeRotationY(unit.face.yaw)
          .scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, unit.sill + d.lift, z);
        const tile = kind === 'hifi' ? d.speakerTile : ATLAS_TILE[unit.type];
        result.get(kind)?.push({ x, z, matrix, attributes: [[tile, unit.type === 'records' ? 0 : flip]] });
      }
    }
  }
  return result;
}

export function displayMaterial(): THREE.MeshStandardMaterial {
  const map = loadDecodedTexture(SHOP_DISPLAY.url);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.57, metalness: 0.08 });
  material.customProgramCacheKey = () => 'malibu-shop-display';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aDisplay;\nvarying float vPrint;\nvarying float vShelfLight;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vPrint = step(0.0, uv.x);
float accent = 0.33 + 0.67 * max(0.0, dot(normal, normalize(vec3(-0.18, 0.91, 0.46))));
vShelfLight = accent * smoothstep(0.0, 0.36, position.y) * (1.0 - vPrint);
vec2 local = vec2(mix(uv.x, 1.0 - uv.x, aDisplay.y), uv.y);
vMapUv = (vec2(mod(aDisplay.x, 4.0), 3.0 - floor(aDisplay.x / 4.0)) + local) * 0.25;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPrint;\nvarying float vShelfLight;')
      .replace('#include <map_fragment>', 'if (vPrint > 0.5) diffuseColor *= texture2D(map, vMapUv);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * vShelfLight * ${SHOP_DISPLAY.displayLight} * vec3(1.0, 0.84, 0.65);
totalEmissiveRadiance += diffuseColor.rgb * mix(0.045, ${SHOP_DISPLAY.glow}, vPrint);`);
  };
  return material;
}

export function shopDisplayGeometry(kind: Kind): THREE.BufferGeometry {
  const d = SHOP_DISPLAY;
  if (kind === 'bicycle') return bicycleDisplay();
  const parts: THREE.BufferGeometry[] = [];
  const piece = (geo: THREE.BufferGeometry, at: Vec3, colour: number, crop?: Crop): void => {
    geo.translate(...at);
    const uv = geo.getAttribute('uv');
    const tint = new THREE.Color(colour);
    const rgb = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) {
      if (crop) {
        const [x, y, w, h] = crop;
        uv.setXY(i, x + uv.getX(i) * w, 1 - y - (1 - uv.getY(i)) * h);
      } else uv.setXY(i, -1, -1);
      tint.toArray(rgb, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    parts.push(geo);
  };
  const box = (size: Vec3, at: Vec3, colour: number): void => piece(new THREE.BoxGeometry(...size), at, colour);
  const panel = (w: number, h: number, at: Vec3, crop: Crop): void =>
    piece(new THREE.PlaneGeometry(w, h), at, 0xffffff, crop);
  const disc = (radius: number, at: Vec3, colour: number): void =>
    piece(new THREE.CylinderGeometry(radius, radius, 0.015, 28).rotateX(Math.PI / 2), at, colour);

  if (kind === 'sill') {
    box([1.76, 0.11, 0.4], [0, 0.055, 0.22], d.walnut);
    box([1.78, 0.016, 0.42], [0, 0.118, 0.22], d.brass);
    box([0.44, 0.12, 0.28], [-0.52, 0.18, 0.22], d.walnut);
    box([0.46, 0.014, 0.3], [-0.52, 0.246, 0.22], d.brass);
    piece(new THREE.CylinderGeometry(0.085, 0.068, 0.16, 14), [-0.52, 0.33, 0.22], d.ceramic[1]);
    box([0.48, 0.04, 0.28], [0, 0.145, 0.22], d.paper);
    piece(new THREE.CylinderGeometry(0.09, 0.065, 0.1, 14), [-0.1, 0.215, 0.22], d.ceramic[0]);
    piece(new THREE.CylinderGeometry(0.075, 0.055, 0.13, 14), [0.11, 0.23, 0.22], d.ceramic[2]);
    box([0.36, 0.06, 0.24], [0.54, 0.155, 0.22], d.leather[0]);
    box([0.32, 0.055, 0.22], [0.54, 0.212, 0.22], d.leather[1]);
    box([0.26, 0.05, 0.2], [0.54, 0.264, 0.22], d.paper);
    const sillResult = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!sillResult) throw new Error('Shop sill display parts failed to merge');
    return sillResult;
  }

  box([d.width, 0.16, 0.48], [0, 0.08, 0.2], d.walnut);
  box([d.width, 0.018, 0.49], [0, 0.16, 0.2], d.brass);
  box([d.width, 1.9, 0.09], [0, 1.12, 0], d.ebony);
  for (const side of [-1, 1]) {
    box([0.055, 1.92, 0.28], [side * 0.93, 1.12, 0.095], d.walnut);
    box([0.019, 1.92, 0.012], [side * 0.93, 1.12, 0.24], d.brass);
  }
  box([d.width, 0.055, 0.32], [0, 2.05, 0.1], d.walnut);
  if (kind === 'cabinet' || kind === 'leather' || kind === 'coffee') {
    panel(1.82, 1.88, [0, 1.1, 0.068], [0.025, 0.02, 0.95, 0.96]);
    if (kind === 'leather') {
      const bag = new THREE.LatheGeometry([
        new THREE.Vector2(0.18, 0), new THREE.Vector2(0.208, 0.028),
        new THREE.Vector2(0.195, 0.2), new THREE.Vector2(0.16, 0.27),
      ], 16).scale(1, 1, 0.43);
      d.leather.forEach((leather, i) => {
        const x = (i - 1) * 0.53, y = i === 1 ? 0.33 : 0.17;
        if (i === 1) piece(new THREE.CylinderGeometry(0.229, 0.235, 0.16, 18).scale(1, 1, 0.67), [x, 0.25, 0.25], d.walnut);
        piece(bag.clone(), [x, y, 0.26], leather);
        piece(new THREE.CylinderGeometry(0.158, 0.158, 0.012, 16).scale(1, 1, 0.42), [x, y + 0.265, 0.26], d.ebony);
        piece(new THREE.TorusGeometry(0.092, 0.012, 5, 13, Math.PI).scale(1, 1.58, 1), [x, y + 0.238, 0.32], leather);
        for (const side of [-1, 1]) disc(0.015, [x + side * 0.092, y + 0.238, 0.327], d.brass);
        box([0.045, 0.033, 0.019], [x, y + 0.178, 0.342], d.brass);
      });
      bag.dispose();
    } else if (kind === 'coffee') {
      box([1.8, 0.25, 0.35], [0, 0.295, 0.26], d.walnut);
      box([1.81, 0.016, 0.37], [0, 0.42, 0.26], d.brass);
      d.ceramic.forEach((glaze, i) => {
        const x = (i - 1) * 0.54;
        piece(new THREE.CylinderGeometry(0.113, 0.089, 0.018, 16), [x, 0.436, 0.335], glaze);
        piece(new THREE.CylinderGeometry(0.079, 0.05, 0.12, 16), [x, 0.505, 0.335], glaze);
        piece(new THREE.CylinderGeometry(0.071, 0.071, 0.005, 16), [x, 0.566, 0.335], d.coffee);
        piece(new THREE.TorusGeometry(0.036, 0.009, 5, 12), [x + 0.08, 0.51, 0.335], glaze);
        piece(new THREE.CylinderGeometry(0.075, 0.084, 0.31, 16), [x - 0.14, 0.583, 0.17], d.coffee);
        piece(new THREE.CylinderGeometry(0.078, 0.079, 0.128, 16), [x - 0.14, 0.6, 0.17], glaze);
        piece(new THREE.CylinderGeometry(0.08, 0.08, 0.022, 16), [x - 0.14, 0.75, 0.17], d.brass);
      });
    }
  } else if (kind === 'hifi') {
    panel(1.82, 1.33, [0, 1.37, 0.068], [0.02, 0.04, 0.96, 0.7]);
    box([1.8, 0.54, 0.37], [0, 0.44, 0.25], d.walnut);
    for (const side of [-1, 1]) {
      const x = side * 0.64;
      box([0.4, 0.72, 0.32], [x, 1.07, 0.25], d.walnut);
      box([0.37, 0.69, 0.015], [x, 1.07, 0.415], d.grille);
      for (const [y, r] of [[0.94, 0.161], [1.25, 0.085]] as const) {
        disc(r, [x, y, 0.43], d.groove);
        disc(r * 0.78, [x, y, 0.445], d.grille);
        disc(r * 0.34, [x, y, 0.46], d.ebony);
      }
    }
    panel(0.91, 0.34, [0, 0.43, 0.44], [0.07, 0.76, 0.64, 0.22]);
  } else {
    for (let row = 0; row < 2; row++) {
      const y = 1.1 + row * 0.53;
      box([1.81, 0.038, 0.23], [0, y - 0.225, 0.13], d.walnut);
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * 0.445;
        box([0.397, 0.405, 0.038], [x, y, 0.11], d.paper);
        panel(0.4, 0.405, [x, y, 0.133], [0.18 + i * d.sleeveStride, 0.31 - row * 0.235, 0.187, 0.19]);
      }
    }
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * 0.44;
      box([0.415, 0.24, 0.43], [x, 0.3, 0.24], d.walnut);
      for (let j = 0; j < 5; j++) {
        box([0.37, 0.36, 0.022], [x, 0.57 - j * 0.012, 0.12 + j * 0.068], j % 2 ? d.paper : d.ebony);
      }
      panel(0.37, 0.36, [x, 0.522, 0.406], [0.18 + (3 - i) * d.sleeveStride, i % 2 ? 0.075 : 0.31, 0.187, 0.19]);
    }
  }
  const result = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!result) throw new Error('Shop display parts failed to merge');
  return result;
}
