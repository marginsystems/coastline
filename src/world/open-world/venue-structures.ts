import * as THREE from 'three';
import { WORLD_PHYS } from '../../../sim/world.ts';
import type { Track } from '../../../sim/track.ts';
import { ROADS, type Road } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { TOWN_LAMPS } from '../../../sim/world/town-fixtures.ts';
import { shoreAt, type World } from '../../../sim/world/world.ts';
import { buildTownStreetLamps } from '../coast/lamps.ts';
import { type LineSegment, type ThinLines, thinLines } from '../coast/thin-line.ts';
import { onGround } from '../ground-layers.ts';
import { surfaceMaps } from '../surfaces.ts';

export const OPEN_WORLD_LOOK = {
  rainColour: [0.5, 0.58, 0.75],
  sidewalkMetres: TOWN.sidewalkWidth,
  grassSize: 5200,
  sandColour: 0xe2d5be,
  sandTileMetres: 7.2,
  sandStepMetres: 6,
  dryBeachRows: 13,
  sandBeyondShore: 70,
  sandDepth: 1.4,
  seaLevel: WORLD_PHYS.seaLevel,
  seaSize: 9000,
  backdropDetail: 0.35,
  backdropStep: 230,
  backdropGap: 60,
  backdropRadius: [170, 260],
  backdropHeight: [35, 90],
  backdropTrees: 22,
  backdropShoreGap: 60,
  railPostEvery: 4,
  railPostSize: [0.18, 0.9, 0.18],
  railHeights: [0.55, 0.8],
  railFaceMetres: 0.22,
  railColour: 0x8d939a,
  railLineColour: [0.549, 0.576, 0.604],
  railMarkerEvery: 3,
  railMarkerSize: 0.12,
  railMarkerColour: [2.4, 1.3, 0.3],
  treesPerMound: 38,
  gardenMoundMaxHeight: 3,
  treesPerGardenMound: 2,
  lampCrossingClearance: TOWN_LAMPS.crossingClearance,
  rampTint: 0x9a9fa6,
  rampGuideWidth: 0.24,
  rampGuideLipWidth: 0.42,
  rampGuideLift: 0.03,
  rampGuideColour: [2.6, 1.45, 0.35],
} as const;

const roadTrack = (road: Road): Track => ({
  samples: road.samples,
  length: road.length,
  spacing: road.spacing,
  halfWidth: road.halfWidth,
  kerbWidth: ROADS.kerbWidth,
  wallOffset: road.halfWidth + OPEN_WORLD_LOOK.sidewalkMetres,
});

export function railRuns(world: World): (readonly [number, number, number, number])[] {
  const { minX, maxX, minZ } = world.map.bounds;
  const westShore = shoreAt(world.map, minX) - OPEN_WORLD_LOOK.backdropShoreGap * 0.5;
  const eastShore = shoreAt(world.map, maxX) - OPEN_WORLD_LOOK.backdropShoreGap * 0.5;
  return [[minX, minZ, maxX, minZ], [minX, minZ, minX, westShore], [maxX, minZ, maxX, eastShore]];
}

export function buildRails(world: World): { group: THREE.Group; overlays: THREE.Object3D[]; lines: ThinLines } {
  const look = OPEN_WORLD_LOOK;
  const runs = railRuns(world);
  const steel = new THREE.MeshStandardMaterial({ color: look.railColour, metalness: 0.7, roughness: 0.4 });
  const postCount = runs.reduce((sum, [ax, az, bx, bz]) => sum + Math.floor(Math.hypot(bx - ax, bz - az) / look.railPostEvery) + 1, 0);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(...look.railPostSize).translate(0, look.railPostSize[1] / 2, 0), steel, postCount);
  const markerCount = runs.reduce((sum, [ax, az, bx, bz]) => sum + Math.floor(Math.floor(Math.hypot(bx - ax, bz - az) / look.railPostEvery) / look.railMarkerEvery) + 1, 0);
  const markers = new THREE.InstancedMesh(new THREE.PlaneGeometry(look.railMarkerSize, look.railMarkerSize * 1.6), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...look.railMarkerColour), side: THREE.DoubleSide, toneMapped: false }), markerCount);
  const segments: LineSegment[] = [];
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3();
  let post = 0, marker = 0;
  for (const [ax, az, bx, bz] of runs) {
    const length = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    turn.setFromAxisAngle(up, yaw);
    const steps = Math.floor(length / look.railPostEvery);
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      at.set(ax + (bx - ax) * t, 0, az + (bz - az) * t);
      posts.setMatrixAt(post++, matrix.compose(at, turn, size.set(1, 1, 1)));
      if (i % look.railMarkerEvery !== 0 || marker >= markerCount) continue;
      at.y = look.railPostSize[1] * 0.78;
      markers.setMatrixAt(marker++, matrix.compose(at, turn, size.set(1, 1, 1)));
    }
    for (const height of look.railHeights) segments.push({ from: [ax, height, az], to: [bx, height, bz], width: look.railFaceMetres });
  }
  posts.count = post;
  markers.count = marker;
  posts.castShadow = true;
  const rails = thinLines(segments, look.railLineColour);
  const group = new THREE.Group();
  group.add(posts, rails.mesh, markers);
  return { group, overlays: [markers, rails.mesh], lines: rails };
}

