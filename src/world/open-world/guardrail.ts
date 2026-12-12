import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HIGHWAY_RAIL as R } from '../../../sim/world/highway-rails.ts';
import type { World } from '../../../sim/world/world.ts';
import { surfaceMaps } from '../surfaces.ts';
import { looseRestMatrix } from './loose-prop-pose.ts';
import type { propInstances } from './prop-instances.ts';

const STEEL = {
  shade: [0xb7bbb9, 0xb4b5ad, 0xc3c4bf, 0xbbbbb5, 0xaaa8a0], bolts: 0x807c70,
  marker: 0xf9b34d, cap: 0x5a5549,
  spliceLength: 0.205, overlap: 0.006,
  profile: [[0.032, 0.5], [0.032, 0.46], [-0.044, 0.33], [-0.044, 0.23], [0.031, 0.061],
    [0.031, -0.061], [-0.044, -0.23], [-0.044, -0.33], [0.032, -0.46], [0.032, -0.5]],
} as const;

function foldedSheet() {
  const p: number[] = [], uv: number[] = [], indices: number[] = [];
  for (const [dx, h] of STEEL.profile) {
    const j = p.length / 3;
    for (const side of [-1, 1]) {
      p.push(R.face + dx, R.level + h * R.sheetHeight, side * R.spacing / 2);
      uv.push(side + 1, h * 0.2 + 0.5);
    }
    if (j) indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const lap = geo.clone().scale(1, 1, STEEL.spliceLength / R.spacing)
    .translate(-STEEL.overlap, 0, R.spacing / 2);
  return mergeGeometries([geo, lap]);
}

function bracket() {
  const parts = [
    new THREE.BoxGeometry(R.post, R.height, 0.014).translate(R.spine, R.height / 2, 0),
    new THREE.BoxGeometry(0.089, 0.223, 0.074).translate(-0.02, R.level, 0),
  ];
  for (const side of [-1, 1]) {
    parts.push(new THREE.BoxGeometry(0.014, R.height, 0.132).translate(R.spine + side * (R.post / 2 - 0.007), R.height / 2, 0));
  }
  return mergeGeometries(parts);
}

function hardware() {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(0.153, 0.052, 0.146).translate(R.spine, 0.026, 0)];
  for (const [x, y, z] of [[-0.068, R.level, 0], [-0.142, R.level - 0.086, 1.86],
    [-0.142, R.level + 0.086, 1.86], [-0.142, R.level - 0.086, -1.86], [-0.142, R.level + 0.086, -1.86]] as const) {
    parts.push(new THREE.CylinderGeometry(0.024, 0.024, 0.009, 10).rotateZ(Math.PI / 2).translate(x, y, z),
      new THREE.CylinderGeometry(0.014, 0.016, 0.014, 6).rotateZ(Math.PI / 2).translate(x - 0.01, y, z));
  }
  return mergeGeometries(parts);
}

export function guardrailRuns(world: World, loose: ReturnType<typeof propInstances>) {
  const group = new THREE.Group(), rails = world.scenery.sidewalk.rails;
  const paint = new THREE.MeshStandardMaterial({ ...surfaceMaps('guardrail'), metalness: 0.36, roughness: 0.88,
    normalScale: new THREE.Vector2(0.32, 0.32), side: THREE.DoubleSide });
  const plate = new THREE.MeshStandardMaterial({ color: STEEL.cap, metalness: 0.46, roughness: 0.69 });
  const reflector = new THREE.MeshStandardMaterial({ color: STEEL.marker, emissive: 0x6d3e0d, emissiveIntensity: 0.43, roughness: 0.4 });
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
  function batch(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, markers = false) {
    const placements = markers ? rails.filter(r => r.marker) : rails;
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    placements.forEach(({ prop }, i) => {
      looseRestMatrix(prop, matrix).scale(scale.set(1, 1, 2 * prop.halfLength / R.spacing));
      mesh.setMatrixAt(i, matrix);
      if (material === paint) mesh.setColorAt(i, new THREE.Color(STEEL.shade[i % STEEL.shade.length]));
      loose.bind(prop, mesh, i);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  batch(foldedSheet(), paint);
  batch(bracket(), paint);
  batch(hardware(), new THREE.MeshStandardMaterial({ color: STEEL.bolts, metalness: 0.62, roughness: 0.7 }));
  batch(new THREE.BoxGeometry(0.127, 0.142, 0.031).translate(-0.079, 0.723, 0), plate, true);
  batch(new THREE.BoxGeometry(0.102, 0.084, 0.038).translate(-0.079, 0.738, 0), reflector, true);
  return group;
}
