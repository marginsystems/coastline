import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShopType } from '../../../sim/world/shop-catalog.ts';
import { seededRandom, type Random } from '../random.ts';

export const SHOP_DISPLAY = {
  moduleWidth: 2,
  back: 0.06,
  front: 0.58,
  wood: 0x8a6342,
  darkWood: 0x4f3826,
  steel: 0x9aa0a3,
  black: 0x1e1f21,
  white: 0xeeece6,
  skin: 0xd9d3c8,
  leaf: 0x3f6b3a,
  brights: [0xd8483b, 0xf0b63c, 0x3d7fc1, 0x5aa36a, 0xe27aa0, 0x7b59a8, 0xf1e6d0, 0x2c9aa0],
  pastels: [0xf4c6d2, 0xfbe3a8, 0xc8e6c9, 0xf7d0b0, 0xd9c6ef, 0xfff4e0, 0xb7dce8],
  bread: [0xc58a4b, 0xa96a35, 0xd9a86a, 0x8c5528],
} as const;

type Vec3 = readonly [number, number, number];
type Parts = THREE.BufferGeometry[];

function place(parts: Parts, geometry: THREE.BufferGeometry, at: Vec3, hex: number, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]): void {
  geometry.scale(...scale);
  geometry.rotateX(rotation[0]);
  geometry.rotateZ(rotation[2]);
  geometry.rotateY(rotation[1]);
  geometry.translate(...at);
  const colour = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const tints = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(tints, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(tints, 3));
  parts.push(geometry);
}

const box = (parts: Parts, size: Vec3, at: Vec3, hex: number, rotation?: Vec3): void =>
  place(parts, new THREE.BoxGeometry(...size), at, hex, rotation);
const cylinder = (parts: Parts, top: number, bottom: number, height: number, at: Vec3, hex: number, rotation?: Vec3, segments = 12): void =>
  place(parts, new THREE.CylinderGeometry(top, bottom, height, segments), at, hex, rotation);
const ball = (parts: Parts, radius: number, at: Vec3, hex: number, scale: Vec3 = [1, 1, 1], rotation?: Vec3): void =>
  place(parts, new THREE.SphereGeometry(radius, 10, 7), at, hex, rotation, scale);
const ring = (parts: Parts, radius: number, tube: number, at: Vec3, hex: number, rotation?: Vec3): void =>
  place(parts, new THREE.TorusGeometry(radius, tube, 6, 20), at, hex, rotation);

const pick = <T>(random: Random, items: readonly T[], fallback: T): T => items[Math.floor(random() * items.length)] ?? fallback;

function tieredStand(parts: Parts, x: number, width: number, tiers: readonly number[], hex: number): void {
  tiers.forEach((top, i) => {
    const depth = 0.5 - i * 0.12;
    box(parts, [width, 0.04, depth], [x, top, SHOP_DISPLAY.back + depth / 2 + 0.02], hex);
    box(parts, [width, top, 0.03], [x, top / 2, SHOP_DISPLAY.back + depth + 0.01], hex);
  });
}

function bakery(parts: Parts, random: Random): void {
  tieredStand(parts, -0.5, 0.92, [0.3, 0.62, 0.94], SHOP_DISPLAY.wood);
  for (const [tier, top] of [0.3, 0.62, 0.94].entries()) {
    const depth = 0.5 - tier * 0.12;
    for (let i = 0; i < 4; i++) {
      ball(parts, 0.1, [-0.86 + i * 0.24, top + 0.06, SHOP_DISPLAY.back + depth * 0.6], pick(random, SHOP_DISPLAY.bread, 0xc58a4b), [1.1, 0.55, 0.62], [0, random() * 0.6, 0]);
    }
  }
  cylinder(parts, 0.16, 0.13, 0.22, [0.2, 0.11, 0.42], SHOP_DISPLAY.darkWood);
  for (let i = 0; i < 6; i++) ball(parts, 0.03, [0.15 + i * 0.02, 0.42, 0.4 + (i % 2) * 0.04], 0xd2a160, [1, 12, 1], [0.25 - i * 0.1, 0, 0.3 - i * 0.12]);
  cylinder(parts, 0.04, 0.06, 0.32, [0.62, 0.16, 0.36], SHOP_DISPLAY.white);
  cylinder(parts, 0.24, 0.24, 0.02, [0.62, 0.33, 0.36], SHOP_DISPLAY.white);
  cylinder(parts, 0.17, 0.17, 0.16, [0.62, 0.42, 0.36], 0xf6e6e2);
  cylinder(parts, 0.175, 0.175, 0.03, [0.62, 0.5, 0.36], 0xc2465e);
  for (let i = 0; i < 5; i++) {
    cylinder(parts, 0.04, 0.032, 0.05, [0.32 + i * 0.13, 0.025, 0.54], 0xc79655);
    ball(parts, 0.042, [0.32 + i * 0.13, 0.065, 0.54], pick(random, SHOP_DISPLAY.pastels, 0xf4c6d2), [1, 0.7, 1]);
  }
  box(parts, [0.42, 0.56, 0.03], [0.82, 0.28, 0.12], 0x2a2b28, [-0.18, 0, 0]);
}

