import * as THREE from 'three';
import { BUILD_GRID, rampPieceSurfaceY, type BuildState } from '../../sim/building.ts';
import { COLLISION_MASKS } from '../../sim/physics-groups.ts';
import type { PlayerState } from '../../sim/player.ts';
import { sandStartAt, sandSurfaceHeight, shoreAt, WORLD } from '../../sim/world/world.ts';
import { onAnyRoad } from '../../sim/world/roads.ts';
import { shopPavingHeight } from '../../sim/world/shopfronts.ts';
import { curbHeightAt } from '../../sim/world/street-edge.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { WORLD_PHYS, type BoxCollider, type World } from '../../sim/world.ts';
import type { GroundProbe } from './foot-plant.ts';

const SURFACE = {
  wetSand: 6, wading: 4, groundTolerance: 0.015,
  depth: 1.4, pavementTolerance: 0.006, paintHeight: 0.012, roadBed: -0.08,
  nearDistance: 60, cullKeepDistance: 60, cullHeight: 1.0, cullRadius: 3.8,
  supportMargin: 0.002,
  shadowCaster: 1.95, shadowMargin: 0.9,
} as const;
const SHADOW_REACH = SURFACE.shadowCaster * Math.hypot(TOWN_SUN[0], TOWN_SUN[2]) / TOWN_SUN[1];
const SHADOW_HALF = { x: -SURFACE.shadowCaster * TOWN_SUN[0] / TOWN_SUN[1] / 2, z: -SURFACE.shadowCaster * TOWN_SUN[2] / TOWN_SUN[1] / 2 } as const;

export function distantRig(player: { x: number; z: number }, x: number, z: number): boolean {
  return (player.x - x) ** 2 + (player.z - z) ** 2 > SURFACE.nearDistance ** 2;
}

export interface RigVisibility {
  prepare(camera: THREE.Camera, focusX: number, focusZ: number, reflecting: boolean): void;
  isCulled(player: { readonly x: number; readonly y: number; readonly z: number; readonly chute?: string }): boolean;
}

export function createRigVisibility(): RigVisibility {
  const viewProj = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  const sphere = new THREE.Sphere(new THREE.Vector3(), SURFACE.cullRadius);
  const shadow = new THREE.Sphere(new THREE.Vector3(), SHADOW_REACH / 2 + SURFACE.shadowMargin);
  let fx = 0;
  let fz = 0;
  let mirror = false;
  const keepSq = SURFACE.cullKeepDistance ** 2;
  return {
    prepare(camera, focusX, focusZ, reflecting) {
      camera.updateMatrixWorld();
      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProj, camera.coordinateSystem);
      fx = focusX;
      fz = focusZ;
      mirror = reflecting;
    },
    isCulled(player) {
      if (player.chute && player.chute !== 'none') return false;
      const dx = player.x - fx;
      const dz = player.z - fz;
      if (dx * dx + dz * dz <= keepSq) return false;
      sphere.center.set(player.x, player.y + SURFACE.cullHeight, player.z);
      if (frustum.intersectsSphere(sphere)) return false;
      shadow.center.set(player.x + SHADOW_HALF.x, player.y, player.z + SHADOW_HALF.z);
      if (frustum.intersectsSphere(shadow)) return false;
      if (mirror) {
        sphere.center.y = -sphere.center.y;
        if (frustum.intersectsSphere(sphere)) return false;
      }
      return true;
    },
  };
}

function strand(world: World, x: number, z: number, support: number): number | undefined {
  if (support > SURFACE.groundTolerance || support < -WORLD.waterDepth - SURFACE.groundTolerance) return;
  const offshore = z - shoreAt(world.malibu.map, x);
  if (offshore < -SURFACE.wetSand || offshore > SURFACE.wading || onAnyRoad(world.malibu.index, x, z)) return;
  if (offshore <= 0) return sandSurfaceHeight(world.malibu, x, z);
  return THREE.MathUtils.lerp(WORLD_PHYS.seaLevel, -WORLD.waterDepth, offshore / SURFACE.wading);
}

