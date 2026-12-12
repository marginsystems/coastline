import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const AGAVE = {
  goldenAngle: 2.399963, seed: 541, rows: 5, blades: 39,
  palette: [0x8ba880, 0x7da08b, 0x91a572, 0xb6bc8c, 0x749480],
  rib: 0xc8c897, sun: 0xe8d48b, dry: 0xac7547,
} as const;

export function coastalRosette() {
  const r = seededRandom(AGAVE.seed);
  const vertices: number[] = [], colours: number[] = [], indices: number[] = [];
  const edge = new THREE.Color(AGAVE.rib), sun = new THREE.Color(AGAVE.sun);
  for (let leaf = 0; leaf < AGAVE.blades; leaf++) {
    const rank = leaf / AGAVE.blades;
    const angle = leaf * AGAVE.goldenAngle + r() * 0.28;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const radius = (0.11 + rank * 0.39) * (0.78 + r() * 0.22);
    const up = (0.99 - rank * 0.76) * (0.88 + r() * 0.14);
    const twist = (r() - 0.5) * 0.2;
    const span = 0.032 + 0.037 * r();
    const tint = new THREE.Color(rank > 0.84 && r() < 0.4 ? AGAVE.dry : AGAVE.palette[leaf % AGAVE.palette.length]);
    for (let row = 0; row <= AGAVE.rows; row++) {
      const t = row / AGAVE.rows;
      const along = radius * (0.12 + 0.88 * t ** 1.42);
      const width = span * (0.59 + t) * (1 - t ** 2.15) + 0.0007;
      const y = t * up + rank * Math.sin(t * Math.PI) * 0.17;
      for (const side of [-1, 0, 1]) {
        const band = width * side + t * t * twist;
        const i = vertices.length / 3;
        vertices.push(dx * along - dz * band, y + Math.abs(side) * width * 0.52, dz * along + dx * band);
        const colour = tint.clone().lerp(edge, side ? 0.21 : 0).lerp(sun, 0.32 * t ** 7).multiplyScalar((side ? 1 : 0.73) * (0.16 + 0.98 * t));
        colours.push(colour.r, colour.g, colour.b);
        if (row && side > -1) indices.push(i - 4, i - 3, i, i - 4, i, i - 1);
      }
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  shape.setIndex(indices);
  shape.computeVertexNormals();
  return shape;
}