function surf(parts: Parts, random: Random): void {
  box(parts, [1.25, 0.12, 0.3], [-0.35, 0.06, 0.3], SHOP_DISPLAY.darkWood);
  for (let i = 0; i < 5; i++) {
    const tall = 0.86 + random() * 0.14;
    ball(parts, 0.5, [-0.85 + i * 0.25, tall + 0.08, 0.28 - i * 0.012], pick(random, [0xf2efe6, 0x2b9fb2, 0xf1c84b, 0xe8775b, 0x3b6ea8], 0xf2efe6), [0.24, tall, 0.035], [-0.08, 0, 0.05 * (i - 2)]);
  }
  box(parts, [0.04, 1.85, 0.04], [0.55, 0.93, 0.18], SHOP_DISPLAY.steel);
  box(parts, [0.5, 0.03, 0.03], [0.55, 1.78, 0.18], SHOP_DISPLAY.steel);
  box(parts, [0.4, 0.62, 0.1], [0.55, 1.42, 0.2], SHOP_DISPLAY.black);
  for (const side of [-1, 1]) box(parts, [0.1, 0.56, 0.09], [0.55 + side * 0.25, 1.36, 0.2], SHOP_DISPLAY.black, [0, 0, side * 0.12]);
  box(parts, [0.36, 0.72, 0.1], [0.55, 0.78, 0.2], 0x23272b);
  for (let i = 0; i < 6; i++) box(parts, [0.12, 0.05, 0.12], [0.78 + (i % 3) * 0.13, 0.025 + Math.floor(i / 3) * 0.05, 0.46], pick(random, SHOP_DISPLAY.brights, 0xd8483b));
}

function florist(parts: Parts, random: Random): void {
  tieredStand(parts, 0, 1.9, [0.22, 0.52], SHOP_DISPLAY.wood);
  const tiers: readonly (readonly [number, number])[] = [[0, 0.5], [0.22, 0.36], [0.52, 0.22]];
  for (const [base, depth] of tiers) {
    for (let i = 0; i < 6; i++) {
      const x = -0.82 + i * 0.33 + (base > 0.3 ? 0.08 : 0);
      const z = SHOP_DISPLAY.back + depth * (base === 0 ? 0.95 : 0.55) + 0.04;
      cylinder(parts, 0.12, 0.1, 0.26, [x, base + 0.13, z], 0x8d9497);
      const bloom = pick(random, [0xe24a5c, 0xf2c94c, 0xf7f3ea, 0xe98bb5, 0x9b6bd1, 0xf08a3c], 0xe24a5c);
      cylinder(parts, 0.07, 0.04, 0.22, [x, base + 0.36, z], SHOP_DISPLAY.leaf, undefined, 6);
      for (let f = 0; f < 6; f++) {
        const a = f / 6 * Math.PI * 2;
        ball(parts, 0.055 + random() * 0.02, [x + Math.cos(a) * 0.07, base + 0.5 + random() * 0.08, z + Math.sin(a) * 0.06], bloom);
      }
      ball(parts, 0.05, [x, base + 0.56, z], bloom);
    }
  }
  cylinder(parts, 0.13, 0.1, 0.28, [0.82, 0.86, 0.2], 0xb4643c);
  ball(parts, 0.24, [0.82, 1.14, 0.2], SHOP_DISPLAY.leaf, [1, 1.3, 1]);
}

