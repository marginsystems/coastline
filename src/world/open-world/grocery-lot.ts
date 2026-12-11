import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROCERY, type GroceryPlan, type Stall } from '../../../sim/world/grocery.ts';
import { GROCERY_STORE, type Fixture, type Rect } from '../../../sim/world/grocery-store.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { surfaceMaps, surfaceUrl, tiledTexture } from '../surfaces.ts';
import { canvasTexture, decals, flatRects, slopedRect, spanMesh, type Quad, type Span } from './grocery-mesh.ts';

export const GROCERY_LOT_LOOK = {
  asphalt: 0x6a6c70,
  asphaltTile: 6,
  asphaltRoughness: 0.93,
  line: 0xeceae2,
  lineWidth: 0.12,
  lineRoughness: 0.7,
  bayBlue: '#1d5aa8',
  concrete: 0xd6d3cb,
  soil: 0x6b5139,
  soilTile: 2.5,
  arrow: [1.3, 3.2],
  crosswalk: { stripe: 0.45, gap: 0.45, inset: 0.2 },
  stopBar: 0.4,
  pole: { colour: 0x4b5157, radius: 0.11, base: 0.32, baseHeight: 0.55, arm: 1.3, head: [0.95, 0.16, 0.45] },
  lamp: { colour: 0xfff0d2, day: 0.05, night: 4.2 },
  corral: { rail: 0x9aa3ab, bar: 0.05, heights: [0.55, 1.0], sign: 0x1d5aa8 },
  cart: {
    metal: 0xbfc4ca, handle: 0xc2312a, wheel: 0x1c1d20, nest: 0.3, perBayRow: 14,
    frame: [
    [-0.28, 0.28, 0.52, 0.55, -0.42, 0.36], [-0.29, -0.26, 0.55, 0.98, -0.42, 0.36], [0.26, 0.29, 0.55, 0.98, -0.42, 0.36],
    [-0.28, 0.28, 0.55, 0.98, -0.44, -0.41], [-0.28, 0.28, 0.95, 0.98, -0.42, 0.36], [-0.28, 0.28, 0.42, 0.45, -0.36, 0.3],
    [-0.27, -0.24, 0.1, 0.98, 0.36, 0.39], [0.24, 0.27, 0.1, 0.98, 0.36, 0.39], [-0.24, -0.21, 0.1, 0.52, -0.36, -0.33], [0.21, 0.24, 0.1, 0.52, -0.36, -0.33],
    ],
    handleBar: [[-0.3, 0.3, 0.99, 1.04, 0.42, 0.47]],
    wheels: [[-0.27, -0.23, 0, 0.1, 0.36, 0.42], [0.23, 0.27, 0, 0.1, 0.36, 0.42], [-0.24, -0.2, 0, 0.1, -0.36, -0.3], [0.2, 0.24, 0, 0.1, -0.36, -0.3]],
  },
  pylon: { frame: 0x26463f, face: '#f6f1e4', ink: '#1f4a3f', accent: '#d2502c', cabinet: [2.4, 2.2, 0.45], post: 0.2, lift: 3.9 },
  reach: 900,
  detail: 220,
} as const;

const L = GROCERY_LOT_LOOK;

function standard(colour: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: colour, roughness, metalness });
}

