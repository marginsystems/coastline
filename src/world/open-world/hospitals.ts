import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, smoothstep } from '../../../sim/math.ts';
import { doorStateByTag } from '../../../sim/world/doors.ts';
import { WARD, type Hospital } from '../../../sim/world/hospital.ts';
import type { World } from '../../../sim/world/world.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { hospitalArt, hospitalCells, hospitalPrints, type Print } from './hospital-art.ts';
import { interiorGlass } from './interior-materials.ts';
import { createDraft, type Footprint, type Skin } from './residence-draft.ts';
import { residenceMaterial } from './residence-material.ts';

const HALF = WARD.width / 2, TOP = WARD.floor + WARD.canopyY + WARD.canopyThickness / 2, UNDER = TOP - WARD.canopyThickness;

export const HOSPITAL_FRONT = {
  tint: { plaster: 0xe3d8c2, stone: 0xb9b0a0, bronze: 0x3a3733, teal: 0x123f47, oak: 0xb07f52, white: 0xf4f1e8, amber: 0xffdfae, leaf: 0x5d8a4c, planter: 0x8f6a45, red: 0xb7352b },
  sill: { low: -0.3, high: 0.6, back: -0.16, out: 0.1, cap: 0.05, capOut: 0.14 },
  pier: { width: 0.5, out: 0.16 },
  jamb: { width: 0.2, out: 0.06 },
  mullions: { at: [3.33, 4.92], width: 0.07, back: -0.13, out: 0.03, rail: 2.05, railHeight: 0.05 },
  head: { low: 2.6, high: 2.69 },
  lining: { low: 2.69, out: 0.08 },
  canopy: { band: 0.1, edge: 0.03, soffit: 0.02, lamps: [-5.6, -3.4, -1.1, 1.1, 3.4, 5.6], lampSize: 0.3, lampFrom: 0.85 },
  fascia: { high: 5.72, out: 0.2, cap: 0.09, capOut: 0.27 },
  board: { width: 11.2, low: 4.4, high: 5.52, out: 0.27 },
  planter: { from: 3.5, to: 6.3, low: -0.3, high: 0.5, out: 0.44, leaves: 0.36, inset: 0.05 },
  name: { width: 10.9, y: 4.96, out: 0.285 },
  emergency: { width: 3.9, out: 0.045 },
  glass: { out: -0.05, tint: 0xa9c6c9, opacity: 0.17 },
  door: { trackZ: -0.36, slide: 1.49, height: 2.58, glass: 0.03, frame: 0.07, thick: 0.06, rails: [0.05, 1.05, 2.54] },
  print: { day: 0.18, night: 1.15, roughness: 0.6 },
  frame: { roughness: 0.42, metalness: 0.5 },
  close: 32,
  visible: 320,
} as const;

const F = HOSPITAL_FRONT;
type Tint = keyof typeof F.tint;
const paint = (tint: Tint, skin: Skin['skin'] = 'plain'): Skin => ({ skin, tint: F.tint[tint] });
const SIDES = [-1, 1] as const;
const FACE: Footprint = { u0: -HALF, u1: HALF, back: -WARD.depth, front: 0 };

export function draftFront(): THREE.BufferGeometry {
  const draft = createDraft();
  const across = (side: number, from: number, to: number): readonly [number, number] => side > 0 ? [from, to] : [-to, -from];
  const face = (h: readonly [number, number], y0: number, y1: number, inner: number, outer: number, skin: Skin): void => draft.plate(FACE, 'front', h[0], h[1], y0, y1, inner, outer, skin);
  const post = (h: readonly [number, number], y0: number, y1: number, back: number, front: number, skin: Skin): void => draft.box({ u0: h[0], u1: h[1], back, front }, y0, y1, skin);
  const { sill, pier, jamb, mullions, head, lining, canopy, fascia, board, planter } = F;
  for (const side of SIDES) {
    const bay = across(side, WARD.opening, HALF), window = across(side, WARD.opening + jamb.width, HALF - pier.width);
    face(bay, sill.low, sill.high, sill.back, sill.out, paint('stone', 'stucco'));
    face(bay, sill.high, sill.high + sill.cap, sill.back, sill.capOut, paint('white'));
    post(across(side, HALF - pier.width, HALF), sill.high + sill.cap, lining.low, sill.back, pier.out, paint('plaster'));
    post(across(side, WARD.opening, WARD.opening + jamb.width), WARD.floor, lining.low, sill.back, jamb.out, paint('bronze'));
    for (const at of mullions.at) post(across(side, at - mullions.width / 2, at + mullions.width / 2), sill.high + sill.cap, head.low, mullions.back, mullions.out, paint('bronze'));
    post(window, mullions.rail, mullions.rail + mullions.railHeight, mullions.back, mullions.out, paint('bronze'));
    post(window, head.low, head.high, mullions.back, mullions.out, paint('bronze'));
    const box = across(side, planter.from, planter.to), leaves = across(side, planter.from + planter.inset, planter.to - planter.inset);
    face(box, planter.low, planter.high, sill.out, planter.out, paint('planter', 'plank'));
    face(leaves, planter.high, planter.high + planter.leaves, sill.out, planter.out - planter.inset, paint('leaf', 'leaf'));
  }
  const whole = [-HALF, HALF] as const;
  face(whole, lining.low, UNDER, sill.back, lining.out, paint('oak', 'plank'));
  draft.box({ u0: -HALF, u1: HALF, back: 0, front: WARD.canopyFront }, UNDER, TOP, paint('white'));
  draft.box({ u0: -HALF + canopy.band, u1: HALF - canopy.band, back: lining.out, front: WARD.canopyFront - canopy.band }, UNDER - canopy.soffit, UNDER, paint('oak', 'plank'));
  for (const at of canopy.lamps) draft.box({ u0: at - canopy.lampSize / 2, u1: at + canopy.lampSize / 2, back: canopy.lampFrom, front: canopy.lampFrom + canopy.lampSize }, UNDER - 2 * canopy.soffit, UNDER - canopy.soffit, paint('amber', 'glow'));
  face(whole, TOP, fascia.high, 0, fascia.out, paint('plaster'));
  face(whole, fascia.high, fascia.high + fascia.cap, 0, fascia.capOut, paint('stone'));
  face([-board.width / 2, board.width / 2], board.low, board.high, fascia.out, board.out, paint('teal'));
  const { emergency } = F;
  face([-emergency.width / 2 - canopy.edge, emergency.width / 2 + canopy.edge], UNDER, TOP, WARD.canopyFront, WARD.canopyFront + canopy.edge, paint('red'));
  return draft.geometry();
}

