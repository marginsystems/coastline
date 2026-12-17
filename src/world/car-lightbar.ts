import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { radialGlowTexture } from './textures.ts';

const BAR = {
  width: 1.16,
  height: 0.09,
  depth: 0.24,
  barColor: 0x1a1e24,
  lensWidth: 0.26,
  lensHeight: 0.078,
  lensDepth: 0.26,
  lensOffset: [0.22, 0.44] as const,
  redOn: new THREE.Color(2.8, 0.14, 0.08),
  blueOn: new THREE.Color(0.14, 0.52, 3.0),
  redOff: new THREE.Color(0.32, 0.03, 0.02),
  blueOff: new THREE.Color(0.03, 0.08, 0.34),
  glowSize: 0.72,
  flashHz: 11.5,
} as const;

export interface CarLightbar {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  update(active: boolean, seconds: number, wrecked: boolean): void;
}

function findRoofAnchor(chassis: THREE.Object3D): { readonly y: number; readonly z: number } {
  chassis.updateMatrixWorld(true);
  const chassisInv = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
  const toChassis = new THREE.Matrix4();
  const p = new THREE.Vector3();
  let roofTop = -Infinity;
  const bodyMeshes: THREE.Mesh[] = [];
  chassis.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    if (mats.some((m) => m.name === 'Body' || m.name === 'Paint')) bodyMeshes.push(child);
  });
  for (const mesh of bodyMeshes) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) continue;
    toChassis.multiplyMatrices(chassisInv, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(toChassis);
      if (p.y > roofTop) roofTop = p.y;
    }
  }
  if (!Number.isFinite(roofTop)) {
    const bounds = new THREE.Box3().setFromObject(chassis);
    return {
      y: bounds.isEmpty() ? 1.38 : bounds.max.y * 0.9,
      z: bounds.isEmpty() ? -0.1 : (bounds.min.z + bounds.max.z) * 0.5,
    };
  }
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const mesh of bodyMeshes) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) continue;
    toChassis.multiplyMatrices(chassisInv, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(toChassis);
      if (p.y < roofTop - 0.05) continue;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  return {
    y: roofTop + BAR.height * 0.5 - 0.012,
    z: minZ <= maxZ ? (minZ + maxZ) * 0.5 : 0,
  };
}

export function createCarLightbar(chassis: THREE.Object3D): CarLightbar {
  const anchor = findRoofAnchor(chassis);

  const group = new THREE.Group();
  group.name = 'CarLightbar';
  group.position.set(0, anchor.y, anchor.z);

  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(BAR.width, BAR.height, BAR.depth),
    new THREE.MeshStandardMaterial({ color: BAR.barColor, roughness: 0.35, metalness: 0.65 }),
  );
  housing.castShadow = true;
  group.add(housing);

  const redMat = new THREE.MeshBasicMaterial({ color: BAR.redOff.clone(), toneMapped: false });
  const blueMat = new THREE.MeshBasicMaterial({ color: BAR.blueOff.clone(), toneMapped: false });
  const lensGeo = new THREE.BoxGeometry(BAR.lensWidth, BAR.lensHeight, BAR.lensDepth);
  for (const offset of BAR.lensOffset) {
    const redLens = new THREE.Mesh(lensGeo, redMat);
    redLens.position.set(offset, 0.014, 0);
    const blueLens = new THREE.Mesh(lensGeo, blueMat);
    blueLens.position.set(-offset, 0.014, 0);
    group.add(redLens, blueLens);
  }

  const glowMap = typeof document !== 'undefined' ? radialGlowTexture() : null;
  const redGlowMat = new THREE.SpriteMaterial({
    map: glowMap,
    color: 0xff2818,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const blueGlowMat = new THREE.SpriteMaterial({
    map: glowMap,
    color: 0x2688ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const redGlow = new THREE.Sprite(redGlowMat);
  redGlow.position.set(0.34, 0.08, 0);
  redGlow.scale.setScalar(BAR.glowSize);
  redGlow.layers.set(UNREFLECTED_LAYER);
  const blueGlow = new THREE.Sprite(blueGlowMat);
  blueGlow.position.set(-0.34, 0.08, 0);
  blueGlow.scale.setScalar(BAR.glowSize);
  blueGlow.layers.set(UNREFLECTED_LAYER);
  group.add(redGlow, blueGlow);

  chassis.add(group);
  return {
    group,
    overlays: [redGlow, blueGlow],
    update(active, seconds, wrecked) {
      if (!active || wrecked) {
        redMat.color.copy(BAR.redOff);
        blueMat.color.copy(BAR.blueOff);
        redGlowMat.opacity = 0;
        blueGlowMat.opacity = 0;
        return;
      }
      const phase = Math.sin(seconds * BAR.flashHz);
      const pulse = Math.abs(Math.sin(seconds * BAR.flashHz * 2));
      const redLit = phase >= 0 ? pulse : 0;
      const blueLit = phase < 0 ? pulse : 0;
      redMat.color.copy(BAR.redOff).lerp(BAR.redOn, redLit);
      blueMat.color.copy(BAR.blueOff).lerp(BAR.blueOn, blueLit);
      redGlowMat.opacity = redLit * 0.72;
      blueGlowMat.opacity = blueLit * 0.72;
    },
  };
}

const INTERIOR_SHADOW_SKIP = /^(glass|interior|leather|carpet|seat|dash|cabin|cad_)/i;

export function collectCarStandardMaterials(object: THREE.Object3D, glass: THREE.Object3D[]): THREE.MeshStandardMaterial[] {
  const found = new Set<THREE.MeshStandardMaterial>();
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(child.material) ? child.material : [child.material];
    const glazed = materials.every((material) => material.name === 'Glass');
    const skipShadow = glazed || materials.every((material) => INTERIOR_SHADOW_SKIP.test(material.name));
    child.castShadow = !skipShadow;
    child.receiveShadow = !glazed;
    if (glazed) glass.push(child);
    for (const material of materials) if (material instanceof THREE.MeshStandardMaterial) found.add(material);
  });
  return [...found];
}

export function applyBodyPaintHex(materials: readonly THREE.MeshStandardMaterial[], hex: number): void {
  for (const material of materials) {
    if (material.name !== 'Body' && material.name !== 'Paint') continue;
    if (material.map) continue;
    material.color.setHex(hex);
  }
}
