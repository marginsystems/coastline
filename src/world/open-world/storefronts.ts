import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { STOREFRONT, type GlassImpact, type Storefront } from '../../../sim/world/storefront.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { sceneryModels } from '../scenery-models.ts';
import { seededRandom } from '../random.ts';
import type { BalconyDoor } from './coastal-people.ts';
import { surfaceMaps } from '../surfaces.ts';

const DETAIL = {
  nearMetres: 44,
  register: { counterY: 1.12, z: -2.85, width: 0.51 },
  lodHysteresis: 5,
  reducedReachShare: 0.44,
  pierWidth: 0.19,
  glassBorder: 0.075,
  frameDepth: 0.18,
  balconyOverhang: 0.38,
  balconyY: 3.55,
  balconyDepth: 1.45,
  railHeight: 1.02,
  shardCount: 36,
  shardSeconds: 1.04,
  shardMinSize: 0.105,
  shardSizeRange: 0.26,
  shardReach: 26,
  shardGravity: 11,
  shardMaxInwardSpeed: 15,
  shardContactPull: 0.23,
  shardLateralDrift: 0.23,
  shardDepthSpeed: 0.21,
  shardSpinPitch: 0.6,
  shardTiltStep: 0.74,
  paneOffset: -0.03,
  paneRoughness: 0.38,
  paneMetalness: 0.04,
  trim: [0x3e423d, 0x526361],
  glass: [0x88a7a9, 0xb5bdab],
  floor: [0x9e9586, 0x848271],
  walls: [0x77716a, 0xae9c80],
  wood: [0x6a5e4e, 0x93764c],
  textile: [0x696f6e, 0x677451],
  awning: [0x3e494a, 0x64654a],
  warmWhite: [0xe7e2d8, 0xf4d7aa],
} as const;

const SHARD_TRIANGLE = new Float32Array([-0.5, -0.35, 0, 0.48, -0.18, 0, -0.07, 0.58, 0]);

interface Shard {
  readonly u: number; readonly y: number; readonly vx: number; readonly vy: number; readonly vz: number;
  readonly size: number; readonly spin: number;
}

