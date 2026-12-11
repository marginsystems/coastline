import * as THREE from 'three';
import { GROCERY } from '../../../sim/world/grocery.ts';
import { doorSlide, doorWanted, GROCERY_STORE, stepDoor, type Fixture, type StoreLayout } from '../../../sim/world/grocery-store.ts';
import { onGround } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';
import { canvasTexture, flatRects, placedMesh, slopedRect, spanMesh, type Span } from './grocery-mesh.ts';

export const GROCERY_STORE_LOOK = {
  stucco: 0xe8e0d0,
  trim: 0x2f5a4f,
  trimBand: 0.9,
  roof: 0x8e9196,
  ceiling: 0xdfe0dc,
  floor: 0xd9d4c8,
  apron: 0xcfcbc2,
  mullion: 0x2c3236,
  mullionEvery: 2.2,
  mullionWidth: 0.09,
  glass: { colour: 0x9fb8bd, opacity: 0.22, roughness: 0.04 },
  awning: { depth: 2.2, thickness: 0.22, y: 3.55, colour: 0x2f5a4f },
  sign: { width: 1024, height: 192, metres: [25, 4.6], y: 8.7, face: '#f7f1e3', ink: '#21493f', accent: '#d2502c' },
  signDay: 0.35,
  signNight: 1.9,
  shelf: { frame: 0xe3e4e1, levels: [0.25, 0.7, 1.15, 1.6], product: [0.34, 0.32, 0.26], spacing: 0.42 },
  products: [0xd23b2f, 0xf0b429, 0x2e7d4f, 0x2f6fb0, 0xf2f0e6, 0x8a4b2a, 0xe57a2e, 0x7b3fa0, 0x4fb3bf, 0xc8d64a],
  produce: { table: 0x8a6a48, piles: [0x4f9a3a, 0xc9312b, 0xf2a531, 0xe8d54a, 0x7bb04a, 0x9b3c6b] },
  cooler: { body: 0xf1f2f0, glow: 0xe9f6ff, glowIntensity: 1.4 },
  checkout: { counter: 0x3b4a52, belt: 0x161718, light: 0xf2d25a },
  ceilingLight: { colour: 0xfffaf0, intensity: 2.4 },
  freezer: { body: 0xf4f6f8, label: '#1f6fd0' },
  pallet: { wood: 0xb08a5a, water: 0x3d8fd6, firewood: 0x7a5232 },
  bollard: 0xe3b52b,
  hvac: [[34, 30, 3.2, 1.4, 2.4], [58, 34, 3.6, 1.6, 2.6], [72, 26, 2.8, 1.2, 2.2]],
  interiorReach: 140,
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

function shell(store: StoreLayout, glow: THREE.MeshStandardMaterial): THREE.Object3D[] {
  const { minX, maxX, minZ, maxZ } = store.footprint;
  const h = S.height;
  const stucco = new THREE.MeshStandardMaterial({ ...surfaceMaps('stucco', 0.25, 0.25), color: L.stucco, roughness: 0.9 });
  const walls = spanMesh(store.fixtures.filter((fixture) => fixture.kind === 'wall').map((fixture) => fixtureSpan(fixture)), stucco, 'Saltgrass walls');
  const roof = spanMesh([[minX, maxX, h - 0.2, h + 0.05, minZ, maxZ]], standard(L.roof, 0.85), 'Saltgrass roof');
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX - 2 * S.wall, maxZ - minZ - 2 * S.wall), standard(L.ceiling, 0.9));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set((minX + maxX) / 2, h - 0.21, (minZ + maxZ) / 2);
  ceiling.name = 'Saltgrass ceiling';
  const t = L.trimBand, p = S.parapet;
  const trim = standard(L.trim, 0.7);
  const band = spanMesh([
    [minX - 0.08, maxX + 0.08, h - t, h + 0.25, maxZ - 0.1, maxZ + 0.08],
    [minX - 0.08, minX, h - t, h + 0.25, minZ, maxZ - 0.1],
    [maxX, maxX + 0.08, h - t, h + 0.25, minZ, maxZ - 0.1],
  ], trim, 'Saltgrass fascia');
  const door = store.door.x;
  const parapet = spanMesh([[door - p.halfWidth, door + p.halfWidth, h - t, p.height, maxZ - 1.2, maxZ + 0.1]], stucco, 'Saltgrass parapet');
  const cap = spanMesh([[door - p.halfWidth - 0.15, door + p.halfWidth + 0.15, p.height, p.height + 0.25, maxZ - 1.3, maxZ + 0.2]], trim, 'Saltgrass parapet cap');
  const a = L.awning;
  const awning = spanMesh([[store.glass.minX - 0.6, store.glass.maxX + 0.6, a.y, a.y + a.thickness, maxZ, maxZ + a.depth]], standard(a.colour, 0.6), 'Saltgrass entry canopy');
  const [sw, sh] = L.sign.metres;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), glow);
  sign.position.set(door, L.sign.y + 0.15, maxZ + 0.11);
  sign.name = 'Saltgrass storefront sign';
  const hvac = spanMesh(L.hvac.map(([x, z, w, hh, d]): Span => [x - w / 2, x + w / 2, h + 0.05, h + 0.05 + hh, z - d / 2, z + d / 2]), standard(0xb9bcbf, 0.6, 0.4), 'Saltgrass rooftop units');
  return [walls, roof, ceiling, band, parapet, cap, awning, sign, hvac];
}

