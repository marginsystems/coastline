import * as THREE from 'three';
import type { Rect } from '../../../sim/world/grocery-store.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';

export type Span = readonly [minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number];

export interface Quad {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly length: number;
}

export function spanMesh(spans: readonly Span[], material: THREE.Material, name: string): THREE.InstancedMesh {
  const placements: BoxPlacement[] = spans.map(([minX, maxX, minY, maxY, minZ, maxZ]) => ({
    x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2, yaw: 0, size: [maxX - minX, maxY - minY, maxZ - minZ],
  }));
  const mesh = boxes(placements, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

export function placedMesh(placements: readonly BoxPlacement[], material: THREE.Material, name: string): THREE.InstancedMesh {
  const mesh = boxes(placements, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function quadGeometry(corners: readonly (readonly [number, number, number, number, number])[][]): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const quad of corners) {
    const base = positions.length / 3;
    for (const [x, y, z, u, v] of quad) {
      positions.push(x, y, z);
      uvs.push(u, v);
    }
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function flatRects(rects: readonly Rect[], y: number, tile: number): THREE.BufferGeometry {
  return quadGeometry(rects.map(({ minX, maxX, minZ, maxZ }) => [
    [minX, y, minZ, minX / tile, minZ / tile], [maxX, y, minZ, maxX / tile, minZ / tile],
    [maxX, y, maxZ, maxX / tile, maxZ / tile], [minX, y, maxZ, minX / tile, maxZ / tile],
  ]));
}

export function slopedRect(rect: Rect, yAt: (x: number, z: number) => number, tile: number): THREE.BufferGeometry {
  const { minX, maxX, minZ, maxZ } = rect;
  return quadGeometry([[
    [minX, yAt(minX, minZ), minZ, minX / tile, minZ / tile], [maxX, yAt(maxX, minZ), minZ, maxX / tile, minZ / tile],
    [maxX, yAt(maxX, maxZ), maxZ, maxX / tile, maxZ / tile], [minX, yAt(minX, maxZ), maxZ, minX / tile, maxZ / tile],
  ]]);
}

export function decals(quads: readonly Quad[], y: number): THREE.BufferGeometry {
  return quadGeometry(quads.map(({ x, z, yaw, width, length }) => {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const at = (u: number, v: number): [number, number, number, number, number] => {
      const lx = (u - 0.5) * width, lz = (v - 0.5) * length;
      return [x + lx * c + lz * s, y, z - lx * s + lz * c, u, 1 - v];
    };
    return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
  }));
}

export function canvasTexture(width: number, height: number, draw: (paint: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const paint = canvas.getContext('2d');
  if (paint) draw(paint);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