function mountStorefront(storefront: Storefront, index: number) {
  const { width } = storefront, half = width / 2, { height, depth } = STOREFRONT;
  const market = storefront.id === 'main-street-market', style = market ? 1 : 0;
  const group = new THREE.Group(), near = new THREE.Group(), far = new THREE.Group();
  group.name = storefront.label;
  group.position.set(storefront.x, 0, storefront.z);
  group.rotation.y = storefront.yaw;
  group.add(far, near);
  const frame = new THREE.MeshStandardMaterial({ color: DETAIL.trim[style], roughness: 0.53, metalness: 0.61 });
  const colouredMetal = new THREE.MeshStandardMaterial({ color: DETAIL.awning[style], roughness: 0.62, metalness: 0.32 });
  const lining = new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 2), color: DETAIL.walls[style], roughness: 0.84 });
  const floor = new THREE.MeshStandardMaterial({ ...surfaceMaps(market ? 'tiles' : 'concrete', 3), color: DETAIL.floor[style], roughness: 0.72 });
  const wood = new THREE.MeshStandardMaterial({ color: DETAIL.wood[style], roughness: 0.78 });
  const textile = new THREE.MeshStandardMaterial({ color: DETAIL.textile[style], roughness: 0.92 });
  const fixture = new THREE.MeshStandardMaterial({ color: DETAIL.warmWhite[style], emissive: DETAIL.warmWhite[style], emissiveIntensity: 0.69, roughness: 0.45 });
  const shade = new THREE.MeshStandardMaterial({ color: 0x202825, roughness: 0.87 });
  const reflected = new THREE.MeshStandardMaterial({
    color: DETAIL.glass[style], roughness: DETAIL.paneRoughness, metalness: DETAIL.paneMetalness, transparent: true, opacity: market ? 0.31 : 0.43,
    depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
  const railGlass = new THREE.MeshStandardMaterial({ color: 0x829390, roughness: 0.27, metalness: 0.5, transparent: true, opacity: 0.46, depthWrite: false });
  const frameParts: BoxPlacement[] = [];
  const part = (x: number, y: number, z: number, w: number, h: number, d: number): BoxPlacement => ({ x, y, z, yaw: 0, size: [w, h, d] });
  const { pierWidth, frameDepth, balconyY, balconyOverhang, railHeight, glassBorder } = DETAIL;
  const balconyDepth = market ? DETAIL.balconyDepth + 0.39 : DETAIL.balconyDepth;
  const widthOfDeck = width + balconyOverhang * 2;
  for (const side of [-1, 1]) {
    frameParts.push(part(side * (half + pierWidth / 2), height / 2, 0, pierWidth, height, frameDepth));
    frameParts.push(part(side * (widthOfDeck / 2 - glassBorder), balconyY + railHeight, balconyDepth / 2, frameDepth, glassBorder, balconyDepth));
    frameParts.push(part(side * (widthOfDeck / 2 - glassBorder), balconyY + railHeight / 2, balconyDepth / 2, glassBorder, railHeight, glassBorder));
  }
  frameParts.push(part(0, height + frameDepth / 2, 0, width + pierWidth * 2, frameDepth, frameDepth));
  frameParts.push(part(0, balconyY + railHeight, balconyDepth, widthOfDeck, glassBorder, frameDepth));
  const railing: BoxPlacement[] = [];
  const railSections = market ? 6 : 3;
  for (let bar = 0; bar <= railSections; bar++) {
    frameParts.push(part(widthOfDeck * (bar / railSections - 0.5), balconyY + railHeight / 2, balconyDepth, glassBorder, railHeight, frameDepth));
    if (bar < railSections && !market) {
      railing.push(part(widthOfDeck * ((bar + 0.5) / railSections - 0.5), balconyY + railHeight * 0.52, balconyDepth,
        widthOfDeck / railSections - glassBorder, railHeight * 0.82, glassBorder));
    }
  }
  if (market) for (const tier of [0.31, 0.58, 0.83]) {
    frameParts.push(part(0, balconyY + railHeight * tier, balconyDepth, widthOfDeck, glassBorder, glassBorder));
  }
  const doorWidth = market ? 1.33 : 2.4;
  const balconyDoor = boxes([part(0, balconyY + 1.09, 0.052, doorWidth, 2.18, glassBorder)], shade);
  for (const side of [-1, 1]) frameParts.push(part(side * doorWidth / 2, balconyY + 1.09, 0.087, glassBorder, 2.18, frameDepth));
  const balcony: BalconyDoor = { x: storefront.x, y: balconyY + 0.03, z: storefront.z, yaw: storefront.yaw, depth: balconyDepth, seed: market ? 756 : 420 + index };
  const glassRails = railing.length ? boxes(railing, railGlass) : null;
  const deck = boxes([part(0, balconyY - 0.09, balconyDepth / 2, widthOfDeck, 0.24, balconyDepth + frameDepth)], lining);
  const facadeTrim = boxes([
    part(0, (height + balconyY) / 2, 0.13, market ? width * 1.07 : width * 0.68, 0.27, 0.29),
    part(0, balconyY + 2.29, 0.03, market ? 1.6 : 3.2, 0.14, 0.23),
  ], colouredMetal);
  group.add(buildingSunSource(deck), buildingSunSource(facadeTrim), buildingSunSource(boxes(frameParts, frame)), buildingSunSource(balconyDoor));
  if (glassRails) group.add(glassRails);
  near.add(boxes(market ? [
    part(-widthOfDeck * 0.33, balconyY + 0.29, 0.93, 0.82, 0.58, 0.47),
    part(widthOfDeck * 0.34, balconyY + 0.29, 0.93, 0.68, 0.58, 0.47),
  ] : [
    part(widthOfDeck * 0.27, balconyY + 0.48, 0.69, 1.17, 0.14, 0.52),
    part(widthOfDeck * 0.27, balconyY + 0.24, 0.69, 0.89, 0.48, 0.44),
    part(-widthOfDeck * 0.31, balconyY + 0.24, 0.87, 0.59, 0.48, 0.55),
  ], wood));
  near.add(boxes([
    part(0, -0.027, -depth / 2, width, 0.088, depth),
    part(0, 0.019, 0.065, width, 0.044, 0.13),
  ], floor));
  near.add(boxes([
    part(0, height - 0.04, -depth / 2, width, 0.068, depth),
    part(0, height / 2, -depth + 0.028, width, height, 0.044),
    ...[-1, 1].map((side) => part(side * (half - 0.025), height / 2, -depth / 2, 0.043, height, depth)),
  ], lining));
  const sideX = half - 0.41;
  if (market) near.add(sceneryModels([{ model: 'register', x: -sideX, y: DETAIL.register.counterY, z: DETAIL.register.z,
    yaw: Math.PI / 2, width: DETAIL.register.width }]));
  near.add(boxes(market ? [
    part(-sideX, 0.52, -3.32, 0.76, 1.04, 2.48),
    part(-sideX, 1.08, -3.32, 0.87, 0.08, 2.62),
    part(sideX, 0.84, -4.68, 0.58, 1.68, 3.05),
    ...[0.46, 0.95, 1.48].map((y) => part(sideX - 0.095, y, -4.68, 0.76, 0.08, 3.1)),
  ] : [
    part(-sideX, 0.41, -3.72, 0.72, 0.82, 2.68),
    part(-sideX, 0.87, -3.72, 0.81, 0.11, 2.61),
    part(sideX, 0.22, -4.38, 0.63, 0.43, 2.44),
  ], wood));
  near.add(boxes(market ? [
    part(sideX - 0.14, 1.16, -3.57, 0.42, 0.34, 0.35),
    part(sideX - 0.12, 1.64, -5.14, 0.37, 0.3, 0.58),
    part(-sideX, 1.19, -4.04, 0.46, 0.15, 0.52),
  ] : [
    part(sideX, 0.46, -4.38, 0.65, 0.16, 2.49),
    part(sideX + 0.22, 0.72, -4.38, 0.2, 0.57, 2.49),
    part(0, 1.9, -depth + 0.075, 2.38, 0.94, 0.086),
  ], textile));
  near.add(boxes(market ? [
    part(-0.91, height - 0.13, -4.16, 0.16, 0.074, 3.42),
    part(0.91, height - 0.13, -4.16, 0.16, 0.074, 3.42),
  ] : [
    part(0, height - 0.12, -1.72, 3.68, 0.075, 0.25),
    part(0, height - 0.12, -4.25, 3.68, 0.075, 0.25),
  ], fixture));
  const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.37, 1), new THREE.MeshStandardMaterial({ color: 0x53634e, roughness: 0.88 }));
  leaf.position.set(market ? -sideX : sideX, 1.01, -1.5);
  leaf.scale.set(0.8, 1.23, 0.8);
  near.add(leaf, boxes([part(leaf.position.x, 0.34, -1.5, 0.36, 0.68, 0.36)], colouredMetal));
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, height), reflected);
  pane.position.set(0, height / 2, DETAIL.paneOffset);
  near.add(pane);
  const paneFittings = boxes(market ? [
    part(-width * 0.24, height / 2, 0.025, glassBorder, height, glassBorder),
    part(width * 0.24, height / 2, 0.025, glassBorder, height, glassBorder),
    part(0, height * 0.79, 0.021, width, glassBorder, glassBorder),
    part(-0.57, height * 0.37, 0.103, glassBorder, 0.39, 0.13),
  ] : [
    part(0, height * 0.81, 0.018, width, glassBorder, glassBorder),
    part(0.86, height * 0.38, 0.102, glassBorder, 0.45, 0.12),
  ], frame);
  near.add(paneFittings);
  const distantPane = boxes([part(0, height / 2, DETAIL.paneOffset, width, height, 0.04)],
    new THREE.MeshStandardMaterial({ color: DETAIL.glass[style], roughness: 0.41, metalness: 0.38 }));
  far.add(distantPane, boxes([part(0, height / 2, -depth + 0.06, width, height, 0.07)], shade));
  near.visible = false;
  group.traverse((object) => { object.frustumCulled = true; });

  const flecks = new THREE.BufferGeometry();
  flecks.setAttribute('position', new THREE.BufferAttribute(SHARD_TRIANGLE, 3));
  flecks.computeVertexNormals();
  const shards = new THREE.InstancedMesh(flecks, new THREE.MeshStandardMaterial({
    color: 0xafcccf, metalness: 0.59, roughness: 0.3, side: THREE.DoubleSide,
  }), DETAIL.shardCount);
  shards.visible = false;
  shards.frustumCulled = false;
  shards.layers.set(UNREFLECTED_LAYER);
  shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(shards);
  const random = seededRandom(market ? 109 : 267);
  const motion: Shard[] = Array.from({ length: DETAIL.shardCount }, () => ({
    u: (random() - 0.5) * width, y: height * (0.25 + random() * 0.72),
    vx: (random() - 0.5) * 4.1, vy: random() * 2.15, vz: 0.5 + random() * 3.1,
    size: DETAIL.shardMinSize + random() * DETAIL.shardSizeRange, spin: 6 + random() * 13,
  }));
  const matrix = new THREE.Matrix4(), at = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const angles = new THREE.Euler(), size = new THREE.Vector3();
  let brokenAt = 0, impact: GlassImpact | null = null;

  return {
    group, balcony,
    overlays: glassRails ? [pane, glassRails, shards] : [pane, shards],
    update(x: number, z: number, reach: number, seconds: number) {
      const distance = Math.hypot(storefront.x - x, storefront.z - z);
      const limit = Math.min(DETAIL.nearMetres, reach * DETAIL.reducedReachShare);
      near.visible = distance <= limit + (near.visible ? DETAIL.lodHysteresis : 0);
      far.visible = !near.visible;
      if (impact !== storefront.impact) {
        impact = storefront.impact;
        brokenAt = seconds;
      }
      pane.visible = paneFittings.visible = distantPane.visible = impact === null;
      const time = seconds - brokenAt;
      shards.visible = impact !== null && time >= 0 && time < DETAIL.shardSeconds && distance < DETAIL.shardReach;
      if (!shards.visible || !impact) return;
      const { u: contactU, y: contactY, inwardSpeed, lateralSpeed } = impact;
      const speed = Math.min(inwardSpeed, DETAIL.shardMaxInwardSpeed);
      const decay = 1 - time / DETAIL.shardSeconds;
      motion.forEach((shard, i) => {
        const drift = shard.vx + lateralSpeed * DETAIL.shardLateralDrift;
        const u = shard.u + (contactU - shard.u) * DETAIL.shardContactPull + drift * time;
        const height = shard.y + ((contactY ?? shard.y) - shard.y) * DETAIL.shardContactPull;
        const y = height + shard.vy * time - DETAIL.shardGravity * time * time / 2;
        const v = -(shard.vz + speed * DETAIL.shardDepthSpeed) * time;
        const scale = y > 0 ? shard.size * Math.sqrt(decay) : 0;
        rotation.setFromEuler(angles.set(shard.spin * time + i, shard.spin * time * DETAIL.shardSpinPitch, i * DETAIL.shardTiltStep));
        shards.setMatrixAt(i, matrix.compose(at.set(u, y, v), rotation, size.setScalar(scale)));
      });
      shards.instanceMatrix.needsUpdate = true;
    },
  };
}

export function buildStorefronts(storefronts: ReadonlyMap<unknown, Storefront>) {
  const group = new THREE.Group();
  const shops = Array.from(storefronts.values(), mountStorefront);
  for (const shop of shops) group.add(shop.group);
  return {
    group, balconies: shops.map((shop) => shop.balcony),
    overlays: shops.flatMap((shop) => shop.overlays),
    update(x: number, z: number, reach: number, seconds: number) {
      for (const shop of shops) shop.update(x, z, reach, seconds);
    },
  };
}
