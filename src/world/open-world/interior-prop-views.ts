import * as THREE from 'three';
import {
  interiorPropsNear,
  type InteriorPropDef,
  type InteriorPropState,
} from '../../../sim/world/interior-props.ts';
import type { World } from '../../../sim/world/world.ts';
import { makeDynamicBatch, uploadBatch } from './interior-batches.ts';
import { furnitureGeometry, furnitureMaterial } from './furniture-form.ts';
import { PIECE } from './furniture-pieces.ts';
import { interiorSurface } from './interior-materials.ts';
import type { FittingPut } from './interior-put.ts';
import { taskChair } from './office-furniture.ts';

const PROP_VIEW = {
  reach: 42,
  refreshMetres: 12,
  maxMatte: 3200,
  maxMetal: 1800,
  maxCyl: 2600,
  maxLamps: 640,
  maxSoft: 1800,
  leaves: 13,
  drumRed: 0xc9352b,
  drumBand: 0xeeb934,
  propaneWhite: 0xe6e8e6,
  propaneValve: 0xc5a258,
  darkMetal: 0x2f3439,
  steel: 0x9aa4ac,
  toolRed: 0xc23c31,
  crateWood: 0xa4794f,
  crateTrim: 0x7b5838,
  boxCardboard: 0xb8966b,
  boxTape: 0xd4c29c,
  leather: 0x30363e,
  stoolSeat: 0x9d4338,
  potTerra: 0x9e6346,
  tireBlack: 0x26292d,
  vaseBlue: 0x2e6f8c,
  bottleGreen: 0x3b7a4f,
  lampShade: 0xf4e4c4,
  screenGlow: 0x7fd6f5,
  ledGreen: 0x45e88e,
  ledAmber: 0xf5a631,
  fuseOrange: 0xff6b22,
  charred: 0x23201e,
  shardGlass: 0xaad8e6,
} as const;

const BUCKETS = ['matte', 'metal', 'cyl', 'lamps', 'soft'] as const;
type Bucket = typeof BUCKETS[number];

export interface InteriorPropViews {
  readonly group: THREE.Group;
  update(x: number, z: number): void;
  dispose(): void;
}

const propQuat = new THREE.Quaternion();
const leafQuat = new THREE.Quaternion();
const propEuler = new THREE.Euler();
const partPos = new THREE.Vector3();
const partScl = new THREE.Vector3();
const partMat = new THREE.Matrix4();
const tmpColor = new THREE.Color();

