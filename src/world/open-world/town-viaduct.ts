import * as THREE from 'three';
import { fixtureOutput, highwaySignSample, HIGHWAY_GUIDES, lampProfile, TOWN_FIXTURES } from '../../../sim/world/town-fixtures.ts';
import { roadIndexAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { crossingPoint, TOWN, type Crossing } from '../../../sim/world/town.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { boxes, type BoxPlacement } from '../coast/ribbon.ts';
import { surfaceMaps } from '../surfaces.ts';
import { radialGlowTexture } from '../textures.ts';
import { groundLift, onGround } from '../ground-layers.ts';

export const VIADUCT = {
  deck: 0.88,
  abutmentRake: 0.19,
  parapet: 1.04,
  diaphragm: 0.27,
  girderWidth: 0.32,
  seat: 0.42,
  deckLightHeight: 5.35,
  lightPanels: [-0.66, 0, 0.62],
  stairs: 32,
  stairRun: 0.29,
  railStagger: 0.02,
  stairWidth: 1.58,
  fenceEvery: 1.54,
  poolGain: 0.045,
  fixtureGain: 0.783,
  fixtureUnlit: 0.048,
  railApproach: 63,
  postEvery: 3.85,
  edgeMarkerEvery: 15.4,
} as const;

export interface HighwayBoard {
  readonly point: Crossing;
  readonly side: number;
  readonly title: string;
  readonly subtitle: string;
}

function part(point: Crossing, across: number, along: number, y: number, size: BoxPlacement['size']): BoxPlacement {
  return { ...crossingPoint(point, across, along), y, yaw: Math.atan2(point.tx, point.tz), size };
}

interface ViaductParts {
  readonly structure: BoxPlacement[];
  readonly framing: BoxPlacement[];
  readonly streaks: BoxPlacement[];
  readonly trim: BoxPlacement[];
  readonly safety: BoxPlacement[];
  readonly lampPads: BoxPlacement[];
  readonly fixtures: BoxPlacement[];
  readonly stairRails: (BoxPlacement & { pitch: number })[];
}

export function viaductParts(bridge: Crossing): ViaductParts {
  const materials: ViaductParts = { structure: [], framing: [], streaks: [], trim: [], safety: [], lampPads: [], fixtures: [], stairRails: [] };
  const { structure, framing, streaks, trim, safety, lampPads, fixtures, stairRails } = materials;
  const { clearance, halfLength, beyondCurb, supports } = TOWN.bridge;
  const edge = bridge.road.halfWidth + beyondCurb;
  const elevation = clearance + VIADUCT.deck;
  const y = clearance + VIADUCT.deck / 2;
  structure.push(part(bridge, 0, 0, y + VIADUCT.diaphragm / 2, [edge * 2, VIADUCT.deck - VIADUCT.diaphragm, halfLength * 2]));
  for (const along of [-3.65, -1.75, 0, 1.75, 3.65]) {
    framing.push(part(bridge, 0, along, clearance + VIADUCT.diaphragm / 2, [edge * 1.98, VIADUCT.diaphragm, VIADUCT.girderWidth]));
  }
  for (const side of [-1, 1]) {
    const face = side * (halfLength - 0.025);
    trim.push(part(bridge, 0, face, elevation - 0.11, [edge * 2, 0.2, 0.17]));
    framing.push(part(bridge, 0, face, clearance + 0.17, [edge * 2, 0.23, 0.14]));
    structure.push(part(bridge, 0, face, elevation + 0.19, [edge * 2 + 0.12, 0.38, 0.32]));
    trim.push(part(bridge, 0, face, elevation + VIADUCT.parapet, [edge * 2, 0.11, 0.1]));
    trim.push(part(bridge, 0, face, elevation + 0.58, [edge * 2, 0.067, 0.063]));
    for (let at = -edge + 0.1; at <= edge; at += VIADUCT.fenceEvery) {
      trim.push(part(bridge, at, face, elevation + VIADUCT.parapet / 2, [0.096, VIADUCT.parapet, 0.097]));
      if (Math.abs(at) > 1) streaks.push(part(bridge, at, side * (halfLength + 0.016), y, [0.099 + Math.abs(Math.sin(at)) * 0.17, 0.36 + (Math.abs(at) % 1) * 0.22, 0.026]));
    }
    for (const [offset, width, depth] of supports) {
      const x = side * (bridge.road.halfWidth + offset);
      structure.push(part(bridge, x, 0, y / 2, [width, y, depth]));
      structure.push(part(bridge, x, 0, VIADUCT.seat / 2, [width + 0.56, VIADUCT.seat, depth + 0.4]));
      structure.push(part(bridge, x, 0, clearance - 0.22, [width + 0.48, 0.46, depth + 0.32]));
      const inward = x - side * (width / 2 + VIADUCT.abutmentRake * 0.15);
      for (const leak of [-0.34, 0.08, 0.41]) {
        streaks.push(part(bridge, inward, depth * leak, y * 0.67 + leak * 0.81, [0.028, y * (0.35 + Math.abs(leak) * 0.4), 0.17 + Math.abs(leak) * 0.24]));
      }
    }
    const protectedEdge = side * (bridge.road.halfWidth + TOWN.sidewalkWidth + 0.4);
    for (let z = -13; z <= 13; z += 4.2) {
      trim.push(part(bridge, protectedEdge, z, 0.42, [0.145, 0.85, 0.15]));
      safety.push(part(bridge, protectedEdge, z, 0.76, [0.22, 0.12, 0.25]));
    }
    framing.push(part(bridge, protectedEdge, 0, 0.63, [0.13, 0.22, 26]));
    framing.push(part(bridge, protectedEdge, 0, 0.35, [0.094, 0.12, 26]));
    const stairsX = side * (edge - 2.08);
    const run = VIADUCT.stairRun, stairHeight = elevation / VIADUCT.stairs;
    const approach = VIADUCT.stairs * run, handrailLength = Math.hypot(approach, elevation - stairHeight);
    for (const railSide of [-1, 1]) {
      const rail = part(bridge, stairsX + railSide * VIADUCT.stairWidth * 0.43, side * (halfLength + approach / 2), (elevation + stairHeight) / 2 + 0.92, [0.083, 0.091, handrailLength]);
      stairRails.push({ ...rail, pitch: side * Math.atan2(elevation - stairHeight, approach) });
    }
    for (let row = 0; row < VIADUCT.stairs; row++) {
      const height = stairHeight * (row + 1);
      const trackAt = side * (halfLength + (VIADUCT.stairs - row - 0.5) * run);
      structure.push(part(bridge, stairsX, trackAt, height / 2, [VIADUCT.stairWidth, height, run]));
      trim.push(part(bridge, stairsX, trackAt + side * run * 0.46, height + 0.025, [VIADUCT.stairWidth, 0.048, 0.049]));
      if (row % 4 === 0) for (const railSide of [-1, 1]) {
        trim.push(part(bridge, stairsX + railSide * VIADUCT.stairWidth * 0.43, trackAt, height + 0.46, [0.074, 0.92, 0.077]));
      }
    }
  }
  for (const [index, spread] of VIADUCT.lightPanels.entries()) {
    const x = spread * bridge.road.halfWidth;
    const along = index % 2 ? 1.2 : -0.9;
    framing.push(part(bridge, x, along, VIADUCT.deckLightHeight + 0.13, [0.9, 0.21, 0.52]));
    fixtures.push(part(bridge, x, along, VIADUCT.deckLightHeight, [0.67, 0.09, 0.34]));
    lampPads.push(part(bridge, x, along, groundLift('contact'), [7.5, 0.01, 8.4]));
  }
  return materials;
}

export function highwayApproaches(road: Road): { rails: BoxPlacement[]; markers: BoxPlacement[]; boards: HighwayBoard[] } {
  const rails: BoxPlacement[] = [], markers: BoxPlacement[] = [], boards: HighwayBoard[] = [];
  for (const [index, [at, direction]] of HIGHWAY_GUIDES.positions.entries()) {
    const side = -direction;
    const sign = highwaySignSample(road, at, direction);
    const { x, z, tx, tz, nx, nz, s } = sign;
    boards.push({
      point: { road, x, z, tx, tz, nx, nz, s, offset: 0 }, side,
      title: index === 2 ? 'PACIFIC COAST HIGHWAY' : 'MALIBU PIER',
      subtitle: index === 2 ? 'SOUTH  •  HARBOR DISTRICT' : 'PIER ACCESS  •  COASTAL PARKING',
    });
    for (let q = -VIADUCT.railApproach; q < VIADUCT.railApproach; q += VIADUCT.postEvery) {
      const sample = roadSample(road, roadIndexAt(road, at + q));
      const shot: Crossing = { ...sample, road, offset: 0 };
      const verge = side * (road.halfWidth + 1.3);
      rails.push(part(shot, verge, 0, 0.42, [0.16, 0.84, 0.15]));
      const step = Math.round(q / VIADUCT.postEvery) % 2 === 0 ? 0 : VIADUCT.railStagger;
      rails.push(part(shot, verge, VIADUCT.postEvery / 2, 0.6, [0.17 - step, 0.19 + step, VIADUCT.postEvery + 0.07]));
      if (Math.round(q / VIADUCT.postEvery) % Math.round(VIADUCT.edgeMarkerEvery / VIADUCT.postEvery) === 0) {
        markers.push(part(shot, verge, 0, 0.75, [0.13, 0.13, 0.19]));
      }
    }
  }
  return { rails, markers, boards };
}

export function buildViaduct(bridge: Crossing): { group: THREE.Group; overlays: THREE.Object3D[]; update(seconds: number): void } {
  const group = new THREE.Group(), pieces = viaductParts(bridge);
  group.name = 'Harbor Viaduct structure';
  const cement = boxes(pieces.structure, new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), color: 0xa5aaa2, roughness: 0.9 }));
  cement.castShadow = true;
  const framing = boxes(pieces.framing, new THREE.MeshStandardMaterial({ color: 0x575950, roughness: 0.77, metalness: 0.33 }));
  const grime = boxes(pieces.streaks, new THREE.MeshStandardMaterial({ color: 0x696859, roughness: 0.93 }));
  const trim = boxes(pieces.trim, new THREE.MeshStandardMaterial({ color: 0x818982, roughness: 0.73, metalness: 0.39 }));
  const safety = boxes(pieces.safety, new THREE.MeshStandardMaterial({ color: 0xae894c, roughness: 0.59, emissive: 0x504223, emissiveIntensity: 0.21 }));
  const lit = boxes(pieces.fixtures, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const glow = onGround(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: radialGlowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }), pieces.lampPads.length), 'contact');
  const matrix = new THREE.Matrix4();
  pieces.lampPads.forEach((spot, i) => {
    glow.setMatrixAt(i, matrix.makeScale(spot.size[0], 1, spot.size[2]).setPosition(spot.x, spot.y, spot.z));
  });
  glow.instanceMatrix.needsUpdate = true;
  const stairRails = new THREE.InstancedMesh(new THREE.BoxGeometry(), trim.material, pieces.stairRails.length);
  const pos = new THREE.Vector3(), size = new THREE.Vector3(), spin = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  pieces.stairRails.forEach((rail, index) => stairRails.setMatrixAt(index, matrix.compose(
    pos.set(rail.x, rail.y, rail.z), spin.setFromEuler(euler.set(rail.pitch, rail.yaw, 0)), size.set(...rail.size),
  )));
  stairRails.instanceMatrix.needsUpdate = true;
  for (const mesh of [cement, framing, grime, trim, stairRails]) mesh.receiveShadow = true;
  glow.layers.set(UNREFLECTED_LAYER);
  lit.layers.set(UNREFLECTED_LAYER);
  group.add(cement, framing, grime, trim, stairRails, safety, lit, glow);
  const profiles = TOWN_FIXTURES.underpass.map(lampProfile);
  const last = profiles.map(() => -1);
  const color = new THREE.Color();
  const update = (seconds: number): void => {
    profiles.forEach((profile, i) => {
      const level = fixtureOutput(profile, seconds);
      if (last[i] === level) return;
      last[i] = level;
      color.setRGB(...profile.colour).multiplyScalar(level * VIADUCT.poolGain);
      glow.setColorAt(i, color);
      color.setRGB(...profile.colour).multiplyScalar(level * VIADUCT.fixtureGain).addScalar(VIADUCT.fixtureUnlit);
      lit.setColorAt(i, color);
      if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
      if (lit.instanceColor) lit.instanceColor.needsUpdate = true;
    });
  };
  update(0);
  return { group, overlays: [lit, glow], update };
}
