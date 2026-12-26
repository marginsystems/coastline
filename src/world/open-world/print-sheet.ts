import * as THREE from 'three';

export type SheetRect = readonly [x: number, y: number, width: number, height: number];

export interface SheetPrint {
  readonly rect: SheetRect;
  readonly at: readonly [u: number, y: number, v: number];
  readonly width: number;
  readonly yaw?: number;
  readonly flat?: boolean;
}

export function sheetGeometry([sheetWidth, sheetHeight]: readonly [number, number], inset: number, prints: readonly SheetPrint[]): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const { rect: [x0, y0, w, h], at: [u, y, v], width, yaw = 0, flat = false } of prints) {
    const tall = width * h / w, first = positions.length / 3, cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const across = (s - 0.5) * width, up = (t - 0.5) * tall, away = flat ? up : 0;
      positions.push(u + across * cos - away * sin, y + (flat ? 0 : up), v - across * sin - away * cos);
      if (flat) normals.push(0, 1, 0);
      else normals.push(sin, 0, cos);
      uvs.push((x0 + inset + s * (w - 2 * inset)) / sheetWidth, 1 - (y0 + inset + (1 - t) * (h - 2 * inset)) / sheetHeight);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}