function books(parts: Parts, random: Random): void {
  for (const [x, levels] of [[-0.72, 7], [-0.28, 5], [0.52, 9]] as const) {
    for (let i = 0; i < levels; i++) {
      box(parts, [0.3 + random() * 0.06, 0.045, 0.22], [x + (random() - 0.5) * 0.03, 0.025 + i * 0.047, 0.42], pick(random, SHOP_DISPLAY.brights, 0x3d7fc1), [0, (random() - 0.5) * 0.25, 0]);
    }
  }
  for (const [i, x] of [-0.85, -0.45, -0.05, 0.35, 0.75].entries()) {
    box(parts, [0.04, 0.28, 0.2], [x, 0.92, 0.22], SHOP_DISPLAY.darkWood, [-0.35, 0, 0]);
    box(parts, [0.22, 0.3, 0.03], [x + 0.08, 0.96, 0.3], pick(random, SHOP_DISPLAY.brights, 0xd8483b), [-0.35, 0, 0]);
    if (i % 2 === 0) box(parts, [0.21, 0.29, 0.032], [x + 0.08, 0.96, 0.3], SHOP_DISPLAY.white, [-0.35, 0, 0.02]);
  }
  box(parts, [1.9, 0.03, 0.3], [0, 0.74, 0.2], SHOP_DISPLAY.darkWood);
  for (let i = 0; i < 26; i++) {
    box(parts, [0.04 + random() * 0.03, 0.22 + random() * 0.08, 0.17], [-0.9 + i * 0.07, 1.42, 0.16], pick(random, [...SHOP_DISPLAY.brights, 0x5a3c2a, 0x2c3e50], 0x2c3e50));
  }
  box(parts, [1.9, 0.03, 0.24], [0, 1.29, 0.16], SHOP_DISPLAY.darkWood);
  cylinder(parts, 0.01, 0.01, 0.4, [0.1, 0.2, 0.3], 0xb5a174);
  cylinder(parts, 0.08, 0.13, 0.1, [0.1, 0.43, 0.3], 0x2f5d4a);
}

function pharmacy(parts: Parts, random: Random): void {
  box(parts, [1.2, 1.7, 0.04], [-0.35, 0.85, 0.08], SHOP_DISPLAY.white);
  for (const level of [0.3, 0.68, 1.06, 1.44]) {
    box(parts, [1.2, 0.03, 0.3], [-0.35, level, 0.24], SHOP_DISPLAY.white);
    for (let i = 0; i < 7; i++) {
      const tall = 0.12 + random() * 0.14;
      box(parts, [0.12, tall, 0.1], [-0.88 + i * 0.16, level + tall / 2 + 0.015, 0.25], pick(random, [0xffffff, 0xd9ecf2, 0x8cc7a1, 0xe86d6d, 0x6f9ed6, 0xf4d36b], 0xffffff));
    }
  }
  box(parts, [0.66, 1.05, 0.05], [0.62, 1.1, 0.2], 0x2f8a5f);
  box(parts, [0.56, 0.95, 0.055], [0.62, 1.1, 0.2], 0xf7f7f2);
  box(parts, [0.1, 0.34, 0.06], [0.62, 1.3, 0.2], 0x2f8a5f);
  box(parts, [0.34, 0.1, 0.06], [0.62, 1.3, 0.2], 0x2f8a5f);
  box(parts, [0.42, 0.05, 0.06], [0.62, 0.86, 0.2], 0x3b4a45);
  cylinder(parts, 0.15, 0.12, 0.3, [0.62, 0.15, 0.42], 0xe8e6df);
  ball(parts, 0.2, [0.62, 0.42, 0.42], SHOP_DISPLAY.leaf, [1, 1.2, 1]);
}

