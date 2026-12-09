import * as THREE from 'three';
import { roadSample, type Road } from '../../../sim/world/roads.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';

export const ROAD_MARKERS = {
  seed: 977,
  tangentSpacing: 14.63,
  curveSpacing: 7.32,
  curvature: 0.0025,
  base: 0.1,
  top: 0.044,
  height: 0.018,
  sink: 0.002,
  jitter: 0.012,
  yawJitter: 0.05,
  missing: 0.07,
  padShare: 0.75,
  pad: [0.112, 0.004],
  shade: [0.62, 1],
  dullShare: 0.3,
  dullShade: [0.34, 0.55],
  body: 0xe3b43f,
  lens: 0xf29a1b,
  padColour: 0x121110,
  roughness: 0.34,
  padRoughness: 0.55,
} as const;

export interface RoadMarker {
  readonly kind: 'marker' | 'pad';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly shade: number;
}

const roadSeed = (id: string): number => [...id].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261);

export function planRoadMarkers(road: Road, lift: number, include: (s: number) => boolean): RoadMarker[] {
  const look = ROAD_MARKERS;
  const random = seededRandom(look.seed ^ roadSeed(road.id));
  const markers: RoadMarker[] = [];
  const end = road.length - (road.closed ? look.curveSpacing : 0);
  for (let s = look.tangentSpacing / 2; s < end;) {
    const sample = roadSample(road, Math.round(s / road.spacing));
    const curved = Math.abs(sample.curvature) > look.curvature;
    const missing = random() < look.missing, pad = random() < look.padShare, dull = random() < look.dullShare;
    const across = between(random, -look.jitter, look.jitter), along = between(random, -look.jitter, look.jitter);
    const yaw = Math.atan2(sample.tx, sample.tz) + between(random, -look.yawJitter, look.yawJitter);
    const shade = dull ? between(random, look.dullShade[0], look.dullShade[1]) : between(random, look.shade[0], look.shade[1]);
    if (include(s) && (!missing || pad)) {
      markers.push({
        kind: missing ? 'pad' : 'marker',
        x: sample.x + sample.nx * across + sample.tx * along,
        y: lift - look.sink,
        z: sample.z + sample.nz * across + sample.tz * along,
        yaw,
        shade,
      });
    }
    s += curved ? look.curveSpacing : look.tangentSpacing;
  }
  return markers;
}

export function markerGeometry(): THREE.BufferGeometry {
  const { base, top, height } = ROAD_MARKERS;
  const b = base / 2, t = top / 2;
  const corners = {
    bl: [-b, 0, -b], br: [b, 0, -b], fl: [-b, 0, b], fr: [b, 0, b],
    tbl: [-b, height, -t], tbr: [b, height, -t], tfl: [-b, height, t], tfr: [b, height, t],
  } as const;
  const lens = new THREE.Color(ROAD_MARKERS.lens), body = new THREE.Color(ROAD_MARKERS.body);
  const faces: [readonly (readonly [number, number, number])[], THREE.Color][] = [
    [[corners.fl, corners.fr, corners.tfr, corners.tfl], lens],
    [[corners.br, corners.bl, corners.tbl, corners.tbr], lens],
    [[corners.tfl, corners.tfr, corners.tbr, corners.tbl], body],
    [[corners.bl, corners.fl, corners.tfl, corners.tbl], body],
    [[corners.fr, corners.br, corners.tbr, corners.tfr], body],
  ];
  const positions: number[] = [], colours: number[] = [];
  for (const [quad, colour] of faces) {
    for (const index of [0, 1, 2, 0, 2, 3]) {
      const corner = quad[index];
      if (!corner) continue;
      positions.push(corner[0], corner[1], corner[2]);
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, markers: readonly RoadMarker[], yOffset: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, markers.length));
  const matrix = new THREE.Matrix4(), rotation = new THREE.Matrix4(), colour = new THREE.Color();
  markers.forEach((marker, index) => {
    matrix.makeTranslation(marker.x, marker.y + yOffset, marker.z).multiply(rotation.makeRotationY(marker.yaw));
    mesh.setMatrixAt(index, matrix);
    mesh.setColorAt(index, colour.setScalar(marker.shade));
  });
  mesh.count = markers.length;
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}

export function buildRoadMarkers(markers: readonly RoadMarker[]): THREE.Group {
  const look = ROAD_MARKERS;
  const group = new THREE.Group();
  group.name = 'Raised pavement markers';
  const lenses = instanced(markerGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: look.roughness }), markers.filter((marker) => marker.kind === 'marker'), 0);
  const pads = instanced(new THREE.BoxGeometry(look.pad[0], look.pad[1], look.pad[0]), new THREE.MeshStandardMaterial({ color: look.padColour, roughness: look.padRoughness }), markers.filter((marker) => marker.kind === 'pad'), look.pad[1] / 2);
  group.add(lenses, pads);
  return group;
}
