import * as THREE from 'three';
import { roofDeckMaterial } from '../roof-deck.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { deliveries, iceHardware } from './market-entrance.ts';
import { cartonStock, fruitCrates, coolerDoors } from './market-stock.ts';
import type { MarketBodies } from './market-bodies.ts';
import { GROCERY } from '../../../sim/world/grocery.ts';
import { doorStateByTag, type DoorRegistry } from '../../../sim/world/doors.ts';
import { doorSlide, GROCERY_STORE, type Fixture, type StoreLayout } from '../../../sim/world/grocery-store.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { onGround } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { matteGround } from '../ground-shine.ts';
import { surfaceMaps } from '../surfaces.ts';
import { groceryDressing } from './grocery-dressing.ts';
import { checkoutTrim, GROCERY_INTERIOR, roomDetails, roomPaints, salesFloor, shelfTrim } from './grocery-interior.ts';
import { townMasonry } from './town-masonry.ts';
import { canvasTexture, flatRects, placedMesh, slopedRect, spanMesh, type Span } from './grocery-mesh.ts';

export const GROCERY_STORE_LOOK = {
  stucco: 0xe4d9c0,
  stuccoTile: 3.8,
  trim: 0x2f5a4f,
  trimBand: 0.9,
  roof: 0x8e9196,
  ceiling: 0xdfe0dc,
  ceilingFinish: [0.9, 0],
  apron: 0xcfcbc2,
  padDepth: -0.3,
  padGap: 0.01,
  mullion: 0x2c3236,
  mullionEvery: 2.2,
  mullionWidth: 0.09,
  glass: { colour: 0x9fb8bd, opacity: 0.22, roughness: 0.04 },
  awning: { depth: 2.2, thickness: 0.22, y: 3.55, colour: 0x2f5a4f },
  sign: { width: 1024, height: 192, metres: [25, 4.6], y: 8.7, face: '#f7f1e3', ink: '#21493f', accent: '#d2502c' },
  signDay: 0.08,
  signNight: 1.0,
  shelf: { frame: 0xc9c5ba, finish: [0.5, 0.2], levels: [0.25, 0.7, 1.15, 1.6], product: [0.276, 0.36, 0.3], spacing: 0.29, across: 0.36, fill: 0.66 },
  produce: { table: 0x644733 },
  cooler: { body: 0x42474a },
  checkout: { belt: 0x161718, light: 0xf2d25a },
  ceilingLight: { colour: 0xfffaf0, intensity: 1.06 },
  freezer: { body: 0xf4f6f8, label: '#1f6fd0' },
  bayRail: 0.05,
  bollard: 0xe3b52b,
  hvac: [[34, 30, 3.2, 1.4, 2.4], [58, 34, 3.6, 1.6, 2.6], [72, 26, 2.8, 1.2, 2.2]],
  interiorReach: 140,
  displayReach: 37,
  reach: 900,
} as const;

const L = GROCERY_STORE_LOOK;
const S = GROCERY_STORE;

const standard = (colour: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color: colour, roughness, metalness });

const fixtureSpan = (fixture: Fixture, lift = 0): Span => [
  fixture.x - fixture.width / 2, fixture.x + fixture.width / 2, fixture.y + lift, fixture.y + fixture.height,
  fixture.z - fixture.depth / 2, fixture.z + fixture.depth / 2,
];

function storeSign(): THREE.CanvasTexture {
  const s = L.sign;
  return canvasTexture(s.width, s.height, (paint) => {
    paint.fillStyle = s.face;
    paint.fillRect(0, 0, s.width, s.height);
    paint.fillStyle = s.accent;
    paint.beginPath();
    paint.arc(96, 96, 58, 0, Math.PI * 2);
    paint.fill();
    paint.fillStyle = s.face;
    paint.beginPath();
    paint.ellipse(96, 104, 34, 18, -0.5, 0, Math.PI * 2);
    paint.fill();
    paint.fillStyle = s.ink;
    paint.textBaseline = 'middle';
    paint.font = 'bold 118px Georgia, serif';
    paint.fillText(S.name, 182, 92, s.width - 210);
  });
}

