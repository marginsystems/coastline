import * as THREE from 'three';
import type { GlassImpact } from '../../../sim/world/storefront.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { seededRandom } from '../random.ts';

const SHARD = {
  count: 36,
  seconds: 1.04,
  maxInwardSpeed: 15,
  contactPull: 0.23,
  lateralPull: 0.23,
  depthSpeed: 0.21,
  gravity: 11,
  spinYShare: 0.6,
  yawStep: 0.74,
  heightBase: 0.25,
  heightRange: 0.72,
  lateralSpread: 4.1,
  lift: 2.15,
  depthBase: 0.5,
  depthRange: 3.1,
  sizeBase: 0.105,
  sizeRange: 0.26,
  spinBase: 6,
  spinRange: 13,
  triangle: [-0.5, -0.35, 0, 0.48, -0.18, 0, -0.07, 0.58, 0],
  colour: 0xafcccf,
  metalness: 0.59,
  roughness: 0.3,
} as const;
const SHARD_TRIANGLE = new Float32Array(SHARD.triangle);

export function createGlassShards(seed: number, count: number = SHARD.count, direction: 'into-room' | 'away-from-wall' = 'into-room') {
  const side = direction === 'away-from-wall' ? 1 : -1;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(SHARD_TRIANGLE, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({
    color: SHARD.colour, metalness: SHARD.metalness, roughness: SHARD.roughness, side: THREE.DoubleSide,
  }), count);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const random = seededRandom(seed);
  const motion = Array.from({ length: count }, () => ({
    u: random() - 0.5, y: SHARD.heightBase + random() * SHARD.heightRange,
    vx: (random() - 0.5) * SHARD.lateralSpread, vy: random() * SHARD.lift, vz: SHARD.depthBase + random() * SHARD.depthRange,
    size: SHARD.sizeBase + random() * SHARD.sizeRange, spin: SHARD.spinBase + random() * SHARD.spinRange,
  }));
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const angles = new THREE.Euler(), scale = new THREE.Vector3();

  return {
    mesh,
    update(time: number, impact: GlassImpact | null, width: number, height: number) {
      mesh.visible = impact !== null && time >= 0 && time < SHARD.seconds;
      if (!mesh.visible || !impact) return;
      const { u: contactU, y: contactY, inwardSpeed, lateralSpeed } = impact;
      const speed = Math.min(inwardSpeed, SHARD.maxInwardSpeed);
      const decay = 1 - time / SHARD.seconds;
      motion.forEach((shard, i) => {
        const startU = shard.u * width;
        const startY = shard.y * height;
        const u = startU + (contactU - startU) * SHARD.contactPull + (shard.vx + lateralSpeed * SHARD.lateralPull) * time;
        const y = startY + ((contactY ?? startY) - startY) * SHARD.contactPull + shard.vy * time - SHARD.gravity * time * time / 2;
        const depth = side * (shard.vz + speed * SHARD.depthSpeed) * time;
        const size = y + mesh.position.y > 0 ? shard.size * Math.sqrt(decay) : 0;
        rotation.setFromEuler(angles.set(shard.spin * time + i, shard.spin * time * SHARD.spinYShare, i * SHARD.yawStep));
        mesh.setMatrixAt(i, matrix.compose(at.set(u, y, depth), rotation, scale.setScalar(size)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
