import * as THREE from 'three';
import { HOUSE_STYLES, type GardenPad, type GardenStrip, type HouseLot } from '../../../sim/world/neighborhoods.ts';
import type { World } from '../../../sim/world/world.ts';
import { buildingSunSource } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { surfaceMaps, surfaceUrl, tiledTexture } from '../surfaces.ts';
import { poolGeometry, poolMaterial } from './pool-water.ts';
import { cutAway, fanned, type Spot } from './polygon-cut.ts';
import { buildParkedCars } from './residence-cars.ts';
import { rigidFixture } from './instance-views.ts';
import { createDraft, type Face, type Skin } from './residence-draft.ts';
import { residenceMaterial, setResidenceNight } from './residence-material.ts';
import { RESIDENCE_LOOKS, residenceGeometry } from './residence-models.ts';

export const RESIDENCES = {
  toneSpread: [0.94, 1.05],
  lawnTint: 0x9fb676,
  lawnMetres: 3.4,
  drive: 0xf2ece0,
  path: 0xfff4e2,
  coping: 0xfff8ea,
  pavingMetres: 2.6,
  copingMetres: 0.7,
  copingGain: 2.1,
  district: 260,
  stripStep: 12,
  detailMetres: 300,
  refreshMetres: 12,
  foundation: -0.4,
  hedge: 0x5d7a3a,
  gardenWalls: [0xe7dcc8, 0xd5c6ad, 0xcbbfae],
  capHeight: 0.09,
  capOverhang: 0.05,
} as const;

type Plane = { readonly positions: number[]; readonly uvs: number[]; readonly colours: number[] };

const plane = (): Plane => ({ positions: [], uvs: [], colours: [] });

function layFlat(target: Plane, corners: readonly (readonly [number, number])[], tint: THREE.Color, metres: number): void {
  for (const [x, z] of fanned(corners).flat()) {
    target.positions.push(x, 0, z);
    target.uvs.push(x / metres, -z / metres);
    target.colours.push(tint.r, tint.g, tint.b);
  }
}

function wound(corners: readonly (readonly [number, number])[]): readonly (readonly [number, number])[] {
  const [a, b, c] = corners;
  if (!a || !b || !c) return corners;
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0 ? corners : [...corners].reverse();
}

export function tiledLawns(lots: readonly Pick<HouseLot, 'lawn'>[]): Spot[][][] {
  const reach = lots.map(({ lawn }) => {
    const xs = lawn.map(([x]) => x), zs = lawn.map(([, z]) => z);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  });
  return lots.map(({ lawn }, i) => {
    const own = reach[i];
    let pieces: Spot[][] = [[...wound(lawn)]];
    for (const [k, other] of reach.slice(0, i).entries()) {
      const taken = lots[k]?.lawn;
      if (!own || !taken || other.minX >= own.maxX || other.maxX <= own.minX || other.minZ >= own.maxZ || other.maxZ <= own.minZ) continue;
      pieces = pieces.flatMap((piece) => cutAway(piece, taken));
    }
    return pieces;
  });
}

function padCorners({ x, z, yaw, width, length }: GardenPad, grow = 0): readonly (readonly [number, number])[] {
  const c = Math.cos(yaw), s = Math.sin(yaw), u = width / 2 + grow, v = length / 2 + grow;
  return ([[-u, v], [u, v], [u, -v], [-u, -v]] as const).map(([p, q]) => [x + p * c + q * s, z - p * s + q * c]);
}

