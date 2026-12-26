import * as THREE from 'three';
import { WARD } from '../../../sim/world/hospital.ts';
import type { World } from '../../../sim/world/world.ts';
import { hospitalArt, hospitalPrints, type Print } from './hospital-art.ts';
import { furnishHospital, HOSPITAL_TINT, type HospitalTint } from './hospital-pieces.ts';
import { buildRoomBatches } from './interior-batches.ts';
import type { InteriorLampAnchor } from './interior-lights.ts';
import { interiorLamp, interiorSurface, markInteriorMaterial } from './interior-materials.ts';
import { furnishedRoom, structureMeshes, type BoxItem } from './standalone-interior-views.ts';

type Slab = readonly [u: number, y: number, v: number, width: number, height: number, depth: number, tint: HospitalTint];

const HALF = WARD.width / 2, MID = -WARD.depth / 2, REAR = -WARD.depth;

export const HOSPITAL_ROOM = {
  ceiling: 3.27,
  grid: { every: 1.2, width: 0.026, thick: 0.014 },
  lampSize: [1.12, 0.024, 0.52],
  lampSpots: [[-4.2, -1.8], [-1.8, -1.8], [1.8, -1.8], [4.2, -1.8], [-4.2, -4.2], [-1.8, -4.2], [1.8, -4.2], [4.2, -4.2], [-1.8, -6.6], [1.8, -6.6], [-1.8, -9], [1.8, -9], [-1.8, -11.4], [1.8, -11.4], [-5.4, -9], [5.4, -9]],
  floor: [[0, 0.04, MID, WARD.width, 0.12, WARD.depth, 'floor']],
  matte: [
    [0, 3.31, MID, WARD.width, 0.08, WARD.depth, 'white'],
    [-HALF + 0.04, 1.69, MID, 0.08, 3.18, WARD.depth, 'linen'], [HALF - 0.04, 1.69, MID, 0.08, 3.18, WARD.depth, 'linen'],
    [0, 1.69, REAR + 0.05, WARD.width, 3.18, 0.1, 'linen'],
    [-4.31, 1.69, -5, 5.38, 3.18, 0.2, 'linen'], [4.31, 1.69, -5, 5.38, 3.18, 0.2, 'linen'], [0, 3.04, -5, 3.24, 0.48, 0.2, 'linen'],
    [-4.24, 0.34, -0.18, 5.52, 0.52, 0.04, 'linen'], [4.24, 0.34, -0.18, 5.52, 0.52, 0.04, 'linen'], [0, 2.98, -0.18, WARD.width, 0.58, 0.04, 'linen'],
  ],
  joinery: [
    [-HALF + 0.09, 0.58, MID, 0.03, 0.94, WARD.depth - 0.2, 'sage'], [HALF - 0.09, 0.58, MID, 0.03, 0.94, WARD.depth - 0.2, 'sage'],
    [0, 0.58, REAR + 0.115, WARD.width - 0.2, 0.94, 0.03, 'sage'],
    [-4.33, 0.58, -4.885, 5.3, 0.94, 0.03, 'sage'], [-4.33, 0.58, -5.115, 5.3, 0.94, 0.03, 'sage'], [4.33, 0.58, -5.115, 5.3, 0.94, 0.03, 'sage'],
    [-HALF + 0.1, 1.07, MID, 0.05, 0.06, WARD.depth - 0.2, 'oak'], [HALF - 0.1, 1.07, MID, 0.05, 0.06, WARD.depth - 0.2, 'oak'],
    [0, 1.07, REAR + 0.13, WARD.width - 0.2, 0.06, 0.05, 'oak'],
    [-4.33, 1.07, -4.875, 5.3, 0.06, 0.05, 'oak'], [-4.33, 1.07, -5.125, 5.3, 0.06, 0.05, 'oak'], [4.33, 1.07, -5.125, 5.3, 0.06, 0.05, 'oak'],
    [-1.61, 1.43, -5, 0.12, 2.68, 0.28, 'oak'], [1.61, 1.43, -5, 0.12, 2.68, 0.28, 'oak'], [0, 2.78, -5, 3.36, 0.09, 0.3, 'oak'],
    [-1.35, 0.099, -3.7, 0.12, 0.01, 7.2, 'inlay'], [1.35, 0.099, -3.7, 0.12, 0.01, 7.2, 'inlay'],
    [0, 2.08, REAR + 0.12, 5.98, 1.96, 0.04, 'oak'],
    [-6.86, 1.95, -2.9, 0.04, 0.98, 0.8, 'oak'],
  ],
  prints: [
    { cell: 'exit', at: [0, 2.98, -0.215], width: 2.1, yaw: Math.PI }, { cell: 'recovery', at: [0, 3.03, -4.89], width: 2.6 }, { cell: 'lobby', at: [0, 3.03, -5.11], width: 2.6, yaw: Math.PI },
    { cell: 'reception', at: [4.3, 2.3, -4.765], width: 2.96 }, { cell: 'mural', at: [0, 2.08, REAR + 0.145], width: 5.86 },
    { cell: 'care', at: [-3.3, 1.85, -4.89], width: 0.68 },
    { cell: 'elevator', at: [-4.8, 2.78, -4.89], width: 1.72 }, { cell: 'clock', at: [6.91, 2.45, -2.4], width: 0.5, yaw: -Math.PI / 2 },
    { cell: 'heart', at: [6.91, 1.85, -3.6], width: 0.72, yaw: -Math.PI / 2 }, { cell: 'hands', at: [-6.835, 1.95, -2.9], width: 0.72, yaw: Math.PI / 2 },
    { cell: 'board', at: [-4.15, 1.85, -5.11], width: 0.86, yaw: Math.PI }, { cell: 'pulse', at: [-1.97, 1.26, WARD.bedZ + 0.078], width: 0.56 },
  ],
  anchors: [{ u: 0, v: -2.6 }, { u: 0.4, v: -7.6 }],
  lampTint: 0xfff0d8,
  printGlow: 0.16,
  finish: { floor: 0.5, wall: 0.86, joinery: 0.62, grid: 0.5, print: 0.72 },
  reach: 52, refresh: 6,
  capacity: { matte: 8, tile: 1, metal: 16, glass: 4, lamps: 16, fabric: 110, joinery: 220, round: 90, cone: 1, ring: 1, ball: 32, spines: 1, goods: 16 },
} as const satisfies {
  readonly floor: readonly Slab[]; readonly matte: readonly Slab[]; readonly joinery: readonly Slab[]; readonly prints: readonly Print[];
  readonly [key: string]: unknown;
};

