import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { rigidFixture } from './instance-views.ts';
import { propInstances } from './prop-instances.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DOOR_SPEC } from '../../../sim/world/doors.ts';
import { SHOP_CATALOG, SHOP_TYPES } from '../../../sim/world/shop-catalog.ts';
import { closedShopDoor, shopDoorSlide, type ShopDoorState } from '../../../sim/world/shop-doors.ts';
import { COMMERCIAL_INTERIOR } from '../../../sim/world/commercial-interiors.ts';
import { faceToWorld, SHOPFRONT, planShopStreet, type ShopDoor, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import type { LooseProp } from '../../../sim/world/loose-props.ts';
import type { World, WorldLayout } from '../../../sim/world/world.ts';
import { AWNING_ATTRIBUTES, awningFrameShape, awningGeometry, awningMaterial, stripedAwning, SHOP_AWNING } from './shop-awnings.ts';
import { entryHardware } from './shop-fitting.ts';
import { displayMaterial, displayPlacements, shopDisplayGeometry } from './shop-displays.ts';
import { bladePosition, entryMount, SHOPFRONT_LOOK } from './shopfront-pieces.ts';
import { bladeSignMaterial } from './shop-signs.ts';

export const SHOP_STREET = {
  reach: 135,
  refreshMetres: 9,
  doorReach: 135,
  bladeSize: 0.72,
  doorGlass: 0x9fb3b6,
  chairPaints: [0x2f4f3a, 0x1e1f21, 0xb58a5a, 0x7a2e24, 0x2b5f7a, 0xe8e2d0],
  tableTops: [0xeeeae2, 0x2d3a35, 0x9c6b43],
  slideReach: 0.96,
  slider: { frames: 4, meetingGap: 0.006, foot: 0.112, top: 0.058, edge: 0.045, depth: 0.042, glass: 0.02 },
  doorOutset: 0.17,
  maxStep: 0.1,
} as const;

interface Placed {
  readonly prop?: LooseProp;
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

function uploadRange(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

function refresh(world: World, { mesh, placed, attributes }: Batch, x: number, z: number, reach: number, moving: ReturnType<typeof propInstances>): void {
  const ordered: { readonly item: Placed; readonly key: number }[] = [];
  for (const item of placed) {
    const current = (item.prop && world.looseMotions.get(item.prop)) ?? item;
    if ((current.x - x) ** 2 + (current.z - z) ** 2 > reach * reach) continue;
    ordered.push({ item, key: shadowDistance(current.x - x, 0, current.z - z) });
  }
  ordered.sort((a, b) => a.key - b.key);
  let count = 0;
  for (const { item } of ordered) {
    mesh.setMatrixAt(count, item.matrix);
    if (item.prop) moving.bind(item.prop, mesh, count);
    if (item.colour) mesh.setColorAt(count, item.colour);
    attributes.forEach((attribute, a) => {
      const values = item.attributes?.[a] ?? [];
      values.forEach((value, k) => attribute.array[count * attribute.itemSize + k] = value);
    });
    count++;
  }
  mesh.count = count;
  mesh.visible = count > 0;
  if (count > 0) {
    uploadRange(mesh.instanceMatrix, count);
    if (mesh.instanceColor) uploadRange(mesh.instanceColor, count);
    for (const attribute of attributes) uploadRange(attribute, count);
  }
}

function awningPlacements(units: readonly ShopUnit[]): Placed[] {
  return units.map((unit) => {
    const spec = SHOP_CATALOG[unit.type];
    const { mount, reach, fall, width, overhang, setback } = awningFrameShape(unit);
    const spot = faceToWorld(unit.face, unit.u, setback);
    const [first, second] = spec.awning;
    const a = new THREE.Color(first), b = new THREE.Color(spec.awningStyle === 'solid' ? first : second);
    return {
      x: spot.x, z: spot.z, matrix: at(spot.x, mount, spot.z, unit.face.yaw),
      attributes: [
        [width, reach, fall, SHOPFRONT.valance],
        [stripedAwning(unit) ? 1 : 0,
          spec.awningStyle === 'scalloped' ? 1 : 0, (unit.variant % 997) * 0.37, overhang ? 1 : 0],
        [a.r, a.g, a.b], [b.r, b.g, b.b],
      ],
    };
  });
}

export function furnitureGeometry(kind: 'table' | 'chair'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const piece = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, hex: number, tilt = 0): void => {
    geometry.rotateX(tilt);
    geometry.translate(x, y, z);
    const colour = new THREE.Color(hex), count = geometry.getAttribute('position').count, tints = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colour.toArray(tints, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(tints, 3));
    geometry.deleteAttribute('uv');
    parts.push(geometry.index ? geometry.toNonIndexed() : geometry);
  };
  if (kind === 'table') {
    piece(new THREE.CylinderGeometry(0.322, 0.32, 0.029, 36), 0, 0.744, 0, 0xfff9ec);
    piece(new THREE.TorusGeometry(0.321, 0.009, 6, 36), 0, 0.745, 0, 0xb9ab84, Math.PI / 2);
    piece(new THREE.CylinderGeometry(0.15, 0.06, 0.05, 16), 0, 0.705, 0, 0x43433e);
    piece(new THREE.CylinderGeometry(0.05, 0.147, 0.105, 16), 0, 0.072, 0, 0x424440);
    for (const y of [0.129, 0.64]) piece(new THREE.CylinderGeometry(0.038, 0.04, 0.019, 12), 0, y, 0, 0x988254);
    piece(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 8), 0, 0.37, 0, 0x2a2b2c);
    piece(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 14), 0, 0.015, 0, 0x2a2b2c);
    for (const [cx, cz] of [[-0.12, 0.08], [0.11, -0.09]] as const) {
      piece(new THREE.CylinderGeometry(0.062, 0.048, 0.012, 12), cx, 0.766, cz, 0xede8dc);
      piece(new THREE.CylinderGeometry(0.036, 0.030, 0.068, 10), cx, 0.802, cz, 0xf6f2e8);
      piece(new THREE.CylinderGeometry(0.031, 0.031, 0.008, 10), cx, 0.834, cz, 0x2b1b12);
      piece(new THREE.TorusGeometry(0.019, 0.004, 5, 10), cx + Math.sign(cx) * 0.039, 0.805, cz, 0xf6f2e8);
    }
    piece(new THREE.BoxGeometry(0.088, 0.11, 0.014), 0.04, 0.812, 0.16, 0xe8dec6, 0.18);
    piece(new THREE.BoxGeometry(0.088, 0.11, 0.014), 0.04, 0.812, 0.184, 0xd8c8a8, -0.18);
    piece(new THREE.BoxGeometry(0.072, 0.024, 0.016), 0.04, 0.842, 0.155, 0x983d2d, 0.18);
  } else {
    const steel = 0x575956, bolt = 0xb7a988;
    const tube = (points: THREE.Vector3[], radius: number, segments: number) => {
      const curve = new THREE.CatmullRomCurve3(points);
      piece(new THREE.TubeGeometry(curve, segments, radius, 6, false), 0, 0, 0, steel);
    };
    const pt = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (const s of [-1, 1]) {
      tube([pt(s * 0.177, 0.012, 0.177), pt(s * 0.155, 0.39, 0.143), pt(s * 0.153, 0.423, 0.111),
        pt(s * 0.153, 0.423, -0.112), pt(s * 0.155, 0.39, -0.145), pt(s * 0.177, 0.012, -0.179)], 0.014, 14);
      for (const z of [-0.178, 0.177]) piece(new THREE.CylinderGeometry(0.017, 0.018, 0.032, 8), s * 0.177, 0.016, z, 0x292823);
      piece(new THREE.CylinderGeometry(0.009, 0.009, 0.34, 6).rotateZ(Math.PI / 2), 0, 0.22, s * 0.16, steel);
    }
    tube([pt(-0.155, 0.39, -0.145), pt(-0.165, 0.72, -0.194), pt(-0.153, 0.802, -0.201),
      pt(-0.104, 0.83, -0.202), pt(0.104, 0.83, -0.202), pt(0.153, 0.802, -0.201),
      pt(0.165, 0.72, -0.194), pt(0.155, 0.39, -0.145)], 0.013, 20);
    for (let i = 0; i < 5; i++) {
      const z = 0.078 * (i - 2);
      piece(new RoundedBoxGeometry(0.399, 0.024, 0.068, 1, 0.006), 0, 0.448 + z * z * 0.28, z, i % 2 ? 0xfff8e4 : 0xf6ebd0);
      for (const side of [-1, 1]) piece(new THREE.CylinderGeometry(0.005, 0.006, 0.004, 6), side * 0.154, 0.46 + z * z * 0.28, z, bolt);
    }
    for (let i = 0; i < 3; i++) {
      const y = 0.606 + i * 0.075, z = -0.156 - 0.011 * i;
      piece(new RoundedBoxGeometry(0.38, 0.063, 0.02, 1, 0.005), 0, y, z, i === 1 ? 0xeddfc1 : 0xfff7e2, -0.13);
      for (const side of [-1, 1]) piece(new THREE.CylinderGeometry(0.006, 0.006, 0.054, 6), side * 0.162, y, z - 0.015, bolt, Math.PI / 2);
    }
  }
  return mergeGeometries(parts, false) ?? new THREE.BoxGeometry(0.1, 0.1, 0.1);
}

