import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHOP_CATALOG, SHOP_TYPES, type ShopType } from '../../../sim/world/shop-catalog.ts';
import { closedShopDoor, SHOP_DOOR, shopDoorSlide, stepShopDoor, type ShopDoorState } from '../../../sim/world/shop-doors.ts';
import { awningShape, faceToWorld, SHOPFRONT, planShopStreet, type ShopDoor, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import type { WorldLayout } from '../../../sim/world/world.ts';
import { AWNING_ATTRIBUTES, awningGeometry, awningMaterial, SHOP_AWNING } from './shop-awnings.ts';
import { SHOP_DISPLAY, shopDisplayGeometry } from './shop-displays.ts';
import { bladePosition, SHOPFRONT_LOOK } from './shopfront-pieces.ts';
import { bladeSignMaterial } from './shop-signs.ts';

export const SHOP_STREET = {
  reach: 135,
  refreshMetres: 9,
  doorReach: 45,
  displayHeight: 2.3,
  displayLift: 0.04,
  displayGlow: 0.05,
  bladeSize: 0.72,
  doorGlass: 0x9fb3b6,
  chairPaints: [0x2f4f3a, 0x1e1f21, 0xb58a5a, 0x7a2e24, 0x2b5f7a, 0xe8e2d0],
  tableTops: [0xeeeae2, 0x2d3a35, 0x9c6b43],
  slideReach: 0.96,
  doorOutset: 0.17,
  maxStep: 0.1,
} as const;

interface Placed {
  readonly x: number;
  readonly z: number;
  readonly matrix: THREE.Matrix4;
  readonly colour?: THREE.Color;
  readonly attributes?: readonly (readonly number[])[];
}

interface Batch {
  readonly mesh: THREE.InstancedMesh;
  readonly placed: Placed[];
  readonly attributes: readonly THREE.InstancedBufferAttribute[];
}

const turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);

function at(x: number, y: number, z: number, yaw: number, scale: readonly [number, number, number] = [1, 1, 1]): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turn.setFromAxisAngle(up, yaw), new THREE.Vector3(...scale));
}

