import { PACIFIC_LAYER } from '../../render/pacific-reflection.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEACH_CAMP, type BeachItem, type BeachModel, type BeachTowel } from '../../../sim/world/beach-camps.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { propInstances } from './prop-instances.ts';
import { sectors } from './visibility.ts';

export const BEACH_LOOK = {
  sector: 320,
  canopy: { radius: 1.18, rise: 0.4, shoulder: [0.56, 0.69], skirt: 0.13, scallop: 0.05, panels: 8, tilt: 0.13 },
  pole: { radius: 0.019, cap: 0.034 },
  cloth: [0xc8432f, 0x2f7f94, 0xe0a63a, 0x3f7a5a, 0xd9705a, 0x34558a],
  white: 0xf1ebdd,
  mast: 0xd8d4c8,
  timber: 0xb08a5c,
  steel: 0xb9bdbd,
  lid: 0xf0eee6,
  board: [0xf0e3c4, 0x7cc0bd, 0xe98b5b, 0xf2efe6, 0xd9c25a],
  boardStripe: 0x35424a,
  boardLean: 0.16,
  net: 0xe7e4d8,
  netMetres: 0.1,
  towelLift: 0.012,
  towelStep: 0.6,
  towelStripes: [-0.38, -0.3, 0.3, 0.38],
  roughness: 0.88,
} as const;

const UP = new THREE.Vector3(0, 1, 0);

type SandHeight = (x: number, z: number) => number;
type Paint = (geometry: THREE.BufferGeometry, hex: number) => void;

export interface BeachForm {
  readonly tinted: THREE.BufferGeometry | null;
  readonly plain: THREE.BufferGeometry | null;
}

function painter(parts: THREE.BufferGeometry[]): Paint {
  const color = new THREE.Color();
  return (source, hex) => {
    const geometry = source.index ? source.toNonIndexed() : source;
    const count = geometry.getAttribute('position').count, colors = new Float32Array(count * 3);
    color.setHex(hex);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.deleteAttribute('uv');
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
    parts.push(geometry);
  };
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;
  const result = mergeGeometries(parts);
  if (!result) throw new Error('Cannot assemble beach furniture');
  for (const part of parts) part.dispose();
  return result;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, pitch = 0): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d).rotateX(pitch).translate(x, y, z);

