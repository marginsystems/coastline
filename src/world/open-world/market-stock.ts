import * as THREE from 'three';
import type { Fixture } from '../../../sim/world/grocery-store.ts';
import { seededRandom } from '../random.ts';
import { canvasTexture, spanMesh, type Span } from './grocery-mesh.ts';
import type { MarketBodies } from './market-bodies.ts';

const STOCK = {
  seed: 9237, fruit: [0x86a337, 0xa2231c, 0xe68616, 0xe6c82a, 0x50712b, 0x742351],
  across: 10, rows: 6, bins: 3, rim: 0.026, fruitRadius: 0.072, crate: 0x976f4e,
  cartons: [
    ['OATS', '#ebe2ce', '#73462b'], ['SEA SALT', '#173849', '#bbdfcd'], ['FLAKES', '#b34e22', '#fff1be'],
    ['ORZO', '#254f41', '#ece1ba'], ['GRANOLA', '#f1b95c', '#2b2522'], ['COCOA', '#63312c', '#fff7dd'],
    ['RICE', '#efe6ca', '#712724'], ['CRISPS', '#a23324', '#ede4ce'],
  ],
} as const;

export function cartonStock(glow: number): THREE.MeshStandardMaterial {
  const n = STOCK.cartons.length;
  const map = canvasTexture(256 * n, 256, (ctx) => {
    STOCK.cartons.forEach(([name, field, ink], i) => {
      ctx.save();
      ctx.translate(256 * i, 0);
      ctx.fillStyle = field;
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = ink;
      ctx.fillRect(0, 13, 256, 4);
      ctx.fillRect(0, 227, 256, 3);
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px Georgia, serif';
      ctx.fillText('S A L T G R A S S', 128, 43);
      ctx.font = 'bold 42px Georgia, serif';
      ctx.fillText(name, 128, 94, 225);
      for (let j = 0; j < 6; j++) {
        ctx.beginPath();
        ctx.ellipse(128 + (j % 2 ? -14 : 14), 119 + Math.floor(j / 2) * 25, 18, 7, j % 2 ? 0.68 : -0.68, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = 'bold 12px Arial, sans-serif';
      ctx.fillText('NET WT   12 OZ   (340 g)', 128, 211);
      const light = ctx.createLinearGradient(0, 0, 256, 0);
      light.addColorStop(0, '#0005');
      light.addColorStop(0.04, '#fff3');
      light.addColorStop(0.14, '#fff0');
      light.addColorStop(0.95, '#0001');
      light.addColorStop(1, '#0007');
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, 256, 256);
      ctx.restore();
    });
  });
  const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.72 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
    float typeId = mod(floor(float(gl_InstanceID) / 5.0) + floor(float(gl_InstanceID) / 27.0), ${n}.0);
    vMapUv.x = (typeId + 0.025 + 0.95 * uv.x) / ${n}.0;
    if (abs(normal.x) < 0.8) vMapUv.y = 0.74 + 0.035 * uv.y;
    vEmissiveMapUv = vMapUv;`);
  };
  return material;
}

export function fruitCrates(stands: readonly Fixture[], moving: MarketBodies) {
  const { seed, bins, across, rows, rim, fruitRadius } = STOCK;
  const random = seededRandom(seed);
  const skin = new THREE.SphereGeometry(1, 9, 6);
  const stem = skin.getAttribute('position');
  for (let i = 0; i < stem.count; i++) {
    const y = stem.getY(i);
    stem.setY(i, y - 0.14 * Math.sign(y) * Math.abs(y) ** 14);
  }
  skin.computeVertexNormals();
  const fruit = new THREE.InstancedMesh(skin,
    new THREE.MeshStandardMaterial({ roughness: 0.5 }), stands.length * bins * across * rows);
  const boards: Span[] = [];
  const mat = new THREE.Matrix4(), tint = new THREE.Color();
  let index = 0;
  for (const stand of stands) {
    const left = stand.x - stand.width / 2, right = left + stand.width;
    const floor = stand.y + stand.height - 0.14, lip = floor + 0.105;
    const step = stand.depth / bins;
    const start = stand.z - stand.depth / 2;
    for (const x of [left, right - rim]) boards.push([x, x + rim, floor, lip, start, start + stand.depth]);
    for (let b = 0; b <= bins; b++) {
      const edge = start + Math.min(stand.depth - rim, step * b);
      boards.push([left + rim, right - rim, floor, lip, edge, edge + rim]);
      if (b === bins) break;
      const base = STOCK.fruit[Math.floor(random() * STOCK.fruit.length)] ?? 0x96a429;
      for (let row = 0; row < rows; row++) for (let i = 0; i < across; i++) {
        const x = left + rim + (stand.width - 2 * rim) * (i + 0.5) / across;
        const z = edge + rim + (step - 2 * rim) * (row + 0.5) / rows;
        const r = fruitRadius * (0.89 + random() * 0.15);
        mat.makeRotationZ(random() * 0.45 - 0.225).scale(new THREE.Vector3(r, r * (0.96 + random() * 0.2), r));
        fruit.setMatrixAt(index, mat.setPosition(x + (random() - 0.5) * 0.009, floor + r * 0.88, z));
        fruit.setColorAt(index++, tint.setHex(base).multiplyScalar(0.7 + random() * 0.5));
      }
    }
  }
  fruit.name = 'Saltgrass produce';
  fruit.receiveShadow = true;
  const binsMesh = spanMesh(boards, new THREE.MeshStandardMaterial({ color: STOCK.crate, roughness: 0.85 }), 'Saltgrass produce crates');
  return [moving.batch(binsMesh, stands), moving.batch(fruit, stands)];
}

const DAIRY = {
  doors: 5, width: 192, height: 416, bay: 0.79, seed: 13314, facings: 6, shelves: 5,
  labels: ['#7fa5b3', '#b95443', '#949946', '#d5a553', '#314857', '#d2b5a1'],
} as const;

export function coolerDoors(coolers: Fixture[]) {
  const { width, height, doors, bay, seed, labels, facings, shelves } = DAIRY;
  const random = seededRandom(seed);
  const map = canvasTexture(width * doors, height, (g) => {
    g.fillStyle = '#1e292e';
    g.fillRect(0, 0, width * doors, height);
    for (let i = 0; i < doors; i++) {
      g.save();
      g.translate(width * i, 0);
      for (let row = 0; row < shelves; row++) {
        const y = 86 + 77 * row;
        for (let k = 0; k < facings; k++) {
          if (random() < 0.09) continue;
          const x = 14 + k * 27, h = 39 + Math.round(random() * 18);
          const shade = labels[(row + i + Math.floor(k / 4)) % labels.length] ?? '#8f9240';
          g.fillStyle = row < 3 ? '#e3ded3' : '#b3c1bd';
          g.fillRect(x, y - h, 24, h);
          g.fillRect(x + 5, y - h - 5, 14, 7);
          g.fillStyle = shade;
          g.fillRect(x, y - h + 8, 24, h * 0.5);
          g.fillRect(x + 4, y - h - 7, 16, 5);
          g.fillStyle = '#fffee6';
          g.font = 'bold 10px Georgia, serif';
          g.fillText(row > 2 ? 'Kefir' : 'Milk', x + 1, y - h + 23, 22);
          g.fillStyle = '#0004';
          g.fillRect(x, y - h, 4, h);
        }
        g.fillStyle = '#abbabc';
        g.fillRect(9, y, width - 18, 8);
        g.fillStyle = '#f7dfa3';
        for (const dx of [23, 105]) g.fillRect(dx, y + 1, 23, 6);
      }
      const shine = g.createLinearGradient(0, 26, width, height);
      shine.addColorStop(0, '#dff6ff8a');
      shine.addColorStop(0.12, '#d6ebff25');
      shine.addColorStop(0.36, '#c2e4f232');
      shine.addColorStop(0.37, '#9cb8cc11');
      shine.addColorStop(1, '#04192977');
      g.fillStyle = shine;
      g.fillRect(7, 7, width - 14, height - 14);
      g.fillStyle = '#e6ffff';
      g.fillRect(12, 11, width - 24, 5);
      g.restore();
    }
  });
  const faces: Span[] = [], handles: Span[] = [];
  for (const f of coolers) {
    const clear = f.width - 0.15, start = f.x - clear / 2, z = f.z + f.depth / 2;
    const count = Math.max(1, Math.round(clear / (doors * bay))), step = clear / count;
    for (let i = 0; i < count; i++) {
      const x = start + i * step;
      faces.push([x, x + step, f.y + 0.23, f.y + f.height - 0.22, z, z + 0.01]);
      for (let j = 0; j < doors; j++) {
        const edge = x + (j + 0.93) * step / doors;
        handles.push([edge, edge + 0.025, f.y + 0.64, f.y + 1.37, z + 0.01, z + 0.062]);
      }
    }
  }
  return [
    spanMesh(faces, new THREE.MeshStandardMaterial({ map, emissive: 0xe5f5ff, emissiveMap: map, emissiveIntensity: 0.28, roughness: 0.54 }), 'Saltgrass cooler doors'),
    spanMesh(handles, new THREE.MeshStandardMaterial({ color: 0x25292a, roughness: 0.54, metalness: 0.3 }), 'Saltgrass cooler pulls'),
  ];
}