function stallLines(plan: GroceryPlan): Rect[] {
  const half = L.lineWidth / 2;
  const { fromZ, count, width } = GROCERY.stall;
  const rects: Rect[] = [];
  for (const row of GROCERY.rows) {
    for (let k = 0; k <= count; k++) {
      const z = fromZ + k * width;
      rects.push({ minX: row.minX, maxX: row.maxX, minZ: z - half, maxZ: z + half });
    }
    if (!row.double) continue;
    const centre = (row.minX + row.maxX) / 2;
    for (let k = 0; k < count; k++) {
      const z = fromZ + k * width;
      rects.push({ minX: centre - half, maxX: centre + half, minZ: z + half, maxZ: z + width - half });
    }
  }
  const { door } = plan.store;
  const { stripe, gap, inset } = L.crosswalk;
  const cross = GROCERY_STORE.apron.crossingHalf;
  for (let x = door.x - cross + inset; x + stripe <= door.x + cross - inset + 1e-6; x += stripe + gap) {
    rects.push({ minX: x, maxX: x + stripe, minZ: GROCERY.fireLane.minZ + inset, maxZ: GROCERY.fireLane.maxZ - inset });
  }
  for (const drive of plan.drives) {
    const { surface } = drive;
    if (surface.maxX <= plan.lot.minX + 1e-6) {
      rects.push({ minX: plan.lot.minX + 0.3, maxX: plan.lot.minX + 0.3 + L.stopBar, minZ: (surface.minZ + surface.maxZ) / 2, maxZ: surface.maxZ - 0.3 });
    } else {
      const x = (surface.minX + surface.maxX) / 2;
      rects.push({ minX: x, maxX: surface.maxX - 0.3, minZ: plan.lot.maxZ - 0.3 - L.stopBar, maxZ: plan.lot.maxZ - 0.3 });
    }
  }
  return rects;
}

function stallDecal(stall: Stall): Quad {
  const inset = L.lineWidth / 2 + 0.03;
  return { x: stall.x, z: stall.z, yaw: stall.half === 0 ? Math.PI / 2 : -Math.PI / 2, width: stall.maxZ - stall.minZ - 2 * inset, length: stall.maxX - stall.minX - 2 * inset };
}

const bayTexture = (): THREE.CanvasTexture => canvasTexture(128, 256, (paint) => {
  paint.fillStyle = L.bayBlue;
  paint.fillRect(0, 0, 128, 256);
  paint.fillStyle = '#f4f4f0';
  paint.beginPath();
  paint.arc(58, 120, 10, 0, Math.PI * 2);
  paint.fill();
  paint.fillRect(50, 136, 14, 46);
  paint.fillRect(50, 168, 40, 12);
  paint.fillRect(84, 168, 10, 34);
  paint.lineWidth = 9;
  paint.strokeStyle = '#f4f4f0';
  paint.beginPath();
  paint.arc(62, 186, 26, Math.PI * 0.55, Math.PI * 1.75);
  paint.stroke();
});

const hatchTexture = (): THREE.CanvasTexture => canvasTexture(128, 256, (paint) => {
  paint.clearRect(0, 0, 128, 256);
  paint.strokeStyle = '#f2f1ea';
  paint.lineWidth = 12;
  paint.strokeRect(6, 6, 116, 244);
  for (let y = -128; y < 256; y += 36) {
    paint.beginPath();
    paint.moveTo(0, y);
    paint.lineTo(128, y + 128);
    paint.stroke();
  }
});

const arrowTexture = (): THREE.CanvasTexture => canvasTexture(128, 256, (paint) => {
  paint.clearRect(0, 0, 128, 256);
  paint.fillStyle = '#f0eee6';
  paint.beginPath();
  paint.moveTo(64, 6);
  paint.lineTo(122, 92);
  paint.lineTo(82, 92);
  paint.lineTo(82, 250);
  paint.lineTo(46, 250);
  paint.lineTo(46, 92);
  paint.lineTo(6, 92);
  paint.closePath();
  paint.fill();
});

function decalMesh(quads: readonly Quad[], y: number, map: THREE.Texture, name: string, cutout: boolean): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ map, roughness: L.lineRoughness, alphaTest: cutout ? 0.5 : 0, transparent: false });
  const mesh = onGround(new THREE.Mesh(decals(quads, y), material), 'paint');
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

function islandSpans(rect: Rect): Span[] {
  const { width: k, height } = GROCERY.kerb;
  const { minX, maxX, minZ, maxZ } = rect;
  return [
    [minX, maxX, 0, height, minZ, minZ + k], [minX, maxX, 0, height, maxZ - k, maxZ],
    [minX, minX + k, 0, height, minZ + k, maxZ - k], [maxX - k, maxX, 0, height, minZ + k, maxZ - k],
  ];
}