function shell(store: StoreLayout, glow: THREE.MeshStandardMaterial, room: ReturnType<typeof roomPaints>): THREE.Object3D[] {
  const { minX, maxX, minZ, maxZ } = store.footprint;
  const h = S.height;
  const stucco = townMasonry(L.stuccoTile, 'stucco');
  stucco.color.setHex(L.stucco);
  const t = L.trimBand, p = S.parapet;
  const door = store.door.x;
  const walls = spanMesh([
    ...store.fixtures.filter((fixture) => fixture.kind === 'wall').map((fixture) => fixtureSpan(fixture)),
    [door - p.halfWidth, door + p.halfWidth, h - t, p.height, maxZ - 1.2, maxZ + 0.1],
  ], stucco, 'Saltgrass walls');
  const decking = roofDeckMaterial();
  decking.color.setHex(L.roof);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(), decking);
  roof.name = 'Saltgrass roof';
  roof.position.set((minX + maxX) / 2, h - 0.075, (minZ + maxZ) / 2);
  roof.scale.set(maxX - minX, 0.25, maxZ - minZ);
  roof.castShadow = roof.receiveShadow = true;
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX - 2 * S.wall, maxZ - minZ - 2 * S.wall), room.paint(L.ceiling, L.ceilingFinish));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set((minX + maxX) / 2, h - 0.21, (minZ + maxZ) / 2);
  ceiling.name = 'Saltgrass ceiling';
  const trim = standard(L.trim, 0.7);
  const band = spanMesh([
    [minX - 0.08, maxX + 0.08, h - t, h + 0.25, maxZ - 0.1, maxZ + 0.08],
    [minX - 0.08, minX, h - t, h + 0.25, minZ, maxZ - 0.1],
    [maxX, maxX + 0.08, h - t, h + 0.25, minZ, maxZ - 0.1],
    [door - p.halfWidth - 0.15, door + p.halfWidth + 0.15, p.height, p.height + 0.25, maxZ - 1.3, maxZ + 0.2],
  ], trim, 'Saltgrass fascia');
  const a = L.awning;
  const awning = spanMesh([[store.glass.minX - 0.6, store.glass.maxX + 0.6, a.y, a.y + a.thickness, maxZ, maxZ + a.depth]], standard(a.colour, 0.6), 'Saltgrass entry canopy');
  const [sw, sh] = L.sign.metres;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), glow);
  sign.position.set(door, L.sign.y + 0.15, maxZ + 0.11);
  sign.name = 'Saltgrass storefront sign';
  const hvac = spanMesh(L.hvac.map(([x, z, w, hh, d]): Span => [x - w / 2, x + w / 2, h + 0.05, h + 0.05 + hh, z - d / 2, z + d / 2]), standard(0xb9bcbf, 0.6, 0.4), 'Saltgrass rooftop units');
  return [walls, roof, ceiling, band, awning, sign, hvac];
}

