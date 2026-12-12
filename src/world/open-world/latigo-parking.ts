import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { StreetFixture } from '../../../sim/world/street-furniture.ts';
import type { World } from '../../../sim/world/world.ts';
import { furnitureGeometry } from './shop-street.ts';
import { sceneryModels } from '../scenery-models.ts';
import { surfaceMaps } from '../surfaces.ts';
import { propInstances } from './prop-instances.ts';

const STOP = {
  bevel: 0.026, roughness: 0.87, reflector: [0.079, 0.037, 0.003], anchor: [0.017, 0.017, 0.014, 6],
  stripe: 0.11, bolt: 0.145, dark: 0x4f4940, band: 0xf4bc49, cement: 0x938b77,
} as const;

const SEDAN = {
  plateWidth: 0.325, plateHeight: 0.17, frame: 0.09, plateY: 0.79, inset: 0.041,
  canvas: [512, 256], paintRoughness: 0.58, reflectivity: 0.65,
} as const;

function parkedSedan(length: number) {
  const model = sceneryModels([{ model: 'parked-sedan', x: 0, y: 0, z: 0, yaw: 0, width: length }], true, undefined, (batch) => {
    if (!(batch.material instanceof THREE.MeshStandardMaterial)) return;
    const paint = batch.material.clone();
    paint.roughness = SEDAN.paintRoughness;
    paint.envMapIntensity = SEDAN.reflectivity;
    batch.material = paint;
  });
  const panel = document.createElement('canvas');
  [panel.width, panel.height] = SEDAN.canvas;
  const c = panel.getContext('2d');
  if (!c) throw new Error('Unavailable registration canvas');
  c.fillStyle = '#252823';
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = '#e6e4d9';
  c.fillRect(14, 14, 484, 228);
  c.textAlign = 'center';
  c.font = 'bold italic 42px cursive';
  c.fillStyle = '#a43f35';
  c.fillText('California', 256, 65);
  c.font = 'bold 102px Arial';
  c.fillStyle = '#263549';
  c.fillText('8CST427', 256, 181, 429);
  c.font = 'bold 19px Arial';
  c.fillText('LATIGO  •  MALIBU', 256, 222);
  c.fillStyle = '#d49b43';
  c.fillRect(425, 24, 54, 34);
  for (const x of [101, 411]) {
    for (const y of [39, 215]) {
      c.fillStyle = '#504d42';
      c.beginPath();
      c.arc(x, y, 7, 0, 2 * Math.PI);
      c.fill();
    }
  }
  const map = new THREE.CanvasTexture(panel);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const { plateWidth, plateHeight, inset, plateY, frame } = SEDAN;
  const surround = new THREE.Mesh(new RoundedBoxGeometry(plateWidth, plateHeight, frame, 1, 0.008), new THREE.MeshStandardMaterial({ color: 0x212327 }));
  surround.position.set(0, plateY, -length / 2 + inset);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(plateWidth, plateHeight), new THREE.MeshStandardMaterial({ map }));
  plate.rotation.y = Math.PI;
  plate.position.set(0, plateY, surround.position.z - frame / 2 - 0.001);
  model.add(surround, plate);
  return model;
}

function wheelBlock(fixture: StreetFixture) {
  const { halfWidth, halfLength, height } = fixture;
  const block = new THREE.Group();
  const base = new THREE.Mesh(
    new RoundedBoxGeometry(halfWidth * 2, height, halfLength * 2, 2, STOP.bevel),
    new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk'), color: STOP.cement, roughness: STOP.roughness }),
  );
  base.position.y = height / 2;
  block.add(base);
  const strip = new THREE.MeshStandardMaterial({ color: STOP.band, roughness: 0.52 });
  const bolt = new THREE.MeshStandardMaterial({ color: STOP.dark, roughness: 0.62, metalness: 0.5 });
  for (const side of [-1, 1]) {
    const anchor = new THREE.Mesh(new THREE.CylinderGeometry(...STOP.anchor), bolt);
    anchor.position.set(side * STOP.bolt, height, 0);
    block.add(anchor);
    for (const face of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(...STOP.reflector), strip);
      stripe.position.set(side * STOP.stripe, height * 0.55, face * halfLength);
      block.add(stripe);
    }
  }
  block.traverse((part) => { part.receiveShadow = true; part.castShadow = true; });
  return block;
}

export function latigoParking(world: World) {
  const group = new THREE.Group();
  const moving = propInstances(world);
  for (const fixture of world.scenery.furniture.fixtures) {
    const { x, y, z, yaw, halfLength } = fixture;
    const model = fixture.model === 'parked-sedan'
      ? parkedSedan(halfLength * 2)
      : wheelBlock(fixture);
    const rest = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    model.name = fixture.model;
    model.matrixAutoUpdate = false;
    model.matrix.copy(rest);
    model.matrixWorldNeedsUpdate = true;
    group.add(model);
    moving.link(fixture, (delta) => {
      model.matrix.multiplyMatrices(delta, rest);
      model.matrixWorldNeedsUpdate = true;
    });
  }
  for (const kind of ['table', 'chair'] as const) {
    const items = world.scenery.furniture.coffee.filter(({ prop }) => prop.model === 'cafe-' + kind);
    if (!items.length) continue;
    const geometry = furnitureGeometry(kind);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) throw new Error('Missing Latigo Coffee furniture bounds');
    const extents = bounds.getSize(new THREE.Vector3());
    geometry.center();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, color: kind === 'chair' ? 0x70a4a3 : 0xe2ceab, roughness: 0.68,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = 'Latigo Coffee ' + kind;
    mesh.castShadow = mesh.receiveShadow = true;
    items.forEach(({ prop, turn }, i) => {
      const w = 2 * (turn ? prop.halfLength : prop.halfWidth);
      const d = 2 * (turn ? prop.halfWidth : prop.halfLength);
      const scale = new THREE.Vector3(w / extents.x, prop.height / extents.y, d / extents.z);
      mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(prop.yaw + turn).scale(scale)
        .setPosition(prop.x, prop.y + prop.height / 2, prop.z));
      moving.bind(prop, mesh, i);
    });
    group.add(mesh);
  }
  return { group, update: moving.update };
}
