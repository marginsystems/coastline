import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HARDWARE = {
  brass: 0xd7ad66, black: 0x282829, rubber: 0x27272a, chrome: 0xc3c2b8, frame: 0x67bbb6,
  leather: 0x9f552d, oak: 0x67402b, tread: 0x8d8175,
  spokeCount: 16, radius: 0.342, wheelbase: 1.06, hub: 0.22, base: 0.139, spokes: 0x96968e, sidewall: 0xe6cea1, wicker: 0xc38c52, cane: 0x764126,
  pull: 0.078, rail: 0.147, plate: 0.136,
} as const;

type Point = readonly [number, number, number];

function pieces() {
  const parts: THREE.BufferGeometry[] = [];
  function add(g: THREE.BufferGeometry, at: Point, color: number) {
    g.translate(...at);
    const p = g.getAttribute('position');
    const colours = new Float32Array(p.count * 3);
    const paint = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) paint.toArray(colours, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    parts.push(g);
  }
  function rod(a: Point, b: Point, radius: number, tint: number, segments = 6) {
    const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const g = new THREE.CylinderGeometry(radius, radius, axis.length(), segments);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    add(g, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], tint);
  }
  return { add, rod, finish() {
    const mesh = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (!mesh) throw new Error('Invalid retail fitting');
    return mesh;
  } };
}

export function entryHardware() {
  const { add, rod, finish } = pieces();
  const { plate, rail, pull, brass, black, chrome, tread } = HARDWARE;
  add(new THREE.BoxGeometry(1, 0.026, 0.19), [0, 0.068, 0.208], chrome);
  for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.975, 0.006, 0.018), [0, 0.083, 0.168 + i * 0.036], tread);
  for (const y of [0.406, 1.08, 1.96]) {
    rod([-0.469, y - 0.057, rail], [-0.469, y + 0.057, rail], 0.014, chrome);
    for (const u of [-0.492, -0.444]) add(new THREE.BoxGeometry(0.032, 0.087, 0.012), [u, y, plate], brass);
  }
  add(new THREE.BoxGeometry(0.058, 0.58, 0.018), [0.461, 1.08, plate], black);
  for (const y of [0.86, 1.3]) {
    rod([0.461, y, plate], [0.461, y, rail + pull], 0.013, chrome);
    rod([0.461, y, plate], [0.461, y, rail + 0.018], 0.026, brass);
  }
  rod([0.461, 0.807, rail + pull], [0.461, 1.353, rail + pull], 0.019, brass, 10);
  rod([0.46, 0.692, plate], [0.46, 0.692, rail + 0.009], 0.023, chrome, 10);
  add(new THREE.BoxGeometry(0.006, 0.018, 0.004), [0.46, 0.692, rail + 0.010], black);
  return finish();
}

