import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PLANTING } from '../../../sim/world/town-planting.ts';
import { seededRandom } from '../random.ts';

const RESIN = {
  lid: 0x39443e, rim: 0x505e57, gasket: 0x1e2626, body: 0x59665f, tread: 0x202121, hub: 0x73736c,
  grip: 0x222726, caution: 0xdca44b, print: 0xe7dcb7, ink: 0x39453e, rub: 0x898a7b,
  seed: 134, bevel: 0.043, taper: 0.174, scratchCount: 17, tyre: 0.138, track: 0.337,
  tin: [0xfff2de, 0xe3eeff, 0xf2ffed],
} as const;

export function cartShade(variation: number) {
  return RESIN.tin[Math.floor(variation * RESIN.tin.length)] ?? RESIN.tin[0];
}

export function serviceCartGeometry() {
  const parts: THREE.BufferGeometry[] = [], rng = seededRandom(RESIN.seed);
  const { binBase: [w, h, d], binFoot: [, foot], binLid: [width, high, depth] } = PLANTING;
  const lip = foot + h, top = lip + high;
  const insert = (part: THREE.BufferGeometry, tint: number, x: number, y: number, z: number) => {
    const g = part.index ? part.toNonIndexed() : part;
    g.translate(x, y, z);
    const p = g.getAttribute('position'), c = new THREE.Color(tint);
    const colour = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
    for (let i = 0; i < p.count; i++) {
      const fade = 0.55 + p.getY(i) * 0.45 / top;
      colour.setXYZ(i, c.r * fade, c.g * fade, c.b * fade);
    }
    g.setAttribute('color', colour);
    parts.push(g);
  };
  const bar = (x: number, y: number, z: number, a: number, b: number, c: number, colour: number, angle = 0) =>
    insert(new THREE.BoxGeometry(a, b, c).rotateZ(angle), colour, x, y, z);
  const axle = (x: number, y: number, z: number, radius: number, length: number, colour: number) =>
    insert(new THREE.CylinderGeometry(radius, radius, length, 16).rotateZ(Math.PI / 2), colour, x, y, z);
  const body = new RoundedBoxGeometry(w, h, d, 1, RESIN.bevel);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const taper = 1 - RESIN.taper * (0.5 - p.getY(i) / h);
    p.setXYZ(i, p.getX(i) * taper, p.getY(i), p.getZ(i) * taper);
  }
  body.computeVertexNormals();
  insert(body, RESIN.body, 0, foot + h / 2, 0);
  insert(new RoundedBoxGeometry(width, high * 0.66, depth, 1, 0.029), RESIN.lid, 0, lip + 0.036, 0);
  bar(0, lip - 0.036, 0, width - 0.017, 0.056, depth - 0.024, RESIN.rim);
  bar(0, lip - 0.004, 0, width - 0.021, 0.011, depth - 0.028, RESIN.gasket);
  axle(0, lip - 0.072, -0.337, 0.025, 0.615, RESIN.grip);
  axle(0, RESIN.tyre, -0.205, 0.021, RESIN.track * 2, RESIN.hub);
  for (const side of [-1, 1]) {
    const at = RESIN.track * side;
    axle(at, RESIN.tyre, -0.205, RESIN.tyre, 0.099, RESIN.tread);
    axle(side * 0.387, RESIN.tyre, -0.205, 0.086, 0.009, RESIN.grip);
    axle(side * 0.392, RESIN.tyre, -0.205, 0.031, 0.006, RESIN.hub);
    bar(side * 0.226, 0.073, 0.206, 0.106, 0.146, 0.122, RESIN.lid);
    bar(side * 0.246, lip + 0.005, -0.316, 0.075, 0.198, 0.086, RESIN.grip);
    bar(side * 0.269, lip - 0.081, 0.338, 0.081, 0.044, 0.02, RESIN.caution);
    for (const i of [1, 2]) {
      bar(side * i * 0.127, top - 0.022, -0.028, 0.035, 0.044, 0.522, RESIN.rim);
      const rib = new THREE.BoxGeometry(0.025, 0.877, 0.029).rotateX(Math.atan(RESIN.taper * d / (2 * h)));
      insert(rib, RESIN.rim, side * (0.158 + i * 0.047), 0.587, 0.306);
    }
  }
  bar(0, lip + 0.012, 0.332, 0.246, 0.042, 0.064, RESIN.grip);
  bar(0, lip + 0.047, 0.346, 0.268, 0.031, 0.038, RESIN.rim);
  const print = (x: number, y: number, a: number, b: number, colour: number, angle = 0) => {
    const face = d * 0.5 * (1 - RESIN.taper * (lip - y) / h);
    const panel = new THREE.BoxGeometry(a, b, 0.002).rotateZ(angle).rotateX(Math.atan(RESIN.taper * d / (2 * h)));
    insert(panel, colour, x, y, face + (colour === RESIN.ink ? 0.005 : 0.002));
  };
  print(0, 0.643, 0.222, 0.102, RESIN.print);
  for (const i of [-1, 0, 1]) print(0, 0.643 + i * 0.022, 0.141 + i * 0.021, 0.009, RESIN.ink);
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3, s = Math.sin(a), c = Math.cos(a);
    print(s * 0.063, 0.85 - c * 0.063, 0.135, 0.027, RESIN.print, a);
    print(s * 0.047 + c * 0.051, 0.85 - c * 0.047 + s * 0.051, 0.052, 0.021, RESIN.print, a - 0.8);
  }
  for (let i = 0; i < RESIN.scratchCount; i++) print((rng() - 0.5) * 0.5, 0.186 + rng() * 0.24, rng() * 0.082, 0.002, RESIN.rub, rng() * 0.68 - 0.38);
  return mergeGeometries(parts);
}