function rod(from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.BufferGeometry {
  const along = to.clone().sub(from), length = along.length();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
  return new THREE.CylinderGeometry(radius, radius, length, 6).applyQuaternion(turn).translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

function canopyPanel(index: number): THREE.BufferGeometry {
  const { radius, rise, shoulder, skirt, scallop, panels } = BEACH_LOOK.canopy, slices = 3;
  const points: number[] = [];
  const ring = (reach: number, height: number, turn: number): THREE.Vector3 => new THREE.Vector3(Math.cos(turn) * reach, height, Math.sin(turn) * reach);
  for (let i = 0; i < slices; i++) {
    const turns = [i, i + 1].map((step) => (index + step / slices) / panels * Math.PI * 2);
    const sag = [i, i + 1].map((step) => Math.sin(step / slices * Math.PI) * scallop);
    const [a = 0, b = 0] = turns, [sa = 0, sb = 0] = sag;
    const top = new THREE.Vector3(0, rise, 0);
    const mid = [ring(radius * shoulder[0], rise * shoulder[1], a), ring(radius * shoulder[0], rise * shoulder[1], b)] as const;
    const rim = [ring(radius, 0, a), ring(radius, 0, b)] as const;
    const hem = [ring(radius * 1.01, -skirt - sa, a), ring(radius * 1.01, -skirt - sb, b)] as const;
    for (const face of [[top, mid[1], mid[0]], [mid[0], mid[1], rim[1]], [mid[0], rim[1], rim[0]], [rim[0], rim[1], hem[1]], [rim[0], hem[1], hem[0]]]) {
      for (const point of face) points.push(...point.toArray());
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function umbrella(tint: Paint, plain: Paint): void {
  const { rise, panels, tilt } = BEACH_LOOK.canopy, { height } = BEACH_CAMP.umbrella, seat = height - rise - 0.05;
  for (let i = 0; i < panels; i++) (i % 2 ? plain : tint)(canopyPanel(i).rotateZ(tilt).translate(-Math.sin(tilt) * 0.3, seat, 0), BEACH_LOOK.white);
  plain(new THREE.CylinderGeometry(BEACH_LOOK.pole.radius, BEACH_LOOK.pole.radius, seat + rise * 0.6, 8).translate(0, (seat + rise * 0.6) / 2, 0), BEACH_LOOK.mast);
  plain(new THREE.SphereGeometry(BEACH_LOOK.pole.cap, 8, 6).translate(-Math.sin(tilt) * 0.68, seat + rise + 0.01, 0), BEACH_LOOK.mast);
  for (let i = 0; i < panels; i++) {
    const turn = i / panels * Math.PI * 2, reach = BEACH_LOOK.canopy.radius * 0.96;
    plain(rod(new THREE.Vector3(0, rise * 0.92, 0), new THREE.Vector3(Math.cos(turn) * reach, -0.015, Math.sin(turn) * reach), 0.006).rotateZ(tilt).translate(-Math.sin(tilt) * 0.3, seat, 0), BEACH_LOOK.steel);
  }
}

function chair(tint: Paint, plain: Paint): void {
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  for (const side of [-1, 1]) {
    const x = side * 0.28;
    plain(rod(v(x, 0.03, 0.34), v(x, 0.25, 0.3), 0.012), BEACH_LOOK.steel);
    plain(rod(v(x, 0.25, 0.3), v(x, 0.19, -0.17), 0.012), BEACH_LOOK.steel);
    plain(rod(v(x, 0.19, -0.17), v(x, 0.77, -0.36), 0.012), BEACH_LOOK.steel);
    plain(rod(v(x, 0.44, 0.27), v(x, 0.03, -0.2), 0.012), BEACH_LOOK.steel);
    plain(rod(v(x, 0.25, 0.3), v(x, 0.44, 0.27), 0.012), BEACH_LOOK.steel);
    plain(box(0.05, 0.022, 0.5, x, 0.455, 0.02, 0.04), BEACH_LOOK.timber);
  }
  tint(box(0.54, 0.014, 0.48, 0, 0.21, 0.07, -0.127), BEACH_LOOK.white);
  tint(box(0.54, 0.55, 0.014, 0, 0.49, -0.275, -0.317), BEACH_LOOK.white);
  plain(box(0.545, 0.09, 0.018, 0, 0.55, -0.291, -0.317), BEACH_LOOK.white);
}

function cooler(tint: Paint, plain: Paint): void {
  tint(box(0.58, 0.3, 0.34, 0, 0.18, 0), BEACH_LOOK.white);
  plain(box(0.62, 0.07, 0.38, 0, 0.365, 0), BEACH_LOOK.lid);
  plain(box(0.5, 0.02, 0.26, 0, 0.41, 0), BEACH_LOOK.lid);
  for (const side of [-1, 1]) plain(box(0.022, 0.035, 0.18, side * 0.302, 0.26, 0), BEACH_LOOK.lid);
  plain(box(0.09, 0.05, 0.02, 0, 0.32, 0.178), BEACH_LOOK.steel);
}

function surfboard(tint: Paint, plain: Paint): void {
  const outline = new THREE.Shape();
  outline.moveTo(0, -0.93);
  outline.bezierCurveTo(0.17, -0.93, 0.25, -0.5, 0.255, -0.05);
  outline.bezierCurveTo(0.26, 0.45, 0.13, 0.86, 0, 0.93);
  outline.bezierCurveTo(-0.13, 0.86, -0.26, 0.45, -0.255, -0.05);
  outline.bezierCurveTo(-0.25, -0.5, -0.17, -0.93, 0, -0.93);
  const place = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => geometry.translate(0, 0.86, 0).rotateX(-BEACH_LOOK.boardLean);
  tint(place(new THREE.ExtrudeGeometry(outline, { depth: 0.02, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.018, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -0.01)), BEACH_LOOK.white);
  plain(place(box(0.012, 1.8, 0.058, 0, 0, 0)), BEACH_LOOK.boardStripe);
  for (const y of [-0.3, -0.24]) plain(place(box(0.5, 0.022, 0.058, 0, y, 0)), BEACH_LOOK.boardStripe);
}

function volleyball(_tint: Paint, plain: Paint): void {
  const { halfWidth, height, post, mesh } = BEACH_CAMP.net, bottom = height - mesh, span = (halfWidth - post) * 2;
  for (const side of [-1, 1]) {
    plain(new THREE.CylinderGeometry(post * 0.6, post * 0.6, height, 10).translate(side * (halfWidth - post / 2), height / 2, 0), BEACH_LOOK.timber);
  }
  for (const y of [height - 0.05, bottom + 0.03]) plain(box(span, 0.06, 0.012, 0, y, 0), BEACH_LOOK.white);
  for (let u = -span / 2; u <= span / 2; u += BEACH_LOOK.netMetres) plain(box(0.007, mesh - 0.1, 0.004, u, height - mesh / 2, 0), BEACH_LOOK.net);
  for (let y = bottom + BEACH_LOOK.netMetres; y < height - 0.06; y += BEACH_LOOK.netMetres) plain(box(span, 0.007, 0.004, 0, y, 0), BEACH_LOOK.net);
}

const FORMS: Readonly<Record<BeachModel, (tint: Paint, plain: Paint) => void>> = {
  'beach-umbrella': umbrella, 'beach-chair': chair, 'beach-cooler': cooler, 'beach-board': surfboard, 'beach-net': volleyball,
};

export function beachForm(model: BeachModel): BeachForm {
  const tinted: THREE.BufferGeometry[] = [], plain: THREE.BufferGeometry[] = [];
  FORMS[model](painter(tinted), painter(plain));
  return { tinted: merged(tinted), plain: merged(plain) };
}

function towelForm(): BeachForm {
  const [width, length] = BEACH_CAMP.towel, tinted: THREE.BufferGeometry[] = [], plain: THREE.BufferGeometry[] = [];
  painter(tinted)(box(width, 0.014, length, 0, BEACH_LOOK.towelLift, 0), BEACH_LOOK.white);
  for (const at of BEACH_LOOK.towelStripes) painter(plain)(box(width, 0.016, 0.055, 0, BEACH_LOOK.towelLift + 0.001, at * length), BEACH_LOOK.white);
  return { tinted: merged(tinted), plain: merged(plain) };
}

export function beachTint(model: BeachModel | 'towel', shade: number): number {
  const palette: readonly number[] = model === 'beach-board' ? BEACH_LOOK.board : BEACH_LOOK.cloth;
  return palette[Math.floor(shade * palette.length) % palette.length] ?? BEACH_LOOK.white;
}

export function layTowel({ x, z, yaw }: BeachTowel, sandHeight: SandHeight, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const step = BEACH_LOOK.towelStep;
  const normal = new THREE.Vector3(sandHeight(x - step, z) - sandHeight(x + step, z), 2 * step, sandHeight(x, z - step) - sandHeight(x, z + step)).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(UP, normal).multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
  return target.compose(new THREE.Vector3(x, sandHeight(x, z), z), turn, new THREE.Vector3(1, 1, 1));
}

export function buildBeachCamps(world: World, sandHeight: SandHeight): { readonly group: THREE.Group; update(): void } {
  const group = new THREE.Group();
  group.name = 'Beach camps';
  const { items, towels } = world.scenery.camps, moving = propInstances(world);
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: BEACH_LOOK.roughness, side: THREE.DoubleSide });
  const color = new THREE.Color(), pose = new THREE.Matrix4();
  const place = <Spot extends BeachItem | BeachTowel>(name: string, form: BeachForm, spots: readonly Spot[], stand: (spot: Spot) => THREE.Matrix4, tint: (spot: Spot) => number, bind: (mesh: THREE.InstancedMesh, cell: readonly Spot[]) => void): void => {
    for (const cell of sectors(spots, BEACH_LOOK.sector)) for (const [geometry, tinted] of [[form.tinted, true], [form.plain, false]] as const) {
      if (!geometry) continue;
      const mesh = new THREE.InstancedMesh(geometry, cloth, cell.length);
      mesh.name = `${name}${tinted ? '' : ' fittings'}`;
      cell.forEach((spot, index) => {
        mesh.setMatrixAt(index, stand(spot));
        mesh.setColorAt(index, color.setHex(tinted ? tint(spot) : 0xffffff));
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.layers.enable(PACIFIC_LAYER);
      bind(mesh, cell);
      group.add(mesh);
    }
  };
  for (const model of ['beach-umbrella', 'beach-chair', 'beach-cooler', 'beach-board', 'beach-net'] as const) {
    place(`Beach ${model.slice(6)}`, beachForm(model), items.filter((item) => item.model === model),
      ({ prop }) => pose.makeRotationY(prop.yaw).setPosition(prop.x, prop.y, prop.z), ({ shade }) => beachTint(model, shade), (mesh, cell) => { moving.batch(mesh, cell); });
  }
  place('Beach towels', towelForm(), towels, (towel) => layTowel(towel, sandHeight, pose), ({ shade }) => beachTint('towel', shade), () => undefined);
  return { group, update: moving.update };
}
