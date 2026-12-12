import * as THREE from 'three';
import type { LooseProp } from '../../../sim/world/loose-props.ts';
import type { World } from '../../../sim/world/world.ts';
import type { propInstances } from './prop-instances.ts';

const SHADE = {
  ribs: 8, radius: 0.95, rise: 0.347, hem: 0.074, trim: 0.015, sag: 0.045, folds: 6, folded: 0.19,
} as const;

export function parasolGeometry() {
  const positions: number[] = [], tints: number[] = [], index: number[] = [];
  const { ribs, radius, rise, hem, trim, sag, folds } = SHADE;
  for (let panel = 0; panel < ribs; panel++) {
    const a = Math.PI * 2 * panel / ribs, b = Math.PI * 2 * (panel + 1) / ribs;
    for (let i = 0; i <= folds; i++) {
      const t = i / folds, bend = Math.sin(Math.PI * t);
      const x = radius * ((1 - t) * Math.cos(a) + t * Math.cos(b));
      const z = radius * ((1 - t) * Math.sin(a) + t * Math.sin(b));
      const drop = rise + sag * bend;
      const seam = 1.09 - 0.16 * bend;
      const rows = [[0, 0, 0.86], [0.48, drop * 0.38, seam], [1, drop, seam],
        [1, drop + hem - trim, 0.78], [1, drop + hem, 1.4]];
      rows.forEach(([r = 0, d = 0, shade = 1], row) => {
        const n = positions.length / 3, prev = n - rows.length;
        positions.push(x * r, -d, z * r);
        tints.push(shade, shade, shade);
        if (row && i) index.push(prev - 1, n - 1, n, prev - 1, n, prev);
      });
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export function bindParasols(world: World, moving: ReturnType<typeof propInstances>, mesh: THREE.InstancedMesh) {
  return foldParasols(world.scenery.sidewalk.street.umbrellas, moving, mesh);
}

export function foldParasols(spots: readonly { readonly prop: LooseProp }[], moving: ReturnType<typeof propInstances>, mesh: THREE.InstancedMesh) {
  const fold = new THREE.Matrix4(), composed = new THREE.Matrix4();
  spots.forEach(({ prop }, i) => {
    const upright = new THREE.Matrix4();
    mesh.getMatrixAt(i, upright);
    moving.link(prop, (delta) => {
      const open = THREE.MathUtils.smoothstep(delta.elements[5], 0.38, 0.98);
      const width = THREE.MathUtils.lerp(SHADE.folded, 1, open);
      const length = THREE.MathUtils.lerp(prop.height * 0.94, 1, open);
      fold.makeScale(width, length, width);
      composed.multiplyMatrices(delta, upright).multiply(fold);
      mesh.setMatrixAt(i, composed);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    });
  });
  return mesh;
}
