import { crossingBatch } from './walk-head.ts';
import { GUIDE } from '../../../sim/world/highway-rails.ts';
import { guidePaint, guidePanels } from './guide-panels.ts';
import { guardrailRuns } from './guardrail.ts';
import { SIDEWALK } from '../../../sim/world/street-dimensions.ts';
import { propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { crossingPoint, signalAt, STREET_CROSSING, TOWN, type Crossing } from '../../../sim/world/town.ts';
import { signalSteel } from './signal-steel.ts';
import { SIGNAL_MAST, signalFallTransform, type SignalMast } from '../../../sim/world/traffic-signals.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { roadPaint, type RoadSurface } from '../road-material.ts';
import { crossingBands, pedestrianIndicator } from './town-crossing-paint.ts';
import { buildViaduct, highwayApproaches, VIADUCT } from './town-viaduct.ts';
import { between, seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';
import { onGround } from '../ground-layers.ts';
import { signalMaterial, SIGNAL_OPTICS } from './signal-optics.ts';

const STREET = {
  roadPaint: 0xd6d3c4,
  housing: 0x202325,
  pole: 0x9aa2a4,
  backplateBorder: 0xe6b822,
  backplateBody: 0x16181a,
  visorArc: Math.PI * 1.28,
  visorLength: 0.23,
  visorShade: 0x262721,
  pushButton: 0xd2a048,
  gasket: 0x1b1b17,
  signWidth: GUIDE.width,
  signHeight: GUIDE.height,
  signY: GUIDE.y,
  signBackingDepth: GUIDE.depth,
  railStandOff: 0.042,
  railWidth: 0.88,
  railHeight: 0.087,
  railLevels: [-0.51, 0.54],
  postStandOff: SIDEWALK.guideOffset,
  postTopFraction: GUIDE.postTopFraction,
  postWidth: GUIDE.postWidth,
  streetSupports: [0],
  highwaySupports: [0],
  foot: GUIDE.foot,
  collar: [0.27, 0.12, 0.28],
  mountingOffset: 0.055,
  mountingRange: 60,
  bridgeGrey: 0x7f8079,
  lineHeight: 0.024,
  coverHeight: 0.026,
  slatHeight: 0.014,
  slatSink: 0.002,
  tactileFromRoad: 0.51,
  tactileWidth: 0.54,
  tactileThickness: 0.014,
  tactileDotThickness: 0.012,
  tactileDotBlock: [0.087, 0.012, 0.09],
  utilityCover: 0x565759,
  bridgeClearSign: 'CLEARANCE  17 FT  2 IN',
} as const;

const yawAt = (point: Crossing): number => Math.atan2(point.tx, point.tz);
const part = (point: Crossing, t: number, s: number, y: number, size: BoxPlacement['size'], turn = 0): BoxPlacement => (
  { ...crossingPoint(point, t, s), y, yaw: yawAt(point) + turn, size }
);

function mastBladeTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.fillStyle = '#19543d';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#eef0e6';
  ctx.lineWidth = 7;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f2f3ea';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 58px Arial, sans-serif';
  ctx.fillText(label.toUpperCase(), 256, 66, 464);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface BladeSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly name: string;
}

interface SignalFaces {
  readonly masts: readonly { mast: SignalMast; headIndex: number; visorIndex: number; backplateIndex: number; mastIndex: number; bladeIndex: number; bladeName: string; bladeFaceIndex: number }[];
  readonly light: readonly THREE.InstancedMesh[];
}

function facingPlanes(geometry: THREE.BufferGeometry, poses: readonly BoxPlacement[], material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, poses.length);
  const position = new THREE.Vector3(), scale = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const transform = new THREE.Matrix4(), orientation = new THREE.Quaternion();
  poses.forEach((pose, index) => mesh.setMatrixAt(index, transform.compose(position.set(pose.x, pose.y, pose.z), orientation.setFromAxisAngle(up, pose.yaw), scale)));
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function signalFaces(point: Crossing, masts: readonly SignalMast[], heads: BoxPlacement[], backplates: BoxPlacement[], supports: SignalMast[], visors: BoxPlacement[], group: THREE.Group, overlays: THREE.Object3D[], lensMaterials: readonly THREE.Material[], blades: BladeSpec[], bladesByName: Map<string, BladeSpec[]>): SignalFaces {
  const bladeName = point.road.name.replace(/Street/i, 'St').replace(/Highway/i, 'Hwy');
  let nameList = bladesByName.get(bladeName);
  if (!nameList) {
    nameList = [];
    bladesByName.set(bladeName, nameList);
  }
  const mounted = masts.map((mast) => {
    const lens0 = mast.lenses[0];
    const facingYaw = lens0 ? lens0.yaw : mast.yaw;
    const armMidX = mast.post.x + (mast.arm.x - mast.post.x) * 0.92;
    const armMidZ = mast.post.z + (mast.arm.z - mast.post.z) * 0.92;
    const bladeIndex = blades.length;
    const bladeFaceIndex = nameList.length;
    const spec: BladeSpec = { x: armMidX, y: mast.arm.y - 0.31, z: armMidZ, yaw: facingYaw, name: bladeName };
    blades.push(spec);
    nameList.push(spec);
    const placement = {
      mast, headIndex: heads.length, visorIndex: visors.length, backplateIndex: backplates.length, mastIndex: supports.length, bladeIndex, bladeName, bladeFaceIndex,
    };
    heads.push(mast.head);
    const fx = Math.sin(facingYaw), fz = Math.cos(facingYaw);
    const [hw, hh, hd] = mast.head.size;
    backplates.push({
      x: mast.head.x + fx * (hd * 0.34),
      y: mast.head.y,
      z: mast.head.z + fz * (hd * 0.34),
      yaw: facingYaw,
      size: [hw + 0.17, hh + 0.17, 0.036],
    });
    heads.push({
      x: mast.head.x + fx * (hd * 0.39),
      y: mast.head.y,
      z: mast.head.z + fz * (hd * 0.39),
      yaw: facingYaw,
      size: [hw + 0.08, hh + 0.08, 0.032],
    });
    supports.push(mast);
    visors.push(...mast.lenses);
    return placement;
  });
  const light = SIGNAL_MAST.lenses.map((index) => {
    const poses = masts.flatMap((mast) => mast.lenses.slice(index, index + 1));
    const mesh = facingPlanes(new THREE.PlaneGeometry(SIGNAL_OPTICS.span, SIGNAL_OPTICS.span), poses, lensMaterials[index] ?? new THREE.MeshBasicMaterial());
    const tint = new THREE.Color();
    poses.forEach((_, side) => mesh.setColorAt(side, tint.setScalar(0.86 + (side + (point.offset % 4)) * 0.048)));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    overlays.push(mesh);
    group.add(mesh);
    return mesh;
  });
  return { masts: mounted, light };
}

export function buildTownStreets(world: World, crossings: readonly Crossing[], bridge: Crossing | null, water?: RoadSurface): {
  group: THREE.Group; overlays: THREE.Object3D[];
  detail(x: number, z: number, range: number): void;
  update(seconds: number): void; shelter(x: number, y: number, z: number): number;
} {
  const group = new THREE.Group();
  const markings: BoxPlacement[] = [], heads: BoxPlacement[] = [], concrete: BoxPlacement[] = [];
  const backplates: BoxPlacement[] = [], supports: SignalMast[] = [];
  const blades: BladeSpec[] = [];
  const bladesByName = new Map<string, BladeSpec[]>();
  const bladeEdgeMat = new THREE.MeshStandardMaterial({ color: 0x164231, roughness: 0.5, metalness: 0.25 });
  const overlays: THREE.Object3D[] = [];
  const utility: BoxPlacement[] = [], visors: BoxPlacement[] = [], tactile: BoxPlacement[] = [];
  const drains: BoxPlacement[] = [];
  const signalColours = SIGNAL_OPTICS.colour.map((_, index) => ({
    bright: signalMaterial(index, true),
    dark: signalMaterial(index, false),
  }));
  const boards: number[] = [];
  const signs: THREE.Mesh[] = [], attachments: BoxPlacement[][] = [];
  const sheet: BoxPlacement[] = [];
  const { face: signGeometry, shell } = guidePanels();
  const signage = (point: Crossing, name: string, detail: string, lateral: number, along: number, y: number, supports: readonly number[]): void => {
    const isGreen = supports.length > 0;
    const seed = Math.imul(Math.round(point.x + lateral), 67) ^ Math.imul(Math.round(point.z + along), 293);
    const board = new THREE.Mesh(signGeometry, new THREE.MeshStandardMaterial({ map: guidePaint(name, detail, isGreen, seed), roughness: 0.95, emissive: 0x142b21, emissiveIntensity: 0.085 }));
    const p = crossingPoint(point, lateral, along);
    board.position.set(p.x, y, p.z);
    const approach = Math.sign(along);
    const turn = approach < 0 ? Math.PI : 0;
    board.rotation.y = yawAt(point) + turn;
    board.name = name;
    const backing = along - approach * STREET.signBackingDepth * GUIDE.backingFraction;
    sheet.push(part(point, lateral, backing, y, [STREET.signWidth, STREET.signHeight, STREET.signBackingDepth], turn));
    if (isGreen) {
      const mount: BoxPlacement[] = [], random = seededRandom(seed);
      const rear = backing - approach * (STREET.signBackingDepth / 2 + STREET.railStandOff);
      const mast = along - approach * STREET.postStandOff;
      const levels = STREET.railLevels.map(offset => y + offset + between(random, -STREET.mountingOffset, STREET.mountingOffset));
      for (const level of levels) {
        mount.push(part(point, lateral, rear, level, [STREET.signWidth * STREET.railWidth, STREET.railHeight, 2 * STREET.railStandOff]));
        for (const n of [-2, -1, 1, 2]) mount.push(part(point, lateral + n * STREET.signWidth / 6,
          rear - approach * STREET.railStandOff, level, [0.071, 0.068, 0.041]));
      }
      const slot = backing - approach * STREET.signBackingDepth / 2;
      for (const n of [-2, -1, 1, 2]) mount.push(part(point, lateral + n * STREET.signWidth / 6,
        slot, y, [0.026, STREET.signHeight - 0.06, 0.033]));
      for (const offset of supports) {
        const top = y + STREET.signHeight * STREET.postTopFraction;
        mount.push(part(point, lateral + offset, mast, top / 2, [STREET.postWidth, top, STREET.postWidth]));
        mount.push(part(point, lateral + offset, mast, STREET.foot[1] / 2, STREET.foot));
        for (const n of [-1, 1]) {
          mount.push(part(point, lateral + offset, mast + n * 0.118, (top + STREET.foot[1]) / 2, [0.275, top - STREET.foot[1], 0.021]));
          for (const side of [-1, 1]) mount.push(part(point, lateral + offset + side * 0.147, mast + n * 0.146,
            STREET.foot[1] + 0.014, [0.039, 0.044, 0.039]));
        }
        for (const level of levels) mount.push(part(point, lateral + offset, mast, level, STREET.collar));
      }
      attachments.push(mount);
      boards.push(signs.length);
    }
    signs.push(board);
  };
  const faces = crossings.map((point, index) => {
    const width = point.road.halfWidth;
    for (const stripe of crossingBands(width, index === 0 || index === 3)) {
      markings.push(part(point, stripe.lateral, stripe.along, STREET.lineHeight, [stripe.width, 0.007, stripe.length]));
    }
    for (const side of [-1, 1]) {
      markings.push(part(point, -side * width / 2, -side * TOWN.stopOffset, STREET.lineHeight, [width - 0.15, 0.007, 0.39]));
      const curb = side * (width + TOWN.waitingInset);
      const street = point.road.kind === 'street';
      if (!street) concrete.push(part(point, curb + side * 0.45, 0, TOWN.curbHeight / 2, [2.1, TOWN.curbHeight, TOWN.sidewalkPad]));
      const tactileLateral = side * (width + STREET.tactileFromRoad);
      const padY = street ? STREET_CROSSING.landingY : TOWN.curbHeight;
      tactile.push(part(point, tactileLateral, 0, padY + STREET.tactileThickness / 2, [STREET.tactileWidth, STREET.tactileThickness, TOWN.crossWidth * 0.84]));
      for (let row = -4; row <= 4; row++) for (const lateral of [-0.16, 0, 0.16]) {
        const dotY = padY + STREET.tactileThickness + STREET.tactileDotThickness / 2;
        tactile.push(part(point, tactileLateral + lateral, row * 0.28, dotY, [...STREET.tactileDotBlock]));
      }
      utility.push(part(point, side * (width - 0.45), side * (TOWN.stopOffset + 2.15), STREET.lineHeight, [0.61, STREET.coverHeight, 0.91]));
      for (let slot = -2; slot <= 2; slot++) drains.push(part(point, side * (width - 0.45), side * (TOWN.stopOffset + 2.15) + slot * 0.13, STREET.lineHeight + STREET.coverHeight / 2 + STREET.slatHeight / 2 - STREET.slatSink, [0.49, STREET.slatHeight, 0.046]));
    }
    if (index <= 2) {
      const border = -(width + SIDEWALK.guideFromRoad);
      const s = SIDEWALK.guideAlong;
      const destination = index === 0 ? 'HARBOR DISTRICT' : index === 1 ? 'DOWNTOWN' : 'CIVIC CENTER';
      signage(point, point.road.name.toUpperCase(), destination, border, s, STREET.signY, STREET.streetSupports);
    }
    return signalFaces(point, world.scenery.signalMasts.get(point.road.id) ?? [], heads, backplates, supports, visors,
      group, overlays, signalColours.map((colour) => colour.dark), blades, bladesByName);
  });
  const viaduct = bridge ? buildViaduct(bridge) : null;
  if (bridge && viaduct) {
    group.add(viaduct.group);
    overlays.push(...viaduct.overlays);
    const length = TOWN.bridge.halfLength;
    const y = TOWN.bridge.clearance + VIADUCT.deck / 2 + 0.7;
    for (const side of [-1, 1]) signage(bridge, 'HARBOR VIADUCT', STREET.bridgeClearSign, 0, side * (length + 0.09), y, []);
  }
  const approach = highwayApproaches(world.loop);
  if (approach) for (const board of approach.boards) {
    const offset = board.side * (board.point.road.halfWidth + SIDEWALK.highwayFromRoad);
    const facing = board.side * SIDEWALK.highwayAlong;
    signage(board.point, board.title, board.subtitle, offset, facing, STREET.signY, STREET.highwaySupports);
  }
  const paint = onGround(boxes(markings, roadPaint(STREET.roadPaint, 0.86, true, water)), 'paint');
  paint.name = 'Malibu crossing paint';
  paint.receiveShadow = true;
  paint.layers.set(UNREFLECTED_LAYER);
  overlays.push(paint);
  const streetMetal = new THREE.MeshStandardMaterial({ color: STREET.pole, metalness: 0.39, roughness: 0.74 });
  const { normalMap, roughnessMap } = surfaceMaps('guardrail', 0.5);
  const signBackingMetal = new THREE.MeshStandardMaterial({ normalMap, roughnessMap,
    normalScale: new THREE.Vector2(0.15, 0.15), color: 0x939899, metalness: 0.42, roughness: 0.88 });
  const cement = boxes(concrete, new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), color: STREET.bridgeGrey, roughness: 0.9 }));
  cement.castShadow = true;
  cement.receiveShadow = true;
  const visorGeometry = new THREE.CylinderGeometry(SIGNAL_OPTICS.radius * 1.17, SIGNAL_OPTICS.radius * 1.17, STREET.visorLength, 12, 1, true, -STREET.visorArc / 2, STREET.visorArc);
  visorGeometry.rotateX(-Math.PI / 2).translate(0, 0, STREET.visorLength * 0.46);
  const visorBatch = facingPlanes(visorGeometry, visors, new THREE.MeshStandardMaterial({ color: STREET.visorShade, roughness: 0.69, side: THREE.DoubleSide }));
  const fittings = boxes(tactile, new THREE.MeshStandardMaterial({ color: STREET.pushButton, roughness: 0.78 }));
  fittings.receiveShadow = true;
  const covers = boxes(utility, new THREE.MeshStandardMaterial({ color: STREET.utilityCover, roughness: 0.78, metalness: 0.4 }));
  const signBackings = boxes(sheet, signBackingMetal);
  signBackings.geometry.dispose();
  signBackings.geometry = shell;
  const housings = boxes(heads, new THREE.MeshStandardMaterial({ color: STREET.housing, roughness: 0.48 }));
  const backplateBatch = boxes(backplates, new THREE.MeshStandardMaterial({ color: STREET.backplateBorder, roughness: 0.42, metalness: 0.12 }));
  const steel = signalSteel(supports);
  group.add(steel.shafts, steel.covers, steel.anchors, ...steel.arms.values());
  signBackings.castShadow = signBackings.receiveShadow = true;
  housings.castShadow = housings.receiveShadow = true;
  backplateBatch.castShadow = backplateBatch.receiveShadow = true;
  const bladeBodyGeo = new THREE.BoxGeometry(1.78, 0.42, 0.045);
  const bladeBodies = new THREE.InstancedMesh(bladeBodyGeo, bladeEdgeMat, Math.max(1, blades.length));
  bladeBodies.count = blades.length;
  bladeBodies.castShadow = true;
  bladeBodies.receiveShadow = true;
  const bladeTransform = new THREE.Matrix4(), bladeQuat = new THREE.Quaternion(), bladePos = new THREE.Vector3(), bladeUnit = new THREE.Vector3(1, 1, 1), bladeUp = new THREE.Vector3(0, 1, 0);
  blades.forEach((b, i) => bladeBodies.setMatrixAt(i, bladeTransform.compose(bladePos.set(b.x, b.y, b.z), bladeQuat.setFromAxisAngle(bladeUp, b.yaw), bladeUnit)));
  bladeBodies.instanceMatrix.needsUpdate = true;
  if (blades.length > 0) {
    bladeBodies.computeBoundingSphere();
    group.add(bladeBodies);
  }
  const bladeFaceFront = new THREE.PlaneGeometry(1.78, 0.42).translate(0, 0, 0.0235);
  const bladeFaceBack = new THREE.PlaneGeometry(1.78, 0.42).rotateY(Math.PI).translate(0, 0, -0.0235);
  const bladeFaceGeo = mergeGeometries([bladeFaceFront, bladeFaceBack]);
  bladeFaceFront.dispose();
  bladeFaceBack.dispose();
  const bladeFaceBatches = new Map<string, THREE.InstancedMesh>();
  for (const [bladeName, list] of bladesByName) {
    if (list.length === 0) continue;
    const faceMat = new THREE.MeshStandardMaterial({ map: mastBladeTexture(bladeName), roughness: 0.44, metalness: 0.14 });
    const batch = new THREE.InstancedMesh(bladeFaceGeo, faceMat, list.length);
    list.forEach((b, i) => batch.setMatrixAt(i, bladeTransform.compose(bladePos.set(b.x, b.y, b.z), bladeQuat.setFromAxisAngle(bladeUp, b.yaw), bladeUnit)));
    batch.instanceMatrix.needsUpdate = true;
    batch.castShadow = false;
    batch.receiveShadow = true;
    batch.computeBoundingSphere();
    group.add(batch);
    bladeFaceBatches.set(bladeName, batch);
  }
  const animated = new Map<SignalMast, { parts: { mesh: THREE.InstancedMesh; index: number; upright: THREE.Matrix4 }[]; seconds: number }>();
  const movingBatches = new Set<THREE.InstancedMesh>();
  for (const face of faces) {
    face.masts.forEach(({ mast, headIndex, visorIndex, backplateIndex, mastIndex, bladeIndex, bladeName, bladeFaceIndex }, side) => {
      const parts: { mesh: THREE.InstancedMesh; index: number; upright: THREE.Matrix4 }[] = [];
      const keep = (mesh: THREE.InstancedMesh, index: number): void => {
        const upright = new THREE.Matrix4();
        mesh.getMatrixAt(index, upright);
        movingBatches.add(mesh);
        parts.push({ mesh, index, upright });
      };
      keep(housings, headIndex);
      keep(housings, headIndex + 1);
      keep(backplateBatch, backplateIndex);
      const arm = steel.mounts[mastIndex];
      if (!arm) throw new Error('Missing signal arm');
      keep(arm.batch, arm.row);
      keep(steel.shafts, mastIndex);
      keep(steel.covers, mastIndex);
      keep(bladeBodies, bladeIndex);
      const faceBatch = bladeFaceBatches.get(bladeName);
      if (faceBatch) keep(faceBatch, bladeFaceIndex);
      face.light.forEach((lens, index) => {
        keep(lens, side);
        keep(visorBatch, visorIndex + index);
      });
      animated.set(mast, { seconds: -1, parts });
    });
  }
  for (const mesh of movingBatches) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += SIGNAL_MAST.fallReach;
  }
  const translated = new THREE.Matrix4(), movement = new THREE.Matrix4(), placed = new THREE.Matrix4();
  const pivotPoint = new THREE.Vector3(), rotation = new THREE.Quaternion(), fixedScale = new THREE.Vector3(1, 1, 1);
  const darkLens = new THREE.Color(0x020202);
  const mounts = attachments.map((parts, i) => {
    const mesh = boxes(parts, streetMetal);
    mesh.computeBoundingSphere();
    mesh.frustumCulled = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, origin: world.scenery.sidewalk.guides[i] };
  });
  group.add(paint, cement, covers, fittings, visorBatch, boxes(drains, new THREE.MeshStandardMaterial({ color: STREET.gasket, roughness: 0.91 })), signBackings, housings, backplateBatch, ...signs);
  const loose = propInstances(world);
  group.add(guardrailRuns(world, loose));
  const walks = crossingBatch(world, crossings, loose);
  group.add(walks.mesh);
  boards.forEach((index, i) => {
    const prop = world.scenery.sidewalk.guides[i], face = signs[index], mount = mounts[i]?.mesh;
    if (!prop || !face || !mount) return;
    loose.bind(prop, signBackings, index);
    for (let j = 0; j < mount.count; j++) loose.bind(prop, mount, j);
    face.updateMatrix();
    const rest = face.matrix.clone();
    loose.link(prop, (delta) => {
      face.matrixAutoUpdate = false;
      face.matrix.multiplyMatrices(delta, rest);
      face.updateMatrixWorld(true);
    });
  });
  const movedBounds = new THREE.Sphere();
  const shown: number[] = crossings.map(() => -1);
  return {
    group, overlays,
    detail(x, z, range) {
      const cutoff = Math.min(range, STREET.mountingRange) ** 2;
      for (const { mesh, origin } of mounts) {
        const at = origin && (world.looseMotions.get(origin) ?? origin);
        mesh.visible = !!at && (at.x - x) ** 2 + (at.z - z) ** 2 <= cutoff;
      }
    },
    update(seconds) {
      loose.update();
      viaduct?.update(seconds);
      for (const [mast, fall] of world.signalFalls) {
        const visual = animated.get(mast);
        if (!visual || visual.seconds === (fall.slide?.stamp ?? fall.seconds)) continue;
        const { pivot, rotation: tilt } = signalFallTransform(mast, fall);
        movement.compose(pivotPoint.set(pivot.x, pivot.y, pivot.z), rotation.set(tilt.x, tilt.y, tilt.z, tilt.w), fixedScale);
        movement.multiply(translated.makeTranslation(-mast.x, -mast.base.size[1], -mast.z));
        for (const { mesh, index, upright } of visual.parts) {
          mesh.setMatrixAt(index, placed.multiplyMatrices(movement, upright));
          const bounds = mesh.geometry.boundingSphere;
          if (bounds) mesh.boundingSphere?.union(movedBounds.copy(bounds).applyMatrix4(placed));
          mesh.instanceMatrix.addUpdateRange(index * 16, 16);
          mesh.instanceMatrix.needsUpdate = true;
          if (visual.seconds === -1 && mesh.instanceColor) {
            mesh.setColorAt(index, darkLens);
            mesh.instanceColor.needsUpdate = true;
          }
        }
        visual.seconds = fall.slide?.stamp ?? fall.seconds;
      }
      crossings.forEach((crossing, i) => {
        const state = signalAt(seconds, crossing.offset);
        const face = faces[i];
        if (!face) return;
        const light = state.phase === 'green' ? 2 : state.phase === 'amber' ? 1 : 0;
        const indicator = pedestrianIndicator(state);
        const display = light + (indicator.stop ? 4 : 0) + (indicator.walk ? 8 : 0) + indicator.countdown * 16;
        if (shown[i] === display) return;
        shown[i] = display;
        face.light.forEach((lens, j) => {
          const colour = signalColours[j];
          if (colour) lens.material = j === light ? colour.bright : colour.dark;
        });
        walks.show(i, indicator);
      });
    },
    shelter(x, y, z) {
      if (!bridge || y >= TOWN.bridge.clearance) return 0;
      const dx = x - bridge.x, dz = z - bridge.z;
      const side = Math.abs(dx * bridge.nx + dz * bridge.nz);
      const along = Math.abs(dx * bridge.tx + dz * bridge.tz);
      return side < bridge.road.halfWidth + TOWN.bridge.beyondCurb ? Math.max(0, Math.min(1, TOWN.bridge.halfLength - along)) : 0;
    },
  };
}