function glazing(store: StoreLayout): { objects: THREE.Object3D[]; leaves: THREE.Object3D[] } {
  const glassMaterial = new THREE.MeshStandardMaterial({ color: L.glass.colour, transparent: true, opacity: L.glass.opacity, roughness: L.glass.roughness, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const frame = standard(L.mullion, 0.4, 0.6);
  const front = store.frontZ - S.wall / 2;
  const panes = store.fixtures.filter((fixture) => fixture.kind === 'glass').map((fixture) => {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(fixture.width, fixture.height), glassMaterial);
    pane.position.set(fixture.x, fixture.y + fixture.height / 2, front);
    pane.name = 'Saltgrass storefront glass';
    return pane;
  });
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
    ], standard(L.mullion, 0.4, 0.6), 'Saltgrass door frame'), 'contact');
    leaf.add(pane, rim);
    leaf.userData.side = side;
    leaf.position.set(store.door.x + side * leafWidth / 2, S.floorY, front - 0.18);
    leaf.name = 'Saltgrass sliding door';
    return leaf;
  });
  return { objects: [...panes, spanMesh(mullions, frame, 'Saltgrass mullions'), ...leaves], leaves };
}

function shelving(store: StoreLayout): THREE.Object3D[] {
  const random = seededRandom(9137);
  const shelves = store.fixtures.filter((fixture) => fixture.kind === 'shelf');
  const sh = L.shelf;
  const boards: Span[] = [];
  const products: { x: number; y: number; z: number; colour: number; scale: number }[] = [];
  for (const shelf of shelves) {
    const [minX, maxX, , , minZ, maxZ] = fixtureSpan(shelf);
    const mid = shelf.x;
    boards.push([mid - 0.04, mid + 0.04, shelf.y, shelf.y + shelf.height, minZ, maxZ]);
    for (const level of sh.levels) boards.push([minX, maxX, shelf.y + level - 0.03, shelf.y + level, minZ, maxZ]);
    for (const side of [-1, 1]) for (const level of sh.levels) {
      let colour = sh.levels.indexOf(level);
      for (let z = minZ + sh.spacing / 2; z < maxZ - sh.spacing / 2; z += sh.spacing) {
        if (random() < 0.18) colour = Math.floor(random() * L.products.length);
        const tone = L.products[colour % L.products.length] ?? 0xffffff;
        products.push({ x: mid + side * (maxX - minX) / 4, y: shelf.y + level, z, colour: tone, scale: 0.75 + random() * 0.3 });
      }
    }
  }
  const [pw, ph, pd] = sh.product;
  const items = new THREE.InstancedMesh(new THREE.BoxGeometry(pd, ph, pw), new THREE.MeshStandardMaterial({ roughness: 0.6 }), products.length);
  const matrix = new THREE.Matrix4(), colour = new THREE.Color(), unit = new THREE.Quaternion();
  products.forEach((item, i) => {
    items.setMatrixAt(i, matrix.compose(new THREE.Vector3(item.x, item.y + ph * item.scale / 2, item.z), unit, new THREE.Vector3(1, item.scale, 1)));
    items.setColorAt(i, colour.setHex(item.colour));
  });
  items.instanceMatrix.needsUpdate = true;
  items.name = 'Saltgrass shelf products';
  items.computeBoundingSphere();
  return [onGround(spanMesh(boards, standard(sh.frame, 0.5, 0.3), 'Saltgrass gondolas'), 'contact'), items];
}

