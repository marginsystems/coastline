import * as THREE from 'three';
import { seededRandom } from '../random.ts';
import { inRampApproach, plantingGrade } from '../../../sim/world/town-planting.ts';
import { groundHeight, type World } from '../../../sim/world/world.ts';
import { groundLift } from '../ground-layers.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import { clearGrass } from './grass-verge.ts';

const BED = {
  seed: 7155, refresh: 7, end: 85, fadeStart: 58, budget: 1080, sink: 0.008,
  clearance: 0.79, crown: 24, angle: 2.4, spire: 11, stemRadius: 0.012,
  live: [0x487261, 0x72874d, 0x7d956b, 0x536d45], skirt: 0x95734b, bloom: 0xf66a28, tip: 0xffc74d,
} as const;

export function coastalRosette() {
  const random = seededRandom(BED.seed);
  const position: number[] = [], colours: number[] = [];
  type Point = [number, number, number];
  const triangle = (a: Point, b: Point, c: Point, tint: number, start: number, end: number) => {
    position.push(...a, ...b, ...c);
    const paint = new THREE.Color(tint);
    for (const t of [start, (start + end) / 2, end]) colours.push(paint.r * t, paint.g * t, paint.b * t);
  };
  for (let i = 0; i < BED.crown; i++) {
    const a = i * BED.angle, dx = Math.cos(a), dz = Math.sin(a);
    const t = i / BED.crown, reach = (0.45 + random() * 0.18) * (1 - t * 0.76);
    const width = 0.034 + 0.048 * random(), high = 0.075 + t * (0.47 + 0.23 * random());
    const point = (s: number, y: number, r = 0): Point => [s * dx - r * dz, y, s * dz + r * dx];
    const tip = point(reach, high), ridge = point(reach * 0.45, high * 0.65 + 0.026);
    const root = point(0.06, 0);
    const tint = i < 4 ? BED.skirt : BED.live[i % BED.live.length] ?? BED.skirt;
    for (const side of [-1, 1]) {
      const edge = point(reach * 0.41, ridge[1] + width * 0.51, side * width);
      triangle(root, edge, ridge, tint, 0.20, 0.84);
      triangle(ridge, edge, tip, tint, 0.84, 1.37);
    }
  }
  for (let i = 0; i < BED.crown; i++) {
    const a = random() * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    const reach = 0.32 + random() * 0.31;
    const height = 0.21 + random() * 0.44;
    const low: Point = [dx * 0.21, 0, dz * 0.21];
    const point = (side: number): Point => [dx * reach * 0.63 + dz * side, height * 0.74, dz * reach * 0.63 - dx * side];
    const green = i % 4 === 0 ? 0xab964d : 0x899547;
    triangle(low, point(-0.016), point(0.016), green, 0.32, 0.87);
    triangle(point(-0.016), point(0.016), [dx * reach, height, dz * reach], green, 0.8, 1.24);
  }
  const base = position.length / 3;
  for (const sign of [-1, 1]) {
    const x = sign * 0.031, height = sign > 0 ? 1.21 : 0.98;
    const pt = (h: number, w: number, z: number): Point => [x * (1 + 3 * h) + w, h, z];
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      const p = (h: number, angle: number) => pt(h, Math.sin(angle) * BED.stemRadius, Math.cos(angle) * BED.stemRadius);
      const b = a + Math.PI * 2 / 3;
      triangle(p(0.14, a), p(height, a), p(0.14, b), 0x96a14e, 0.45, 1);
      triangle(p(height, a), p(height, b), p(0.14, b), 0x96a14e, 1, 0.45);
    }
    for (let k = 0; k < BED.spire; k++) {
      const f = k / BED.spire, root = height - (1 - f) * 0.265;
      const a = k * BED.angle, w = 0.078 - 0.043 * f;
      const x = Math.sin(a) * w, z = Math.cos(a) * w;
      const end = pt(root - 0.048 + f * 0.10, x, z);
      const shade = f > 0.72 ? BED.tip : BED.bloom;
      triangle(pt(root, 0, 0), pt(root - 0.022, x - z * 0.37, z + x * 0.37), end, shade, 0.53, 1);
      triangle(pt(root, 0, 0), end, pt(root + 0.023, x + z * 0.37, z - x * 0.37), shade, 0.72, 1);
    }
  }
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  mesh.setAttribute('spike', new THREE.Float32BufferAttribute(new Float32Array(position.length / 3).fill(1, base), 1));
  mesh.computeVertexNormals();
  return mesh;
}

type Panel = World['scenery']['sidewalk']['street']['fencePosts'][number];