function hardware(parts: Parts, random: Random): void {
  box(parts, [0.95, 1.2, 0.03], [-0.48, 1.0, 0.07], 0x9c7c58);
  for (let i = 0; i < 9; i++) {
    const x = -0.85 + (i % 3) * 0.33, y = 0.62 + Math.floor(i / 3) * 0.36;
    box(parts, [0.04, 0.22, 0.03], [x, y, 0.1], SHOP_DISPLAY.darkWood, [0, 0, 0.3]);
    box(parts, [0.13, 0.05, 0.05], [x + 0.03, y + 0.1, 0.11], i % 2 ? 0xc0392b : SHOP_DISPLAY.steel);
  }
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 4 - row; i++) {
      const x = -0.75 + i * 0.2 + row * 0.1;
      cylinder(parts, 0.085, 0.085, 0.13, [x, 0.065 + row * 0.135, 0.44], pick(random, [0xd8483b, 0x3d7fc1, 0xf0f0e8, 0xf0b63c, 0x5aa36a], 0xd8483b));
      cylinder(parts, 0.087, 0.087, 0.012, [x, 0.13 + row * 0.135, 0.44], SHOP_DISPLAY.steel);
    }
  }
  for (const side of [-1, 1]) box(parts, [0.05, 1.9, 0.05], [0.45 + side * 0.2, 0.95, 0.22], 0xc9a46a, [0.12, 0, 0]);
  for (let i = 0; i < 6; i++) box(parts, [0.4, 0.035, 0.04], [0.45, 0.2 + i * 0.3, 0.22 - i * 0.035], 0xc9a46a);
  box(parts, [0.5, 0.18, 0.36], [0.68, 0.4, 0.4], 0x3a7d4c, [0, 0, 0.1]);
  ring(parts, 0.16, 0.035, [0.95, 0.17, 0.4], SHOP_DISPLAY.black, [0, Math.PI / 2, 0]);
  ring(parts, 0.17, 0.03, [0.2, 0.2, 0.46], 0x4f9a4c, [Math.PI / 2, 0, 0]);
  ring(parts, 0.12, 0.03, [0.2, 0.25, 0.46], 0x4f9a4c, [Math.PI / 2, 0, 0]);
}

function mannequin(parts: Parts, x: number, z: number, dress: number, random: Random): void {
  cylinder(parts, 0.17, 0.19, 0.03, [x, 0.015, z], SHOP_DISPLAY.black);
  cylinder(parts, 0.015, 0.015, 0.75, [x, 0.4, z], SHOP_DISPLAY.steel);
  cylinder(parts, 0.04, 0.045, 0.72, [x - 0.07, 0.5, z], SHOP_DISPLAY.skin);
  cylinder(parts, 0.04, 0.045, 0.72, [x + 0.07, 0.5, z], SHOP_DISPLAY.skin);
  const long = random() < 0.5;
  cylinder(parts, 0.15, long ? 0.3 : 0.24, long ? 0.62 : 0.34, [x, long ? 0.98 : 1.12, z], dress);
  cylinder(parts, 0.16, 0.13, 0.46, [x, 1.5, z], dress);
  ball(parts, 0.17, [x, 1.7, z], dress, [1.05, 0.45, 0.7]);
  for (const side of [-1, 1]) cylinder(parts, 0.035, 0.03, 0.55, [x + side * 0.2, 1.42, z], SHOP_DISPLAY.skin, [0, 0, side * 0.12]);
  cylinder(parts, 0.04, 0.045, 0.1, [x, 1.82, z], SHOP_DISPLAY.skin);
  ball(parts, 0.1, [x, 1.96, z], SHOP_DISPLAY.skin, [0.85, 1.1, 0.95]);
}

function boutique(parts: Parts, random: Random): void {
  mannequin(parts, -0.55, 0.34, pick(random, [0xc0392b, 0xf1e6d0, 0x2c3e50, 0xe27aa0, 0x5aa36a], 0xc0392b), random);
  box(parts, [0.42, 0.5, 0.42], [0.35, 0.25, 0.36], SHOP_DISPLAY.white);
  box(parts, [0.32, 0.22, 0.12], [0.35, 0.61, 0.36], pick(random, [0x8b5a2b, 0x1e1f21, 0xc44d58], 0x8b5a2b));
  ring(parts, 0.09, 0.012, [0.35, 0.72, 0.36], 0x3a2a1c);
  box(parts, [0.36, 0.8, 0.36], [0.82, 0.4, 0.3], 0xe6e1d8);
  for (let i = 0; i < 4; i++) box(parts, [0.3, 0.06, 0.24], [0.82, 0.83 + i * 0.062, 0.3], pick(random, SHOP_DISPLAY.pastels, 0xf4c6d2));
  for (const side of [-1, 1]) {
    ball(parts, 0.06, [0.2 + side * 0.08, 0.04, 0.58], SHOP_DISPLAY.black, [1, 0.6, 2]);
  }
  ring(parts, 0.22, 0.012, [0.2, 1.7, 0.12], 0xc9a46a, [0, 0, 0]);
}