function departments(store: StoreLayout): THREE.Object3D[] {
  const random = seededRandom(4421);
  const coolers = store.fixtures.filter((fixture) => fixture.kind === 'cooler');
  const glow = new THREE.MeshStandardMaterial({ color: L.cooler.glow, emissive: L.cooler.glow, emissiveIntensity: L.cooler.glowIntensity, roughness: 0.3 });
  const coolerFaces = coolers.map((cooler): Span => [cooler.x - cooler.width / 2 + 0.2, cooler.x + cooler.width / 2 - 0.2, cooler.y + 0.3, cooler.y + cooler.height - 0.25, cooler.z + cooler.depth / 2, cooler.z + cooler.depth / 2 + 0.02]);
  const produce = store.fixtures.filter((fixture) => fixture.kind === 'produce');
  const piles: { span: Span; colour: number }[] = [];
  for (const stand of produce) {
    for (let i = 0; i < 3; i++) {
      const z0 = stand.z - stand.depth / 2 + i * stand.depth / 3;
      const colour = L.produce.piles[Math.floor(random() * L.produce.piles.length)] ?? 0x4f9a3a;
      piles.push({ span: [stand.x - stand.width / 2 + 0.1, stand.x + stand.width / 2 - 0.1, stand.y + stand.height, stand.y + stand.height + 0.18, z0 + 0.06, z0 + stand.depth / 3 - 0.06], colour });
    }
  }
  const pileMesh = spanMesh(piles.map(({ span }) => span), new THREE.MeshStandardMaterial({ roughness: 0.7 }), 'Saltgrass produce');
  const tint = new THREE.Color();
  piles.forEach(({ colour }, i) => pileMesh.setColorAt(i, tint.setHex(colour)));
  const checkouts = store.fixtures.filter((fixture) => fixture.kind === 'checkout');
  const belts = checkouts.map((counter): Span => [counter.x - counter.width / 2 + 0.08, counter.x + counter.width / 2 - 0.08, counter.y + counter.height, counter.y + counter.height + 0.03, counter.z - counter.depth / 2 + 0.1, counter.z + counter.depth / 6]);
  const registers = checkouts.map((counter): Span => [counter.x - 0.25, counter.x + 0.25, counter.y + counter.height, counter.y + counter.height + 0.32, counter.z + counter.depth / 3 - 0.2, counter.z + counter.depth / 3 + 0.2]);
  const laneLights = checkouts.map((counter): Span => [counter.x - 0.04, counter.x + 0.04, counter.y + counter.height, counter.y + 2.3, counter.z + counter.depth / 2 - 0.12, counter.z + counter.depth / 2 - 0.04]);
  const laneCaps = checkouts.map((counter): Span => [counter.x - 0.18, counter.x + 0.18, counter.y + 2.3, counter.y + 2.62, counter.z + counter.depth / 2 - 0.16, counter.z + counter.depth / 2]);
  return [
    spanMesh(coolers.map((fixture) => fixtureSpan(fixture)), standard(L.cooler.body, 0.4), 'Saltgrass coolers'),
    spanMesh(coolerFaces, glow, 'Saltgrass cooler doors'),
    spanMesh(produce.map((fixture) => fixtureSpan(fixture)), standard(L.produce.table, 0.8), 'Saltgrass produce stands'),
    pileMesh,
    spanMesh(checkouts.map((fixture) => fixtureSpan(fixture)), standard(L.checkout.counter, 0.6), 'Saltgrass checkouts'),
    spanMesh(belts, standard(L.checkout.belt, 0.9), 'Saltgrass checkout belts'),
    spanMesh(registers, standard(0x22262a, 0.4, 0.3), 'Saltgrass registers'),
    spanMesh(laneLights, standard(0x9aa0a6, 0.4, 0.6), 'Saltgrass lane poles'),
    spanMesh(laneCaps, new THREE.MeshStandardMaterial({ color: L.checkout.light, emissive: L.checkout.light, emissiveIntensity: 1.2 }), 'Saltgrass lane lights'),
  ];
}

