import * as THREE from 'three';
import { seededRandom } from '../random.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import type { HomeLayout } from '../../../sim/world/home-layout.ts';
import { porchLayout } from '../../../sim/world/porches.ts';

const GARDEN = {
  seed: 38462, branches: 14, leaves: 5, spin: 2.399963,
  base: 0x394123, tip: 0x779041, shade: 0x2c4124, flower: 0xf84272, stem: 0x644632,
  vines: 9, maxClusters: 3, planterSpacing: 0.42, flowerRadius: 0.053, vineClearance: 0.31, wind: 0.025,
} as const;

export function gardenGeometry(): THREE.BufferGeometry {
  const random = seededRandom(GARDEN.seed);
  const p: number[] = [], colour: number[] = [];
  const vertex = (v: THREE.Vector3, c: THREE.Color, light: number) => {
    p.push(v.x, v.y, v.z);
    colour.push(c.r * light, c.g * light, c.b * light);
  };
  const blade = (root: THREE.Vector3, a: number, length: number, width: number, drop: number, c: THREE.Color) => {
    const dx = Math.cos(a) * length, dz = Math.sin(a) * length;
    const vein = root.clone().add(new THREE.Vector3(dx * 0.48, drop * 0.48 + width * 0.37, dz * 0.48));
    const tip = root.clone().add(new THREE.Vector3(dx, drop, dz));
    for (const side of [-1, 1]) {
      const wing = vein.clone().add(new THREE.Vector3(-Math.sin(a) * width * side, -width * 0.32, Math.cos(a) * width * side));
      const low = side > 0 ? root : tip, high = side > 0 ? tip : root;
      vertex(low, c, side > 0 ? 0.47 : 1.23); vertex(wing, c, 0.86); vertex(vein, c, 1.1);
      vertex(vein, c, 1.1); vertex(wing, c, 0.86); vertex(high, c, side > 0 ? 1.23 : 0.47);
    }
  };
  const stem = new THREE.Color(GARDEN.stem);
  for (let i = 0; i < GARDEN.branches; i++) {
    const angle = i * GARDEN.spin, reach = Math.sqrt(random()) * 0.44;
    const height = 0.43 + random() * 0.52 - reach * 0.38;
    const end = new THREE.Vector3(reach * Math.cos(angle), height, reach * Math.sin(angle));
    const start = new THREE.Vector3(end.x * 0.32, -0.026, end.z * 0.32);
    const side = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(0.012);
    vertex(start.clone().add(side), stem, 0.75); vertex(start.clone().sub(side), stem, 0.75); vertex(end, stem, 1);
    for (let j = 0; j < GARDEN.leaves; j++) {
      const t = 0.22 + 0.76 * j / (GARDEN.leaves - 1);
      const leaf = new THREE.Color(t < 0.55 ? GARDEN.base : GARDEN.shade).lerp(new THREE.Color(GARDEN.tip), random() * t);
      blade(start.clone().lerp(end, t), angle + 0.9 * (j % 2 ? -1 : 1), 0.14 + random() * 0.105, 0.082, Math.max(-0.025 - start.y - (height - start.y) * t, random() * 0.32 - 0.14), leaf);
    }
    if (i % 3 === 0) {
      const bloom = new THREE.Color(GARDEN.flower);
      for (let k = 0; k < 4; k++) blade(end, k * Math.PI / 2 + angle, 0.084, GARDEN.flowerRadius, random() * 0.098, bloom);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function gardenMaterial(clock: THREE.IUniform<number>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.86 });
  material.customProgramCacheKey = () => 'coastal-vines';
  material.onBeforeCompile = shader => {
    shader.uniforms.uGardenTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uGardenTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vec2 anchor = instanceMatrix[3].xz;
float cluster = fract(dot(anchor, vec2(0.527, 0.251)));
float sway = dot(anchor, vec2(0.92, 0.48)) + uGardenTime * 1.38;
transformed.xz += vec2(sin(sway + position.z), cos(1.31 * sway)) * ${GARDEN.wind} * max(position.y, 0.0);
if (color.r > color.g * 2.0 && color.b > color.g) {
  if (cluster < 0.43) vColor.rgb = vec3(0.054, 0.138, 0.031);
  else if (cluster > 0.80) vColor.rgb = vec3(0.95, 0.69, 0.33);
}
#endif`);
  };
  return material;
}

export function porchVines(plan: HomeLayout, form: number): ArchitecturePart[] {
  const { supports, top, stand, floor, entry, opening } = porchLayout(plan, form);
  const c = Math.cos(plan.yaw), s = Math.sin(plan.yaw);
  const random = seededRandom(Math.round(plan.x * 659 + plan.z * 563));
  const both = random() < 0.34;
  const chosen = random() < 0.5 ? -1 : 1;
  const vines: ArchitecturePart[] = [];
  for (const { side, post } of supports) {
    if (!both && side !== chosen) continue;
    const count = GARDEN.vines - Math.floor(random() * 3);
    const growth = both && side !== chosen ? 0.60 + random() * 0.35 : 1;
    for (let i = 0; i < count; i++) {
      const t = i * growth / count, a = i * 1.65;
      const u = post.u + side * (0.08 + 0.09 * Math.sin(a));
      if (Math.abs(u - entry) < opening / 2 + GARDEN.vineClearance) continue;
      const v = plan.depth / 2 + stand + 0.08 + 0.06 * Math.cos(a);
      const y = floor + (top - floor - 0.27) * t;
      const width = 0.29 + random() * 0.19;
      vines.push({ kind: 'garden', x: plan.x + u * c + v * s, z: plan.z - u * s + v * c,
        yaw: plan.yaw + a, y, size: [width, 0.54, width], tint: 0xffffff });
    }
  }
  return vines;
}

export function displayGarden(parts: ArchitecturePart[], plan: HomeLayout | undefined, form: number): ArchitecturePart[] {
  const display = parts.flatMap((piece): ArchitecturePart | ArchitecturePart[] => {
    if (!piece.planted) return piece;
    const [w, h, d] = piece.size;
    const count = Math.min(GARDEN.maxClusters, Math.ceil(w / GARDEN.planterSpacing));
    const span = w / count;
    return Array.from({ length: count }, (_, i): ArchitecturePart => {
      const offset = span * (i - (count - 1) / 2);
      const scale = 1 + 0.19 * Math.cos(piece.x + piece.z + i * GARDEN.spin);
      return {
        ...piece, kind: 'garden', y: piece.y - h / 2, yaw: piece.yaw + i * Math.PI,
        x: piece.x + offset * Math.cos(piece.yaw), z: piece.z - offset * Math.sin(piece.yaw),
        size: [span * 1.22, h * 1.65 * scale, d * 1.33], tint: 0xffffff,
      };
    });
  });
  if (plan) display.push(...porchVines(plan, form));
  return display;
}