export function bicycleDisplay() {
  const d = HARDWARE;
  const { add, rod, finish } = pieces();
  const y = d.base + d.radius, z = d.hub, half = d.wheelbase / 2;
  const ring = (x: number, at: number, pos: number, r: number, width: number, tint: number, steps = 32) =>
    add(new THREE.TorusGeometry(r, width, 6, steps), [x, at, pos], tint);
  add(new THREE.BoxGeometry(1.92, 0.13, 0.45), [0, 0.065, z], d.oak);
  add(new THREE.BoxGeometry(1.92, 0.009, 0.46), [0, d.base - 0.0045, z], d.brass);
  for (const x of [-half, half]) {
    ring(x, y, z, d.radius - 0.022, 0.022, d.rubber);
    ring(x, y, z + 0.015, 0.316, 0.009, d.sidewall);
    const sweep = x < 0 ? 3.27 : 2.59;
    const mudguard = new THREE.TorusGeometry(0.363, 0.011, 4, 24, sweep).scale(1, 1, 2.7);
    add(mudguard.rotateZ(x < 0 ? 0.22 : 0.84), [x, y, z], d.frame);
    for (const side of [-1, 1]) {
      rod([x, y, z + side * 0.035], [x - 0.357, y - 0.057, z + side * 0.015], 0.005, d.chrome, 4);
    }
    const foot = new THREE.SphereGeometry(1, 10, 4).scale(0.096, 0.002, 0.051);
    add(foot, [x, d.base, z], d.cane);
    ring(x, y, z, 0.301, 0.009, d.chrome);
    rod([x, y, z - 0.054], [x, y, z + 0.054], 0.023, d.chrome);
    for (let i = 0; i < d.spokeCount; i++) {
      const a = i * Math.PI * 2 / d.spokeCount;
      rod([x, y, z + (i % 2 ? 0.019 : -0.019)], [x + Math.sin(a) * 0.303, y + Math.cos(a) * 0.303, z], 0.0025, d.spokes, 3);
    }
  }
  const crank: Point = [-0.105, y - 0.052, z], seat: Point = [-0.235, y + 0.464, z];
  const head: Point = [0.363, y + 0.478, z], crown: Point = [0.417, y + 0.33, z];
  rod(crank, seat, 0.023, d.frame);
  rod(seat, head, 0.022, d.frame);
  rod(crank, crown, 0.028, d.frame);
  rod(head, crown, 0.029, d.frame);
  rod([-0.175, seat[1], z], [-0.075, seat[1] + 0.002, z], 0.023, d.brass);
  for (const side of [-1, 1]) {
    const rear: Point = [-half, y, z + side * 0.043];
    rod(rear, seat, 0.012, d.frame);
    rod(rear, crank, 0.014, d.frame);
    rod(crown, [half, y, z + side * 0.042], 0.015, d.frame);
    rod([rear[0], y, z + 0.05 * side], [rear[0] - 0.06, d.base, z + 0.118 * side], 0.011, d.black);
    const pedal: Point = [crank[0] + side * 0.121, crank[1] + side * 0.099, z + side * 0.087];
    rod([crank[0], crank[1], pedal[2]], pedal, 0.013, d.chrome);
    add(new THREE.BoxGeometry(0.077, 0.018, 0.071), pedal, d.black);
    rod([crank[0], crank[1] + side * 0.089, z + 0.066], [-half, y + side * 0.044, z + 0.066], 0.005, d.black);
  }
  rod([crank[0], crank[1], z - 0.09], [crank[0], crank[1], z + 0.09], 0.023, d.chrome);
  ring(crank[0], crank[1], z + 0.066, 0.088, 0.012, d.chrome, 22);
  ring(-half, y, z + 0.066, 0.045, 0.01, d.black, 14);
  for (const side of [-1, 1]) {
    rod([-half, y, z + side * 0.048], [-0.679, y + 0.402, z + side * 0.052], 0.008, d.chrome, 4);
    rod([-0.739, y + 0.402, z + side * 0.052], [-0.219, y + 0.395, z + side * 0.021], 0.009, d.chrome, 4);
    rod([half, y, z + side * 0.049], [0.644, y + 0.401, z + side * 0.065], 0.006, d.chrome, 4);
    rod([0.454, y + 0.529, z + side * 0.054], [0.579, y + 0.529, z + side * 0.074], 0.012, d.leather, 4);
  }
  add(new THREE.BoxGeometry(0.38, 0.019, 0.126), [-0.54, y + 0.409, z], d.oak);
  add(new THREE.BoxGeometry(0.025, 0.036, 0.064), [-0.738, y + 0.396, z], 0xc83823);
  for (let i = 0; i < 9; i++) {
    const r = 0.128 + i * 0.005;
    const hoop = new THREE.CylinderGeometry(r, r - 0.005, 0.022, 12, 1, true).scale(0.83, 1, 1);
    add(hoop, [0.627, y + 0.407 + i * 0.022, z], i % 2 ? d.wicker : d.cane);
  }
  add(new THREE.CylinderGeometry(0.121, 0.121, 0.009, 12).scale(0.83, 1, 1), [0.627, y + 0.398, z], d.oak);
  add(new THREE.TorusGeometry(0.166, 0.011, 4, 16).rotateX(Math.PI / 2).scale(0.83, 1, 1), [0.627, y + 0.591, z], d.wicker);
  rod(seat, [-0.26, seat[1] + 0.115, z], 0.016, d.chrome);
  add(new THREE.SphereGeometry(1, 12, 6).scale(0.13, 0.032, 0.075), [-0.245, seat[1] + 0.115, z], d.leather);
  rod(head, [0.324, y + 0.58, z], 0.015, d.chrome);
  rod([0.324, y + 0.58, z], [0.449, y + 0.58, z], 0.017, d.chrome);
  rod([0.449, y + 0.58, z - 0.145], [0.449, y + 0.58, z + 0.145], 0.015, d.chrome);
  for (const side of [-1, 1]) {
    const end: Point = [0.449, y + 0.58, z + side * 0.145];
    rod(end, [0.369, y + 0.616, z + side * 0.216], 0.021, d.leather);
    const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(...end), new THREE.Vector3(0.575, y + 0.521, z + side * 0.068), new THREE.Vector3(...crown)]);
    add(new THREE.TubeGeometry(cable, 7, 0.003, 4), [0, 0, 0], d.black);
  }
  add(new THREE.BoxGeometry(0.194, 0.108, 0.019), [0.675, 0.193, 0.421], 0xf4e3bf);
  for (const a of [0.184, 0.198, 0.227]) add(new THREE.BoxGeometry(a > 0.21 ? 0.132 : 0.086, 0.007, 0.002), [0.675, a, 0.431], d.black);
  const geo = finish();
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, -1, -1);
  return geo;
}
