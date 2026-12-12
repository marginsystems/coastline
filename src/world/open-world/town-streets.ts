import { SIDEWALK } from '../../../sim/world/street-dimensions.ts';
import { propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { crossingPoint, signalAt, STREET_CROSSING, TOWN, type Crossing } from '../../../sim/world/town.ts';
import { SIGNAL_MAST, signalFallTransform, type SignalMast } from '../../../sim/world/traffic-signals.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { roadPaint } from '../road-material.ts';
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
  buttonHeight: 1.05,
  gasket: 0x1b1b17,
  clamp: 0x434c50,
  signWidth: 7.5,
  signHeight: 2.1,
  signY: 4.1,
  signBackingDepth: 0.11,
  railStandOff: 0.042,
  railWidth: 0.88,
  railHeight: 0.087,
  railLevels: [-0.51, 0.54],
  postStandOff: SIDEWALK.guideOffset,
  postTopFraction: 0.37,
  postWidth: 0.24,
  streetSupports: [0],
  highwaySupports: [0],
  foot: [0.36, 0.24, 0.36],
  collar: [0.27, 0.12, 0.28],
  mountingOffset: 0.055,
  mountingRange: 60,
  wearMarks: 34,
  wearMarkColour: 'rgba(111, 102, 83, 0.22)',
  wearMarkEdgeChance: 0.5,
  wearMarkEdgeDepth: 9,
  wearMarkBottomDepth: 8,
  wearMarkWidth: [2, 11],
  wearMarkHeight: [1, 3],
  bridgeGrey: 0x7f8079,
  lineHeight: 0.024,
  coverHeight: 0.026,
  slatHeight: 0.014,
  slatSink: 0.002,
  sidewalkPad: 25,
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

function bladeTexture(top: string, bottom: string, green: boolean, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('street signs need a 2d canvas');
  context.fillStyle = green ? '#214f41' : '#ddac4c';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const ink = green ? '#ededda' : '#252019';
  context.strokeStyle = ink;
  context.lineWidth = 5;
  context.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  context.fillStyle = ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 39px Arial';
  context.fillText(top, 256, 56, 470);
  context.font = 'bold 27px Arial';
  context.fillText(bottom, 256, 111, 465);
  const random = seededRandom(seed);
  context.fillStyle = STREET.wearMarkColour;
  for (let i = 0; i < STREET.wearMarks; i++) {
    const x = random() * canvas.width, edge = random() < STREET.wearMarkEdgeChance;
    context.fillRect(x, edge ? random() * STREET.wearMarkEdgeDepth : canvas.height - random() * STREET.wearMarkBottomDepth, between(random, ...STREET.wearMarkWidth), between(random, ...STREET.wearMarkHeight));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function walkTexture(walk: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('pedestrian signals need a 2d canvas');
  ctx.fillStyle = '#151714';
  ctx.fillRect(0, 0, 64, 64);
  const ink = walk ? '#e6f3df' : '#f5752d';
  ctx.strokeStyle = ctx.fillStyle = ink;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.beginPath();
  if (walk) {
    ctx.ellipse(34, 11, 4, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(31, 22); ctx.lineTo(28, 38); ctx.lineTo(17, 54);
    ctx.moveTo(28, 38); ctx.lineTo(39, 43); ctx.lineTo(45, 55);
    ctx.moveTo(31, 22); ctx.lineTo(21, 28); ctx.lineTo(16, 38);
    ctx.moveTo(31, 23); ctx.lineTo(40, 32); ctx.lineTo(46, 31);
  } else {
    ctx.roundRect(22, 30, 24, 19, 6);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(22, 38); ctx.lineTo(16, 29);
    for (const [x, y] of [[24, 17], [31, 12], [38, 14], [45, 21]] as const) {
      ctx.moveTo(x, 36);
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function countdownMaterial(digit: number): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('pedestrian countdown requires 2d canvas');
  ctx.fillStyle = '#141512';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#ef872f';
  ctx.font = 'bold 51px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(digit), 32, 34);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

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

interface SignalFaces {
  readonly walkers: readonly { pole: number; head: number; button: number }[];
  readonly masts: readonly { mast: SignalMast; poleIndex: number; headIndex: number; visorIndex: number; backplateIndex: number; rearClampIndex: number; bladeMesh?: THREE.Mesh }[];
  readonly light: readonly THREE.InstancedMesh[];
  readonly pedestrian: readonly THREE.InstancedMesh[];
  readonly countdown: THREE.InstancedMesh;
}

function facingPlanes(geometry: THREE.BufferGeometry, poses: readonly BoxPlacement[], material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, poses.length);
  const position = new THREE.Vector3(), scale = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const transform = new THREE.Matrix4(), orientation = new THREE.Quaternion();
  poses.forEach((pose, index) => mesh.setMatrixAt(index, transform.compose(position.set(pose.x, pose.y, pose.z), orientation.setFromAxisAngle(up, pose.yaw), scale)));
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function signalFaces(point: Crossing, masts: readonly SignalMast[], poles: BoxPlacement[], heads: BoxPlacement[], backplates: BoxPlacement[], rearClamps: BoxPlacement[], visors: BoxPlacement[], buttons: BoxPlacement[], group: THREE.Group, overlays: THREE.Object3D[], walking: readonly THREE.Material[], lensMaterials: readonly THREE.Material[], digits: readonly THREE.Material[], mastBladeGeo: THREE.BufferGeometry, mastBladeMats: Map<string, THREE.MeshStandardMaterial[]>, bladeEdgeMat: THREE.MeshStandardMaterial): SignalFaces {
  const bladeName = point.road.name.replace(/Street/i, 'St').replace(/Highway/i, 'Hwy');
  let bladeMats = mastBladeMats.get(bladeName);
  if (!bladeMats) {
    const faceMat = new THREE.MeshStandardMaterial({ map: mastBladeTexture(bladeName), roughness: 0.44, metalness: 0.14 });
    bladeMats = [bladeEdgeMat, bladeEdgeMat, bladeEdgeMat, bladeEdgeMat, faceMat, faceMat];
    mastBladeMats.set(bladeName, bladeMats);
  }
  const mounted = masts.map((mast) => {
    const placement: { mast: SignalMast; poleIndex: number; headIndex: number; visorIndex: number; backplateIndex: number; rearClampIndex: number; bladeMesh?: THREE.Mesh } = {
      mast, poleIndex: poles.length, headIndex: heads.length, visorIndex: visors.length, backplateIndex: backplates.length, rearClampIndex: rearClamps.length,
    };
    poles.push(mast.post, mast.arm, mast.base);
    heads.push(mast.head);
    const lens0 = mast.lenses[0];
    const facingYaw = lens0 ? lens0.yaw : mast.yaw;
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
    rearClamps.push(
      { x: mast.head.x - fx * (hd * 0.54), y: mast.head.y + hh * 0.32, z: mast.head.z - fz * (hd * 0.54), yaw: facingYaw, size: [0.2, 0.086, 0.10] },
      { x: mast.head.x - fx * (hd * 0.54), y: mast.head.y - hh * 0.30, z: mast.head.z - fz * (hd * 0.54), yaw: facingYaw, size: [0.2, 0.086, 0.10] },
      { x: mast.head.x - fx * (hd * 0.55), y: mast.head.y + 0.04, z: mast.head.z - fz * (hd * 0.55), yaw: facingYaw, size: [0.074, hh * 0.72, 0.08] },
    );
    const armMidX = mast.post.x + (mast.arm.x - mast.post.x) * 0.92;
    const armMidZ = mast.post.z + (mast.arm.z - mast.post.z) * 0.92;
    const blade = new THREE.Mesh(mastBladeGeo, bladeMats);
    blade.position.set(armMidX, mast.arm.y - 0.31, armMidZ);
    blade.rotation.y = facingYaw;
    blade.castShadow = true;
    blade.receiveShadow = true;
    group.add(blade);
    placement.bladeMesh = blade;
    visors.push(...mast.lenses);
    return placement;
  });
  const pedestrian: BoxPlacement[] = [], timers: BoxPlacement[] = [];
  const walkers = [];
  for (const side of [-1, 1]) {
    walkers.push({ pole: poles.length, head: heads.length, button: buttons.length });
    const vergeSide = -side;
    const verge = (point.road.halfWidth + SIGNAL_MAST.verge) * vergeSide;
    const walkFacing = vergeSide > 0 ? -Math.PI / 2 : Math.PI / 2;
    heads.push(part(point, verge, -vergeSide * 0.55, 1.93, [0.75, 0.49, 0.38], Math.PI / 2));
    poles.push(part(point, verge, -vergeSide * SIDEWALK.signalAlong, 0.92, [0.12, 1.84, 0.12]));
    pedestrian.push(part(point, verge - vergeSide * 0.21, -vergeSide * SIDEWALK.signalAlong, 1.93, [1, 1, 1], walkFacing));
    timers.push(part(point, verge - vergeSide * 0.21, -vergeSide * 0.39, 1.93, [1, 1, 1], walkFacing));
    heads.push(part(point, verge - vergeSide * 0.085, -vergeSide * SIDEWALK.signalAlong, STREET.buttonHeight, [0.12, 0.24, 0.185]));
    buttons.push(part(point, verge - vergeSide * 0.17, -vergeSide * SIDEWALK.signalAlong, STREET.buttonHeight, [0.047, 0.113, 0.106]));
  }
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
  const viewer = walking.map((material) => facingPlanes(new THREE.PlaneGeometry(0.33, 0.37), pedestrian, material));
  const digit = digits[0] ?? new THREE.MeshBasicMaterial();
  const countdown = facingPlanes(new THREE.PlaneGeometry(0.29, 0.36), timers, digit);
  countdown.visible = false;
  group.add(...viewer, countdown);
  overlays.push(...viewer, countdown);
  return { walkers, masts: mounted, light, pedestrian: viewer, countdown };
}

export function buildTownStreets(world: World, crossings: readonly Crossing[], bridge: Crossing | null): {
  group: THREE.Group; overlays: THREE.Object3D[];
  detail(x: number, z: number, range: number): void;
  update(seconds: number): void; shelter(x: number, z: number): number;
} {
  const group = new THREE.Group();
  const markings: BoxPlacement[] = [], poles: BoxPlacement[] = [], heads: BoxPlacement[] = [], concrete: BoxPlacement[] = [];
  const backplates: BoxPlacement[] = [], rearClamps: BoxPlacement[] = [];
  const mastBladeGeo = new THREE.BoxGeometry(1.78, 0.42, 0.045);
  const bladeEdgeMat = new THREE.MeshStandardMaterial({ color: 0x164231, roughness: 0.5, metalness: 0.25 });
  const mastBladeMats = new Map<string, THREE.MeshStandardMaterial[]>();
  const overlays: THREE.Object3D[] = [];
  const utility: BoxPlacement[] = [], visors: BoxPlacement[] = [], buttons: BoxPlacement[] = [], tactile: BoxPlacement[] = [];
  const drains: BoxPlacement[] = [];
  const walking = [false, true].map((walk) => new THREE.MeshBasicMaterial({ map: walkTexture(walk), toneMapped: false }));
  const digits = Array.from({ length: TOWN.clearSeconds + 1 }, (_, digit) => countdownMaterial(digit));
  const signalColours = SIGNAL_OPTICS.colour.map((_, index) => ({
    bright: signalMaterial(index, true),
    dark: signalMaterial(index, false),
  }));
  const boards: number[] = [];
  const signs: THREE.Mesh[] = [], attachments: BoxPlacement[][] = [];
  const sheet: BoxPlacement[] = [];
  const signGeometry = new THREE.PlaneGeometry(STREET.signWidth, STREET.signHeight);
  const signage = (point: Crossing, name: string, detail: string, lateral: number, along: number, y: number, supports: readonly number[]): void => {
    const isGreen = supports.length > 0;
    const seed = Math.imul(Math.round(point.x + lateral), 67) ^ Math.imul(Math.round(point.z + along), 293);
    const board = new THREE.Mesh(signGeometry, new THREE.MeshStandardMaterial({ map: bladeTexture(name, detail, isGreen, seed), roughness: 0.58, emissive: 0x444238, emissiveIntensity: 0.11 }));
    const p = crossingPoint(point, lateral, along);
    board.position.set(p.x, y, p.z);
    const approach = Math.sign(along);
    const turn = approach < 0 ? Math.PI : 0;
    board.rotation.y = yawAt(point) + turn;
    board.name = name;
    const backing = along - approach * STREET.signBackingDepth * 0.58;
    sheet.push(part(point, lateral, backing, y, [STREET.signWidth, STREET.signHeight, STREET.signBackingDepth], turn));
    if (isGreen) {
      const mount: BoxPlacement[] = [], random = seededRandom(seed);
      const rear = backing - approach * (STREET.signBackingDepth / 2 + STREET.railStandOff);
      const mast = along - approach * STREET.postStandOff;
      const levels = STREET.railLevels.map(offset => y + offset + between(random, -STREET.mountingOffset, STREET.mountingOffset));
      for (const level of levels) mount.push(part(point, lateral, rear, level, [STREET.signWidth * STREET.railWidth, STREET.railHeight, 2 * STREET.railStandOff]));
      for (const offset of supports) {
        const top = y + STREET.signHeight * STREET.postTopFraction;
        mount.push(part(point, lateral + offset, mast, top / 2, [STREET.postWidth, top, STREET.postWidth]));
        mount.push(part(point, lateral + offset, mast, STREET.foot[1] / 2, STREET.foot));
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
      if (!street) concrete.push(part(point, curb + side * 0.45, 0, TOWN.curbHeight / 2, [2.1, TOWN.curbHeight, STREET.sidewalkPad]));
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
    return signalFaces(point, world.scenery.signalMasts.get(point.road.id) ?? [], poles, heads, backplates, rearClamps, visors, buttons,
      group, overlays, walking, signalColours.map((colour) => colour.dark), digits, mastBladeGeo, mastBladeMats, bladeEdgeMat);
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
  const paint = onGround(boxes(markings, roadPaint(STREET.roadPaint, 0.86, true)), 'paint');
  paint.name = 'Malibu crossing paint';
  paint.receiveShadow = true;
  paint.layers.set(UNREFLECTED_LAYER);
  overlays.push(paint);
  const streetMetal = new THREE.MeshStandardMaterial({ color: STREET.pole, metalness: 0.56, roughness: 0.44 });
  const signBackingMetal = new THREE.MeshStandardMaterial({ color: 0x767c7e, metalness: 0.24, roughness: 0.78 });
  const cement = boxes(concrete, new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), color: STREET.bridgeGrey, roughness: 0.9 }));
  cement.castShadow = true;
  cement.receiveShadow = true;
  const visorGeometry = new THREE.CylinderGeometry(SIGNAL_OPTICS.radius * 1.17, SIGNAL_OPTICS.radius * 1.17, STREET.visorLength, 12, 1, true, -STREET.visorArc / 2, STREET.visorArc);
  visorGeometry.rotateX(-Math.PI / 2).translate(0, 0, STREET.visorLength * 0.46);
  const visorBatch = facingPlanes(visorGeometry, visors, new THREE.MeshStandardMaterial({ color: STREET.visorShade, roughness: 0.69, side: THREE.DoubleSide }));
  const fittings = boxes([...buttons, ...tactile], new THREE.MeshStandardMaterial({ color: STREET.pushButton, roughness: 0.78 }));
  fittings.receiveShadow = true;
  const covers = boxes(utility, new THREE.MeshStandardMaterial({ color: STREET.utilityCover, roughness: 0.78, metalness: 0.4 }));
  const frames = boxes([...poles, ...(approach?.rails ?? [])], streetMetal);
  const signBackings = boxes(sheet, signBackingMetal);
  const housings = boxes(heads, new THREE.MeshStandardMaterial({ color: STREET.housing, roughness: 0.48 }));
  const backplateBatch = boxes(backplates, new THREE.MeshStandardMaterial({ color: STREET.backplateBorder, roughness: 0.42, metalness: 0.12 }));
  const rearClampBatch = boxes(rearClamps, new THREE.MeshStandardMaterial({ color: STREET.clamp, metalness: 0.55, roughness: 0.52 }));
  frames.castShadow = frames.receiveShadow = true;
  signBackings.castShadow = signBackings.receiveShadow = true;
  housings.castShadow = housings.receiveShadow = true;
  backplateBatch.castShadow = backplateBatch.receiveShadow = true;
  rearClampBatch.castShadow = rearClampBatch.receiveShadow = true;
  const animated = new Map<SignalMast, { parts: { mesh: THREE.InstancedMesh; index: number; upright: THREE.Matrix4 }[]; blade?: { mesh: THREE.Mesh; upright: THREE.Matrix4 }; seconds: number }>();
  const movingBatches = new Set<THREE.InstancedMesh>();
  for (const face of faces) {
    face.masts.forEach(({ mast, poleIndex, headIndex, visorIndex, backplateIndex, rearClampIndex, bladeMesh }, side) => {
      const parts: { mesh: THREE.InstancedMesh; index: number; upright: THREE.Matrix4 }[] = [];
      const keep = (mesh: THREE.InstancedMesh, index: number): void => {
        const upright = new THREE.Matrix4();
        mesh.getMatrixAt(index, upright);
        movingBatches.add(mesh);
        parts.push({ mesh, index, upright });
      };
      keep(frames, poleIndex);
      keep(frames, poleIndex + 1);
      keep(housings, headIndex);
      keep(housings, headIndex + 1);
      keep(backplateBatch, backplateIndex);
      keep(rearClampBatch, rearClampIndex);
      keep(rearClampBatch, rearClampIndex + 1);
      keep(rearClampBatch, rearClampIndex + 2);
      face.light.forEach((lens, index) => {
        keep(lens, side);
        keep(visorBatch, visorIndex + index);
      });
      let blade: { mesh: THREE.Mesh; upright: THREE.Matrix4 } | undefined;
      if (bladeMesh) {
        bladeMesh.updateMatrix();
        blade = { mesh: bladeMesh, upright: bladeMesh.matrix.clone() };
      }
      animated.set(mast, { seconds: -1, parts, blade });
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
  const mounts = attachments.map(parts => {
    const mesh = boxes(parts, streetMetal);
    mesh.computeBoundingSphere();
    mesh.frustumCulled = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, origin: parts[0] };
  });
  group.add(paint, cement, covers, fittings, visorBatch, boxes(drains, new THREE.MeshStandardMaterial({ color: STREET.gasket, roughness: 0.91 })), frames, signBackings, housings, backplateBatch, rearClampBatch, ...signs);
  if (approach && approach.markers.length > 0) {
    const markers = boxes(approach.markers, new THREE.MeshStandardMaterial({ color: 0xc8b88a, roughness: 0.48, emissive: 0x665838, emissiveIntensity: 0.26 }));
    group.add(markers);
  }
  const loose = propInstances(world);
  faces.forEach((face, i) => {
    face.walkers.forEach(({ pole, head, button }, side) => {
      const prop = world.scenery.sidewalk.signals[i]?.[side];
      if (!prop) return;
      loose.bind(prop, frames, pole);
      loose.bind(prop, housings, head);
      loose.bind(prop, housings, head + 1);
      loose.bind(prop, fittings, button);
      for (const overlay of [...face.pedestrian, face.countdown]) loose.bind(prop, overlay, side);
    });
  });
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
      face.matrixWorldNeedsUpdate = true;
    });
  });
  const movedBounds = new THREE.Sphere();
  const shown: number[] = crossings.map(() => -1);
  return {
    group, overlays,
    detail(x, z, range) {
      const cutoff = Math.min(range, STREET.mountingRange) ** 2;
      for (const { mesh, origin } of mounts) mesh.visible = !!origin && (origin.x - x) ** 2 + (origin.z - z) ** 2 <= cutoff;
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
        if (visual.blade) {
          placed.multiplyMatrices(movement, visual.blade.upright);
          visual.blade.mesh.matrixAutoUpdate = false;
          visual.blade.mesh.matrix.copy(placed);
          visual.blade.mesh.matrixWorldNeedsUpdate = true;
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
        face.pedestrian.forEach((sign, j) => { sign.visible = j === 1 ? indicator.walk : indicator.stop; });
        face.countdown.visible = indicator.countdown > 0;
        const digit = digits[indicator.countdown];
        if (digit) face.countdown.material = digit;
      });
    },
    shelter(x, z) {
      if (!bridge) return 0;
      const dx = x - bridge.x, dz = z - bridge.z;
      const side = Math.abs(dx * bridge.nx + dz * bridge.nz);
      const along = Math.abs(dx * bridge.tx + dz * bridge.tz);
      return side < bridge.road.halfWidth + TOWN.bridge.beyondCurb ? Math.max(0, Math.min(1, TOWN.bridge.halfLength - along)) : 0;
    },
  };
}