const R = HOSPITAL_ROOM;

function gridStrips(): Slab[] {
  const { every, width, thick } = R.grid, y = R.ceiling - thick / 2, strips: Slab[] = [];
  for (let u = -Math.floor(HALF / every) * every; u < HALF; u += every) strips.push([u, y, MID, width, thick, WARD.depth, 'steel']);
  for (let v = -every; v > REAR; v -= every) strips.push([0, y, v, WARD.width, thick, width, 'steel']);
  return strips;
}

export interface HospitalInteriorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  update(x: number, z: number): void;
  dispose(): void;
}

export function buildHospitalInteriorViews(world: Pick<World, 'hospitals'>): HospitalInteriorViews {
  const group = new THREE.Group(), wards = [...world.hospitals.values()], owned: THREE.Material[] = [];
  group.name = 'Hospital interiors';
  const own = <T extends THREE.Material>(material: T): T => {
    owned.push(material);
    return material;
  };
  const everywhere = (slabs: readonly Slab[]): BoxItem[] => wards.flatMap(({ x, z }) => slabs.map(([u, y, v, width, height, depth, tint]) => ({
    matrix: new THREE.Matrix4().makeScale(width, height, depth).setPosition(x + u, y, z + v), color: HOSPITAL_TINT[tint],
  })));
  const [lampW, lampH, lampD] = R.lampSize;
  const lampSlabs = R.lampSpots.map(([u, v]): Slab => [u, R.ceiling - lampH / 2, v, lampW, lampH, lampD, 'daylight']);
  group.add(
    ...structureMeshes(everywhere(R.floor), own(interiorSurface(0xffffff, R.finish.floor, 0, undefined, undefined, 'cool-wall')), 'Hospital floors'),
    ...structureMeshes(everywhere(R.matte), own(interiorSurface(0xffffff, R.finish.wall)), 'Hospital walls'),
    ...structureMeshes(everywhere(R.joinery), own(interiorSurface(0xffffff, R.finish.joinery)), 'Hospital panelling'),
    ...structureMeshes(everywhere(gridStrips()), own(interiorSurface(0xffffff, R.finish.grid)), 'Hospital ceiling grid'),
    ...structureMeshes(everywhere(lampSlabs), own(interiorLamp()), 'Hospital ceiling lamps'),
  );
  const art = hospitalArt();
  const print = own(markInteriorMaterial(new THREE.MeshStandardMaterial({ map: art, emissiveMap: art, emissive: 0xffffff, emissiveIntensity: R.printGlow, roughness: R.finish.print, alphaTest: 0.5 })));
  const prints = hospitalPrints(R.prints);
  for (const { x, z, name } of wards) {
    const mesh = new THREE.Mesh(prints, print);
    mesh.name = `${name} Hospital signs`;
    mesh.position.set(x, 0, z);
    group.add(mesh);
  }
  const batches = buildRoomBatches('Hospital', wards.map((ward) => furnishedRoom({ x: ward.x, z: ward.z, yaw: 0 }, MID, furnishHospital)), R.capacity);
  group.add(...batches.meshes);
  let lastX = Number.POSITIVE_INFINITY, lastZ = Number.POSITIVE_INFINITY;
  return {
    group,
    lamps: wards.flatMap(({ x, z }) => R.anchors.map(({ u, v }) => ({ x: x + u, y: R.ceiling, z: z + v, floorY: WARD.floor, color: R.lampTint, intensity: 1 }))),
    update(x, z) {
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 < R.refresh ** 2) return;
      lastX = x;
      lastZ = z;
      batches.fill(x, z, R.reach);
    },
    dispose() {
      batches.dispose();
      art.dispose();
      group.traverse((object) => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
      for (const material of owned) material.dispose();
    },
  };
}
