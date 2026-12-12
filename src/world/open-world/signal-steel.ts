import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SIGNAL_MAST, type SignalMast } from '../../../sim/world/traffic-signals.ts';

const HARDWARE = {
  steel: 0x878e91, cap: 0xb3b8b7, seam: 0x404849, zinc: 0x727b7e, anchor: 0x585c59, concrete: 0x999486,
  rear: 0x252b2c, rim: 0x383e3e, gasket: 0x161b1c, rust: 0x705c47,
  taper: 0.72, taperArm: 0.65, facets: 14, feet: 0.123, bracketAt: 0.46, bracketSpacing: 0.121,
  inset: 0.2, lid: 0.153,
} as const;

type Point = [number, number, number];

function casting() {
  const parts: THREE.BufferGeometry[] = [];
  function add(geo: THREE.BufferGeometry, color: number) {
    const count = geo.getAttribute('position').count;
    const tint = new THREE.Color(color);
    const shades = new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) shades.setXYZ(i, tint.r, tint.g, tint.b);
    geo.setAttribute('color', shades);
    parts.push(geo);
  }
  function block(size: Point, at: Point, color: number) {
    add(new THREE.BoxGeometry(...size).translate(...at), color);
  }
  function pin(a: Point, b: Point, r: number, color: number, facets = 8, end = r) {
    const start = new THREE.Vector3(...a), finish = new THREE.Vector3(...b);
    const axis = finish.clone().sub(start);
    const geo = new THREE.CylinderGeometry(end, r, axis.length(), facets);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    const mid = start.lerp(finish, 0.5);
    add(geo.translate(mid.x, mid.y, mid.z), color);
  }
  function mesh(count: number, name: string) {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    const batch = new THREE.InstancedMesh(geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.59, metalness: 0.36 }), count);
    batch.castShadow = batch.receiveShadow = true;
    batch.name = name;
    return batch;
  }
  return { block, pin, mesh };
}

export function signalSteel(masts: readonly SignalMast[]) {
  const h = HARDWARE;
  const { base: [width, y, depth], height: top, postWidth, armWidth } = SIGNAL_MAST;
  const foot = casting(), mast = casting(), rear = casting();
  foot.block([width, y - 0.038, depth], [0, (y - 0.038) / 2, 0], h.concrete);
  foot.block([width - 0.01, 0.038, depth - 0.01], [0, y - 0.019, 0], h.anchor);
  for (const x of [-h.feet, h.feet]) for (const z of [-h.feet, h.feet]) {
    foot.pin([x, y, z], [x, y + 0.008, z], 0.032, h.rust);
    foot.pin([x, y + 0.008, z], [x, y + 0.039, z], 0.024, h.cap, 6);
    foot.pin([x, y + 0.039, z], [x, y + 0.052, z], 0.012, h.seam);
  }
  function ring(a: number, b: number, radius: number, color: number, end = radius) {
    mast.pin([0, a, 0], [0, b, 0], radius, color, h.facets, end);
  }
  ring(y, y + 0.064, 0.132, h.seam);
  ring(y + 0.064, y + 0.22, 0.129, h.zinc, 0.094);
  ring(y + 0.22, top, postWidth / 2, h.steel, postWidth * h.taper / 2);
  ring(y + 0.21, y + 0.235, 0.099, h.cap);
  mast.block([0.088, 0.237, 0.02], [0, y + 0.48, 0.081], h.seam);
  mast.block([0.078, 0.219, 0.012], [0, y + 0.48, 0.093], h.zinc);
  for (const at of [0.391, 0.568]) mast.pin([0, y + at, 0.099], [0, y + at, 0.106], 0.009, h.cap, 6);
  ring(top - 0.19, top + 0.09, 0.103, h.zinc);
  ring(top + 0.09, top + 0.146, 0.104, h.cap, 0.055);
  ring(top - 0.192, top - 0.158, 0.113, h.seam);
  ring(top - 0.78, top - 0.686, 0.089, h.seam);
  const reaches = masts.map(mast => mast.arm.size[0]);
  const arms = new Map<number, THREE.InstancedMesh>();
  for (const length of new Set(reaches)) {
    const arm = casting();
    arm.pin([0.06, top, 0], [length, top, 0], armWidth / 2, h.steel, h.facets, armWidth * h.taperArm / 2);
    arm.pin([0.085, top, 0], [0.17, top, 0], 0.118, h.seam, h.facets);
    arm.pin([0.174, top, 0], [0.205, top, 0], 0.104, h.cap, h.facets);
    arm.pin([0.035, top - 0.74, 0], [1.05, top, 0], 0.03, h.zinc);
    for (const at of [h.bracketAt - h.bracketSpacing, h.bracketAt + h.bracketSpacing]) {
      const x = at * length;
      arm.pin([x - 0.039, top, 0], [x + 0.039, top, 0], 0.086, h.seam, 12);
      arm.block([0.053, 0.125, 0.053], [x, top - 0.11, 0], h.zinc);
    }
    arms.set(length, arm.mesh(reaches.filter(r => r === length).length, 'Signal crossarm'));
  }
  const back = -h.inset;
  for (const level of [-1, 0, 1]) {
    const at = SIGNAL_MAST.headDrop - SIGNAL_MAST.lensDrop - SIGNAL_MAST.lensSpacing * (level + 1);
    const lid = (a: number, b: number, radius: number, tone: number) =>
      rear.pin([0, at, back - a], [0, at, back - b], radius, tone, 16);
    lid(0, 0.036, h.lid + 0.009, h.gasket);
    lid(0.036, 0.05, h.lid, h.rim);
    lid(0.05, 0.067, h.lid - 0.015, h.rear);
    for (const side of [-1, 1]) rear.block([0.051, 0.076, 0.044], [side * h.lid, at, back - 0.023], h.zinc);
  }
  rear.pin([0.204, -0.47, back - 0.024], [0.204, 0.49, back - 0.024], 0.019, h.zinc);
  for (const y of [-0.47, 0.49]) rear.block([0.075, 0.07, 0.064], [0.204, y, back - 0.032], h.seam);
  const shafts = mast.mesh(masts.length, 'Tapered signal masts');
  const anchors = foot.mesh(masts.length, 'Signal anchors');
  const covers = rear.mesh(masts.length, 'Signal hatches');
  const transform = new THREE.Matrix4();
  const rows = new Map<number, number>();
  const mounts = masts.map((m, i) => {
    transform.makeRotationY(Math.atan2(m.z - m.head.z, m.head.x - m.x)).setPosition(m.x, 0, m.z);
    anchors.setMatrixAt(i, transform);
    shafts.setMatrixAt(i, transform);
    const length = m.arm.size[0], batch = arms.get(length);
    if (!batch) throw new Error('No crossarm of length ' + length);
    const row = rows.get(length) ?? 0;
    batch.setMatrixAt(row, transform);
    rows.set(length, row + 1);
    covers.setMatrixAt(i, transform.makeRotationY(m.lenses[0]?.yaw ?? m.yaw).setPosition(m.head.x, m.head.y, m.head.z));
    return { batch, row };
  });
  return { shafts, anchors, covers, arms, mounts };
}