function lights(store: StoreLayout): THREE.Object3D {
  const [w, d] = S.lights.size;
  const material = new THREE.MeshStandardMaterial({ color: L.ceilingLight.colour, emissive: L.ceilingLight.colour, emissiveIntensity: L.ceilingLight.intensity });
  return placedMesh(store.lights.map(({ x, z }) => ({ x, y: S.lights.y + 0.12, z, yaw: 0, size: [w, 0.06, d] })), material, 'Saltgrass ceiling lights');
}

function entrance(store: StoreLayout): THREE.Object3D[] {
  const pick = (kind: Fixture['kind']): Fixture[] => store.fixtures.filter((fixture) => fixture.kind === kind);
  const deck = S.pallet.deck;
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
  const labels = freezers.map((freezer) => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(freezer.width * 0.7, freezer.height * 0.42), new THREE.MeshStandardMaterial({ map: label, roughness: 0.5 }));
    plane.position.set(freezer.x, freezer.y + freezer.height * 0.6, freezer.z + freezer.depth / 2 + 0.005);
    plane.name = 'Saltgrass ice label';
    return plane;
  });
  const bay = pick('cart-bay');
  const bayRails: Span[] = bay.flatMap((fixture): Span[] => {
    const [minX, maxX, y, top, minZ, maxZ] = fixtureSpan(fixture);
    return [[minX, maxX, top - 0.05, top, maxZ - 0.05, maxZ], [minX, minX + 0.05, y, top, minZ, maxZ], [maxX - 0.05, maxX, y, top, minZ, maxZ], [minX, maxX, top - 0.05, top, (minZ + maxZ) / 2 - 0.025, (minZ + maxZ) / 2 + 0.025]];
  });
  const bollard = new THREE.InstancedMesh(new THREE.CylinderGeometry(S.bollards.radius, S.bollards.radius, S.bollards.height, 12), standard(L.bollard, 0.5), S.bollards.xs.length);
  const matrix = new THREE.Matrix4();
  S.bollards.xs.forEach((x, i) => bollard.setMatrixAt(i, matrix.makeTranslation(x, S.floorY + S.bollards.height / 2, S.bollards.z)));
  bollard.name = 'Saltgrass bollards';
  bollard.castShadow = true;
  const stacks = pallets.map((pallet): Span => [pallet.x - pallet.width / 2 + 0.05, pallet.x + pallet.width / 2 - 0.05, pallet.y + deck, pallet.y + pallet.height, pallet.z - pallet.depth / 2 + 0.05, pallet.z + pallet.depth / 2 - 0.05]);
  const stackMesh = spanMesh(stacks, new THREE.MeshStandardMaterial({ roughness: 0.55 }), 'Saltgrass pallet goods');
  const tint = new THREE.Color();
  pallets.forEach((pallet, i) => stackMesh.setColorAt(i, tint.setHex(pallet.kind === 'water' ? L.pallet.water : L.pallet.firewood)));
  return [
    spanMesh(freezers.map((fixture) => fixtureSpan(fixture)), standard(L.freezer.body, 0.35, 0.2), 'Saltgrass ice freezer'),
    ...labels,
    onGround(spanMesh(pallets.map((pallet): Span => [pallet.x - pallet.width / 2, pallet.x + pallet.width / 2, pallet.y, pallet.y + deck, pallet.z - pallet.depth / 2, pallet.z + pallet.depth / 2]), standard(L.pallet.wood, 0.9), 'Saltgrass pallet decks'), 'contact'),
    stackMesh,
    spanMesh(bayRails, standard(0x9aa3ab, 0.35, 0.8), 'Saltgrass cart bay rails'),
    bollard,
  ];
}

