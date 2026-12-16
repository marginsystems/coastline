import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { NpcAccessory } from './npc-profiles.ts';

const PROP = {
  lens: 0x11151b,
  frame: 0x26282e,
  cap: 0x274c6b,
  straw: 0xdec899,
  ribbon: 0x3f657a,
  pack: 0x3b4d5e,
  packStrap: 0x202730,
  cup: 0xf4efe4,
  cupSleeve: 0xa67c52,
  cupLid: 0x222529,
  caneWood: 0x5c3c24,
  caneTip: 0x1b1c20,
  hivis: 0xdcf235,
  hivisStripe: 0xe6edf2,
} as const;

export interface AccessoryKit {
  set(accessory: NpcAccessory, frame: 'man' | 'woman'): void;
  dispose(): void;
}

function makePiece(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  geometries: THREE.BufferGeometry[],
): THREE.Mesh {
  geometries.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  parent.add(mesh);
  return mesh;
}

export function attachNpcAccessories(head: THREE.Bone, chest: THREE.Bone, rightHand: THREE.Bone): AccessoryKit {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const mat = (color: number, roughness = 0.72, metalness = 0.08): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    materials.push(m);
    return m;
  };

  const lensMat = mat(PROP.lens, 0.14, 0.45);
  const frameMat = mat(PROP.frame, 0.4, 0.25);
  const capMat = mat(PROP.cap, 0.85, 0);
  const strawMat = mat(PROP.straw, 0.92, 0);
  const ribbonMat = mat(PROP.ribbon, 0.78, 0);
  const packMat = mat(PROP.pack, 0.84, 0);
  const strapMat = mat(PROP.packStrap, 0.88, 0);
  const cupMat = mat(PROP.cup, 0.85, 0);
  const sleeveMat = mat(PROP.cupSleeve, 0.92, 0);
  const lidMat = mat(PROP.cupLid, 0.52, 0.1);
  const caneMat = mat(PROP.caneWood, 0.62, 0.05);
  const tipMat = mat(PROP.caneTip, 0.8, 0);
  const hivisMat = mat(PROP.hivis, 0.66, 0);
  const stripeMat = mat(PROP.hivisStripe, 0.28, 0.4);

  const sunglasses = new THREE.Group();
  sunglasses.position.set(0, 0.088, 0.104);
  for (const side of [-1, 1] as const) {
    makePiece(sunglasses, new THREE.BoxGeometry(0.052, 0.032, 0.012), lensMat, side * 0.035, 0, 0, geometries);
    makePiece(sunglasses, new THREE.BoxGeometry(0.008, 0.009, 0.095), frameMat, side * 0.062, 0.006, -0.048, geometries);
  }
  makePiece(sunglasses, new THREE.BoxGeometry(0.024, 0.008, 0.01), frameMat, 0, 0.007, 0.002, geometries);
  head.add(sunglasses);

  const cap = new THREE.Group();
  cap.position.set(0, 0.162, -0.01);
  const crown = makePiece(cap, new THREE.SphereGeometry(0.108, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), capMat, 0, -0.022, 0, geometries);
  crown.scale.set(0.98, 0.86, 1.14);
  const brim = makePiece(cap, new THREE.CylinderGeometry(0.094, 0.098, 0.008, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84), capMat, 0, -0.018, 0.072, geometries);
  brim.rotation.x = 0.12;
  head.add(cap);

  const sunhat = new THREE.Group();
  sunhat.position.set(0, 0.168, -0.01);
  makePiece(sunhat, new THREE.CylinderGeometry(0.088, 0.104, 0.072, 16), strawMat, 0, 0.018, 0, geometries);
  makePiece(sunhat, new THREE.CylinderGeometry(0.105, 0.106, 0.016, 16), ribbonMat, 0, -0.008, 0, geometries);
  makePiece(sunhat, new THREE.CylinderGeometry(0.205, 0.225, 0.012, 18), strawMat, 0, -0.018, 0, geometries);
  head.add(sunhat);

  const backpack = new THREE.Group();
  backpack.position.set(0, 0.01, -0.175);
  makePiece(backpack, new THREE.BoxGeometry(0.26, 0.34, 0.13), packMat, 0, 0, 0, geometries);
  makePiece(backpack, new THREE.BoxGeometry(0.21, 0.16, 0.05), strapMat, 0, -0.05, -0.075, geometries);
  for (const side of [-1, 1] as const) {
    makePiece(backpack, new THREE.BoxGeometry(0.036, 0.32, 0.018), strapMat, side * 0.1, 0.02, 0.145, geometries);
  }
  chest.add(backpack);

  const hivis = new THREE.Group();
  hivis.position.set(0, -0.01, 0);
  for (const side of [-1, 1] as const) {
    makePiece(hivis, new THREE.BoxGeometry(0.056, 0.36, 0.25), hivisMat, side * 0.092, 0.04, 0.006, geometries);
    makePiece(hivis, new THREE.BoxGeometry(0.024, 0.365, 0.256), stripeMat, side * 0.092, 0.04, 0.006, geometries);
  }
  makePiece(hivis, new THREE.BoxGeometry(0.32, 0.072, 0.24), hivisMat, 0, -0.08, 0.006, geometries);
  makePiece(hivis, new THREE.BoxGeometry(0.326, 0.026, 0.246), stripeMat, 0, -0.08, 0.006, geometries);
  chest.add(hivis);

  const coffee = new THREE.Group();
  coffee.position.set(0.015, 0.055, 0.02);
  makePiece(coffee, new THREE.CylinderGeometry(0.036, 0.026, 0.115, 10), cupMat, 0, 0, 0, geometries);
  makePiece(coffee, new THREE.CylinderGeometry(0.034, 0.03, 0.045, 10), sleeveMat, 0, 0.002, 0, geometries);
  makePiece(coffee, new THREE.CylinderGeometry(0.038, 0.037, 0.014, 10), lidMat, 0, 0.062, 0, geometries);
  rightHand.add(coffee);

  const cane = new THREE.Group();
  cane.position.set(0.01, 0.04, 0.015);
  cane.rotation.x = Math.PI / 2;
  makePiece(cane, new THREE.CylinderGeometry(0.012, 0.01, 0.82, 8), caneMat, 0, -0.41, 0, geometries);
  makePiece(cane, new THREE.CylinderGeometry(0.014, 0.014, 0.035, 8), tipMat, 0, -0.82, 0, geometries);
  const handle = makePiece(cane, new THREE.TorusGeometry(0.042, 0.012, 7, 12, Math.PI), caneMat, 0, 0, -0.042, geometries);
  handle.rotation.y = Math.PI / 2;
  rightHand.add(cane);

  const all: Record<Exclude<NpcAccessory, 'none'>, THREE.Group> = {
    sunglasses, cap, sunhat, backpack, hivis, coffee, cane,
  };
  for (const item of Object.values(all)) item.visible = false;

  let active: NpcAccessory = 'none';
  let lastFrame: 'man' | 'woman' | '' = '';

  return {
    set(accessory, frame) {
      if (accessory === active && frame === lastFrame) return;
      active = accessory;
      lastFrame = frame;
      for (const [key, item] of Object.entries(all)) item.visible = key === accessory;
      if (accessory === 'sunglasses') sunglasses.position.y = frame === 'woman' ? 0.082 : 0.088;
      if (accessory === 'cap') cap.position.y = frame === 'woman' ? 0.154 : 0.162;
      if (accessory === 'sunhat') sunhat.position.y = frame === 'woman' ? 0.16 : 0.168;
    },
    dispose() {
      for (const item of Object.values(all)) item.removeFromParent();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