function cafe(parts: Parts, random: Random): void {
  box(parts, [1.0, 0.9, 0.5], [-0.45, 0.45, 0.3], SHOP_DISPLAY.darkWood);
  box(parts, [1.02, 0.04, 0.52], [-0.45, 0.92, 0.3], 0xd8d2c6);
  box(parts, [0.5, 0.42, 0.38], [-0.62, 1.15, 0.28], SHOP_DISPLAY.steel);
  box(parts, [0.46, 0.1, 0.4], [-0.62, 1.4, 0.28], 0x8a1e1e);
  for (const side of [-1, 1]) cylinder(parts, 0.025, 0.025, 0.12, [-0.62 + side * 0.12, 1.0, 0.44], SHOP_DISPLAY.black);
  for (let i = 0; i < 4; i++) {
    cylinder(parts, 0.04, 0.035, 0.08, [-0.25 + (i % 2) * 0.1, 0.98 + Math.floor(i / 2) * 0.085, 0.36], SHOP_DISPLAY.white);
  }
  for (let i = 0; i < 6; i++) box(parts, [0.14, 0.24, 0.09], [0.2 + (i % 3) * 0.16, 0.12 + Math.floor(i / 3) * 0.24, 0.46], pick(random, [0xb9926a, 0x7a4b2a, 0x2a2b28], 0xb9926a));
  box(parts, [0.7, 0.04, 0.32], [0.55, 0.92, 0.25], SHOP_DISPLAY.darkWood);
  for (let i = 0; i < 4; i++) {
    cylinder(parts, 0.12, 0.12, 0.1, [0.3 + i * 0.17, 0.99, 0.25], pick(random, [0x6b3a24, 0xf0d9b5, 0xe8a0a0, 0x9b6a3c], 0x6b3a24));
  }
  box(parts, [0.46, 0.62, 0.03], [0.6, 1.45, 0.1], 0x232421);
  for (let i = 0; i < 5; i++) box(parts, [0.32, 0.02, 0.005], [0.6, 1.66 - i * 0.09, 0.118], 0xe8e2d0);
  cylinder(parts, 0.1, 0.08, 0.18, [0.92, 0.09, 0.5], 0xb4643c);
  ball(parts, 0.16, [0.92, 0.3, 0.5], SHOP_DISPLAY.leaf, [1, 1.3, 1]);
}

function deli(parts: Parts, random: Random): void {
  box(parts, [1.9, 0.025, 0.025], [0, 1.95, 0.25], SHOP_DISPLAY.steel);
  for (let i = 0; i < 9; i++) {
    const length = 0.35 + random() * 0.25;
    cylinder(parts, 0.04, 0.05, length, [-0.85 + i * 0.21, 1.92 - length / 2 - 0.04, 0.25 + (i % 2) * 0.05], pick(random, [0x7a2e24, 0x5b2a20, 0x9b4a2c, 0xc59a6a], 0x7a2e24), undefined, 8);
  }
  box(parts, [1.0, 0.04, 0.48], [-0.42, 0.42, 0.32], SHOP_DISPLAY.wood);
  for (let i = 0; i < 6; i++) {
    const x = -0.78 + (i % 3) * 0.32, y = Math.floor(i / 3) * 0.12;
    cylinder(parts, 0.15, 0.15, 0.1, [x, y + 0.05, 0.4], pick(random, [0xf2c94c, 0xe8b44a, 0xf6e7b0, 0xd9902b], 0xf2c94c), undefined, 16);
  }
  cylinder(parts, 0.15, 0.15, 0.1, [-0.6, 0.49, 0.32], 0xf2c94c, undefined, 16);
  box(parts, [0.14, 0.08, 0.12], [-0.3, 0.48, 0.32], 0xf6e7b0, [0, 0.4, 0]);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) {
      const x = 0.22 + i * 0.15, y = 0.25 + row * 0.42;
      cylinder(parts, 0.05, 0.05, 0.14, [x, y + 0.07, 0.3], pick(random, [0xc0392b, 0xe67e22, 0x7aa64a, 0x8e5b3a, 0xf1c40f], 0xc0392b), undefined, 8);
      cylinder(parts, 0.052, 0.052, 0.02, [x, y + 0.15, 0.3], SHOP_DISPLAY.steel, undefined, 8);
    }
    box(parts, [0.82, 0.025, 0.3], [0.52, 0.24 + row * 0.42, 0.3], SHOP_DISPLAY.wood);
  }
  for (let i = 0; i < 3; i++) {
    cylinder(parts, 0.035, 0.04, 0.3, [0.4 + i * 0.25, 1.55, 0.3], 0x23452c, undefined, 8);
    cylinder(parts, 0.012, 0.016, 0.1, [0.4 + i * 0.25, 1.75, 0.3], 0x23452c, undefined, 6);
  }
}

