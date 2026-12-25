import * as THREE from 'three';
import { HOUSE_STYLES, type Bounds, type HouseLot } from '../../../sim/world/neighborhoods.ts';
import type { World } from '../../../sim/world/world.ts';
import { buildingSunSource } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { matteGround } from '../ground-shine.ts';
import { surfaceMaps } from '../surfaces.ts';
import { LAWN_GROUND, lawnMaterial, mowing } from './lawn-ground.ts';
import { poolGeometry, poolMaterial } from './pool-water.ts';
import { layFlat, padCorners, plane, sheet } from './ground-sheets.ts';
import { cutAway, type Spot } from './polygon-cut.ts';
import { buildBoundaries } from './garden-walls.ts';
import { buildHedgeLeaves } from './hedge-leaves.ts';
import { buildLawnBlades } from './lawn-blades.ts';
import { buildParkedCars } from './residence-cars.ts';
import { rigidFixture } from './instance-views.ts';
import { residenceMaterial, setResidenceNight } from './residence-material.ts';
import { RESIDENCE_LOOKS, residenceGeometry } from './residence-models.ts';
import { cornerBeds } from './corner-beds.ts';
import { buildYardLife } from './yard-life.ts';

export const RESIDENCES = {
  toneSpread: [0.94, 1.05],
  lawnTint: 0x9fb676,
  drive: 0xf2ece0,
  path: 0xfff4e2,
  coping: 0xfff8ea,
  pavingMetres: 2.6,
  copingMetres: 0.7,
  copingGain: 2.1,
  detailMetres: 300,
  refreshMetres: 12,
} as const;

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

const lawnTint = (tone: number): THREE.Color => new THREE.Color(RESIDENCES.lawnTint).multiplyScalar(0.94 + tone * 0.12);

function buildYards(lots: readonly HouseLot[], turf: readonly Spot[][][], time: THREE.IUniform<number>): THREE.Group {
  const look = RESIDENCES, group = new THREE.Group();
  group.name = 'Neighborhood yards';
  const lawns = plane(), paving = plane(), tint = new THREE.Color(), mown: number[] = [];
  for (const [i, { drive, path, pool, tone, yaw }] of lots.entries()) {
    for (const piece of turf[i] ?? []) layFlat(lawns, piece, lawnTint(tone), LAWN_GROUND.metres);
    while (mown.length / 4 < lawns.positions.length / 3) mown.push(...mowing({ yaw, tone }));
    if (drive) layFlat(paving, padCorners(drive), tint.set(look.drive).multiplyScalar(0.86 + tone * 0.2), look.pavingMetres);
    layFlat(paving, padCorners(path), tint.set(look.path), look.pavingMetres);
    if (pool) layFlat(paving, padCorners(pool, look.copingMetres), tint.set(look.coping).multiplyScalar(look.copingGain), look.pavingMetres);
  }
  const grass = sheet(lawns, lawnMaterial(), groundLift('verge'));
  grass.geometry.setAttribute('mow', new THREE.Float32BufferAttribute(mown, 4));
  const concrete = matteGround(new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk', 1, 1), vertexColors: true, roughness: 0.92 }));
  const water = new THREE.Mesh(poolGeometry(lots.flatMap(({ pool }) => pool ? [pool] : [])).translate(0, groundLift('wear'), 0), poolMaterial(time));
  water.receiveShadow = true;
  water.layers.set(UNREFLECTED_LAYER);
  const named = [
    [onGround(grass, 'verge'), 'Mown front and back lawns'],
    [onGround(sheet(paving, concrete, groundLift('lot')), 'lot'), 'House drives and garden paths'],
    [onGround(water, 'wear'), 'Back yard pools'],
  ] as const;
  for (const [mesh, name] of named) {
    mesh.name = name;
    group.add(mesh);
  }
  return group;
}

export interface Residences {
  update(x: number, z: number, seconds?: number, density?: number): void;
  readonly group: THREE.Group;
  readonly yards: THREE.Group;
  readonly houses: THREE.Group;
  readonly cars: THREE.Group;
  readonly furniture: THREE.Group;
  setLight(day: number): void;
  setParkedCarFilter(predicate: ((lotIndex: number) => boolean) | null): void;
  refreshParkedCars(x: number, z: number): void;
}

export function buildResidences(world: Pick<World, 'houseLots' | 'scenery' | 'blocks' | 'index'>): Residences {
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
  const turf = tiledLawns(lots), yards = buildYards(lots, turf, time), life = buildYardLife(world.scenery.yards, lots, [...cornerBeds(world).values()].flat());
  yards.add(...life.ground);
  const box = ({ minX, maxX, minZ, maxZ }: Bounds): Spot[] => [[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]];
  const paved = lots.flatMap(({ drive, path, pool, solids, walls, hedges, fittings }) => [
    ...drive ? [padCorners(drive)] : [], padCorners(path), ...pool ? [padCorners(pool, RESIDENCES.copingMetres)] : [],
    ...[...solids.map(({ bounds }) => bounds), ...walls, ...hedges, ...fittings].map(box),
  ]);
  const blades = buildLawnBlades(lots.map((lot, i) => ({ lot, pieces: turf[i] ?? [], tint: lawnTint(lot.tone) })), [...paved, ...life.laid], time);
  const boundaries = buildBoundaries(lots, residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  for (const mesh of boundaries.children) if (mesh instanceof THREE.Mesh) buildingSunSource(mesh);
  const cars = buildParkedCars(lots), leaves = buildHedgeLeaves(lots, time);
  group.add(houses, yards, boundaries, leaves.mesh, blades.mesh, cars.group, life.pieces);
  let atX = Infinity, atZ = Infinity;
  const update = (x: number, z: number, seconds = 0, density = 1): void => {
    time.value = seconds;
    cars.update(x, z);
    leaves.update(x, z, density);
    blades.update(x, z, density);
    life.update(x, z);
    if (Math.hypot(x - atX, z - atZ) < RESIDENCES.refreshMetres) return;
    atX = x;
    atZ = z;
    for (const fill of fills) fill(x, z);
  };
  return {
    group, yards, houses, cars: cars.group, furniture: life.pieces, update,
    setLight: (day) => setResidenceNight(1 - day),
    setParkedCarFilter: (predicate) => cars.setFilter(predicate),
    refreshParkedCars: (x, z) => cars.update(x, z, true),
  };
}