function glazing(store: StoreLayout): { objects: THREE.Object3D[]; leaves: THREE.Object3D[] } {
  const glassMaterial = new THREE.MeshStandardMaterial({ color: L.glass.colour, transparent: true, opacity: L.glass.opacity, roughness: L.glass.roughness, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const frame = standard(L.mullion, 0.4, 0.6);
  const front = store.frontZ - S.wall / 2;
  const paneGeos = store.fixtures.filter((fixture) => fixture.kind === 'glass').map((fixture) =>
    new THREE.PlaneGeometry(fixture.width, fixture.height).translate(fixture.x, fixture.y + fixture.height / 2, front));
  const panes: THREE.Object3D[] = [];
  if (paneGeos.length > 0) {
    const mergedPanes = paneGeos.length === 1 && paneGeos[0] ? paneGeos[0] : mergeGeometries(paneGeos);
    const pane = new THREE.Mesh(mergedPanes, glassMaterial);
    pane.name = 'Saltgrass storefront glass';
    panes.push(pane);
  }
  const mullions: Span[] = [];
  const m = L.mullionWidth;
  const { minX, maxX } = store.glass;
  const doorFrom = store.door.x - store.door.halfWidth, doorTo = store.door.x + store.door.halfWidth;
  for (let x = minX; x <= maxX + 1e-6; x += L.mullionEvery) {
    if (x > doorFrom - m && x < doorTo + m) continue;
    mullions.push([x - m / 2, x + m / 2, 0, S.glass.height, front - 0.06, front + 0.06]);
  }
  mullions.push([doorFrom - m, doorFrom, 0, S.glass.height, front - 0.06, front + 0.06], [doorTo, doorTo + m, 0, S.glass.height, front - 0.06, front + 0.06]);
  mullions.push([minX, maxX, S.glass.height - m, S.glass.height, front - 0.06, front + 0.06], [doorFrom, doorTo, store.door.height - m, store.door.height, front - 0.06, front + 0.06]);
  const leafWidth = store.door.halfWidth;
  const leaves = [-1, 1].map((side) => {
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(leafWidth - 0.1, store.door.height - 0.12), glassMaterial);
    pane.position.y = store.door.height / 2;
    const rim = onGround(spanMesh([
      [-leafWidth / 2, leafWidth / 2, 0, 0.08, -0.03, 0.03], [-leafWidth / 2, leafWidth / 2, store.door.height - 0.1, store.door.height - 0.04, -0.03, 0.03],
      [-leafWidth / 2, -leafWidth / 2 + 0.06, 0, store.door.height - 0.04, -0.03, 0.03], [leafWidth / 2 - 0.06, leafWidth / 2, 0, store.door.height - 0.04, -0.03, 0.03],
    ], standard(L.mullion, 0.4, 0.6), 'Saltgrass door frame'), 'solid');
    leaf.add(pane, rim);
    leaf.userData.side = side;
    leaf.position.set(store.door.x + side * leafWidth / 2, S.floorY, front - 0.18);
    leaf.name = 'Saltgrass sliding door';
    return leaf;
  });
  return { objects: [...panes, spanMesh(mullions, frame, 'Saltgrass mullions'), ...leaves], leaves };
}

function shelving(store: StoreLayout, moving: MarketBodies, room: ReturnType<typeof roomPaints>): THREE.Object3D[] {
  const random = seededRandom(9137);
  const shelves = store.fixtures.filter((fixture) => fixture.kind === 'shelf');
  const sh = L.shelf;
  const boards: Span[] = [];
  const products: { x: number; y: number; z: number; scale: number }[] = [];
  for (const shelf of shelves) {
    const [minX, maxX, , , minZ, maxZ] = fixtureSpan(shelf);
    const mid = shelf.x;
    boards.push([mid - 0.04, mid + 0.04, shelf.y, shelf.y + shelf.height, minZ, maxZ]);
    for (const level of sh.levels) boards.push([minX, maxX, shelf.y + level - 0.03, shelf.y + level, minZ, maxZ]);
    for (const side of [-1, 1]) for (const level of sh.levels) {
      for (let z = minZ + sh.spacing / 2; z < maxZ - sh.spacing / 2; z += sh.spacing) {
        products.push({ x: mid + side * (maxX - minX) * sh.across, y: shelf.y + level, z, scale: sh.fill + random() * (1 - sh.fill) });
      }
    }
  }
  const [pw, ph, pd] = sh.product, stock = cartonStock(GROCERY_INTERIOR.light.day);
  room.lit.push(stock);
  const items = new THREE.InstancedMesh(new THREE.BoxGeometry(pd, ph, pw), stock, products.length);
  const matrix = new THREE.Matrix4(), unit = new THREE.Quaternion();
  products.forEach((item, i) => {
    items.setMatrixAt(i, matrix.compose(new THREE.Vector3(item.x, item.y + ph * item.scale / 2, item.z), unit, new THREE.Vector3(1, item.scale, 1)));
  });
  items.instanceMatrix.needsUpdate = true;
  items.name = 'Saltgrass shelf products';
  items.layers.set(UNREFLECTED_LAYER);
  items.computeBoundingSphere();
  const steel = onGround(spanMesh(boards, room.paint(sh.frame, sh.finish), 'Saltgrass gondolas'), 'solid');
  return [moving.batch(steel, shelves), moving.batch(items, shelves), ...shelfTrim(shelves, sh.levels, room.paint, moving)];
}

function departments(store: StoreLayout, moving: MarketBodies, room: ReturnType<typeof roomPaints>): THREE.Object3D[] {
  const coolers = store.fixtures.filter((fixture) => fixture.kind === 'cooler');
  const produce = store.fixtures.filter((fixture) => fixture.kind === 'produce');
  const checkouts = store.fixtures.filter((fixture) => fixture.kind === 'checkout');
  const belts = checkouts.map((counter): Span => [counter.x - counter.width / 2 + 0.08, counter.x + counter.width / 2 - 0.08, counter.y + counter.height, counter.y + counter.height + 0.03, counter.z - counter.depth / 2 + 0.1, counter.z + counter.depth / 6]);
  const registers = checkouts.map((counter): Span => [counter.x - 0.25, counter.x + 0.25, counter.y + counter.height, counter.y + counter.height + 0.32, counter.z + counter.depth / 3 - 0.2, counter.z + counter.depth / 3 + 0.2]);
  const laneLights = checkouts.map((counter): Span => [counter.x - 0.04, counter.x + 0.04, counter.y + counter.height, counter.y + 2.3, counter.z + counter.depth / 2 - 0.12, counter.z + counter.depth / 2 - 0.04]);
  const laneCaps = checkouts.map((counter): Span => [counter.x - 0.18, counter.x + 0.18, counter.y + 2.3, counter.y + 2.62, counter.z + counter.depth / 2 - 0.16, counter.z + counter.depth / 2]);
  return [
    spanMesh(coolers.map((fixture) => fixtureSpan(fixture)), standard(L.cooler.body, 0.4), 'Saltgrass coolers'),
    ...coolerDoors(coolers),
    moving.batch(spanMesh(produce.map((fixture) => fixtureSpan({ ...fixture, height: fixture.height - 0.14 })), standard(L.produce.table, 0.8), 'Saltgrass produce stands'), produce),
    ...fruitCrates(produce, moving),
    ...checkoutTrim(checkouts, room.paint, moving),
    moving.batch(spanMesh(belts, standard(L.checkout.belt, 0.9), 'Saltgrass checkout belts'), checkouts),
    moving.batch(spanMesh(registers, standard(0x22262a, 0.4, 0.3), 'Saltgrass registers'), checkouts),
    moving.batch(spanMesh(laneLights, standard(0x9aa0a6, 0.4, 0.6), 'Saltgrass lane poles'), checkouts),
    moving.batch(spanMesh(laneCaps, new THREE.MeshStandardMaterial({ color: L.checkout.light, emissive: L.checkout.light, emissiveIntensity: 1.2 }), 'Saltgrass lane lights'), checkouts),
  ];
}

function lights(store: StoreLayout): THREE.Object3D {
  const [w, d] = S.lights.size;
  const material = new THREE.MeshStandardMaterial({ color: L.ceilingLight.colour, emissive: L.ceilingLight.colour, emissiveIntensity: L.ceilingLight.intensity });
  return placedMesh(store.lights.map(({ x, z }) => ({ x, y: S.lights.y + 0.12, z, yaw: 0, size: [w, 0.06, d] })), material, 'Saltgrass ceiling lights');
}

function entrance(store: StoreLayout, moving: MarketBodies): THREE.Object3D[] {
  const pick = (kind: Fixture['kind']): Fixture[] => store.fixtures.filter((fixture) => fixture.kind === kind);
  const pallets = [...pick('water'), ...pick('firewood')];
  const label = canvasTexture(256, 96, (paint) => {
    paint.fillStyle = '#f4f6f8';
    paint.fillRect(0, 0, 256, 96);
    paint.fillStyle = L.freezer.label;
    paint.font = 'bold 72px Helvetica, Arial, sans-serif';
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.fillText('ICE', 128, 50);
  });
  const freezers = pick('freezer');
  const labels = freezers.flatMap((freezer) => [-1, 1].map((side) => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.73, 0.28), new THREE.MeshStandardMaterial({ map: label, roughness: 0.73 }));
    plane.position.set(freezer.x + side * freezer.width * 0.24 - 0.035, freezer.y + freezer.height * 0.45, freezer.z + freezer.depth / 2 + 0.005);
    plane.name = 'Saltgrass ice label';
    return moving.single(plane, freezer);
  }));
  const bay = pick('cart-bay');
  const bayRails: Span[] = bay.flatMap((fixture): Span[] => {
    const [minX, maxX, y, top, minZ, maxZ] = fixtureSpan(fixture);
    const rail = L.bayRail, rows = [minZ, (minZ + maxZ) / 2, maxZ - rail];
    const lengths = rows.map((z): Span => [minX, maxX, top - rail, top, z, z + rail]);
    const ends = [minX, maxX - rail].flatMap((x): Span[] => [
      ...[top - rail, (y + top) / 2].map((at): Span => [x, x + rail, at, at + rail, minZ, maxZ]),
      ...rows.map((z): Span => [x, x + rail, y, top, z, z + rail]),
    ]);
    return [...lengths, ...ends];
  });
  const bollard = new THREE.InstancedMesh(new THREE.CylinderGeometry(S.bollards.radius, S.bollards.radius, S.bollards.height, 12), standard(L.bollard, 0.5), S.bollards.xs.length);
  const matrix = new THREE.Matrix4();
  S.bollards.xs.forEach((x, i) => bollard.setMatrixAt(i, matrix.makeTranslation(x, S.floorY + S.bollards.height / 2, S.bollards.z)));
  bollard.name = 'Saltgrass bollards';
  bollard.castShadow = false;
  return [
    moving.batch(spanMesh(freezers.map((fixture) => fixtureSpan(fixture)), standard(L.freezer.body, 0.35, 0.2), 'Saltgrass ice freezer'), freezers),
    ...labels, ...iceHardware(freezers, moving), ...deliveries(pallets, moving),
    moving.batch(onGround(spanMesh(bayRails, standard(0x9aa3ab, 0.35, 0.8), 'Saltgrass cart bay rails'), 'solid'), bay),
    moving.batch(bollard, pick('bollard')),
  ];
}

