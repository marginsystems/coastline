import * as THREE from 'three';
import { contourGeometry } from '../../render/contour.ts';
import { groundLift } from '../ground-layers.ts';
import { MEADOW_GROUND } from './meadow-ground.ts';
import { planarHillUvs } from './hill-terrain.ts';

export const MEADOW_FIELD = { columnsPerCell: 8, tolerance: 0.015 } as const;

export interface FieldEdge {
  readonly x: number;
  readonly z: number;
}

export function meadowField(inland: number, coast: readonly FieldEdge[]): THREE.BufferGeometry {
  const first = coast[0], second = coast[1];
  if (!first || !second) throw new Error('A meadow needs a coast');
  const stride = MEADOW_FIELD.columnsPerCell, cell = (second.x - first.x) * stride;
  const rows = Math.max(1, Math.floor((Math.min(...coast.map(({ z }) => z)) - inland) / cell - 1));
  const cells = Math.ceil((coast.length - 1) / stride);
  const positions: number[] = [], indices: number[] = [];
  const add = (x: number, z: number): number => positions.push(x, groundLift('terrain'), z) / 3 - 1;
  const lattice = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: cells + 1 }, (_, i) =>
    add(coast[Math.min(i * stride, coast.length - 1)]?.x ?? first.x, inland + row * cell)));
  const seam = coast.map(({ x }) => add(x, inland + (rows + 1) * cell));
  const shore = coast.map(({ x, z }) => add(x, z));
  const quad = (a: number | undefined, b: number | undefined, c: number | undefined, d: number | undefined): void => {
    if (a === undefined || b === undefined || c === undefined || d === undefined) throw new Error('The meadow lattice has a hole');
    indices.push(a, b, c, b, d, c);
  };
  for (let row = 0; row < rows; row++) for (let i = 0; i < cells; i++) {
    quad(lattice[row]?.[i], lattice[row + 1]?.[i], lattice[row]?.[i + 1], lattice[row + 1]?.[i + 1]);
  }
  for (let i = 0; i < cells; i++) {
    const left = lattice[rows]?.[i], right = lattice[rows]?.[i + 1];
    const run = seam.slice(i * stride, (i + 1) * stride + 1), middle = Math.floor(run.length / 2);
    if (left === undefined || right === undefined) throw new Error('The meadow lattice has a hole');
    run.forEach((at, k) => {
      const next = run[k + 1];
      if (k === middle) indices.push(left, at, right);
      if (next !== undefined) indices.push(k < middle ? left : right, at, next);
    });
  }
  for (let i = 0; i < coast.length - 1; i++) quad(seam[i], shore[i], seam[i + 1], shore[i + 1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  contourGeometry(geometry, null, MEADOW_FIELD.tolerance);
  planarHillUvs(geometry, MEADOW_GROUND.tileMetres);
  return geometry;
}