function perimeterSpans(plan: GroceryPlan): Span[] {
  const { width: k, height } = GROCERY.kerb;
  const { lot } = plan;
  const west = plan.drives.find((drive) => drive.surface.maxX <= lot.minX + 1e-6)?.surface;
  const south = plan.drives.find((drive) => drive.surface.minZ >= lot.maxZ - 1e-6)?.surface;
  const spans: Span[] = [[lot.maxX, lot.maxX + k, 0, height, lot.minZ, lot.maxZ]];
  if (west) spans.push([lot.minX - k, lot.minX, 0, height, lot.minZ, west.minZ], [lot.minX - k, lot.minX, 0, height, west.maxZ, lot.maxZ]);
  if (south) spans.push([lot.minX - k, south.minX, 0, height, lot.maxZ, lot.maxZ + k], [south.maxX, lot.maxX + k, 0, height, lot.maxZ, lot.maxZ + k]);
  return spans;
}

interface Transform {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

function kit(parts: readonly Span[], transforms: readonly Transform[], material: THREE.Material, name: string): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, parts.length * transforms.length);
  const outer = new THREE.Matrix4(), inner = new THREE.Matrix4(), rotation = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let i = 0;
  for (const t of transforms) {
    outer.compose(new THREE.Vector3(t.x, t.y, t.z), rotation.setFromAxisAngle(up, t.yaw), new THREE.Vector3(1, 1, 1));
    for (const [minX, maxX, minY, maxY, minZ, maxZ] of parts) {
      inner.compose(new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2), new THREE.Quaternion(), new THREE.Vector3(maxX - minX, maxY - minY, maxZ - minZ));
      mesh.setMatrixAt(i++, outer.clone().multiply(inner));
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function cartTransforms(plan: GroceryPlan): Transform[] {
  const carts: Transform[] = [];
  for (const fixture of plan.lots) {
    if (fixture.kind === 'cart') carts.push({ x: fixture.x, y: fixture.y, z: fixture.z, yaw: fixture.yaw });
    if (fixture.kind === 'corral') for (let i = 0; i < 3; i++) carts.push({ x: fixture.x - 1.3 + i * L.cart.nest, y: fixture.y, z: fixture.z, yaw: Math.PI / 2 });
  }
  const bay = plan.store.fixtures.find((fixture) => fixture.kind === 'cart-bay');
  if (bay) {
    for (let row = 0; row < GROCERY_STORE.cartBay.rows; row++) {
      const z = bay.z - bay.depth / 2 + (row + 0.5) * bay.depth / GROCERY_STORE.cartBay.rows;
      for (let i = 0; i < L.cart.perBayRow; i++) carts.push({ x: bay.x - bay.width / 2 + 0.7 + i * L.cart.nest, y: bay.y, z, yaw: -Math.PI / 2 });
    }
  }
  return carts;
}

function corralSpans(fixture: Fixture): Span[] {
  const half = fixture.width / 2, side = fixture.depth / 2, b = L.corral.bar, top = fixture.height;
  const spans: Span[] = [];
  for (const h of L.corral.heights) {
    spans.push([-half, half, h - b, h, -side, -side + b], [-half, half, h - b, h, side - b, side]);
    spans.push([half - b, half, h - b, h, -side, side]);
  }
  for (const x of [-half, half - b]) for (const z of [-side, side - b]) spans.push([x, x + b, 0, top, z, z + b]);
  return spans;
}

function poles(plan: GroceryPlan, lampMaterial: THREE.MeshStandardMaterial): THREE.Object3D[] {
  const p = L.pole;
  const spots = plan.lots.filter((fixture) => fixture.kind === 'pole');
  const shaft = new THREE.CylinderGeometry(p.radius * 0.8, p.radius, GROCERY.pole.height, 10);
  const shafts = new THREE.InstancedMesh(shaft, standard(p.colour, 0.5, 0.6), spots.length);
  const base = new THREE.InstancedMesh(new THREE.CylinderGeometry(p.base, p.base, p.baseHeight, 12), standard(L.concrete, 0.9), spots.length);
  const matrix = new THREE.Matrix4();
  spots.forEach((spot, i) => {
    shafts.setMatrixAt(i, matrix.makeTranslation(spot.x, GROCERY.pole.height / 2, spot.z));
    base.setMatrixAt(i, matrix.makeTranslation(spot.x, p.baseHeight / 2, spot.z));
  });
  shafts.name = 'Saltgrass lot light poles';
  base.name = 'Saltgrass lot pole footings';
  const [hw, hh, hd] = p.head;
  const arms: Span[] = [], heads: Span[] = [];
  for (const spot of spots) {
    const y = GROCERY.pole.height;
    arms.push([spot.x - 0.05, spot.x + 0.05, y - 0.3, y - 0.2, spot.z - p.arm, spot.z + p.arm]);
    for (const dz of [-p.arm, p.arm]) heads.push([spot.x - hw / 2, spot.x + hw / 2, y - 0.3 - hh, y - 0.3, spot.z + dz - hd / 2, spot.z + dz + hd / 2]);
  }
  return [shafts, base, spanMesh(arms, standard(p.colour, 0.5, 0.6), 'Saltgrass lot light arms'), spanMesh(heads, lampMaterial, 'Saltgrass lot luminaires')];
}

function pylon(plan: GroceryPlan): THREE.Object3D[] {
  const spot = plan.lots.find((fixture) => fixture.kind === 'pylon');
  if (!spot) return [];
  const p = L.pylon;
  const [cw, ch, cd] = p.cabinet;
  const frame = standard(p.frame, 0.6, 0.3);
  const posts = spanMesh([-1, 1].map((side): Span => {
    const x = spot.x + side * (cw / 2 - p.post);
    return [x - p.post / 2, x + p.post / 2, 0, spot.height, spot.z - p.post / 2, spot.z + p.post / 2];
  }), frame, 'Saltgrass pylon posts');
  const cabinet = spanMesh([[spot.x - cw / 2, spot.x + cw / 2, p.lift, p.lift + ch, spot.z - cd / 2, spot.z + cd / 2]], frame, 'Saltgrass pylon cabinet');
  const face = canvasTexture(256, 256, (paint) => {
    paint.fillStyle = p.face;
    paint.fillRect(0, 0, 256, 256);
    paint.fillStyle = p.accent;
    paint.fillRect(0, 196, 256, 60);
    paint.fillStyle = p.ink;
    paint.textAlign = 'center';
    paint.font = 'bold 62px Georgia, serif';
    paint.fillText('Saltgrass', 128, 104, 232);
    paint.font = 'bold 44px Helvetica, Arial, sans-serif';
    paint.fillText('MARKET', 128, 160, 232);
    paint.fillStyle = '#fff7ea';
    paint.font = 'bold 26px Helvetica, Arial, sans-serif';
    paint.fillText('PHARMACY · BAKERY', 128, 236, 240);
  });
  const material = new THREE.MeshStandardMaterial({ map: face, emissiveMap: face, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.4 });
  const sides = [1, -1].map((side) => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(cw - 0.16, ch - 0.16), material);
    plane.position.set(spot.x, p.lift + ch / 2, spot.z + side * (cd / 2 + 0.005));
    plane.rotation.y = side > 0 ? 0 : Math.PI;
    plane.name = 'Saltgrass pylon face';
    return plane;
  });
  return [posts, cabinet, ...sides];
}