export interface GroceryStoreView {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  readonly sign: THREE.MeshStandardMaterial;
  readonly lit: readonly THREE.MeshStandardMaterial[];
  update(x: number, z: number, seconds: number): void;
}

export function buildGroceryStore(store: StoreLayout, moving: MarketBodies, doors?: DoorRegistry): GroceryStoreView {
  const group = new THREE.Group();
  group.name = 'Saltgrass Market';
  const interior = new THREE.Group();
  const signTexture = storeSign();
  const sign = new THREE.MeshStandardMaterial({ map: signTexture, emissiveMap: signTexture, emissive: 0xffffff, emissiveIntensity: L.signDay, roughness: 0.94, color: 0xb9b8ae });
  const apronMaterial = matteGround(new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk', 0.4, 0.4), color: L.apron, roughness: 0.92 }));
  const { apron, door } = store;
  const crossing = { minX: door.x - S.apron.crossingHalf, maxX: door.x + S.apron.crossingHalf, minZ: apron.maxZ, maxZ: S.apron.maxZ };
  const slab = onGround(new THREE.Mesh(flatRects([apron], S.floorY, 2.5), apronMaterial), 'pavement');
  slab.name = 'Saltgrass entry walk';
  slab.receiveShadow = true;
  const ramp = onGround(new THREE.Mesh(slopedRect(crossing, (_x, z) => S.floorY + (GROCERY.lotY + 0.002 - S.floorY) * (z - crossing.minZ) / (crossing.maxZ - crossing.minZ), 2.5), apronMaterial), 'pavement');
  ramp.name = 'Saltgrass entry ramp';
  const kerbs = onGround(spanMesh(store.fixtures.filter((fixture) => fixture.kind === 'kerb').map((fixture) => fixtureSpan(fixture)), matteGround(new THREE.MeshStandardMaterial({ ...surfaceMaps('kerb', 0.5, 0.5), color: 0xd6d3cb, roughness: 0.92 })), 'Saltgrass entry kerb'), 'pavement');
  const { deliveryPad: pad } = S;
  const delivery = onGround(spanMesh([[pad.minX, pad.maxX, L.padDepth, pad.top, pad.minZ, pad.maxZ - L.padGap]], apronMaterial, 'Saltgrass delivery pad'), 'pavement');
  const room = roomPaints(), tiles = salesFloor(store, room.lit);
  const glass = glazing(store);
  interior.add(...shelving(store, moving, room), ...departments(store, moving, room), lights(store), ...roomDetails(store, room.lit, room.paint));
  const stands = store.fixtures.filter((spot) => spot.kind === 'produce');
  const fruit = interior.getObjectByName('Saltgrass produce');
  group.add(slab, delivery, ramp, kerbs, tiles, ...shell(store, sign, room), ...groceryDressing(store), ...glass.objects, ...entrance(store, moving), interior);
  let open = -1;
  const centreX = (store.footprint.minX + store.footprint.maxX) / 2, centreZ = (store.footprint.minZ + store.footprint.maxZ) / 2;
  const doorState = doors ? doorStateByTag(doors, 'grocery') : null;
  return {
    group, overlays: [], sign, lit: room.lit,
    update(x, z, _seconds) {
      const distance = Math.hypot(x - centreX, z - centreZ);
      group.visible = distance < L.reach;
      interior.visible = distance < L.interiorReach;
      if (fruit) fruit.visible = moving.nearby(stands, x, z, L.displayReach);
      const nextOpen = doorState?.open ?? 0;
      if (nextOpen !== open) {
        open = nextOpen;
        const slide = doorSlide(open);
        for (const leaf of glass.leaves) {
          const side = typeof leaf.userData.side === 'number' ? leaf.userData.side : 1;
          leaf.position.x = door.x + side * (door.halfWidth / 2 + slide);
          leaf.updateMatrix();
          leaf.updateMatrixWorld(true);
        }
      }
    },
  };
}
