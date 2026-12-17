import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { pieceWriter, type ArchitecturePart } from './town-architecture.ts';

test('packed building details retain transforms and tints when reused at different offsets', () => {
  const parts: ArchitecturePart[] = [
    { kind: 'wall', x: 2, y: 4, z: 1, yaw: 0.6, size: [3, 8, 1], tint: 0x113355 },
    { kind: 'roof', x: -1, y: 8, z: 2, yaw: -0.7, pitch: 0.2, size: [4, 1, 3], tint: 0xbbaa66 },
  ];
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  const { pack, write } = pieceWriter();
  const data = pack(parts);
  for (const offset of [2, 0]) write(mesh, offset, data);
  assert.ok(mesh.instanceColor);
  const matrices: number[] = [], colors: number[] = [];
  for (const part of [...parts, ...parts]) {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(part.x, part.y, part.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(part.pitch ?? 0, part.yaw, 0, 'YXZ')),
      new THREE.Vector3(...part.size),
    );
    matrices.push(...matrix.elements);
    colors.push(...new THREE.Color(part.tint).toArray());
  }
  assert.deepEqual(mesh.instanceMatrix.array, new Float32Array(matrices));
  assert.deepEqual(mesh.instanceColor.array, new Float32Array(colors));
});
