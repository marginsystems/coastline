import * as THREE from 'three';
import type { DrainInletSpec } from '../../../sim/world/street-realism.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { rigidFixture } from './instance-views.ts';
import { streetConcrete, STREET_EDGE } from './town-curbs.ts';

const CURB_FACE = 0.14;

export const STORM_DRAIN = {
  face: CURB_FACE,
  seat: 0.008,
  proud: 0.005,
  lip: CURB_FACE - 0.018,
  back: CURB_FACE + TOWN.curbWidth,
  thickness: 0.048,
  bevel: 0.013,
  backSlope: 0.004,
  backDrop: 0.03,
  length: 1.48,
  joint: 0.012,
  shade: { joint: 0.52, soffit: 0.4, face: 0.82, top: 1, back: 0.7 },
  throat: { front: CURB_FACE - 0.006, depth: 0.06, length: 1.36 },
  pit: { x: -0.14, width: 0.42, height: 0.009, length: 1.26 },
  dark: 0x0c0e10,
} as const;

export const drainTop = TOWN.curbHeight + STORM_DRAIN.proud - STORM_DRAIN.seat;
export const drainSoffit = drainTop - STORM_DRAIN.thickness;

type Corner = readonly [x: number, y: number, shade: number];

export function drainHood(): THREE.BufferGeometry {
  const { lip, back, bevel, backSlope, backDrop, length, joint, shade, throat } = STORM_DRAIN;
  const ring: readonly Corner[] = [
    [throat.front + throat.depth, drainSoffit, shade.soffit], [lip, drainSoffit, shade.soffit], [lip, drainTop - bevel, shade.face],
    [lip + bevel, drainTop, shade.top], [back, drainTop, shade.top], [back + backSlope, drainTop - backDrop, shade.back],
  ];
  const stations = [[-length / 2, shade.joint], [joint - length / 2, 1], [length / 2 - joint, 1], [length / 2, shade.joint]] as const;
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  const put = ([x, y, tone]: Corner, z: number, across: number, dim: number): number => {
    positions.push(x, y, z);
    uvs.push(across / STREET_EDGE.tileMetres, z / STREET_EDGE.tileMetres);
    shades.push(tone * dim, tone * dim, tone * dim);
    return positions.length / 3 - 1;
  };
  let across = 0;
  ring.slice(1).forEach((to, i) => {
    const from = ring[i] ?? to, next = across + Math.hypot(to[0] - from[0], to[1] - from[1]);
    const rows = stations.map(([z, dim]) => [put(from, z, across, dim), put(to, z, next, dim)] as const);
    rows.slice(1).forEach(([a1, b1], k) => {
      const [a0, b0] = rows[k] ?? [a1, b1];
      indices.push(a0, a1, b0, b0, a1, b1);
    });
    across = next;
  });
  for (const end of [-1, 1]) {
    const cap = ring.map((corner) => put(corner, end * length / 2, corner[0], shade.joint));
    for (let i = 1; i + 1 < cap.length; i++) {
      const [hub = 0, one = 0, two = 0] = [cap[0], cap[i], cap[i + 1]];
      indices.push(hub, ...(end > 0 ? [two, one] : [one, two]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildStormDrains(drains: readonly DrainInletSpec[], wetness: THREE.IUniform<number>): THREE.Group {
  const { throat, pit, dark } = STORM_DRAIN, group = new THREE.Group();
  group.name = 'Storm drains';
  const pose = new THREE.Matrix4(), shadowed = new THREE.MeshStandardMaterial({ color: dark, roughness: 0.98 });
  const parts = [
    ['Storm drain curb hoods', drainHood(), streetConcrete(true, wetness)],
    ['Storm drain curb throats', new THREE.BoxGeometry(throat.depth, drainSoffit, throat.length).translate(throat.front + throat.depth / 2, drainSoffit / 2, 0), shadowed],
    ['Storm drain pits', new THREE.BoxGeometry(pit.width, pit.height, pit.length).translate(pit.x, pit.height, 0), shadowed],
  ] as const;
  for (const [name, geometry, material] of parts) {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, drains.length));
    mesh.name = name;
    mesh.count = drains.length;
    mesh.visible = drains.length > 0;
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    drains.forEach(({ x, y, z, yaw }, i) => mesh.setMatrixAt(i, pose.makeRotationY(yaw).setPosition(x, y, z)));
    if (mesh.visible) mesh.computeBoundingSphere();
    group.add(rigidFixture(mesh));
  }
  return group;
}
