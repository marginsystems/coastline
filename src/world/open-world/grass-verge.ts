import { houseLotAt } from '../../../sim/world/neighborhoods.ts';
import { onCornerBed } from './corner-beds.ts';
import { onGardenPath } from './garden-path.ts';
import { onParkPath, PARK_PATH } from '../../../sim/world/park-paths.ts';
import { onParkGround } from '../../../sim/world/park-grounds.ts';
import { APRON, harborApron, onApron } from './harbor-paving.ts';
import * as THREE from 'three';
import { garageApronDistance } from '../../../sim/world/garage-site.ts';
import { cityLotPaved } from '../../../sim/world/city-lots.ts';
import { groceryLawnCut } from '../../../sim/world/grocery.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { shopPavingHeight } from '../../../sim/world/shopfronts.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { blocksNear, sandStartAt, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';

const VERGE = {
  depth: 1.32, margin: 0.19, radius: 25, refresh: 5, gap: 0.24, maxCount: 3500, bladesAcross: 3, chunk: 16, seed: 6761,
  blades: 19, colours: [0x647639, 0x7d8a4a, 0x637445, 0x8a894a, 0x516337, 0xa5965a],
} as const;

function cluster() {
  const positions: number[] = [], colors: number[] = [];
  const rand = seededRandom(VERGE.seed);
  for (let i = 0; i < VERGE.blades; i++) {
    const a = rand() * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    const spread = rand() * 0.125;
    const x = spread * dx, z = spread * dz;
    const h = 0.044 + rand() * 0.102, r = rand() * 0.006 + 0.002;
    const bend = h * (0.22 + rand() * 0.54);
    const mx = x + bend * dx * 0.34, mz = z + bend * dz * 0.34;
    const left = [x - dz * r, 0, z + dx * r], right = [x + dz * r, 0, z - dx * r];
    const ml = [mx - dz * r * 0.63, h * 0.58, mz + dx * r * 0.63];
    const mr = [mx + dz * r * 0.63, h * 0.58, mz - dx * r * 0.63];
    positions.push(...left, ...right, ...ml, ...ml, ...right, ...mr, ...ml, ...mr, x + bend * dx, h, z + bend * dz);
    const tip = 0.95 + rand() * 0.36;
    for (const k of [0.25, 0.32, 0.77, 0.77, 0.32, 0.85, 0.77, 0.85, tip]) colors.push(k, k, k * 0.88);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function clearGrass(world: World, x: number, z: number) {
  if (houseLotAt(world.houseLots, x, z) || onCornerBed(world, x, z, VERGE.margin) || onGardenPath(world, x, z) || onParkPath(world.trails, x, z, PARK_PATH.shoulder) || onParkGround(world.parkGrounds, x, z, VERGE.margin)) return false;
  if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.09)) return false;
  if (world.grocery && groceryLawnCut(world.grocery, x, z, VERGE.margin)) return false;
  if (cityLotPaved(world.cityLots, x, z, VERGE.margin)) return false;
  if (world.garages.some((g) => Math.abs(g.x - x) < 40 && Math.abs(g.z - z) < 40 && garageApronDistance(g, x, z) < VERGE.margin)) return false;
  if (z >= sandStartAt(world, x) || shopPavingHeight(world, x, z, VERGE.margin) > 0) return false;
  for (const index of blocksNear(world, x, z, APRON.reach + APRON.shoulder + APRON.kerbLap)) {
    const block = world.blocks[index];
    const pad = block && harborApron(world, block);
    if (pad && onApron(pad, x, z)) return false;
    if (block && x >= block.minX - VERGE.margin && x <= block.maxX + VERGE.margin &&
      z >= block.minZ - VERGE.margin && z <= block.maxZ + VERGE.margin) return false;
  }
  return true;
}

export function buildVerge(world: World) {
  const time = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.96 });
  material.customProgramCacheKey = () => 'coastal-margins';
  material.onBeforeCompile = shader => {
    shader.uniforms.uVergeSeconds = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uVergeSeconds;')
      .replace('#include <project_vertex>', `
vec2 root = instanceMatrix[3].xz;
float wind = sin(dot(root, vec2(0.55, 0.29)) - uVergeSeconds * 1.9);
float trim = 1.0 - smoothstep(14.0, ${(VERGE.radius - VERGE.refresh).toFixed(1)}, distance(root, cameraPosition.xz));
transformed.y *= trim;
transformed.xz += vec2(0.82, 0.45) * transformed.y * transformed.y * (1.1 + 0.86 * wind);
#include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= 0.19;
reflectedLight.indirectSpecular *= 0.28;`);
  };
  const mesh = new THREE.InstancedMesh(cluster(), material, VERGE.maxCount);
  receiveBuildingSun(mesh);
  mesh.name = 'Mown street margins';
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  const pose = new THREE.Matrix4(), scale = new THREE.Vector3(), tint = new THREE.Color();
  mesh.setColorAt(0, tint);
  const chunks = world.roads.filter((r) => r.kind === 'street').flatMap((road) => {
    const offset = road.halfWidth + TOWN.sidewalkWidth;
    const step = Math.max(1, Math.round(road.spacing / VERGE.gap));
    return Array.from({ length: Math.ceil(road.samples.length / VERGE.chunk) }, (_, i) => ({
      offset, step, spacing: road.spacing,
      samples: road.samples.slice(i * VERGE.chunk, (i + 1) * VERGE.chunk),
      mask: new Uint8Array(VERGE.chunk * 2 * step * VERGE.bladesAcross),
    }));
  });
  const floor = groundLift('terrain') - 0.006;
  let cx = Infinity, cz = Infinity, quality = 0;
  return {
    mesh,
    update(x: number, z: number, density: number, seconds = 0) {
      time.value = seconds;
      if (density <= 0) {
        mesh.visible = false;
        return;
      }
      mesh.visible = mesh.count > 0;
      if (Math.hypot(cx - x, cz - z) < VERGE.refresh && quality === density) return;
      cx = x;
      cz = z;
      quality = density;
      let count = 0;
      for (const { samples, mask, offset, step, spacing } of chunks) {
        const start = samples[0];
        const maxDist = VERGE.radius + offset + VERGE.depth + spacing * VERGE.chunk;
        if (!start || Math.abs(start.x - x) > maxDist || Math.abs(start.z - z) > maxDist) continue;
        const width = step * VERGE.bladesAcross;
        for (let i = 0; i < samples.length; i++) {
          const p = samples[i];
          if (!p) continue;
          for (const side of [-1, 1]) {
            const across = offset + VERGE.depth * 0.5;
            if (Math.abs(p.x + side * across * p.nx - x) > VERGE.radius + 2 ||
              Math.abs(p.z + side * across * p.nz - z) > VERGE.radius + 2) continue;
            const base = (i * 2 + (side > 0 ? 1 : 0)) * width;
            const rand = seededRandom(VERGE.seed ^ Math.round(p.x * 32749 + p.z * 7177) ^ side);
            const height = 0.72 + 0.23 * Math.sin(p.x * 1.1 + p.z * 1.53);
            for (let j = 0; j < width; j++) {
              const along = (rand() - 0.5) * spacing;
              const out = side * (offset + VERGE.margin + rand() * VERGE.depth);
              const px = p.x + out * p.nx + along * p.tx, pz = p.z + out * p.nz + along * p.tz;
              const yaw = rand() * Math.PI * 2, h = height * (0.66 + 0.82 * rand());
              const paint = VERGE.colours[Math.floor(rand() * VERGE.colours.length)];
              if (rand() > density || (px - x) ** 2 + (pz - z) ** 2 > VERGE.radius ** 2 || count >= VERGE.maxCount) continue;
              if (!mask[base + j]) mask[base + j] = clearGrass(world, px, pz) ? 1 : 2;
              if (mask[base + j] !== 1) continue;
              pose.makeRotationY(yaw).scale(scale.set(1, h, 1)).setPosition(px, floor, pz);
              mesh.setMatrixAt(count, pose);
              mesh.setColorAt(count++, tint.set(paint ?? 0x80944c));
            }
          }
        }
      }
      mesh.count = count;
      mesh.visible = density > 0 && count > 0;
      if (count > 0) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
        mesh.computeBoundingSphere();
        if (mesh.boundingSphere) mesh.boundingSphere.radius += 1;
      }
    },
    dispose() {
      mesh.dispose();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