function batch(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, placed: Placed[], attributeSizes: readonly [string, number][] = []): Batch {
  const capacity = Math.max(1, placed.length);
  const attributes = attributeSizes.map(([key, size]) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(key, attribute);
    return attribute;
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (placed.some((item) => item.colour)) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
  return { mesh, placed, attributes };
}

function refresh({ mesh, placed, attributes }: Batch, x: number, z: number, reach: number): void {
  let count = 0;
  for (const item of placed) {
    if ((item.x - x) ** 2 + (item.z - z) ** 2 > reach * reach) continue;
    mesh.setMatrixAt(count, item.matrix);
    if (item.colour) mesh.setColorAt(count, item.colour);
    attributes.forEach((attribute, a) => {
      const values = item.attributes?.[a] ?? [];
      values.forEach((value, k) => attribute.array[count * attribute.itemSize + k] = value);
      attribute.needsUpdate = true;
    });
    count++;
  }
  mesh.count = count;
  mesh.visible = count > 0;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function displayPlacements(units: readonly ShopUnit[]): Map<ShopType, Placed[]> {
  const byType = new Map<ShopType, Placed[]>(SHOP_TYPES.map((type) => [type, []]));
  for (const unit of units) {
    const list = byType.get(unit.type);
    if (!list) continue;
    const scale = Math.min(1, (unit.head - unit.sill) / SHOP_STREET.displayHeight);
    for (const bay of unit.bays) {
      if (!bay.vitrine) continue;
      const modules = Math.max(1, Math.round(bay.vitrine.width / SHOP_DISPLAY.moduleWidth));
      const width = bay.vitrine.width / modules;
      for (let k = 0; k < modules; k++) {
        const u = bay.vitrine.u - bay.vitrine.width / 2 + (k + 0.5) * width;
        const spot = faceToWorld(unit.face, u, SHOPFRONT_LOOK.paneOutset);
        list.push({ x: spot.x, z: spot.z, matrix: at(spot.x, unit.sill + SHOP_STREET.displayLift, spot.z, unit.face.yaw, [width / SHOP_DISPLAY.moduleWidth * 0.97, scale, scale]) });
      }
    }
  }
  return byType;
}

function displayMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  material.customProgramCacheKey = () => 'malibu-shop-display';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${SHOP_STREET.displayGlow.toFixed(2)};`);
  };
  return material;
}

function awningPlacements(units: readonly ShopUnit[]): Placed[] {
  return units.map((unit) => {
    const spec = SHOP_CATALOG[unit.type];
    const { mount, reach, fall, width, overhang } = awningShape(unit);
    const spot = faceToWorld(unit.face, unit.u, 0.02);
    const [first, second] = spec.awning;
    const a = new THREE.Color(first), b = new THREE.Color(spec.awningStyle === 'solid' ? first : second);
    return {
      x: spot.x, z: spot.z, matrix: at(spot.x, mount, spot.z, unit.face.yaw),
      attributes: [
        [width, reach, fall, SHOPFRONT.valance],
        [spec.awningStyle === 'striped' || spec.awningStyle === 'scalloped' || (overhang && unit.variant % 2 === 0) ? 1 : 0,
          spec.awningStyle === 'scalloped' ? 1 : 0, (unit.variant % 997) * 0.37, overhang ? 1 : 0],
        [a.r, a.g, a.b], [b.r, b.g, b.b],
      ],
    };
  });
}

function furnitureGeometry(kind: 'table' | 'chair'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const piece = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, hex: number, tilt = 0): void => {
    geometry.rotateX(tilt);
    geometry.translate(x, y, z);
    const colour = new THREE.Color(hex), count = geometry.getAttribute('position').count, tints = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colour.toArray(tints, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(tints, 3));
    geometry.deleteAttribute('uv');
    parts.push(geometry);
  };
  if (kind === 'table') {
    piece(new THREE.CylinderGeometry(0.33, 0.33, 0.03, 20), 0, 0.745, 0, 0xffffff);
    piece(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 8), 0, 0.37, 0, 0x2a2b2c);
    piece(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 14), 0, 0.015, 0, 0x2a2b2c);
    for (const [cx, cz] of [[-0.12, 0.08], [0.11, -0.09]] as const) {
      piece(new THREE.CylinderGeometry(0.062, 0.048, 0.012, 12), cx, 0.766, cz, 0xede8dc);
      piece(new THREE.CylinderGeometry(0.036, 0.030, 0.068, 10), cx, 0.802, cz, 0xf6f2e8);
      piece(new THREE.CylinderGeometry(0.031, 0.031, 0.008, 10), cx, 0.834, cz, 0x2b1b12);
    }
    piece(new THREE.BoxGeometry(0.088, 0.11, 0.014), 0.04, 0.812, 0.16, 0xe8dec6, 0.18);
    piece(new THREE.BoxGeometry(0.088, 0.11, 0.014), 0.04, 0.812, 0.184, 0xd8c8a8, -0.18);
    piece(new THREE.BoxGeometry(0.072, 0.024, 0.016), 0.04, 0.842, 0.155, 0x983d2d, 0.18);
  } else {
    piece(new THREE.CylinderGeometry(0.2, 0.2, 0.035, 14), 0, 0.46, 0, 0xffffff);
    piece(new THREE.BoxGeometry(0.36, 0.3, 0.025), 0, 0.68, -0.17, 0xffffff, -0.12);
    for (const [x, z] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]] as const) {
      piece(new THREE.CylinderGeometry(0.012, 0.012, 0.46, 6), x, 0.23, z, 0x2a2b2c);
    }
    for (const side of [-1, 1]) piece(new THREE.CylinderGeometry(0.012, 0.012, 0.4, 6), side * 0.16, 0.66, -0.15, 0x2a2b2c, -0.12);
  }
  return mergeGeometries(parts, false) ?? new THREE.BoxGeometry(0.1, 0.1, 0.1);
}

function patioPlacements(world: WorldLayout) {
  const tables: Placed[] = [], chairs: Placed[] = [], posts: Placed[] = [];
  let side = -1;
  for (const { unit, kind, part, yaw } of planShopStreet(world).patio) {
    const tint = new THREE.Color(SHOP_STREET.chairPaints[unit.variant % SHOP_STREET.chairPaints.length] ?? 0x1e1f21);
    if (kind === 'table') {
      side = -1;
      tables.push({ x: part.x, z: part.z, matrix: at(part.x, 0.03, part.z, yaw), colour: new THREE.Color(SHOP_STREET.tableTops[unit.variant % SHOP_STREET.tableTops.length] ?? 0xeeeae2) });
    } else if (kind === 'chair') {
      chairs.push({ x: part.x, z: part.z, matrix: at(part.x, 0.03, part.z, yaw - side * Math.PI / 2 + (unit.variant % 7 - 3) * 0.05), colour: tint });
      side = 1;
    } else {
      posts.push({ x: part.x, z: part.z, matrix: at(part.x, part.y, part.z, yaw, part.size), colour: new THREE.Color(SHOPFRONT_LOOK.frame) });
    }
  }
  return { tables, chairs, posts };
}

export function buildShopStreet(world: WorldLayout) {
  const street = planShopStreet(world);
  const group = new THREE.Group();
  group.name = 'Malibu shopfronts';
  const batches: Batch[] = [];
  const material = displayMaterial();
  for (const [type, placed] of displayPlacements(street.units)) {
    if (placed.length === 0) continue;
    batches.push(batch(`Shop display ${type}`, shopDisplayGeometry(type, SHOP_TYPES.indexOf(type) * 7919 + 17), material, placed));
  }
  const wind = { seconds: { value: 0 }, gust: { value: 0.5 } };
  const awnings = batch('Shop awnings', awningGeometry(), awningMaterial(wind), awningPlacements(street.units),
    [[AWNING_ATTRIBUTES.shape, 4], [AWNING_ATTRIBUTES.style, 4], [AWNING_ATTRIBUTES.colourA, 3], [AWNING_ATTRIBUTES.colourB, 3]]);
  awnings.mesh.receiveShadow = true;
  batches.push(awnings);
  const bladeUnits = street.units.filter((unit) => unit.blade !== 0);
  const blades = batch('Shop blade signs', new THREE.PlaneGeometry(SHOP_STREET.bladeSize, SHOP_STREET.bladeSize), bladeSignMaterial(), bladeUnits.map((unit) => {
    const place = bladePosition(unit);
    const spot = faceToWorld(unit.face, place.u, place.outset);
    return { x: spot.x, z: spot.z, matrix: at(spot.x, place.y, spot.z, unit.face.yaw + Math.PI / 2), attributes: [[SHOP_TYPES.indexOf(unit.type)]] };
  }), [['aBladeCell', 1]]);
  batches.push(blades);
  const furniture = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
  const patio = patioPlacements(world);
  batches.push(
    batch('Shop bistro tables', furnitureGeometry('table'), furniture, patio.tables),
    batch('Shop bistro chairs', furnitureGeometry('chair'), furniture, patio.chairs),
    batch('Shop overhang posts', new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.5 }), patio.posts),
  );
  for (const item of batches) {
    item.mesh.castShadow = item !== awnings && item !== blades;
    group.add(item.mesh);
  }
  const doors = street.doors.map((door) => ({ door, state: closedShopDoor() }));
  const glass = new THREE.MeshPhysicalMaterial({ color: SHOP_STREET.doorGlass, transparent: true, opacity: 0.3, roughness: 0.08, metalness: 0.3, depthWrite: false });
  const panes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glass, Math.max(1, doors.length * 2));
  const stiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: SHOPFRONT_LOOK.frame, roughness: 0.4, metalness: 0.6 }), Math.max(1, doors.length * 4));
  for (const mesh of [panes, stiles]) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
  }
  panes.name = 'Shop sliding door glass';
  stiles.name = 'Shop sliding door frames';
  const placeDoor = (door: ShopDoor, state: ShopDoorState, index: number): void => {
    const leaf = door.width / 2 + 0.03, height = door.unit.head - 0.1;
    const slide = shopDoorSlide(state.open) * leaf * SHOP_STREET.slideReach;
    for (const side of [-1, 1]) {
      const u = door.u + side * (leaf / 2 - 0.03 + slide);
      const spot = faceToWorld(door.unit.face, u, SHOP_STREET.doorOutset);
      panes.setMatrixAt(index * 2 + (side + 1) / 2, at(spot.x, height / 2 + 0.02, spot.z, door.yaw, [leaf, height, 0.02]));
      for (const edge of [-1, 1]) {
        const frame = faceToWorld(door.unit.face, u + edge * (leaf / 2 - 0.025), SHOP_STREET.doorOutset);
        stiles.setMatrixAt(index * 4 + (side + 1) + (edge + 1) / 2, at(frame.x, height / 2 + 0.02, frame.z, door.yaw, [0.05, height, 0.045]));
      }
    }
  };
  let lastX = Infinity, lastZ = Infinity, lastSeconds = 0;
  const nearDoors: typeof doors = [];
  return {
    group,
    doors,
    update(x: number, z: number, seconds: number) {
      const dt = Math.min(SHOP_STREET.maxStep, Math.max(0, seconds - lastSeconds));
      lastSeconds = seconds;
      wind.seconds.value = seconds;
      const [slow, mid, fast] = SHOP_AWNING.gustPeriods;
      const swell = 0.55 * Math.sin(seconds * Math.PI * 2 / slow) + 0.3 * Math.sin(seconds * Math.PI * 2 / mid + 1.3) + 0.15 * Math.sin(seconds * Math.PI * 2 / fast + 0.4);
      wind.gust.value = Math.max(0, Math.min(1, 0.45 + 0.55 * swell));
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 > SHOP_STREET.refreshMetres ** 2) {
        lastX = x;
        lastZ = z;
        for (const item of batches) refresh(item, x, z, SHOP_STREET.reach);
        nearDoors.length = 0;
        for (const entry of doors) {
          if ((entry.door.x - x) ** 2 + (entry.door.z - z) ** 2 < SHOP_STREET.doorReach ** 2) nearDoors.push(entry);
        }
      }
      nearDoors.forEach(({ door, state }, index) => {
        const sensor = faceToWorld(door.unit.face, door.u, SHOP_DOOR.sensorOutset);
        stepShopDoor(state, Math.hypot(sensor.x - x, sensor.z - z), dt);
        placeDoor(door, state, index);
      });
      panes.count = nearDoors.length * 2;
      stiles.count = nearDoors.length * 4;
      panes.instanceMatrix.needsUpdate = true;
      stiles.instanceMatrix.needsUpdate = true;
    },
  };
}