export interface GroceryStoreView {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  readonly sign: THREE.MeshStandardMaterial;
  update(x: number, z: number, seconds: number): void;
}

export function buildGroceryStore(store: StoreLayout): GroceryStoreView {
  const group = new THREE.Group();
  group.name = 'Saltgrass Market';
  const interior = new THREE.Group();
  const signTexture = storeSign();
  const sign = new THREE.MeshStandardMaterial({ map: signTexture, emissiveMap: signTexture, emissive: 0xffffff, emissiveIntensity: L.signDay, roughness: 0.45 });
  const apronMaterial = new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk', 0.4, 0.4), color: L.apron, roughness: 0.92 });
  const { apron, floor, door, frontZ } = store;
  const crossing = { minX: door.x - S.apron.crossingHalf, maxX: door.x + S.apron.crossingHalf, minZ: apron.maxZ, maxZ: S.apron.maxZ };
  const slab = onGround(new THREE.Mesh(flatRects([apron], S.floorY, 2.5), apronMaterial), 'pavement');
  slab.name = 'Saltgrass entry walk';
  slab.receiveShadow = true;
  const ramp = onGround(new THREE.Mesh(slopedRect(crossing, (_x, z) => S.floorY + (GROCERY.lotY + 0.002 - S.floorY) * (z - crossing.minZ) / (crossing.maxZ - crossing.minZ), 2.5), apronMaterial), 'pavement');
  ramp.name = 'Saltgrass entry ramp';
  const kerbs = onGround(spanMesh(store.fixtures.filter((fixture) => fixture.kind === 'kerb').map((fixture) => fixtureSpan(fixture)), new THREE.MeshStandardMaterial({ ...surfaceMaps('kerb', 0.5, 0.5), color: 0xd6d3cb, roughness: 0.92 }), 'Saltgrass entry kerb'), 'pavement');
  const tiles = onGround(new THREE.Mesh(flatRects([floor, { minX: door.x - door.halfWidth, maxX: door.x + door.halfWidth, minZ: floor.maxZ, maxZ: frontZ }], S.floorY, 0.6),
    new THREE.MeshStandardMaterial({ ...surfaceMaps('tiles', 1, 1), color: L.floor, roughness: 0.35 })), 'pavement');
  tiles.name = 'Saltgrass sales floor';
  tiles.receiveShadow = true;
  const glass = glazing(store);
  interior.add(...shelving(store), ...departments(store), lights(store));
  group.add(slab, ramp, kerbs, tiles, ...shell(store, sign), ...glass.objects, ...entrance(store), interior);
  let open = 0, last = Number.NaN;
  const centreX = (store.footprint.minX + store.footprint.maxX) / 2, centreZ = (store.footprint.minZ + store.footprint.maxZ) / 2;
  return {
    group, overlays: [], sign,
    update(x, z, seconds) {
      const dt = Number.isFinite(last) ? Math.min(Math.max(seconds - last, 0), 0.1) : 0;
      last = seconds;
      const distance = Math.hypot(x - centreX, z - centreZ);
      group.visible = distance < L.reach;
      interior.visible = distance < L.interiorReach;
      open = stepDoor(open, doorWanted(store, x, z), dt);
      const slide = doorSlide(open);
      for (const leaf of glass.leaves) {
        const side = typeof leaf.userData.side === 'number' ? leaf.userData.side : 1;
        leaf.position.x = door.x + side * (door.halfWidth / 2 + slide);
      }
    },
  };
}
