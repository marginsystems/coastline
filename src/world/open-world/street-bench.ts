import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { nearbyProps } from './prop-instances.ts';

const BENCH = {
  scale: 0.75, slatCount: 9, width: 1.74, radius: 0.008, woodSeed: 773, grainLines: 830,
  iron: 0x253436, edge: 0x405150, bolt: 0xa69e89, feet: [-0.675, 0.675],
  timbers: ['#a66c43', '#905737', '#ab7345', '#916040', '#995b34', '#815034', '#956144', '#ad7751', '#98633d'],
} as const;

function cedar() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024 * BENCH.scale;
  canvas.height = 128 * BENCH.slatCount * BENCH.scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cedar grain needs a 2D surface');
  ctx.scale(BENCH.scale, BENCH.scale);
  const random = seededRandom(BENCH.woodSeed);
  BENCH.timbers.forEach((shade, i) => {
    ctx.save();
    ctx.translate(0, i * 128);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 1024, 128);
    const knot = 80 + random() * 870, row = 14 + random() * 95;
    for (let j = 0; j < BENCH.grainLines; j++) {
      const y = random() * 128, from = random() * 1430 - 410, length = 25 + random() * 460;
      ctx.beginPath();
      for (let k = 0; k <= 22; k++) {
        const x = from + length * k / 22;
        const curl = (y - row) * 0.72 * Math.exp(-(((x - knot) / 91) ** 2 + ((y - row) / 31) ** 2));
        ctx.lineTo(x, y + Math.sin(x * 0.012 + i + y * 0.028) * 2.5 + curl);
      }
      ctx.lineWidth = 0.35 + random() * 1.35;
      ctx.strokeStyle = random() > 0.5 ? 'rgba(58,28,9,0.15)' : 'rgba(244,217,159,0.15)';
      ctx.stroke();
    }
    for (let k = 0; k < 5; k++) {
      ctx.beginPath();
      ctx.ellipse(knot, row, 5 + k * 6, 1 + k * 1.6, 0.015, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(59,28,15,0.37)';
      ctx.stroke();
    }
    const wear = ctx.createLinearGradient(0, 0, 0, 128);
    wear.addColorStop(0, '#efd9ac98');
    wear.addColorStop(0.085, '#e2c49b20');
    wear.addColorStop(0.8, '#cdbc9922');
    wear.addColorStop(1, '#4f3117ab');
    ctx.fillStyle = wear;
    ctx.fillRect(0, 0, 1024, 128);
    for (const x of [115, 909]) {
      const shadow = ctx.createRadialGradient(x, 64, 1, x, 64, 26);
      shadow.addColorStop(0, '#281407af');
      shadow.addColorStop(1, '#28140700');
      ctx.fillStyle = shadow;
      ctx.fillRect(x - 26, 38, 52, 52);
    }
    ctx.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function benchGeometry() {
  const planks: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [];
  const hardware = (geometry: THREE.BufferGeometry, shade: number) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const values = new Float32Array(g.getAttribute('position').count * 3);
    const colour = new THREE.Color(shade);
    for (let i = 0; i < values.length; i += 3) colour.toArray(values, i);
    g.setAttribute('color', new THREE.BufferAttribute(values, 3));
    metal.push(g);
  };
  for (let i = 0; i < BENCH.slatCount; i++) {
    const seat = i < 5;
    const y = seat ? 0.442 - 0.014 * Math.sin(i * 0.82) : 0.55 + (i - 5) * 0.103;
    const z = seat ? 0.217 - i * 0.099 : -0.207 - (i - 5) * 0.019;
    const pitch = seat ? (i - 2) * 0.055 : Math.PI / 2 - 0.18;
    const g = new RoundedBoxGeometry(BENCH.width, 0.042, seat ? 0.087 : 0.09, 1, BENCH.radius);
    const uv = g.getAttribute('uv'), pos = g.getAttribute('position');
    for (let n = 0; n < uv.count; n++) uv.setXY(n, 0.5 + pos.getX(n) / BENCH.width, 1 - (i + 0.5 + pos.getZ(n) * 10.7) / BENCH.slatCount);
    planks.push(g.rotateX(pitch).translate(0, y, z));
    for (const x of BENCH.feet) hardware(new THREE.CylinderGeometry(0.009, 0.012, 0.006, 8)
      .translate(x, 0.023, 0).rotateX(pitch).translate(0, y, z), BENCH.bolt);
  }
  for (const x of BENCH.feet) {
    const pipe = (points: [number, number][], radius: number) => {
      const curve = new THREE.CatmullRomCurve3(points.map(([y, z]) => new THREE.Vector3(x, y, z)));
      hardware(new THREE.TubeGeometry(curve, 14, radius, 8, false), BENCH.iron);
    };
    pipe([[0.037, 0.18], [0.34, 0.14], [0.387, 0.09], [0.385, -0.15], [0.345, -0.205], [0.037, -0.2]], 0.032);
    pipe([[0.345, -0.21], [0.46, -0.232], [0.6, -0.252], [0.89, -0.31]], 0.027);
    pipe([[0.46, 0.175], [0.605, 0.172], [0.65, 0.128], [0.649, -0.145], [0.59, -0.181]], 0.022);
    hardware(new RoundedBoxGeometry(0.075, 0.046, 0.47, 1, 0.007).translate(x, 0.388, 0.017), BENCH.edge);
    for (const z of [-0.2, 0.18]) {
      hardware(new RoundedBoxGeometry(0.146, 0.035, 0.09, 1, 0.008).translate(x, 0.018, z), BENCH.iron);
      for (const dx of [-0.052, 0.052]) hardware(new THREE.CylinderGeometry(0.012, 0.012, 0.014, 6).translate(x + dx, 0.04, z), BENCH.bolt);
    }
  }
  hardware(new THREE.CylinderGeometry(0.026, 0.026, 1.36, 10).rotateZ(Math.PI / 2).translate(0, 0.34, 0.14), BENCH.iron);
  const wood = mergeGeometries(planks), frame = mergeGeometries(metal);
  for (const g of [...planks, ...metal]) g.dispose();
  if (!wood || !frame) throw new Error('Cannot assemble bench');
  return { wood, frame };
}

export function buildBenches(world: World) {
  const { group, update, batch } = nearbyProps(world, world.scenery.sidewalk.street.benches, (spot) =>
    new THREE.Color().setScalar(0.75 + 0.24 * Math.sin(spot.x * 19 + spot.z * 7)));
  const { wood, frame } = benchGeometry();
  const map = cedar();
  batch(wood, new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.0018, roughness: 0.79 }), 'Weathered cedar bench slats').castShadow = true;
  batch(frame, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.53, metalness: 0.53 }), 'Cast bench frames and fasteners').castShadow = true;
  return { group, update, map };
}
