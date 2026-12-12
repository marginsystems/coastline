import * as THREE from 'three';
import { GROCERY_STORE, type Fixture } from '../../../sim/world/grocery-store.ts';
import { onGround } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { canvasTexture, spanMesh, type Span } from './grocery-mesh.ts';
import type { MarketBodies } from './market-bodies.ts';

const DELIVERY = {
  seed: 2853, casesAcross: 3, casesDeep: 2, woodRadius: 0.054, woodLayers: 8, woodAcross: 10,
  slats: 7, runners: 3, wood: 0x956840, strap: 0x454842, steel: 0x767e84, trim: 0x354048,
} as const;

export function deliveries(pallets: Fixture[], moving: MarketBodies) {
  const { casesAcross, casesDeep, woodAcross, woodLayers, runners, slats } = DELIVERY;
  const { deck } = GROCERY_STORE.pallet;
  const random = seededRandom(DELIVERY.seed);
  const boards: Span[] = [], cases: Span[] = [], packs: Fixture[] = [], bands: Span[] = [];
  const logs = pallets.filter((p) => p.kind === 'firewood');
  const bundles = new THREE.InstancedMesh(new THREE.CylinderGeometry(DELIVERY.woodRadius * 0.95, DELIVERY.woodRadius, 0.91, 7).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({ roughness: 0.94 }), logs.length * woodAcross * woodLayers);
  const pose = new THREE.Matrix4(), tint = new THREE.Color();
  bundles.name = 'Saltgrass split firewood';
  bundles.castShadow = bundles.receiveShadow = true;
  let log = 0;
  for (const p of pallets) {
    const x = p.x - p.width / 2, z = p.z - p.depth / 2, y = p.y + deck;
    for (let i = 0; i < runners; i++) {
      const u = x + (p.width - 0.09) * i / (runners - 1);
      boards.push([u, u + 0.09, p.y, y - 0.028, z, z + p.depth]);
    }
    for (let i = 0; i < slats; i++) {
      const v = z + i * p.depth / slats;
      boards.push([x, x + p.width, y - 0.028, y, v, v + p.depth / slats - 0.024]);
    }
    if (p.kind === 'firewood') {
      for (let j = 0; j < woodLayers; j++) for (let i = 0; i < woodAcross; i++) {
        const cx = x + 0.08 + i * 0.11 + (j % 2) * 0.05;
        const cy = y + DELIVERY.woodRadius + j * 0.1;
        bundles.setMatrixAt(log, pose.makeRotationZ(random()).setPosition(cx, cy, p.z + (random() - 0.5) * 0.081));
        bundles.setColorAt(log++, tint.setHex(DELIVERY.wood).multiplyScalar(0.71 + random() * 0.63));
      }
      for (const side of [-1, 1]) {
        const u = p.x + side * 0.38;
        bands.push([u - 0.013, u + 0.013, y, y + 0.82, z, z + p.depth]);
      }
      continue;
    }
    const levels = p.height < 1 ? 3 : 4;
    const w = (p.width - 0.056) / casesAcross, d = (p.depth - 0.04) / casesDeep, h = (p.height - deck) / levels;
    for (let j = 0; j < levels; j++) for (let i = 0; i < casesAcross; i++) for (let k = 0; k < casesDeep; k++) {
      const u = x + 0.029 + i * w, v = z + 0.024 + k * d + random() * 0.009;
      cases.push([u, u + w - 0.007, y + j * h, y + (j + 1) * h - 0.002, v, v + d - 0.01]);
      packs.push(p);
    }
  }
  const printed = canvasTexture(256, 176, (ctx) => {
    ctx.fillStyle = '#d5eff3';
    ctx.fillRect(0, 0, 256, 176);
    for (let x = 0; x < 256; x += 51) {
      const g = ctx.createLinearGradient(x, 0, x + 51, 0);
      g.addColorStop(0, '#5896b6');
      g.addColorStop(0.47, '#e2f8ff');
      g.addColorStop(1, '#6e9db1');
      ctx.fillStyle = g;
      ctx.fillRect(x, 14, 51, 162);
      ctx.fillStyle = '#267b9c';
      ctx.fillRect(x + 15, 2, 22, 13);
    }
    ctx.fillStyle = '#145181';
    ctx.fillRect(0, 52, 256, 78);
    ctx.fillStyle = '#f0f8ea';
    ctx.font = 'italic bold 39px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('Blue Point', 128, 93);
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('S P R I N G   W A T E R', 128, 115);
  });
  const wrap = new THREE.MeshStandardMaterial({ map: printed, roughness: 0.38 });
  return [
    moving.batch(onGround(spanMesh(boards, new THREE.MeshStandardMaterial({ color: DELIVERY.wood }), 'Saltgrass pallet runners'), 'contact'), pallets),
    moving.batch(spanMesh(cases, wrap, 'Saltgrass water cases'), packs),
    moving.batch(onGround(bundles, 'contact'), logs),
    moving.batch(spanMesh(bands, new THREE.MeshStandardMaterial({ color: DELIVERY.strap }), 'Saltgrass packing bands'), logs),
  ];
}

export function iceHardware(freezers: Fixture[], moving: MarketBodies) {
  const metal: Span[] = [], trim: Span[] = [];
  for (const f of freezers) {
    const z = f.z + f.depth / 2, y = f.y, h = y + f.height;
    for (const side of [-1, 1]) {
      const u = f.x + side * f.width * 0.24;
      const l = u - f.width * 0.217, r = u + f.width * 0.217;
      const a = l + 0.05, b = r - 0.05;
      trim.push([l, r, y + 0.14, y + 0.17, z, z + 0.026], [l, r, h - 0.28, h - 0.25, z, z + 0.026]);
      for (const x of [l, r - 0.026]) trim.push([x, x + 0.026, y + 0.17, h - 0.28, z, z + 0.026]);
      for (const dy of [0.25, 0.87]) metal.push([a - 0.07, a + 0.05, y + dy, y + dy + 0.048, z + 0.026, z + 0.05]);
      metal.push([b - 0.06, b - 0.022, y + 0.43, y + 0.76, z + 0.05, z + 0.082]);
      for (const dy of [0.43, 0.73]) metal.push([b - 0.06, b - 0.022, y + dy, y + dy + 0.03, z, z + 0.05]);
      for (let i = 0; i < 4; i++) trim.push([a, b, h - 0.2 + i * 0.041, h - 0.183 + i * 0.041, z, z + 0.011]);
    }
  }
  return [
    moving.batch(onGround(spanMesh(metal, new THREE.MeshStandardMaterial({ color: DELIVERY.steel, metalness: 0.55 }), 'Saltgrass freezer hinges'), 'contact'), freezers),
    moving.batch(onGround(spanMesh(trim, new THREE.MeshStandardMaterial({ color: DELIVERY.trim }), 'Saltgrass door seals'), 'contact'), freezers),
  ];
}