function sheet({ positions, uvs, colours }: Plane, material: THREE.Material, lift: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.translate(0, lift, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}

function buildYards(lots: readonly HouseLot[], time: THREE.IUniform<number>): THREE.Group {
  const look = RESIDENCES, group = new THREE.Group();
  group.name = 'Neighborhood yards';
  const lawns = plane(), paving = plane(), tint = new THREE.Color();
  const turf = tiledLawns(lots);
  for (const [i, { drive, path, pool, tone }] of lots.entries()) {
    for (const piece of turf[i] ?? []) layFlat(lawns, piece, tint.set(look.lawnTint).multiplyScalar(0.94 + tone * 0.12), look.lawnMetres);
    if (drive) layFlat(paving, padCorners(drive), tint.set(look.drive).multiplyScalar(0.86 + tone * 0.2), look.pavingMetres);
    layFlat(paving, padCorners(path), tint.set(look.path), look.pavingMetres);
    if (pool) layFlat(paving, padCorners(pool, look.copingMetres), tint.set(look.coping).multiplyScalar(look.copingGain), look.pavingMetres);
  }
  const grass = new THREE.MeshStandardMaterial({
    map: tiledTexture(surfaceUrl('grass', 'diff'), true, 1, 1), normalMap: tiledTexture(surfaceUrl('grass', 'nor_gl'), false, 1, 1), vertexColors: true, roughness: 0.96,
  });
  const concrete = new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk', 1, 1), vertexColors: true, roughness: 0.92 });
  const water = new THREE.Mesh(poolGeometry(lots.flatMap(({ pool }) => pool ? [pool] : [])).translate(0, groundLift('wear'), 0), poolMaterial(time));
  water.receiveShadow = true;
  water.layers.set(UNREFLECTED_LAYER);
  const named = [
    [onGround(sheet(lawns, grass, groundLift('verge')), 'verge'), 'Mown front and back lawns'],
    [onGround(sheet(paving, concrete, groundLift('lot')), 'lot'), 'House drives and garden paths'],
    [onGround(water, 'wear'), 'Back yard pools'],
  ] as const;
  for (const [mesh, name] of named) {
    mesh.name = name;
    group.add(mesh);
  }
  return group;
}

function buildBoundaries(lots: readonly HouseLot[], material: THREE.Material): THREE.Group {
  const look = RESIDENCES, group = new THREE.Group();
  group.name = 'Garden walls and hedges';
  const districts = new Map<string, ReturnType<typeof createDraft>>();
  const strip = ({ minX, maxX, minZ, maxZ, height }: GardenStrip, style: Skin, cap: Skin | null): void => {
    const key = `${Math.floor((minX + maxX) / 2 / look.district)},${Math.floor((minZ + maxZ) / 2 / look.district)}`;
    const draft = districts.get(key) ?? createDraft();
    districts.set(key, draft);
    const alongX = maxX - minX > maxZ - minZ, run = alongX ? maxX - minX : maxZ - minZ;
    const pieces = Math.max(1, Math.ceil(run / look.stripStep));
    for (let i = 0; i < pieces; i++) {
      const from = i / pieces, to = (i + 1) / pieces, o = look.capOverhang;
      const on = alongX ? { u0: minX + run * from, u1: minX + run * to, back: minZ, front: maxZ } : { u0: minX, u1: maxX, back: minZ + run * from, front: minZ + run * to };
      const ends: readonly Face[] = alongX ? ['left', 'right'] : ['back', 'front'], long: readonly Face[] = alongX ? ['front', 'back'] : ['left', 'right'];
      const faces = [...long, ...ends.filter((_, k) => i === (k === 0 ? 0 : pieces - 1))];
      draft.box(on, look.foundation, height, style, cap ? null : style, faces);
      if (cap) draft.box(alongX ? { ...on, back: on.back - o, front: on.front + o } : { ...on, u0: on.u0 - o, u1: on.u1 + o }, height, height + look.capHeight, cap, cap, faces);
    }
  };
  for (const { hedges, walls, tone } of lots) {
    for (const hedge of hedges) strip(hedge, { skin: 'leaf', tint: look.hedge }, null);
    const tint = look.gardenWalls[Math.floor(tone * look.gardenWalls.length)] ?? look.gardenWalls[0];
    for (const wall of walls) strip(wall, { skin: tone > 0.7 ? 'brick' : 'stucco', tint: tone > 0.7 ? 0xa8705a : tint }, { skin: 'gravel', tint: 0xcfc6b4 });
  }
  for (const draft of districts.values()) {
    const mesh = new THREE.Mesh(draft.geometry(), material);
    mesh.name = 'Garden walls and hedges';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

export interface Residences {
  update(x: number, z: number, seconds?: number): void;
  readonly group: THREE.Group;
  readonly yards: THREE.Group;
  readonly houses: THREE.Group;
  readonly cars: THREE.Group;
  setLight(day: number): void;
  setParkedCarFilter(predicate: ((lotIndex: number) => boolean) | null): void;
  refreshParkedCars(x: number, z: number): void;
}

export function buildResidences(world: Pick<World, 'houseLots'>): Residences {
  const lots = world.houseLots, group = new THREE.Group(), houses = new THREE.Group();
  group.name = 'Malibu neighborhoods';
  houses.name = 'Neighborhood houses';
  const fills: ((x: number, z: number) => void)[] = [];
  const turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  const place = new THREE.Vector3(), scale = new THREE.Vector3();
  const [dim, bright] = RESIDENCES.toneSpread;
  for (const style of HOUSE_STYLES) {
    const look = RESIDENCE_LOOKS[style], material = residenceMaterial(look);
    for (const mirrored of [false, true]) {
      const here = lots.filter((lot) => lot.style === style && lot.mirrored === mirrored);
      if (here.length === 0) continue;
      const [close, afar] = [false, true].map((far) => {
        const mesh = rigidFixture(new THREE.InstancedMesh(residenceGeometry(style, mirrored, far), material, here.length));
        mesh.name = `Neighborhood ${style} houses${far ? ' from afar' : ''}`;
        mesh.castShadow = !far;
        mesh.receiveShadow = true;
        houses.add(mesh);
        return mesh;
      });
      if (!close || !afar) continue;
      buildingSunSource(close);
      const placed = here.map((lot) => {
        const pick = lot.tone * look.walls.length, index = Math.floor(pick);
        return {
          x: lot.x, z: lot.z, far: false,
          pose: new THREE.Matrix4().compose(place.set(lot.x, 0, lot.z), turn.setFromAxisAngle(up, lot.yaw), scale.set(lot.scale, 1, lot.scale)),
          paint: tint.set(look.walls[index] ?? look.walls[0] ?? 0xffffff).multiplyScalar(dim + (bright - dim) * (pick - index)).clone(),
        };
      });
      const show = (mesh: THREE.InstancedMesh, shown: typeof placed): void => {
        shown.forEach(({ pose, paint }, i) => {
          mesh.setMatrixAt(i, pose);
          mesh.setColorAt(i, paint);
        });
        mesh.count = shown.length;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      show(close, placed);
      show(afar, placed);
      afar.count = 0;
      fills.push((x, z) => {
        let moved = false;
        for (const house of placed) {
          const far = Math.hypot(house.x - x, house.z - z) > RESIDENCES.detailMetres;
          if (far !== house.far) moved = true;
          house.far = far;
        }
        if (!moved) return;
        show(close, placed.filter(({ far }) => !far));
        show(afar, placed.filter(({ far }) => far));
      });
    }
  }
  const time: THREE.IUniform<number> = { value: 0 };
  const yards = buildYards(lots, time);
  const boundaries = buildBoundaries(lots, residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  for (const mesh of boundaries.children) if (mesh instanceof THREE.Mesh) buildingSunSource(mesh);
  const cars = buildParkedCars(lots);
  group.add(houses, yards, boundaries, cars.group);
  let atX = Infinity, atZ = Infinity;
  const update = (x: number, z: number, seconds = 0): void => {
    time.value = seconds;
    cars.update(x, z);
    if (Math.hypot(x - atX, z - atZ) < RESIDENCES.refreshMetres) return;
    atX = x;
    atZ = z;
    for (const fill of fills) fill(x, z);
  };
  return {
    group, yards, houses, cars: cars.group, update,
    setLight: (day) => setResidenceNight(1 - day),
    setParkedCarFilter: (predicate) => cars.setFilter(predicate),
    refreshParkedCars: (x, z) => cars.update(x, z, true),
  };
}