export function buildInteriorPropViews(world: World): InteriorPropViews {
  const group = new THREE.Group();
  group.name = 'Interactive interior physics props';

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
  const matteMat = interiorSurface(0xffffff, 0.82, 0.06, undefined, undefined, 'wall');
  const metalMat = interiorSurface(0xffffff, 0.36, 0.68, undefined, undefined, 'metal');
  const cylMat = interiorSurface(0xffffff, 0.44, 0.54, undefined, undefined, 'metal');
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

  const matteMesh = makeDynamicBatch('Interior prop matte parts', boxGeo, matteMat, PROP_VIEW.maxMatte);
  const metalMesh = makeDynamicBatch('Interior prop metal parts', boxGeo, metalMat, PROP_VIEW.maxMetal);
  const cylMesh = makeDynamicBatch('Interior prop cylinder parts', cylGeo, cylMat, PROP_VIEW.maxCyl);
  const lampMesh = makeDynamicBatch('Interior prop emissive parts', boxGeo, lampMat, PROP_VIEW.maxLamps);
  const leafGeo = furnitureGeometry('fabric'), leafMat = furnitureMaterial('fabric');
  const leafMesh = makeDynamicBatch('Interior prop soft parts', leafGeo, leafMat, PROP_VIEW.maxSoft);
  group.add(matteMesh, metalMesh, cylMesh, lampMesh, leafMesh);

  const meshes: Readonly<Record<Bucket, THREE.InstancedMesh>> = { matte: matteMesh, metal: metalMesh, cyl: cylMesh, lamps: lampMesh, soft: leafMesh };
  const counts: Record<Bucket, number> = { matte: 0, metal: 0, cyl: 0, lamps: 0, soft: 0 };

  const emitWorld = (bucket: Bucket, x: number, y: number, z: number, quat: THREE.Quaternion, sx: number, sy: number, sz: number, color: number): void => {
    const mesh = meshes[bucket], idx = counts[bucket];
    if (idx >= mesh.instanceMatrix.count) return;
    partPos.set(x, y, z);
    partScl.set(sx, sy, sz);
    partMat.compose(partPos, quat, partScl);
    mesh.setMatrixAt(idx, partMat);
    tmpColor.setHex(color);
    mesh.setColorAt(idx, tmpColor);
    counts[bucket] = idx + 1;
  };

  const emitProp = (def: InteriorPropDef, st: InteriorPropState): void => {
    propEuler.set(st.pitch, st.yaw, st.roll, 'YXZ');
    propQuat.setFromEuler(propEuler);
    const cx = st.x;
    const cy = st.y + def.halfY;
    const cz = st.z;

    const part = (bucket: Bucket, lx: number, localBottomCenterY: number, lz: number, sx: number, sy: number, sz: number, color: number): void => {
      partPos.set(lx, localBottomCenterY - def.halfY, lz).applyQuaternion(propQuat);
      emitWorld(bucket, cx + partPos.x, cy + partPos.y, cz + partPos.z, propQuat, sx, sy, sz, color);
    };

    const fitted: FittingPut = (shape, lx, y, lz, sx, sy, sz, color, extra) => {
      const { yaw = 0, pitch = 0 } = typeof extra === 'object' ? extra : {};
      leafQuat.setFromEuler(propEuler.set(pitch, yaw, 0, 'YXZ')).premultiply(propQuat);
      partPos.set(lx, y - def.halfY, lz).applyQuaternion(propQuat);
      emitWorld(shape === 'fabric' ? 'soft' : shape === 'joinery' ? 'matte' : 'cyl', cx + partPos.x, cy + partPos.y, cz + partPos.z, leafQuat, sx, sy, sz, color);
    };

    if (st.exploded) {
      propEuler.set(0, st.yaw, 0, 'YXZ');
      propQuat.setFromEuler(propEuler);
      emitWorld('cyl', st.x, def.floorY + 0.015, st.z, propQuat, def.radius * 2.4, 0.03, def.radius * 2.4, PROP_VIEW.charred);
      emitWorld('matte', st.x + 0.14, def.floorY + 0.04, st.z - 0.1, propQuat, 0.24, 0.07, 0.18, PROP_VIEW.darkMetal);
      return;
    }

    if (st.broken && def.behavior === 'fragile') {
      const shardCol = def.kind === 'vase' ? PROP_VIEW.vaseBlue : def.kind === 'bottle-crate' ? PROP_VIEW.bottleGreen : PROP_VIEW.shardGlass;
      for (let i = 0; i < 3; i++) {
        const ang = st.yaw + i * 2.1;
        const dist = 0.14 + i * 0.08;
        propEuler.set(0.25, ang, 0.2, 'YXZ');
        propQuat.setFromEuler(propEuler);
        emitWorld('matte', st.x + Math.cos(ang) * dist, def.floorY + 0.025, st.z + Math.sin(ang) * dist, propQuat, 0.16, 0.04, 0.12, shardCol);
      }
      return;
    }

    switch (def.kind) {
      case 'fuel-drum':
        part('cyl', 0, 0.46, 0, 0.56, 0.92, 0.56, PROP_VIEW.drumRed);
        part('cyl', 0, 0.46, 0, 0.58, 0.14, 0.58, PROP_VIEW.drumBand);
        part('cyl', 0, 0.9, 0, 0.58, 0.05, 0.58, PROP_VIEW.darkMetal);
        part('cyl', 0, 0.025, 0, 0.58, 0.05, 0.58, PROP_VIEW.darkMetal);
        if (st.fuse > 0) part('lamps', 0, 0.95, 0, 0.2, 0.1, 0.2, PROP_VIEW.fuseOrange);
        break;
      case 'propane-tank':
        part('cyl', 0, 0.34, 0, 0.4, 0.64, 0.4, PROP_VIEW.propaneWhite);
        part('cyl', 0, 0.02, 0, 0.34, 0.04, 0.34, PROP_VIEW.darkMetal);
        part('cyl', 0, 0.72, 0, 0.24, 0.14, 0.24, PROP_VIEW.steel);
        part('cyl', 0, 0.81, 0, 0.1, 0.07, 0.1, PROP_VIEW.propaneValve);
        if (st.fuse > 0) part('lamps', 0, 0.86, 0, 0.16, 0.08, 0.16, PROP_VIEW.fuseOrange);
        break;
      case 'server-node':
        part('metal', 0, 0.54, 0, 0.54, 1.08, 0.5, PROP_VIEW.darkMetal);
        part('metal', 0, 0.54, 0.24, 0.48, 0.98, 0.04, PROP_VIEW.steel);
        part('lamps', 0, 0.84, 0.27, 0.36, 0.06, 0.03, st.fuse > 0 ? PROP_VIEW.fuseOrange : PROP_VIEW.ledAmber);
        part('lamps', 0, 0.62, 0.27, 0.36, 0.06, 0.03, st.fuse > 0 ? PROP_VIEW.fuseOrange : PROP_VIEW.ledGreen);
        part('lamps', 0, 0.4, 0.27, 0.36, 0.06, 0.03, st.fuse > 0 ? PROP_VIEW.fuseOrange : PROP_VIEW.ledAmber);
        break;
      case 'office-chair':
        taskChair(fitted, 0, PROP_VIEW.leather);
        break;
      case 'barstool':
        part('cyl', 0, 0.025, 0, 0.38, 0.05, 0.38, PROP_VIEW.darkMetal);
        part('cyl', 0, 0.36, 0, 0.07, 0.64, 0.07, PROP_VIEW.steel);
        part('cyl', 0, 0.7, 0, 0.38, 0.08, 0.38, PROP_VIEW.stoolSeat);
        break;
      case 'crate':
        part('matte', 0, 0.32, 0, 0.64, 0.64, 0.64, PROP_VIEW.crateWood);
        part('matte', 0, 0.32, 0, 0.68, 0.09, 0.68, PROP_VIEW.crateTrim);
        part('matte', 0, 0.6, 0, 0.68, 0.07, 0.68, PROP_VIEW.crateTrim);
        break;
      case 'box':
        part('matte', 0, 0.24, 0, 0.54, 0.48, 0.5, PROP_VIEW.boxCardboard);
        part('matte', 0, 0.485, 0, 0.55, 0.02, 0.1, PROP_VIEW.boxTape);
        break;
      case 'plant-pot':
        part('cyl', 0, 0.22, 0, 0.38, 0.44, 0.38, PROP_VIEW.potTerra);
        part('cyl', 0, 0.442, 0, 0.33, 0.012, 0.33, PIECE.soil);
        for (let i = 0; i < PROP_VIEW.leaves; i++) {
          const yaw = i * 2.39996, lean = 0.12 + 0.6 * i / PROP_VIEW.leaves, length = 0.72 - 0.24 * i / PROP_VIEW.leaves, out = Math.sin(lean) * length / 2 + 0.03;
          leafQuat.setFromEuler(propEuler.set(lean, yaw, 0, 'YXZ')).premultiply(propQuat);
          partPos.set(Math.sin(yaw) * out, 0.43 + Math.cos(lean) * length / 2 - def.halfY, Math.cos(yaw) * out).applyQuaternion(propQuat);
          emitWorld('soft', cx + partPos.x, cy + partPos.y, cz + partPos.z, leafQuat, 0.08, length, 0.018, PIECE.leaves[i % PIECE.leaves.length] ?? PIECE.leaves[0]);
        }
        break;
      case 'tire-stack':
        part('cyl', 0, 0.115, 0, 0.62, 0.23, 0.62, PROP_VIEW.tireBlack);
        part('cyl', 0, 0.345, 0, 0.62, 0.23, 0.62, PROP_VIEW.tireBlack);
        part('cyl', 0, 0.575, 0, 0.62, 0.23, 0.62, PROP_VIEW.tireBlack);
        break;
      case 'toolbox':
        part('metal', 0, 0.16, 0, 0.54, 0.32, 0.32, PROP_VIEW.toolRed);
        part('metal', 0, 0.345, 0, 0.28, 0.05, 0.06, PROP_VIEW.steel);
        break;
      case 'trash-bin':
        part('cyl', 0, 0.25, 0, 0.36, 0.5, 0.36, PROP_VIEW.steel);
        part('cyl', 0, 0.49, 0, 0.38, 0.04, 0.38, PROP_VIEW.darkMetal);
        break;
      case 'vase':
        part('cyl', 0, 0.22, 0, 0.32, 0.44, 0.32, PROP_VIEW.vaseBlue);
        part('cyl', 0, 0.49, 0, 0.18, 0.12, 0.18, PROP_VIEW.vaseBlue);
        break;
      case 'bottle-crate':
        part('matte', 0, 0.14, 0, 0.46, 0.28, 0.38, PROP_VIEW.crateWood);
        part('cyl', -0.1, 0.28, 0, 0.09, 0.24, 0.09, PROP_VIEW.bottleGreen);
        part('cyl', 0.1, 0.28, 0, 0.09, 0.24, 0.09, PROP_VIEW.bottleGreen);
        break;
      case 'lamp':
        part('cyl', 0, 0.025, 0, 0.28, 0.05, 0.28, PROP_VIEW.propaneValve);
        part('cyl', 0, 0.64, 0, 0.045, 1.18, 0.045, PROP_VIEW.propaneValve);
        part('lamps', 0, 1.24, 0, 0.32, 0.24, 0.32, PROP_VIEW.lampShade);
        break;
      case 'monitor':
        part('metal', 0, 0.025, 0, 0.24, 0.05, 0.18, PROP_VIEW.darkMetal);
        part('metal', 0, 0.085, 0, 0.08, 0.08, 0.08, PROP_VIEW.darkMetal);
        part('metal', 0, 0.28, 0, 0.5, 0.34, 0.06, PROP_VIEW.darkMetal);
        part('lamps', 0, 0.28, 0.035, 0.44, 0.28, 0.02, PROP_VIEW.screenGlow);
        break;
      case 'tv':
        part('metal', 0, 0.03, 0, 0.36, 0.06, 0.22, PROP_VIEW.darkMetal);
        part('metal', 0, 0.08, 0, 0.12, 0.06, 0.08, PROP_VIEW.darkMetal);
        part('metal', 0, 0.34, 0, 0.82, 0.5, 0.07, PROP_VIEW.darkMetal);
        part('lamps', 0, 0.34, 0.04, 0.74, 0.42, 0.02, PROP_VIEW.screenGlow);
        break;
    }
  };

  let lastX = Number.NaN;
  let lastZ = Number.NaN;
  let lastVersion = -1;

  const rebuild = (x: number, z: number): void => {
    lastX = x;
    lastZ = z;
    lastVersion = world.interiorProps.version;
    for (const bucket of BUCKETS) counts[bucket] = 0;
    const ids = interiorPropsNear(world.interiorProps, x, z, PROP_VIEW.reach);
    for (const id of ids) {
      const def = world.interiorProps.defs[id];
      const st = world.interiorProps.states[id];
      if (!def || !st) continue;
      emitProp(def, st);
    }
    for (const bucket of BUCKETS) uploadBatch(meshes[bucket], counts[bucket]);
  };

  return {
    group,
    update(x, z) {
      const moved = Number.isNaN(lastX) || Math.hypot(x - lastX, z - lastZ) >= PROP_VIEW.refreshMetres;
      if (moved || world.interiorProps.version !== lastVersion) {
        rebuild(x, z);
      }
    },
    dispose() {
      boxGeo.dispose();
      cylGeo.dispose();
      matteMat.dispose();
      metalMat.dispose();
      cylMat.dispose();
      lampMat.dispose();
      leafGeo.dispose();
      leafMat.dispose();
      leafMesh.dispose();
      matteMesh.dispose();
      metalMesh.dispose();
      cylMesh.dispose();
      lampMesh.dispose();
    },
  };
}
