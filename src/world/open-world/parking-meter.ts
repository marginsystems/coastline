import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { SIDEWALK } from '../../../sim/world/street-dimensions.ts';
import type { World } from '../../../sim/world/world.ts';
import { nearbyProps } from './prop-instances.ts';

const METER = {
  face: [0.214, 0.276], centre: 1.282,
  enamel: 0x35454b, casting: 0x66777e, rim: 0xb8c4c8, rubber: 0x121b20, post: 0x99a2a5, lock: 0xc8ac6c,
} as const;

function panel(back: boolean) {
  const c = document.createElement('canvas');
  c.width = 428;
  c.height = 552;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Parking meter needs a 2D surface');
  const rect = (x: number, y: number, w: number, h: number, radius: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  };
  const text = (label: string, x: number, y: number, size: number, colour = '#f6f3df') => {
    ctx.font = 'bold ' + size + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colour;
    ctx.fillText(label, x, y);
  };
  rect(0, 0, 428, 552, 0, '#20292d');
  if (back) {
    rect(28, 26, 372, 305, 18, '#eeeae0');
    rect(36, 34, 356, 88, 12, '#156348');
    text('2 HR LIMIT', 214, 83, 54);
    text('8 AM – 8 PM', 214, 177, 46, '#172e2f');
    text('DAILY', 214, 238, 36, '#172e2f');
    text('EXCEPT HOLIDAYS', 214, 290, 29, '#172e2f');
    text('MALIBU', 214, 382, 48);
    for (let i = 0; i < 4; i++) rect(65, 434 + i * 25, 298, 12, 5, '#0b1113');
  } else {
    rect(14, 16, 400, 68, 7, '#185675');
    text('P', 52, 53, 51);
    text('MALIBU   •   2 HR', 250, 53, 35);
    rect(18, 98, 392, 202, 14, '#050b0c');
    const glass = ctx.createLinearGradient(0, 105, 28, 285);
    glass.addColorStop(0, '#768e83');
    glass.addColorStop(0.22, '#c2d8ba');
    glass.addColorStop(1, '#9eaf96');
    ctx.fillStyle = glass;
    ctx.fillRect(34, 114, 360, 170);
    const ink = '#1c3935';
    text('TIME REMAINING', 214, 141, 24, ink);
    for (const x of [64, 194, 286]) {
      for (const y of [169, 251]) rect(x + 8, y, 56, 11, 4, ink);
      for (const dx of [0, 61]) for (const y of [176, 216]) rect(x + dx, y, 11, 38, 4, ink);
    }
    for (const y of [192, 230]) rect(157, y, 13, 13, 4, ink);
    text('−', 78, 354, 54);
    text('OK', 214, 354, 32);
    text('+', 350, 354, 48);
    text('COINS', 100, 435, 24);
    text('CARD', 301, 435, 24);
    text('$2.00 / HR', 214, 528, 23);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function meterCasting() {
  const parts: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, colour: number, y = 0, z = 0, x = 0) {
    const geom = g.index ? g.toNonIndexed() : g;
    if (geom !== g) g.dispose();
    geom.translate(x, y, z);
    const n = geom.getAttribute('position').count;
    const c = new THREE.Color(colour);
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
    geom.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    parts.push(geom);
  }
  function turned(profile: [number, number][], colour: number) {
    add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 16), colour);
  }
  function faceCylinder(r: number, d: number, x: number, y: number, z: number, colour: number) {
    add(new THREE.CylinderGeometry(r, r, d, 14).rotateX(Math.PI / 2), colour, y, z, x);
  }
  turned([[0.095, 0], [0.095, 0.023], [0.074, 0.03], [0.056, 0.038], [0.045, 0.096], [0.033, 0.101]], METER.casting);
  turned([[0.034, 0.08], [0.034, 0.9], [0.041, 0.904], [0.041, 0.928]], METER.post);
  turned([[0.041, 0.922], [0.052, 0.929], [0.056, 0.968], [0.09, 0.992], [0.09, 1.111]], METER.enamel);
  turned([[0.091, 1.02], [0.091, 1.032]], METER.rim);
  const w = SIDEWALK.meter[0] - 0.008;
  const shell = new THREE.Shape();
  shell.moveTo(-0.084, -0.21);
  shell.quadraticCurveTo(-w, -0.203, -w, -0.11);
  shell.lineTo(-w, 0.071);
  shell.bezierCurveTo(-w, 0.28, w, 0.28, w, 0.071);
  shell.lineTo(w, -0.11);
  shell.quadraticCurveTo(w, -0.203, 0.084, -0.21);
  shell.closePath();
  function cast(depth: number, bevel: number, z: number, colour: number) {
    add(new THREE.ExtrudeGeometry(shell, { depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 7 }), colour, METER.centre, z);
  }
  cast(0.08, 0.008, -0.089, METER.enamel);
  cast(0.012, 0.002, -0.01, METER.rubber);
  cast(0.082, 0.008, 0.003, METER.casting);
  for (const side of [-1, 1]) {
    add(new RoundedBoxGeometry(0.241, 0.3, 0.02, 1, 0.01), METER.rubber, METER.centre, 0.1 * side);
    faceCylinder(0.016, 0.009, 0, 1.455, side * 0.095, METER.rubber);
    faceCylinder(0.011, 0.011, 0, 1.455, side * 0.098, 0xfa492b);
    faceCylinder(0.017, 0.01, 0, 1.11, side * 0.096, METER.lock);
    add(new THREE.BoxGeometry(0.004, 0.018, 0.002), METER.rubber, 1.11, side * 0.102);
    for (const dx of [-1, 1]) for (const y of [1.18, 1.36]) faceCylinder(0.0055, 0.006, dx * 0.132, y, 0.094 * side, METER.rim);
  }
  for (const dx of [-1, 0, 1]) add(new THREE.TorusGeometry(0.022, 0.0031, 5, 16), dx === 0 ? 0x7bba77 : METER.rim, 1.243, 0.113, dx * 0.068);
  for (const [x, width] of [[-0.057, 0.054], [0.043, 0.095]] as const) {
    add(new THREE.BoxGeometry(width, 0.018, 0.012), METER.rim, 1.182, 0.117, x);
    add(new THREE.BoxGeometry(width - 0.01, 0.006, 0.003), METER.rubber, 1.182, 0.123, x);
  }
  const geometry = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error('Cannot assemble meter');
  return geometry;
}

export function buildParkingMeters(world: World) {
  const spots = world.scenery.sidewalk.street.meters;
  const { batch, group, update } = nearbyProps(world, spots);
  const casting = batch(meterCasting(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.48, roughness: 0.42 }), 'Parking meter castings');
  casting.castShadow = true;
  for (const side of [1, -1]) {
    const plane = new THREE.PlaneGeometry(...METER.face).rotateY(side > 0 ? 0 : Math.PI).translate(0, METER.centre, side * 0.111);
    batch(plane, new THREE.MeshStandardMaterial({ map: panel(side < 0), roughness: 0.45 }), 'Parking meter controls and rates');
  }
  return { group, update };
}