export function shoreFooting(world: World, player: PlayerState): number | undefined {
  if (player.mode.kind !== 'on-foot' || !player.alive || player.platform
      || player.ragdoll || player.mantle || player.recovery || player.chute !== 'none') return;
  if (player.swimming) return WORLD_PHYS.seaLevel - WORLD.waterDepth;
  return player.grounded ? strand(world, player.x, player.z, player.y) : undefined;
}

function nearbyTop(boxes: readonly BoxCollider[], x: number, z: number, radius: number): number {
  let top: number = WORLD_PHYS.sidewalkCurbHeight;
  for (const b of boxes) {
    if (b.maxY > top && b.minX <= x + radius && b.maxX >= x - radius && b.minZ <= z + radius && b.maxZ >= z - radius) top = b.maxY;
  }
  return top;
}

export function groundProbeFor(world: World, builds?: BuildState): GroundProbe {
  const probe: GroundProbe = (x, y, z) => {
    const hit = world.groundBelow(x, y, z, SURFACE.depth);
    if (hit !== null && builds?.pieces.length) {
      for (const piece of builds.pieces) {
        if (piece.kind !== 'ramp' || Math.abs(x - piece.x) > BUILD_GRID.cell || Math.abs(z - piece.z) > BUILD_GRID.cell) continue;
        const surface = rampPieceSurfaceY(piece, x, z);
        if (surface === null || Math.abs(surface - hit) > SURFACE.pavementTolerance) continue;
        const rise = BUILD_GRID.height / BUILD_GRID.stairCount;
        return piece.y + Math.round((surface - piece.y) / rise) * rise;
      }
    }
    if (hit === null || hit > WORLD_PHYS.sidewalkCurbHeight + SURFACE.pavementTolerance) return hit;
    const beach = strand(world, x, z, hit);
    if (beach !== undefined) return beach;
    const curb = curbHeightAt(world.malibu, x, z);
    const sidewalkBox = Math.abs(hit - WORLD_PHYS.sidewalkCurbHeight) < SURFACE.pavementTolerance;
    if (curb > 0 && sidewalkBox) return curb;
    if (curb > 0) return Math.max(hit, curb);
    const apron = shopPavingHeight(world.malibu, x, z);
    if (apron > 0) return Math.max(hit, apron);
    if ((sidewalkBox || (hit >= SURFACE.roadBed && hit < SURFACE.paintHeight)) && onAnyRoad(world.malibu.index, x, z)?.kind === 'street') return SURFACE.paintHeight;
    return hit;
  };
  const centre = new THREE.Vector3();
  const identity = new THREE.Quaternion();
  probe.supportLimit = (x, z, radius, maxHeight) => {
    const { malibu, phys } = world;
    if (!phys || phys.disposed || maxHeight <= WORLD_PHYS.sidewalkCurbHeight || builds?.pieces.length) return maxHeight;
    if (z + radius >= Math.min(sandStartAt(malibu, x - radius), sandStartAt(malibu, x), sandStartAt(malibu, x + radius))) return maxHeight;
    for (const ramp of malibu.ramps) {
      const reach = (ramp.width + ramp.length) * 0.5 + radius;
      if (Math.abs(x - ramp.x) <= reach && Math.abs(z - ramp.z) <= reach) return maxHeight;
    }
    for (const mound of malibu.mounds) {
      if (Math.abs(x - mound.x) <= radius + mound.rx && Math.abs(z - mound.z) <= radius + mound.rz) return maxHeight;
    }
    const top = Math.max(nearbyTop(world.dynamicColliders, x, z, radius), nearbyTop(world.vehicleSurfaces, x, z, radius)) + SURFACE.pavementTolerance;
    if (maxHeight <= top) return maxHeight;
    const slab = new phys.RAPIER.Cuboid(radius, (maxHeight - top) * 0.5 + SURFACE.supportMargin, radius);
    centre.set(x, (maxHeight + top) * 0.5, z);
    const hit = phys.world.intersectionWithShape(centre, identity, slab, undefined, COLLISION_MASKS.QUERY_NO_RAGDOLL);
    return hit ? maxHeight : top;
  };
  return probe;
}
