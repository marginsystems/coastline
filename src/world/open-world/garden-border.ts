import { palmTufts } from './palm-beds.ts';
import * as THREE from 'three';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { filteredLeafAlpha, leafDepthMaterial } from '../../render/foliage-coverage.ts';
import { seededRandom } from '../random.ts';
import { gardenPath, hasCourt, pathOffset } from './garden-path.ts';
import { grassHeads } from './garden-grasses.ts';
import { softFootprint } from './setback-planting.ts';
import { groundLift } from '../ground-layers.ts';

const BED = {
  seed: 8346, name: 'Main Street fescue and poppies', pitch: 3.47, threshold: 0.24,
  swatch: [1, 2, 2, 0, 3, 1, 0, 1, 3, 3, 0, 2, 1], scatter: 0.32, gap: 0.56,
  base: 0.34, range: 0.53, margin: 0.20, max: 92, fade: 68, lean: 0.078, sink: 0.021,
  sheets: 4, angle: 2.4, width: 0.48, root: 0.29, tip: 0.62, lift: 0.33, shade: 0.33,
} as const;

export function gardenTufts(world: World) {
  const clumps: { matrix: THREE.Matrix4; type: number }[] = [];
  if (!hasCourt(world)) return clumps;
  const rand = seededRandom(BED.seed);
  for (const s of [-1, 1]) {
    for (const { x, z, m, nx, nz } of gardenPath.steps) {
      if (Math.min(m, gardenPath.length - m) < BED.gap) continue;
      const { half, left, right } = pathOffset(m);
      const extent = s > 0 ? right : left;
      const drift = Math.sin(0.64 * m + s) + 0.54 * Math.cos(0.31 * m - s);
      const swatch = Math.floor((m + 0.52 * drift) / BED.pitch + 3 + s * 2);
      for (let row = 0; row < 3; row++) {
        if (row === 2 && drift < 0 || row === 1 && extent - half < 1 || rand() < 0.12) continue;
        const scale = BED.base + BED.range * rand();
        const r = scale * BED.width;
        const d = half + BED.margin + r + rand() * BED.scatter + row * (extent - half) * 0.44;
        const t = (rand() - 0.5) * BED.gap;
        const px = x + nx * d * s + nz * t, pz = z + nz * d * s - nx * t;
        if (!softFootprint(world, px, pz, r)) continue;
        const type = BED.swatch[(swatch + row) % BED.swatch.length] ?? 0;
        const height = scale * (type === 0 ? 1.28 : 0.92) * (0.79 + rand() * 0.52);
        const matrix = new THREE.Matrix4().makeRotationY(rand() * Math.PI * 2);
        matrix.scale(new THREE.Vector3(scale, height, scale));
        matrix.setPosition(px, groundLift('terrain') - BED.sink, pz);
        clumps.push({ matrix, type });
      }
    }
  }
  return clumps;
}

function tuftGeometry() {
  const pos: number[] = [], normal: number[] = [], uv: number[] = [], tint: number[] = [], indices: number[] = [];
  for (let i = 0; i < BED.sheets; i++) {
    const dx = Math.sin(i * BED.angle), dz = Math.cos(i * BED.angle);
    const start = pos.length / 3;
    for (const t of [0, 0.51, 1]) {
      const r = t * (i ? 0.22 : -0.05);
      const value = BED.shade + t;
      for (const s of [-1, 1]) {
        const h = s * (BED.root + (BED.tip - BED.root) * t);
        pos.push(r * dx + h * dz, t * (i ? 0.87 : 1.05), r * dz - h * dx);
        normal.push(dx * r + dz * h, BED.lift + t, dz * r - dx * h);
        uv.push(s > 0 ? 0.248 : 0.002, t);
        tint.push(value, value, value * 0.95);
      }
    }
    for (const k of [start, start + 2]) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.normalizeNormals();
  return geometry;
}

export function plantedBorder(world: World) {
  const plants = [...gardenTufts(world), ...palmTufts(world)];
  if (!plants.length) return;
  const material = new THREE.MeshStandardMaterial({
    map: grassHeads(), side: THREE.DoubleSide, vertexColors: true, alphaToCoverage: true, alphaTest: BED.threshold,
  });
  const geo = tuftGeometry();
  geo.setAttribute('bladeType', new THREE.InstancedBufferAttribute(Float32Array.from(plants, p => p.type), 1));
  const mesh = new THREE.InstancedMesh(geo, material, plants.length);
  plants.forEach(({ matrix }, i) => mesh.setMatrixAt(i, matrix));
  mesh.name = BED.name;
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.castShadow = mesh.receiveShadow = true;
  const clock = { value: 0 }, focus = { value: new THREE.Vector2() };
  const depth = leafDepthMaterial(material);
  mesh.customDepthMaterial = depth;
  for (const m of [material, depth]) {
    m.customProgramCacheKey = () => 'garden-blades-' + m.type;
    m.onBeforeCompile = shader => {
      shader.uniforms.bladeTime = clock;
      shader.uniforms.bladeFocus = focus;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float bladeTime; uniform vec2 bladeFocus; attribute float bladeType;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv.x += bladeType * 0.25;\n#endif')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec2 root = instanceMatrix[3].xz;
          float d = distance(root, bladeFocus);
          float gust = sin(root.x * 1.6 + root.y * 0.57 + bladeTime * 2.2 + position.z);
          transformed.xz += position.y * position.y * vec2(1.0,0.31) * ${BED.lean} * gust;
          transformed.y *= smoothstep(0.68,1.93,d);
          transformed *= 1.0 - smoothstep(${BED.fade}.0,${BED.max}.0,d);`);
      shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader, m === depth ? BED.threshold : undefined)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
    };
  }
  receiveBuildingSun(mesh);
  mesh.computeBoundingSphere();
  const sphere = mesh.boundingSphere?.clone();
  return {
    mesh,
    update(x: number, z: number, seconds: number, density: number) {
      clock.value = seconds;
      focus.value.set(x, z);
      mesh.visible = density > 0 && (!sphere || Math.hypot(x - sphere.center.x, z - sphere.center.z) < sphere.radius + BED.max);
    },
    dispose() {
      material.map?.dispose();
      material.dispose();
      depth.dispose();
      mesh.dispose();
      geo.dispose();
    },
  };
}
