import * as THREE from 'three';
import { BUILD_GRID, rampPieceSurfaceY, type BuildState } from '../../sim/building.ts';
import { onAnyRoad } from '../../sim/world/roads.ts';
import { shopPavingHeight } from '../../sim/world/shopfronts.ts';
import { curbHeightAt } from '../../sim/world/street-edge.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { WORLD_PHYS, type World } from '../../sim/world.ts';
import type { GroundProbe } from './foot-plant.ts';

const SURFACE = {
  depth: 1.4, pavementTolerance: 0.006, paintHeight: 0.012, roadBed: -0.08,
  nearDistance: 60, cullKeepDistance: 60, cullHeight: 1.0, cullRadius: 3.8,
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

export function groundProbeFor(world: World, builds?: BuildState): GroundProbe {
  return (x, y, z) => {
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
    const curb = curbHeightAt(world.malibu, x, z);
    const sidewalkBox = Math.abs(hit - WORLD_PHYS.sidewalkCurbHeight) < SURFACE.pavementTolerance;
    if (curb > 0 && sidewalkBox) return curb;
    if (curb > 0) return Math.max(hit, curb);
    const apron = shopPavingHeight(world.malibu, x, z);
    if (apron > 0) return Math.max(hit, apron);
    if ((sidewalkBox || (hit >= SURFACE.roadBed && hit < SURFACE.paintHeight)) && onAnyRoad(world.malibu.index, x, z)?.kind === 'street') return SURFACE.paintHeight;
    return hit;
  };
}