export interface GroceryLot {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  readonly signs: readonly THREE.MeshStandardMaterial[];
  readonly lamps: THREE.MeshStandardMaterial;
  update(x: number, z: number): void;
}

export function buildGroceryLot(plan: GroceryPlan): GroceryLot {
  const group = new THREE.Group();
  group.name = 'Saltgrass Market lot';
  const detail = new THREE.Group();
  const asphalt = new THREE.MeshStandardMaterial({ ...surfaceMaps('asphalt', 1, 1), color: L.asphalt, roughness: L.asphaltRoughness });
  const paved = [flatRects([plan.lot], plan.lotY, L.asphaltTile)];
  for (const drive of plan.drives) {
    const { surface, fromY } = drive;
    const outerX = surface.maxX <= plan.lot.minX + 1e-6;
    paved.push(slopedRect(surface, (x, z) => outerX
      ? fromY + (plan.lotY - fromY) * (x - surface.minX) / (surface.maxX - surface.minX)
      : fromY + (plan.lotY - fromY) * (surface.maxZ - z) / (surface.maxZ - surface.minZ), L.asphaltTile));
  }
  const slab = onGround(new THREE.Mesh(mergeGeometries(paved), asphalt), 'lot');
  slab.name = 'Saltgrass lot asphalt';
  slab.receiveShadow = true;
  const paintY = plan.lotY + groundLift('paint');
  const lines = onGround(new THREE.Mesh(flatRects(stallLines(plan), paintY, 1), standard(L.line, L.lineRoughness)), 'paint');
  lines.name = 'Saltgrass lot stall lines';
  lines.receiveShadow = true;
  const bays = decalMesh(plan.stalls.filter((stall) => stall.use === 'accessible').map(stallDecal), paintY, bayTexture(), 'Saltgrass accessible bays', false);
  const hatches = decalMesh(plan.stalls.filter((stall) => stall.use === 'access-aisle').map(stallDecal), paintY, hatchTexture(), 'Saltgrass access aisles', true);
  const [aw, al] = L.arrow;
  const arrows = decalMesh(plan.arrows.map((arrow) => ({ x: arrow.x, z: arrow.z, yaw: arrow.yaw + Math.PI, width: aw, length: al })), paintY, arrowTexture(), 'Saltgrass lot arrows', true);
  const concrete = new THREE.MeshStandardMaterial({ ...surfaceMaps('kerb', 0.5, 0.5), color: L.concrete, roughness: 0.92 });
  const kerbs = onGround(spanMesh([...plan.islands.flatMap(islandSpans), ...perimeterSpans(plan)], concrete, 'Saltgrass lot kerbs'), 'pavement');
  const k = GROCERY.kerb.width;
  const soil = onGround(new THREE.Mesh(flatRects(plan.islands.map((island) => ({ minX: island.minX + k, maxX: island.maxX - k, minZ: island.minZ + k, maxZ: island.maxZ - k })), GROCERY.soilY, L.soilTile),
    new THREE.MeshStandardMaterial({ map: tiledTexture(surfaceUrl('bark', 'diff'), true, 1, 1), normalMap: tiledTexture(surfaceUrl('bark', 'nor_gl'), false, 1, 1), color: L.soil, roughness: 1 })), 'verge');
  soil.name = 'Saltgrass island mulch';
  soil.receiveShadow = true;
  const lamps = new THREE.MeshStandardMaterial({ color: 0x2b2d30, emissive: L.lamp.colour, emissiveIntensity: L.lamp.day, roughness: 0.5 });
  const carts = cartTransforms(plan);
  const corrals = plan.lots.filter((fixture) => fixture.kind === 'corral');
  const rail = standard(L.corral.rail, 0.35, 0.8);
  const corralMeshes = corrals.map((corral) => kit(corralSpans(corral), [{ x: corral.x, y: corral.y, z: corral.z, yaw: corral.yaw }], rail, 'Saltgrass cart corral'));
  detail.add(
    kit(L.cart.frame, carts, standard(L.cart.metal, 0.35, 0.85), 'Saltgrass carts'),
    kit(L.cart.handleBar, carts, standard(L.cart.handle, 0.5), 'Saltgrass cart handles'),
    onGround(kit(L.cart.wheels, carts, standard(L.cart.wheel, 0.8), 'Saltgrass cart wheels'), 'contact'),
    ...corralMeshes,
  );
  const signs = pylon(plan);
  group.add(slab, lines, bays, hatches, arrows, kerbs, soil, ...poles(plan, lamps), ...signs, detail);
  const signMaterials = signs.flatMap((object) => object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial && object.material.emissiveMap ? [object.material] : []);
  const centreX = (plan.site.minX + plan.site.maxX) / 2, centreZ = (plan.site.minZ + plan.site.maxZ) / 2;
  return {
    group, overlays: [lines, bays, hatches, arrows], signs: [...new Set(signMaterials)], lamps,
    update(x, z) {
      const distance = Math.hypot(x - centreX, z - centreZ);
      group.visible = distance < L.reach;
      detail.visible = distance < L.detail;
    },
  };
}