function bicycle(parts: Parts, x: number, z: number, paint: number): void {
  for (const side of [-1, 1]) ring(parts, 0.31, 0.022, [x + side * 0.4, 0.33, z], SHOP_DISPLAY.black);
  for (const side of [-1, 1]) ring(parts, 0.27, 0.006, [x + side * 0.4, 0.33, z], SHOP_DISPLAY.steel);
  const tube = (ax: number, ay: number, bx: number, by: number): void => {
    const length = Math.hypot(bx - ax, by - ay);
    cylinder(parts, 0.018, 0.018, length, [x + (ax + bx) / 2, (ay + by) / 2, z], paint, [0, 0, -Math.atan2(bx - ax, by - ay)], 6);
  };
  tube(-0.4, 0.33, -0.04, 0.33);
  tube(-0.04, 0.33, -0.12, 0.76);
  tube(-0.12, 0.72, 0.3, 0.74);
  tube(-0.04, 0.33, 0.3, 0.74);
  tube(0.3, 0.74, 0.4, 0.33);
  tube(-0.4, 0.33, -0.12, 0.72);
  box(parts, [0.22, 0.04, 0.09], [x - 0.14, 0.8, z], SHOP_DISPLAY.black);
  box(parts, [0.04, 0.04, 0.42], [x + 0.32, 0.86, z], SHOP_DISPLAY.black);
}

function bikes(parts: Parts, random: Random): void {
  bicycle(parts, -0.5, 0.42, pick(random, [0x2c9aa0, 0xd8483b, 0xf0b63c, 0x2f3e4e], 0x2c9aa0));
  bicycle(parts, 0.5, 0.24, pick(random, [0xe8e2d0, 0x5aa36a, 0x7b59a8, 0x1e1f21], 0xe8e2d0));
  box(parts, [0.04, 1.2, 0.04], [0.85, 0.6, 0.5], SHOP_DISPLAY.steel);
  ball(parts, 0.15, [0.85, 1.28, 0.5], pick(random, SHOP_DISPLAY.brights, 0xd8483b), [1, 0.78, 1.25]);
  box(parts, [1.4, 0.05, 0.05], [0, 1.75, 0.1], SHOP_DISPLAY.steel);
  for (let i = 0; i < 5; i++) ring(parts, 0.2, 0.015, [-0.6 + i * 0.3, 1.52, 0.1], SHOP_DISPLAY.black);
}

function records(parts: Parts, random: Random): void {
  for (const x of [-0.5, 0.45]) {
    box(parts, [0.82, 0.42, 0.42], [x, 0.21, 0.36], 0x6b4a2f);
    for (let i = 0; i < 12; i++) {
      box(parts, [0.31, 0.31, 0.006], [x + (random() - 0.5) * 0.4, 0.55, 0.2 + i * 0.026], pick(random, [...SHOP_DISPLAY.brights, SHOP_DISPLAY.black], 0x1e1f21), [-0.3 + i * 0.02, 0, 0]);
    }
  }
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 5; i++) {
      box(parts, [0.31, 0.31, 0.01], [-0.8 + i * 0.4, 1.0 + row * 0.38, 0.07], pick(random, [...SHOP_DISPLAY.brights, 0xf4c6d2, 0x111111], 0x111111));
      if ((i + row) % 3 === 0) cylinder(parts, 0.15, 0.15, 0.008, [-0.8 + i * 0.4 + 0.12, 1.0 + row * 0.38, 0.065], 0x0e0e0f, [Math.PI / 2, 0, 0], 24);
    }
  }
}

