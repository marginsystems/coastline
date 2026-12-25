import * as THREE from 'three';
import type { GardenPad } from '../../../sim/world/neighborhoods.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { fanned } from './polygon-cut.ts';

export type Plane = { readonly positions: number[]; readonly uvs: number[]; readonly colours: number[] };

export const plane = (): Plane => ({ positions: [], uvs: [], colours: [] });

export function layFlat(target: Plane, corners: readonly (readonly [number, number])[], tint: THREE.Color, metres: number): void {
  for (const [x, z] of fanned(corners).flat()) {
    target.positions.push(x, 0, z);
    target.uvs.push(x / metres, -z / metres);
    target.colours.push(tint.r, tint.g, tint.b);
  }
}

export function padCorners({ x, z, yaw, width, length }: GardenPad, grow = 0): readonly (readonly [number, number])[] {
  const c = Math.cos(yaw), s = Math.sin(yaw), u = width / 2 + grow, v = length / 2 + grow;
  return ([[-u, v], [u, v], [u, -v], [-u, -v]] as const).map(([p, q]) => [x + p * c + q * s, z - p * s + q * c]);
}

export function sheet({ positions, uvs, colours }: Plane, material: THREE.Material, lift: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.translate(0, lift, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}
