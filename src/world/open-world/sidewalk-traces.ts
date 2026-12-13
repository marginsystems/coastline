import * as THREE from 'three';
import { between, seededRandom } from '../random.ts';

const TRACES = {
  seed: 71419,
  squareMetresPerMark: 36,
  paperShare: 0.095,
  lift: 0.0015,
  minimumUp: 0.998,
  gumRadius: [0.013, 0.031],
  paperRadius: [0.035, 0.087],
  gum: [0x807c76, 0xaca59a, 0x6e6964],
  paper: [0xc1b9a2, 0xbac1be, 0xb39e82],
  fade: [16, 39],
  gumOutline: [[-0.94, -0.28], [-0.4, -0.71], [0.65, -0.55], [1, 0.12], [0.43, 0.68], [-0.55, 0.5]],
  paperOutline: [[-1, -0.58], [0.9, -0.64], [1, 0.55], [-0.76, 0.68]],
} as const;

export function sidewalkTraces(walks: readonly THREE.BufferGeometry[]): THREE.Mesh {
  const random = seededRandom(TRACES.seed);
  const xyz: number[] = [], colours: number[] = [], centres: number[] = [];
  const tint = new THREE.Color();
  for (const walk of walks) {
    const positions = walk.getAttribute('position'), index = walk.index;
    if (!index) continue;
    const pos = positions.array;
    const idx = index.array;
    const count = index.count;
    for (let i = 0; i < count; i += 3) {
      const ia = (idx[i] ?? 0) * 3;
      const ib = (idx[i + 1] ?? 0) * 3;
      const ic = (idx[i + 2] ?? 0) * 3;
      const ax = pos[ia] ?? 0, ay = pos[ia + 1] ?? 0, az = pos[ia + 2] ?? 0;
      const bx = (pos[ib] ?? 0) - ax, by = (pos[ib + 1] ?? 0) - ay, bz = (pos[ib + 2] ?? 0) - az;
      const cx = (pos[ic] ?? 0) - ax, cy = (pos[ic + 1] ?? 0) - ay, cz = (pos[ic + 2] ?? 0) - az;
      const nx = by * cz - bz * cy;
      const ny = bz * cx - bx * cz;
      const nz = bx * cy - by * cx;
      const len = Math.hypot(nx, ny, nz);
      if (len === 0) continue;
      const invLen = 1 / len;
      const nny = ny * invLen;
      if (nny < TRACES.minimumUp || random() >= (len * 0.5) / TRACES.squareMetresPerMark) continue;
      const nnx = nx * invLen, nnz = nz * invLen;
      const u = between(random, 0.18, 0.56), v = between(random, 0.16, 0.82 - u);
      const centreX = ax + bx * u + cx * v;
      const centreY = ay + by * u + cy * v + TRACES.lift;
      const centreZ = az + bz * u + cz * v;
      const paper = random() < TRACES.paperShare;
      const palette = paper ? TRACES.paper : TRACES.gum;
      tint.setHex(palette[Math.floor(random() * palette.length)] ?? palette[0]);
      const radius = paper ? between(random, ...TRACES.paperRadius) : between(random, ...TRACES.gumRadius);
      const angle = random() * Math.PI * 2, cs = Math.cos(angle), sn = Math.sin(angle);
      const outline = paper ? TRACES.paperOutline : TRACES.gumOutline;
      const vertex = (x: number, z: number, fold: number, shade: number): void => {
        const dx = (cs * x - sn * z) * radius, dz = (sn * x + cs * z) * radius;
        xyz.push(centreX + dx, centreY - (dx * nnx + dz * nnz) / nny + fold * radius, centreZ + dz);
        colours.push(tint.r * shade, tint.g * shade, tint.b * shade);
        centres.push(centreX, centreY, centreZ);
      };
      for (const [j, p] of outline.entries()) {
        const next = outline[(j + 1) % outline.length];
        if (!next) continue;
        const shade = paper && j % 2 ? 0.8 : 1;
        vertex(0, 0, paper ? 0.15 : 0, shade);
        vertex(next[0], next[1], 0, shade);
        vertex(p[0], p[1], 0, shade);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('aTraceCentre', new THREE.Float32BufferAttribute(centres, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTraceCentre;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float fade = smoothstep(${TRACES.fade[0]}.0, ${TRACES.fade[1]}.0, length((modelViewMatrix * vec4(aTraceCentre, 1.0)).xyz));
transformed = mix(transformed, aTraceCentre, fade);`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Weathered gum and folded paper';
  mesh.receiveShadow = true;
  return mesh;
}