function icecream(parts: Parts, random: Random): void {
  box(parts, [1.2, 0.8, 0.46], [-0.35, 0.4, 0.32], SHOP_DISPLAY.white);
  box(parts, [1.16, 0.04, 0.4], [-0.35, 0.82, 0.32], 0xbfd9e0);
  for (let i = 0; i < 8; i++) {
    cylinder(parts, 0.1, 0.1, 0.06, [-0.85 + (i % 4) * 0.25, 0.79, 0.22 + Math.floor(i / 4) * 0.2], pick(random, SHOP_DISPLAY.pastels, 0xf4c6d2), undefined, 10);
  }
  cylinder(parts, 0.16, 0.02, 0.55, [0.62, 0.9, 0.34], 0xd8a25a, [Math.PI, 0, 0]);
  ball(parts, 0.17, [0.62, 1.24, 0.34], pick(random, SHOP_DISPLAY.pastels, 0xf4c6d2));
  ball(parts, 0.15, [0.62, 1.47, 0.34], pick(random, SHOP_DISPLAY.pastels, 0xfbe3a8));
  ball(parts, 0.04, [0.62, 1.64, 0.34], 0xc0392b);
  box(parts, [0.4, 0.6, 0.3], [0.62, 0.3, 0.34], 0xe58aa6);
  for (let i = 0; i < 3; i++) {
    cylinder(parts, 0.07, 0.04, 0.16, [0.2 + i * 0.12, 0.92, 0.5], 0xe8f4f8, undefined, 10);
    ball(parts, 0.06, [0.2 + i * 0.12, 1.02, 0.5], pick(random, SHOP_DISPLAY.pastels, 0xc8e6c9));
  }
}

function gallery(parts: Parts, random: Random): void {
  const canvasArt = (x: number, y: number, width: number, height: number): void => {
    box(parts, [width + 0.08, height + 0.08, 0.04], [x, y, 0.08], pick(random, [0x1e1f21, 0xc9a46a, 0xf0ede6], 0x1e1f21));
    box(parts, [width, height / 2, 0.045], [x, y + height / 4, 0.08], pick(random, SHOP_DISPLAY.brights, 0x3d7fc1));
    box(parts, [width, height / 2, 0.045], [x, y - height / 4, 0.08], pick(random, [...SHOP_DISPLAY.pastels, 0x2c3e50], 0x2c3e50));
  };
  canvasArt(-0.5, 1.25, 0.8, 0.62);
  canvasArt(0.45, 1.45, 0.5, 0.7);
  box(parts, [0.36, 0.95, 0.36], [0.25, 0.475, 0.38], 0xf3f2ee);
  ring(parts, 0.14, 0.045, [0.25, 1.12, 0.38], pick(random, [0xc9a46a, 0x2c3e50, 0xd8483b], 0xc9a46a), [0.4, 0.3, 0]);
  ball(parts, 0.08, [0.25, 1.0, 0.38], 0x8d9497);
  for (const side of [-1, 1]) box(parts, [0.03, 0.85, 0.03], [-0.5 + side * 0.25, 0.42, 0.4], SHOP_DISPLAY.darkWood, [0.18, 0, side * 0.12]);
  box(parts, [0.62, 0.46, 0.04], [-0.5, 0.92, 0.4], 0xf0ede6, [-0.18, 0, 0]);
  box(parts, [0.52, 0.36, 0.045], [-0.5, 0.92, 0.405], pick(random, SHOP_DISPLAY.brights, 0x5aa36a), [-0.18, 0, 0]);
}