function wedge(width: number, length: number, height: number): THREE.BufferGeometry {
  const w = width / 2, l = length / 2;
  const p: readonly (readonly [number, number, number])[] = [[-w, 0, -l], [w, 0, -l], [w, 0, l], [-w, 0, l], [-w, height, l], [w, height, l]];
  const faces: readonly (readonly number[])[] = [[0, 2, 1], [0, 3, 2], [0, 1, 5], [0, 5, 4], [3, 4, 5], [3, 5, 2], [0, 4, 3], [1, 2, 5]];
  const positions: number[] = [];
  for (const face of faces) for (const index of [...face].reverse()) positions.push(...(p[index] ?? [0, 0, 0]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const uvs: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) uvs.push((positions[i * 3] ?? 0) / 2, (positions[i * 3 + 2] ?? 0) / 2);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export interface RampGuideStrip {
  readonly rampId: string;
  readonly kind: 'left' | 'right' | 'lip';
  readonly corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
}

export function rampGuideStrips(world: World): RampGuideStrip[] {
  const look = OPEN_WORLD_LOOK;
  const strips: RampGuideStrip[] = [];
  for (const ramp of world.ramps) {
    const w = ramp.width / 2, l = ramp.length / 2;
    const edgeW = Math.min(look.rampGuideWidth, ramp.width * 0.2);
    const lipW = Math.min(look.rampGuideLipWidth, ramp.length * 0.25);
    const lift = look.rampGuideLift;
    const cos = Math.cos(ramp.yaw), sin = Math.sin(ramp.yaw);
    const toWorld = (lx: number, ly: number, lz: number): readonly [number, number, number] => [
      ramp.x + lx * cos + lz * sin,
      ly,
      ramp.z - lx * sin + lz * cos,
    ];
    const deckY = (lz: number): number => ((lz + l) / ramp.length) * ramp.height + lift;
    const quad = (kind: RampGuideStrip['kind'], x0: number, x1: number, z0: number, z1: number): void => {
      const y0 = deckY(z0), y1 = deckY(z1);
      strips.push({
        rampId: ramp.id,
        kind,
        corners: [toWorld(x0, y0, z0), toWorld(x1, y0, z0), toWorld(x1, y1, z1), toWorld(x0, y1, z1)],
      });
    };
    quad('left', -w, -w + edgeW, -l, l);
    quad('right', w - edgeW, w, -l, l);
    quad('lip', -w + edgeW, w - edgeW, l - lipW, l);
  }
  return strips;
}

export function buildRamps(world: World): { group: THREE.Group; overlays: THREE.Object3D[] } {
  const look = OPEN_WORLD_LOOK;
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const material = new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), color: look.rampTint, roughness: 0.95 });
  for (const ramp of world.ramps) {
    const mesh = new THREE.Mesh(wedge(ramp.width, ramp.length, ramp.height), material);
    mesh.position.set(ramp.x, 0, ramp.z);
    mesh.rotation.y = ramp.yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const strips = rampGuideStrips(world);
  if (strips.length > 0) {
    const positions: number[] = [];
    for (const strip of strips) {
      const [p0, p1, p2, p3] = strip.corners;
      positions.push(...p0, ...p2, ...p1, ...p0, ...p3, ...p2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const guides = onGround(new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(...look.rampGuideColour),
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    ), 'paint');
    guides.name = 'Malibu ramp guide paint';
    group.add(guides);
    overlays.push(guides);
  }
  return { group, overlays };
}

export function buildLamps(world: World): { group: THREE.Group; overlays: THREE.Object3D[]; update(day: number, seconds: number, rain: number): void } {
  const lamps = buildTownStreetLamps(
    world.lampRows.map((row) => ({
      track: roadTrack(row.road),
      spots: row.lamps,
      profiles: row.lamps.map((lamp) => lamp.profile),
    })),
    TOWN.curbHeight,
  );
  return {
    group: lamps.group,
    overlays: lamps.overlays,
    update(day, seconds, rain) {
      const night = 1 - day;
      for (const [lamp, fall] of world.lampFalls) lamps.setFall(lamp, fall);
      lamps.setOutput(night, seconds, rain);
    },
  };
}