function patioPlacements(world: WorldLayout) {
  const tables: Placed[] = [], chairs: Placed[] = [], posts: Placed[] = [];
  let side = -1;
  for (const { unit, kind, part, yaw, prop } of planShopStreet(world).patio) {
    const tint = new THREE.Color(SHOP_STREET.chairPaints[unit.variant % SHOP_STREET.chairPaints.length] ?? 0x1e1f21);
    if (kind === 'table') {
      side = -1;
      tables.push({ prop, x: part.x, z: part.z, matrix: at(part.x, prop.y, part.z, yaw), colour: new THREE.Color(SHOP_STREET.tableTops[unit.variant % SHOP_STREET.tableTops.length] ?? 0xeeeae2) });
    } else if (kind === 'chair') {
      chairs.push({ prop, x: part.x, z: part.z, matrix: at(part.x, prop.y, part.z, yaw - side * Math.PI / 2 + (unit.variant % 7 - 3) * 0.05), colour: tint });
      side = 1;
    } else {
      posts.push({ prop, x: part.x, z: part.z, matrix: at(part.x, part.y, part.z, yaw, part.size), colour: new THREE.Color(SHOPFRONT_LOOK.frame) });
    }
  }
  return { tables, chairs, posts };
}

export function buildShopStreet(world: World) {
  const moving = propInstances(world);
  const street = planShopStreet(world);
  const group = new THREE.Group();
  group.name = 'Malibu shopfronts';
  const batches: Batch[] = [];
  const hardware = street.entries.filter(({ unit }) => !unit.sliding && !world.commercialInteriors.doorTagByUnit.has(unit) && !world.standaloneInteriors.has(unit.face.block)).map(({ unit, u, yaw, width }) => {
    const { x, z } = faceToWorld(unit.face, u, entryMount(unit));
    return { x, z, matrix: at(x, 0, z, yaw, [width, 1, 1]) };
  });
  batches.push(batch('Shop door pulls and thresholds', entryHardware(), new THREE.MeshStandardMaterial({
    roughness: 0.39, metalness: 0.53, vertexColors: true,
  }), hardware));
  const displays = displayPlacements(street.units, world.commercialInteriors.vitrineGlassByBay);
  const material = displayMaterial();
  for (const [kind, placed] of displays) {
    if (placed.length > 0) batches.push(batch(`Shop display ${kind}`, shopDisplayGeometry(kind), material, placed, [['aDisplay', 2]]));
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
  const owners = new Set(street.patio.map(({ prop }) => prop));
  const tables = batch('Shop bistro tables', furnitureGeometry('table'), furniture, patio.tables);
  const chairs = batch('Shop bistro chairs', furnitureGeometry('chair'), furniture, patio.chairs);
  tables.mesh.layers.set(UNREFLECTED_LAYER);
  chairs.mesh.layers.set(UNREFLECTED_LAYER);
  batches.push(
    tables,
    chairs,
    batch('Shop overhang posts', new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.5 }), patio.posts),
  );
  for (const item of batches) {
    item.mesh.castShadow = item !== awnings && item !== blades && item !== chairs && item !== tables;
    if (item.mesh.castShadow) limitShadowTail(item.mesh, SHADOW_TAIL.prop);
    if (!item.attributes.length) rigidFixture(item.mesh);
    group.add(item.mesh);
  }
  const doors = street.doors.filter((door) => !world.standaloneInteriors.has(door.unit.face.block)).map((door) => ({
    door,
    state: closedShopDoor(),
    doorId: world.doors.byTag.get(`shop:${door.unit.id}`),
  }));
  const glass = new THREE.MeshPhysicalMaterial({ color: SHOP_STREET.doorGlass, transparent: true, opacity: 0.3, roughness: 0.08, metalness: 0.3, depthWrite: false });
  const panes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), glass, Math.max(1, doors.length * 2));
  const stiles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: SHOPFRONT_LOOK.frame, roughness: 0.4, metalness: 0.6 }), Math.max(1, doors.length * 2 * SHOP_STREET.slider.frames));
  for (const mesh of [panes, stiles]) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
  }
  panes.name = 'Shop sliding door glass';
  stiles.name = 'Shop sliding door frames';
  const placeDoor = (door: ShopDoor, state: ShopDoorState, index: number): void => {
    const { frames, meetingGap, foot, top, edge, depth, glass } = SHOP_STREET.slider;
    const leaf = (door.width - meetingGap) / 2;
    const floor = SHOPFRONT.apronTop + SHOPFRONT_LOOK.sliderSill;
    const height = door.unit.head - SHOPFRONT_LOOK.sliderHousing[0] - floor;
    const track = COMMERCIAL_INTERIOR.doorOutset;
    const exposed = Math.max(0.06, leaf * (1 - shopDoorSlide(state.open) * DOOR_SPEC.slideShare));
    for (const side of [-1, 1]) {
      const pane = index * 2 + (side + 1) / 2;
      const u = door.u + side * (leaf + meetingGap / 2 - exposed / 2);
      const spot = faceToWorld(door.unit.face, u, track);
      const stile = Math.min(edge, exposed * 0.25);
      const clear = Math.max(0.01, exposed - stile * 2);
      panes.setMatrixAt(pane, at(spot.x, floor + (height + foot - top) / 2, spot.z, door.yaw, [clear, height - foot - top, glass]));
      for (const end of [-1, 1]) {
        const frame = faceToWorld(door.unit.face, u + end * (exposed - stile) / 2, track);
        stiles.setMatrixAt(pane * frames + (end + 1) / 2, at(frame.x, floor + height / 2, frame.z, door.yaw, [stile, height, depth]));
      }
      stiles.setMatrixAt(pane * frames + 2, at(spot.x, floor + foot / 2, spot.z, door.yaw, [clear, foot, depth]));
      stiles.setMatrixAt(pane * frames + 3, at(spot.x, floor + height - top / 2, spot.z, door.yaw, [clear, top, depth]));
    }
  };
  let lastX = Infinity, lastZ = Infinity, lastDoorVersion = -1, doorsDirty = true;
  const nearDoors: typeof doors = [];
  return {
    group,
    overlays: [awnings.mesh, panes],
    doors,
    update(x: number, z: number, seconds: number) {
      wind.seconds.value = seconds;
      const [slow, mid, fast] = SHOP_AWNING.gustPeriods;
      const swell = 0.55 * Math.sin(seconds * Math.PI * 2 / slow) + 0.3 * Math.sin(seconds * Math.PI * 2 / mid + 1.3) + 0.15 * Math.sin(seconds * Math.PI * 2 / fast + 0.4);
      wind.gust.value = Math.max(0, Math.min(1, 0.45 + 0.55 * swell));
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 > SHOP_STREET.refreshMetres ** 2 || moving.crossedRange(owners, x, z, SHOP_STREET.reach)) {
        lastX = x;
        lastZ = z;
        moving.clear();
        for (const item of batches) refresh(world, item, x, z, SHOP_STREET.reach, moving);
        nearDoors.length = 0;
        for (const entry of doors) {
          if ((entry.door.x - x) ** 2 + (entry.door.z - z) ** 2 < SHOP_STREET.doorReach ** 2) nearDoors.push(entry);
        }
        doorsDirty = true;
      }
      moving.update();
      const versionChanged = world.doors.version !== lastDoorVersion;
      if (versionChanged) lastDoorVersion = world.doors.version;
      let anyDoorChanged = doorsDirty;
      if (doorsDirty || versionChanged) {
        for (let index = 0; index < nearDoors.length; index++) {
          const entry = nearDoors[index];
          if (!entry) continue;
          const { door, state, doorId } = entry;
          const prevOpen = state.open;
          state.open = doorId !== undefined ? (world.doors.states[doorId]?.open ?? 0) : 0;
          if (doorsDirty || state.open !== prevOpen) {
            placeDoor(door, state, index);
            anyDoorChanged = true;
          }
        }
      }
      if (anyDoorChanged) {
        panes.count = nearDoors.length * 2;
        stiles.count = panes.count * SHOP_STREET.slider.frames;
        panes.visible = panes.count > 0;
        stiles.visible = stiles.count > 0;
        if (panes.visible) uploadRange(panes.instanceMatrix, panes.count);
        if (stiles.visible) uploadRange(stiles.instanceMatrix, stiles.count);
        doorsDirty = false;
      }
    },
  };
}
