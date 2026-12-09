import * as THREE from 'three';
import { between, seededRandom } from '../random.ts';

const TRACES = {
  seed: 71419,
  squareMetresPerMark: 36,
  paperShare: 0.095,
  minimumUp: 0.998,
  lift: 0.0015,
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
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const centre = new THREE.Vector3(), normal = new THREE.Vector3(), tint = new THREE.Color();
  for (const walk of walks) {
    const positions = walk.getAttribute('position'), index = walk.index;
    if (!index) continue;
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(positions, index.getX(i));
      b.fromBufferAttribute(positions, index.getX(i + 1)).sub(a);
      c.fromBufferAttribute(positions, index.getX(i + 2)).sub(a);
      normal.crossVectors(b, c);
      const area = normal.length() * 0.5;
      if (normal.normalize().y < TRACES.minimumUp || random() >= area / TRACES.squareMetresPerMark) continue;
      const u = between(random, 0.18, 0.56), v = between(random, 0.16, 0.82 - u);
      centre.copy(a).addScaledVector(b, u).addScaledVector(c, v);
      centre.y += TRACES.lift;
      const paper = random() < TRACES.paperShare;
      const palette = paper ? TRACES.paper : TRACES.gum;
      tint.setHex(palette[Math.floor(random() * palette.length)] ?? palette[0]);
      const radius = paper ? between(random, ...TRACES.paperRadius) : between(random, ...TRACES.gumRadius);
      const angle = random() * Math.PI * 2, cs = Math.cos(angle), sn = Math.sin(angle);
      const outline = paper ? TRACES.paperOutline : TRACES.gumOutline;
      const vertex = (x: number, z: number, fold: number, shade: number): void => {
        const dx = (cs * x - sn * z) * radius, dz = (sn * x + cs * z) * radius;
        xyz.push(centre.x + dx, centre.y - (dx * normal.x + dz * normal.z) / normal.y + fold * radius, centre.z + dz);
        colours.push(tint.r * shade, tint.g * shade, tint.b * shade);
        centres.push(centre.x, centre.y, centre.z);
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
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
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