function laundromat(parts: Parts, random: Random): void {
  for (const [i, x] of [-0.62, 0.1].entries()) {
    box(parts, [0.66, 0.86, 0.5], [x, 0.43, 0.3], SHOP_DISPLAY.white);
    box(parts, [0.66, 0.12, 0.02], [x, 0.8, 0.56], 0xb8c4cc);
    cylinder(parts, 0.22, 0.22, 0.04, [x, 0.42, 0.56], 0x8b959b, [Math.PI / 2, 0, 0], 20);
    cylinder(parts, 0.17, 0.17, 0.05, [x, 0.42, 0.565], i === 0 ? 0x4a6d84 : 0x37505f, [Math.PI / 2, 0, 0], 20);
    box(parts, [0.66, 0.86, 0.5], [x, 1.3, 0.3], 0xe9ecee);
    cylinder(parts, 0.2, 0.2, 0.04, [x, 1.3, 0.56], 0x8b959b, [Math.PI / 2, 0, 0], 20);
    cylinder(parts, 0.16, 0.16, 0.05, [x, 1.3, 0.565], 0x2a3238, [Math.PI / 2, 0, 0], 20);
  }
  cylinder(parts, 0.2, 0.17, 0.3, [0.72, 0.15, 0.4], 0x6f9ed6, undefined, 14);
  for (let i = 0; i < 4; i++) box(parts, [0.3, 0.06, 0.22], [0.72, 0.33 + i * 0.065, 0.4], pick(random, SHOP_DISPLAY.pastels, 0xf7d0b0));
  for (let i = 0; i < 3; i++) box(parts, [0.1, 0.22, 0.07], [0.6 + i * 0.12, 0.98, 0.3], pick(random, [0x2f6fb3, 0xf0b63c, 0x5aa36a], 0x2f6fb3));
  box(parts, [0.5, 0.03, 0.32], [0.72, 0.86, 0.3], SHOP_DISPLAY.steel);
}

function market(parts: Parts, random: Random): void {
  const produce = [[0xf08a24, 0.07], [0xc0392b, 0.065], [0x7cb342, 0.055], [0xf2d13c, 0.06], [0x5b8f3a, 0.11], [0x8e3a59, 0.06]] as const;
  for (let tier = 0; tier < 3; tier++) {
    const y = tier * 0.32, z = 0.42 - tier * 0.12;
    for (let crate = 0; crate < 4; crate++) {
      const x = -0.72 + crate * 0.48;
      box(parts, [0.44, 0.16, 0.3], [x, y + 0.12, z], 0xb88a58, [-0.25, 0, 0]);
      const [hex, radius] = produce[(crate + tier * 2 + Math.floor(random() * 2)) % produce.length] ?? produce[0];
      const per = Math.max(2, Math.floor(0.38 / (radius * 2)));
      for (let i = 0; i < per; i++) {
        for (let j = 0; j < 2; j++) ball(parts, radius, [x - 0.17 + (i + 0.5) * 0.36 / per, y + 0.2 + j * 0.04 + radius * 0.5, z - 0.06 + j * 0.11], hex);
      }
    }
    box(parts, [1.95, 0.04, 0.36], [0, y + 0.02, z], SHOP_DISPLAY.wood);
  }
  box(parts, [0.5, 0.36, 0.03], [0.6, 1.4, 0.1], 0x232421);
  for (let i = 0; i < 3; i++) box(parts, [0.36, 0.025, 0.005], [0.6, 1.5 - i * 0.09, 0.118], 0xe8e2d0);
  box(parts, [0.32, 0.05, 0.005], [-0.6, 1.5, 0.118], 0xf0b63c);
  box(parts, [0.46, 0.3, 0.03], [-0.6, 1.45, 0.1], 0x2e6b39);
}

const BUILDERS: Record<ShopType, (parts: Parts, random: Random) => void> = {
  bakery, surf, florist, books, pharmacy, hardware, boutique, cafe, deli, bikes, records, icecream, gallery, laundromat, market,
};

export function shopDisplayGeometry(type: ShopType, seed: number): THREE.BufferGeometry {
  const parts: Parts = [];
  BUILDERS[type](parts, seededRandom(seed));
  for (const part of parts) part.deleteAttribute('uv');
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged ?? new THREE.BoxGeometry(0.01, 0.01, 0.01);
}
