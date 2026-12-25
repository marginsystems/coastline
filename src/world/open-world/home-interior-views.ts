import * as THREE from 'three';
import { HOME, type HomeLayout } from '../../../sim/world/home-layout.ts';
import type { World } from '../../../sim/world/world.ts';
import { furnitureGeometry, furnitureMaterial } from './furniture-form.ts';
import { furnishedFixture } from './instance-views.ts';
import { lightsRoom, type InteriorLampAnchor } from './interior-lights.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';

const HOME_ROOM_LOOK = {
  floor: [0xa48e73, 0xab9d86, 0x867d6f, 0xa99989],
  plaster: [0xcbc2b4, 0xb2beb0, 0xd0cab8, 0xbec4c6],
  ceiling: 0xe6e0d4,
  fabric: [0x718777, 0x837e6a, 0x6b7c87, 0x886e63],
  counter: [0x686860, 0x887862, 0x6e7d79, 0x776d68],
  wood: 0x675649,
  brass: 0xc19a61,
  welt: 0xcdbca1,
  ankle: 0x382d24,
  rug: [0x8a5b42, 0x876433, 0x465f5f, 0x955f44],
  cushion: 0xddd2b6,
  shade: 0xebc491,
  lamp: 0xffe4bc,
  floorThickness: 0.045,
  floorY: 0.024,
  seatPitch: 0.716,
  side: 1.131,
  cushionWidth: 0.704,
  sofaOffset: 0.65,
  shadeOffset: 1.68,
  kitchenDoors: 5,
} as const;