export function flowerPatch(world: World, panel: Panel) {
  const rand = seededRandom((panel.x * 761 + panel.z * 523) ^ BED.seed);
  const shoots: THREE.Matrix4[] = [];
  if (rand() < 0.20) return shoots;
  const nx = Math.cos(panel.yaw), nz = -Math.sin(panel.yaw);
  const side = clearGrass(world, panel.x + nx * 1.12, panel.z + nz * 1.12) ? 1 : -1;
  const count = 5 + Math.floor(rand() * 4);
  for (let k = 0; k < count; k++) {
    const d = side * (0.97 + rand() * 1.63);
    const u = (k / count - 0.41) * panel.span + (rand() - 0.5) * 0.45;
    const x = panel.x + d * nx - u * nz, z = panel.z + d * nz + u * nx;
    const width = 0.68 + rand() * 0.40, h = width * (0.77 + rand() * 0.57);
    const yaw = rand() * 2 * Math.PI;
    if (inRampApproach(world, x, z) || groundHeight(world, x, z) > 0 || plantingGrade(world, x, z) > 0) continue;
    let clear = clearGrass(world, x, z);
    for (let i = 0; clear && i < 8; i++) {
      const a = i * Math.PI / 4;
      clear = clearGrass(world, x + Math.cos(a) * BED.clearance, z + Math.sin(a) * BED.clearance);
    }
    if (!clear) continue;
    const at = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(width, h, width));
    shoots.push(at.setPosition(x, groundLift('terrain') - BED.sink, z));
  }
  return shoots;
}

export function roadsideBlooms(world: World) {
  const time = { value: 0 }, focus = { value: new THREE.Vector2() };
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.77 });
  material.customProgramCacheKey = () => 'aloe';
  material.onBeforeCompile = shader => {
    shader.uniforms.uAloeTime = time;
    shader.uniforms.uAloeFocus = focus;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uAloeTime;\nuniform vec2 uAloeFocus;\nattribute float spike;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec2 root = instanceMatrix[3].xz;
float heat = fract(dot(root, vec2(1.335, 5.921)));
float nearPlant = 1.0 - smoothstep(${BED.fadeStart}.0, ${BED.end}.0, distance(root, uAloeFocus));
float sway = sin(uAloeTime * 1.7 + dot(root, vec2(0.67, 0.35)));
transformed.xz += vec2(0.024, -0.014) * position.y * position.y * sway;
if (spike > 0.5 && heat < 0.68) transformed = vec3(0.0);
#ifdef USE_COLOR
if (spike > 0.5) {
  vColor.rgb *= mix(vec3(1.0, 0.68, 0.64), vec3(1.0, 1.38, 0.82), heat);
} else {
  vColor.rgb *= mix(vec3(0.76, 0.97, 1.32), vec3(1.40, 1.15, 0.69), heat);
}
#endif
transformed *= nearPlant;`);
  };
  const mesh = new THREE.InstancedMesh(coastalRosette(), material, BED.budget);
  mesh.name = 'Roadside aloe';
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.count = 0;
  mesh.receiveShadow = mesh.castShadow = true;
  limitShadowTail(mesh, SHADOW_TAIL.prop);
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = material.onBeforeCompile;
  depth.customProgramCacheKey = () => 'aloe-depth';
  mesh.customDepthMaterial = depth;
  receiveBuildingSun(mesh);
  const cache = new Map<Panel, THREE.Matrix4[]>();
  const collected: { readonly at: THREE.Matrix4; readonly key: number }[] = [];
  let lastX = Infinity, lastZ = Infinity;
  return {
    mesh,
    update(x: number, z: number, density: number, seconds: number) {
      time.value = seconds;
      focus.value.set(x, z);
      if (density <= 0) {
        mesh.visible = false;
        return;
      }
      mesh.visible = mesh.count > 0;
      if (Math.hypot(lastX - x, lastZ - z) < BED.refresh) return;
      lastX = x;
      lastZ = z;
      collected.length = 0;
      for (const panel of world.scenery.sidewalk.street.fencePosts) {
        if ((x - panel.x) ** 2 + (z - panel.z) ** 2 > (BED.end + BED.refresh + 6) ** 2) continue;
        let bed = cache.get(panel);
        if (!bed) {
          bed = flowerPatch(world, panel);
          cache.set(panel, bed);
        }
        for (const at of bed) {
          const e = at.elements;
          collected.push({ at, key: shadowDistance((e[12] ?? 0) - x, e[13] ?? 0, (e[14] ?? 0) - z) });
        }
      }
      collected.sort((a, b) => a.key - b.key);
      const count = Math.min(collected.length, BED.budget);
      for (let i = 0; i < count; i++) {
        const item = collected[i];
        if (item) mesh.setMatrixAt(i, item.at);
      }
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    },
    dispose() {
      mesh.dispose();
      mesh.geometry.dispose();
      material.dispose();
      depth.dispose();
    },
  };
}
