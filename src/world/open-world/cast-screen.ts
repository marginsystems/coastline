import * as THREE from 'three';

const CAST = {
  across: 3, high: 6, roughness: 0.89,
  face: 0.5, rim: 0.46, chamfer: 0.31, depth: -0.41, rear: -0.50,
  throat: 0.42, narrow: 0.165, sink: 0.73, seam: 0.033, shade: 0.12,
  variations: [0.90, 0.99, 0.92, 0.94, 0.85, 0.82, 0.95],
  edgeTint: [1, 0.96, 0.90], light: 0.84, underside: 0.40, rimLight: 0.71, grout: 0.44,
} as const;

type Point = readonly [number, number, number];

export function screenFinish() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: CAST.roughness });
}

export function castScreen() {
  const positions: number[] = [], colours: number[] = [];
  const quad = (a: Point, b: Point, c: Point, d: Point, outer: number, inner: number) => {
    for (const p of [a, b, c, a, c, d]) {
      positions.push(...p);
      const tone = p === a || p === b ? outer : inner;
      for (const tint of CAST.edgeTint) colours.push(tint * tone);
    }
  };
  const { across, high, rim, face, throat, narrow, depth, rear, shade, variations } = CAST;
  const step = Math.PI / 4;
  const square = (i: number, r: number): [number, number] =>
    [Math.round(Math.cos(i * step)) * r, Math.round(Math.sin(i * step)) * r];
  for (let j = 0; j < high; j++) {
    for (let i = 0; i < across; i++) {
      const tone = variations[(i + j * across) % variations.length] ?? 1;
      const vertex = (p: [number, number], z: number): Point =>
        [(i + 0.5 + p[0]) / across - 0.5, (j + 0.5 + p[1]) / high - 0.5, z];
      const ring = (k: number) => {
        const r = k % 2 === 0 ? throat : narrow;
        return [
          vertex(square(k, face), rear),
          vertex(square(k, face), CAST.chamfer),
          vertex(square(k, face - CAST.seam), rim),
          vertex(square(k, r), face),
          vertex(square(k, r * CAST.sink), depth),
        ] as const;
      };
      for (let k = 0; k < 8; k++) {
        const a = ring(k), b = ring(k + 1);
        const edge = k % 2 === 0 ? (k + 7) % 8 : k;
        const border = edge === 1 ? j === high - 1 : edge === 3 ? i === 0 : edge === 5 ? j === 0 : i === across - 1;
        if (border) quad(a[0], b[0], b[1], a[1], shade, CAST.rimLight);
        quad(a[1], b[1], b[2], a[2], CAST.grout, tone);
        quad(a[2], b[2], b[3], a[3], tone, tone * CAST.rimLight);
        quad(a[3], b[3], b[4], a[4], tone * (k < 4 ? CAST.underside : CAST.light), shade);
        const centre = vertex([0, 0], depth);
        positions.push(...a[4], ...b[4], ...centre);
        for (let n = 0; n < 3; n++) for (const tint of CAST.edgeTint) colours.push(tint * shade);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}