export function frontGlass(): THREE.BufferGeometry {
  const { sill, jamb, pier, head, glass } = F, low = sill.high + sill.cap, tall = head.low - low, wide = HALF - pier.width - WARD.opening - jamb.width;
  const panes = SIDES.map((side) => new THREE.PlaneGeometry(wide, tall).translate(side * (WARD.opening + jamb.width + wide / 2), low + tall / 2, glass.out));
  return mergeGeometries(panes);
}

function doorFrame(): THREE.BufferGeometry {
  const { height, frame, thick, rails } = F.door, half = WARD.opening / 2;
  const bars = rails.map((y) => new THREE.BoxGeometry(WARD.opening, frame, thick).translate(0, y, 0));
  const stiles = SIDES.map((side) => new THREE.BoxGeometry(frame, height, thick).translate(side * (half - frame / 2), height / 2, 0));
  return mergeGeometries([...bars, ...stiles]);
}

export function buildHospitals(world: World) {
  const group = new THREE.Group(), art = hospitalArt();
  const wall = residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }), glass = interiorGlass(F.glass.tint, F.glass.opacity);
  const metal = new THREE.MeshStandardMaterial({ color: F.tint.bronze, ...F.frame });
  const lettering = new THREE.MeshStandardMaterial({ map: art, emissiveMap: art, emissive: 0xffffff, emissiveIntensity: F.print.day, roughness: F.print.roughness, transparent: true, depthWrite: false });
  const front = draftFront(), panes = frontGlass(), frame = doorFrame(), leaf = new THREE.BoxGeometry(WARD.opening, F.door.height, F.door.glass).translate(0, F.door.height / 2, 0);
  const furnish = (ward: Hospital, index: number) => {
    const place = new THREE.Group(), shell = new THREE.Mesh(front, wall);
    place.name = `${ward.name} Hospital`;
    place.position.set(ward.x, 0, ward.z);
    shell.name = `${ward.name} Hospital front`;
    shell.castShadow = true;
    shell.receiveShadow = true;
    const signs = new THREE.Mesh(hospitalPrints([
      ...hospitalCells().filter((cell) => cell === ward.name).map((cell): Print => ({ cell, at: [0, F.name.y, F.name.out], width: F.name.width })),
      { cell: 'emergency', at: [0, (UNDER + TOP) / 2, WARD.canopyFront + F.emergency.out], width: F.emergency.width },
    ]), lettering);
    signs.name = `${ward.name} Hospital lettering`;
    place.add(shell, new THREE.Mesh(panes, glass), signs);
    const doors = SIDES.map((side) => {
      const door = new THREE.Group();
      door.add(new THREE.Mesh(leaf, glass), new THREE.Mesh(frame, metal));
      door.position.set(side * WARD.opening / 2, WARD.floor, F.door.trackZ);
      place.add(door);
      return { side, door };
    });
    return { place, doors, ward, lastSlide: -1, doorState: doorStateByTag(world.doors, `hospital:${index}`) };
  };
  const rooms = Array.from(world.hospitals.values(), furnish);
  for (const room of rooms) {
    group.add(room.place);
    freezeStaticTransforms(room.place);
  }
  return {
    group,
    update(x: number, z: number, night: number) {
      lettering.emissiveIntensity = lerp(F.print.day, F.print.night, night);
      for (const room of rooms) {
        const distance = Math.hypot(room.ward.x - x, room.ward.z - z);
        room.place.visible = distance < F.visible;
        if (distance > F.close) continue;
        const slide = smoothstep(0, 1, room.doorState?.open ?? 0);
        if (slide === room.lastSlide) continue;
        room.lastSlide = slide;
        for (const { side, door } of room.doors) {
          door.position.set(side * (WARD.opening / 2 + slide * F.door.slide), WARD.floor, F.door.trackZ);
          door.updateMatrix();
          door.updateMatrixWorld(true);
        }
      }
    },
  };
}