interface BoxEntry {
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

export interface HomeInteriorViews {
  readonly group: THREE.Group;
  readonly lamps: readonly InteriorLampAnchor[];
  dispose(): void;
}

function addBatch(parent: THREE.Group, entries: readonly BoxEntry[], material: THREE.Material, name: string, geometry: THREE.BufferGeometry = new THREE.BoxGeometry()): void {
  if (entries.length === 0) return;
  const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
  const color = new THREE.Color();
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    mesh.setMatrixAt(i, entry.matrix);
    color.setHex(entry.color);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.name = name;
  mesh.receiveShadow = true;
  parent.add(furnishedFixture(mesh));
}

export function buildHomeInteriorViews(world: World): HomeInteriorViews {
  const group = new THREE.Group();
  group.name = 'Beachfront home dry interiors';

  const matteBoxes: BoxEntry[] = [];
  const woodBoxes: BoxEntry[] = [];
  const fabricBoxes: BoxEntry[] = [];
  const joineryBoxes: BoxEntry[] = [];
  const lampBoxes: BoxEntry[] = [];
  const glassBoxes: BoxEntry[] = [];
  const lampAnchors: InteriorLampAnchor[] = [];
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const emitHome = (plan: HomeLayout, form: number): void => {
    const c = Math.cos(plan.yaw);
    const s = Math.sin(plan.yaw);
    const frontZ = plan.depth * 0.5;
    const push = (
      list: BoxEntry[],
      lx: number,
      ly: number,
      lz: number,
      size: readonly [number, number, number],
      color: number,
      pitch = 0,
    ): void => {
      const wx = plan.x + lx * c + lz * s;
      const wz = plan.z - lx * s + lz * c;
      pos.set(wx, ly, wz);
      euler.set(pitch, plan.yaw, 0, 'YXZ');
      quat.setFromEuler(euler);
      scl.set(size[0], size[1], size[2]);
      list.push({ matrix: new THREE.Matrix4().compose(pos, quat, scl), color });
      if (list === lampBoxes && lightsRoom(size[0], size[2])) {
        lampAnchors.push({ x: wx, y: ly, z: wz, floorY: HOME_ROOM_LOOK.floorY, color, intensity: 0.95 });
      }
    };

    const plaster = HOME_ROOM_LOOK.plaster[form] ?? HOME_ROOM_LOOK.plaster[0];
    const floor = HOME_ROOM_LOOK.floor[form] ?? HOME_ROOM_LOOK.floor[0];
    const textile = HOME_ROOM_LOOK.fabric[form] ?? HOME_ROOM_LOOK.fabric[0];
    const countertop = HOME_ROOM_LOOK.counter[form] ?? HOME_ROOM_LOOK.counter[0];
    const accent = HOME_ROOM_LOOK.rug[form] ?? HOME_ROOM_LOOK.rug[0];
    const innerW = plan.width - HOME.wall * 2;
    const innerD = plan.depth - HOME.wall * 2;

    push(woodBoxes, 0, HOME_ROOM_LOOK.floorY, 0, [innerW, HOME_ROOM_LOOK.floorThickness, innerD], floor);
    push(matteBoxes, 0, HOME.ceiling - 0.04, 0, [innerW, 0.08, innerD], HOME_ROOM_LOOK.ceiling);
    push(matteBoxes, 0, HOME.ceiling * 0.5, -innerD * 0.5 + 0.03, [innerW, HOME.ceiling, 0.06], plaster);
    push(matteBoxes, -innerW * 0.5 + 0.03, HOME.ceiling * 0.5, 0, [0.06, HOME.ceiling, innerD], plaster);
    push(matteBoxes, innerW * 0.5 - 0.03, HOME.ceiling * 0.5, 0, [0.06, HOME.ceiling, innerD], plaster);

    for (const part of plan.partitions) {
      push(matteBoxes, part.x, (part.top + part.bottom) * 0.5, part.z, [part.width, part.top - part.bottom, part.depth], plaster);
    }

    const bay = plan.window;
    push(glassBoxes, bay.x, (bay.bottom + bay.top) * 0.5, frontZ - HOME.wall * 0.5, [bay.width - 0.08, bay.top - bay.bottom - 0.08, 0.04], 0x98b7bd);

    const living = plan.livingX;
    const kitchen = plan.kitchenX;
    const sofaZ = frontZ * HOME_ROOM_LOOK.sofaOffset;
    const kitchenZ = -frontZ * 0.56;
    const lounge = (list: BoxEntry[], x: number, y: number, z: number, size: readonly [number, number, number], tint: number, pitch = 0): void => {
      push(list, living + x, y, sofaZ + z, size, tint, pitch);
    };

    lounge(fabricBoxes, 0, 0.063, 0.97, [3.6, 0.023, 2.7], accent);
    lounge(fabricBoxes, 0, 0.247, 0, [2.45, 0.159, 1.05], textile);
    lounge(fabricBoxes, 0, 0.578, -0.45, [2.45, 0.67, 0.19], textile, -0.095);
    for (const i of [-1, 0, 1]) {
      const u = i * HOME_ROOM_LOOK.seatPitch;
      lounge(fabricBoxes, u, 0.412, 0.102, [HOME_ROOM_LOOK.cushionWidth, 0.172, 0.79], textile);
      lounge(fabricBoxes, u, 0.427, 0.497, [HOME_ROOM_LOOK.cushionWidth, 0.009, 0.01], HOME_ROOM_LOOK.welt);
      lounge(fabricBoxes, u, 0.715, -0.251, [HOME_ROOM_LOOK.cushionWidth, 0.552, 0.215], textile, -0.159);
    }
    for (const side of [-1, 1]) {
      lounge(fabricBoxes, side * HOME_ROOM_LOOK.side, 0.493, 0, [0.16, 0.409, 1.02], textile);
      lounge(fabricBoxes, side * 0.801, 0.709, 0.012, [0.454, 0.435, 0.188], side > 0 ? HOME_ROOM_LOOK.cushion : accent, -0.291);
      for (const z of [-1, 1]) {
        lounge(joineryBoxes, side, 0.127, z * 0.342, [0.093, 0.121, 0.078], HOME_ROOM_LOOK.ankle);
        lounge(joineryBoxes, side * 0.531, 0.218, 1.57 + z * 0.29, [0.066, 0.302, 0.066], HOME_ROOM_LOOK.wood);
      }
    }
    lounge(joineryBoxes, 0, 0.391, 1.57, [1.26, 0.067, 0.77], HOME_ROOM_LOOK.wood);
    const lamp = (form % 2 ? -1 : 1) * HOME_ROOM_LOOK.shadeOffset;
    lounge(joineryBoxes, lamp, 0.084, -0.21, [0.381, 0.065, 0.38], HOME_ROOM_LOOK.wood);
    lounge(woodBoxes, lamp, 0.764, -0.21, [0.031, 1.31, 0.031], HOME_ROOM_LOOK.brass);
    lounge(lampBoxes, lamp, 1.455, -0.21, [0.549, 0.327, 0.398], HOME_ROOM_LOOK.shade);

    push(joineryBoxes, kitchen, 0.51, kitchenZ - 0.015, [2.65, 0.84, 0.61], countertop);
    push(joineryBoxes, kitchen, 0.05, kitchenZ - 0.03, [2.57, 0.1, 0.56], HOME_ROOM_LOOK.ankle);
    for (let door = 0; door < HOME_ROOM_LOOK.kitchenDoors; door++) {
      const each = 2.61 / HOME_ROOM_LOOK.kitchenDoors, u = kitchen - 1.305 + each * (door + 0.5);
      push(joineryBoxes, u, 0.51, kitchenZ + 0.305, [each - 0.014, 0.8, 0.03], countertop);
      push(woodBoxes, u + (door % 2 ? -1 : 1) * (each / 2 - 0.06), 0.7, kitchenZ + 0.335, [0.018, 0.2, 0.02], HOME_ROOM_LOOK.brass);
    }
    push(joineryBoxes, kitchen, 0.96, kitchenZ, [2.73, 0.08, 0.72], HOME_ROOM_LOOK.wood);
    push(lampBoxes, living, HOME.ceiling - 0.11, sofaZ, [1.31, 0.07, 0.23], HOME_ROOM_LOOK.lamp);
    push(lampBoxes, kitchen, HOME.ceiling - 0.11, kitchenZ + 0.4, [1.0, 0.07, 0.23], HOME_ROOM_LOOK.lamp);
  };

  for (const [block, plan] of world.homes.entries()) {
    const form = world.facades.get(block)?.form ?? 0;
    emitHome(plan, form);
  }

  const matteMat = interiorSurface(0xffffff, 0.86, 0.02);
  const woodMat = interiorSurface(0xffffff, 0.72, 0.04);
  const fabricMat = furnitureMaterial('fabric');
  const joineryMat = furnitureMaterial('joinery');
  const lampMat = interiorLamp(0xffe8c4, 0.95);
  const glassMat = interiorGlass(0x98b7bd, 0.24);

  addBatch(group, matteBoxes, matteMat, 'Beachfront home dry plaster and upholstery');
  addBatch(group, woodBoxes, woodMat, 'Beachfront home dry flooring and wood');
  addBatch(group, fabricBoxes, fabricMat, 'Beachfront home upholstery', furnitureGeometry('fabric'));
  addBatch(group, joineryBoxes, joineryMat, 'Beachfront home joinery', furnitureGeometry('joinery'));
  addBatch(group, lampBoxes, lampMat, 'Beachfront home interior lamps');
  addBatch(group, glassBoxes, glassMat, 'Beachfront home picture glass');

  return {
    group,
    lamps: lampAnchors,
    dispose() {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      matteMat.dispose();
      woodMat.dispose();
      fabricMat.dispose();
      joineryMat.dispose();
      lampMat.dispose();
      glassMat.dispose();
    },
  };
}
