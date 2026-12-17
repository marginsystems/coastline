import type RapierModule from '@dimforge/rapier3d-deterministic-compat';
import type {
  Collider as RapierCollider,
  RigidBody as RapierRigidBody,
  World as RapierWorld,
} from '@dimforge/rapier3d-deterministic-compat';
import type { BuildPiece } from './building.ts';
import { BUILD_GRID, buildPieceBox } from './building.ts';
import { DT } from './clock.ts';
import { M } from './dmath.ts';
import type { StaticMeshBatch } from './physics-static-mesh.ts';
import type { VehicleSurface } from './vehicle-surfaces.ts';
import { onAnyRoad, roadSample } from './world/roads.ts';
import { curbHeightAt, STREET_EDGE_PROFILE } from './world/street-edge.ts';
import { TOWN } from './world/town.ts';
import type { VehicleKind } from './world/vehicle-contact.ts';
import type { World as MalibuWorld } from './world/world.ts';

export const PHYSICS_GROUPS = {
  WORLD: 0x0001,
  VEHICLE: 0x0002,
  KCC: 0x0004,
  RAGDOLL: 0x0008,
  DYNAMIC_VEHICLE: 0x0010,
  WORLD_PROP: 0x0020,
} as const;

export const interactionGroups = (membership: number, filter: number): number =>
  (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;

export const COLLISION_MASKS = {
  WORLD: interactionGroups(PHYSICS_GROUPS.WORLD, 0xffff),
  WORLD_PROP: interactionGroups(
    PHYSICS_GROUPS.WORLD_PROP,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.VEHICLE | PHYSICS_GROUPS.KCC | PHYSICS_GROUPS.RAGDOLL,
  ),
  VEHICLE: interactionGroups(
    PHYSICS_GROUPS.VEHICLE,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.WORLD_PROP | PHYSICS_GROUPS.KCC | PHYSICS_GROUPS.RAGDOLL,
  ),
  VEHICLE_NO_RAGDOLL: interactionGroups(
    PHYSICS_GROUPS.VEHICLE,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.WORLD_PROP | PHYSICS_GROUPS.KCC,
  ),
  KCC: interactionGroups(
    PHYSICS_GROUPS.KCC,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.WORLD_PROP | PHYSICS_GROUPS.VEHICLE | PHYSICS_GROUPS.DYNAMIC_VEHICLE,
  ),
  RAGDOLL: interactionGroups(
    PHYSICS_GROUPS.RAGDOLL,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.WORLD_PROP | PHYSICS_GROUPS.VEHICLE | PHYSICS_GROUPS.DYNAMIC_VEHICLE,
  ),
  DYNAMIC_VEHICLE: interactionGroups(
    PHYSICS_GROUPS.DYNAMIC_VEHICLE,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.KCC | PHYSICS_GROUPS.RAGDOLL | PHYSICS_GROUPS.DYNAMIC_VEHICLE,
  ),
  DYNAMIC_VEHICLE_NO_RAGDOLL: interactionGroups(
    PHYSICS_GROUPS.DYNAMIC_VEHICLE,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.KCC | PHYSICS_GROUPS.DYNAMIC_VEHICLE,
  ),
  QUERY_WORLD_ONLY: interactionGroups(0xffff, PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.WORLD_PROP),
  QUERY_NO_RAGDOLL: interactionGroups(
    0xffff,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.WORLD_PROP | PHYSICS_GROUPS.VEHICLE | PHYSICS_GROUPS.DYNAMIC_VEHICLE,
  ),
  QUERY_VEHICLE_GROUND: interactionGroups(
    0xffff,
    PHYSICS_GROUPS.WORLD | PHYSICS_GROUPS.VEHICLE | PHYSICS_GROUPS.DYNAMIC_VEHICLE,
  ),
} as const;

export const DYNAMIC_SUBSTEP_DT = DT / 2;

export interface FrozenBodySnapshot {
  readonly body: RapierRigidBody;
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly sleeping: boolean;
}

export interface VehicleColliderEntry {
  readonly col: RapierCollider;
  readonly vehicleId: number;
  readonly kind: VehicleKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  enabled: boolean;
  ragdollIgnored: boolean;
}

export function freezeDynamicBodies(
  bodies: ReadonlySet<RapierRigidBody>,
  kinematicType: number,
  out: FrozenBodySnapshot[],
): void {
  out.length = 0;
  for (const body of bodies) {
    if (!body.isValid() || body.isSleeping()) continue;
    const lv = body.linvel();
    const av = body.angvel();
    out.push({ body, lx: lv.x, ly: lv.y, lz: lv.z, ax: av.x, ay: av.y, az: av.z, sleeping: false });
    body.setBodyType(kinematicType, false);
  }
}

export function thawDynamicBodies(snapshots: FrozenBodySnapshot[], dynamicType: number): void {
  for (const s of snapshots) {
    if (!s.body.isValid()) continue;
    s.body.setBodyType(dynamicType, false);
    s.body.setLinvel({ x: s.lx, y: s.ly, z: s.lz }, false);
    s.body.setAngvel({ x: s.ax, y: s.ay, z: s.az }, false);
    if (s.sleeping) s.body.sleep();
  }
  snapshots.length = 0;
}

export function addStaticBox(
  RAPIER: typeof RapierModule,
  world: RapierWorld,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): RapierCollider {
  const hx = Math.max(0.05, (maxX - minX) * 0.5);
  const hy = Math.max(0.05, (maxY - minY) * 0.5);
  const hz = Math.max(0.05, (maxZ - minZ) * 0.5);
  return world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5)
      .setCollisionGroups(COLLISION_MASKS.WORLD),
  );
}

export function addStaticRampMesh(
  RAPIER: typeof RapierModule,
  world: RapierWorld,
  x: number,
  z: number,
  yaw: number,
  width: number,
  length: number,
  height: number,
  baseY = 0,
): RapierCollider {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const s = M.sin(yaw);
  const c = M.cos(yaw);
  const local: readonly (readonly [number, number, number])[] = [
    [-hw, baseY, -hl], [hw, baseY, -hl], [hw, baseY, hl], [-hw, baseY, hl], [-hw, baseY + height, hl], [hw, baseY + height, hl],
  ];
  const verts = new Float32Array(local.length * 3);
  for (let i = 0; i < local.length; i++) {
    const pt = local[i];
    if (!pt) continue;
    verts[i * 3] = x + pt[0] * c + pt[2] * s;
    verts[i * 3 + 1] = pt[1];
    verts[i * 3 + 2] = z - pt[0] * s + pt[2] * c;
  }
  const idx = new Uint32Array([0, 1, 5, 0, 5, 4, 3, 4, 5, 3, 5, 2, 0, 4, 3, 1, 2, 5, 0, 2, 1, 0, 3, 2]);
  return world.createCollider(RAPIER.ColliderDesc.trimesh(verts, idx).setCollisionGroups(COLLISION_MASKS.WORLD));
}

export function syncVehicleColliders(
  RAPIER: typeof RapierModule,
  world: RapierWorld,
  vehicleColliders: Map<number, VehicleColliderEntry>,
  vehicleHandles: Set<number>,
  ragdollIgnoredVehicles: ReadonlyMap<number, number>,
  dynamicVehicleIds: ReadonlySet<number>,
  parts: readonly VehicleSurface[],
  ignoreVehicleId: number | null,
): boolean {
  let dirty = false;
  const present = new Map(parts.map((v) => [v.part, v.kind]));
  for (const [id, entry] of vehicleColliders) {
    if (present.get(id) === entry.kind && !dynamicVehicleIds.has(entry.vehicleId)) continue;
    vehicleHandles.delete(entry.col.handle);
    world.removeCollider(entry.col, false);
    vehicleColliders.delete(id);
    dirty = true;
  }
  for (const v of parts) {
    if (dynamicVehicleIds.has(v.id)) continue;
    let entry = vehicleColliders.get(v.part);
    const ragdollIgnored = (ragdollIgnoredVehicles.get(v.id) ?? 0) > 0;
    if (!entry) {
      const vc = world.createCollider(
        RAPIER.ColliderDesc.cuboid(v.width, (v.maxY - v.minY) * 0.5, v.length)
          .setCollisionGroups(ragdollIgnored ? COLLISION_MASKS.VEHICLE_NO_RAGDOLL : COLLISION_MASKS.VEHICLE),
      );
      entry = { col: vc, vehicleId: v.id, kind: v.kind, x: NaN, y: NaN, z: NaN, yaw: NaN, enabled: true, ragdollIgnored };
      vehicleHandles.add(vc.handle);
      vehicleColliders.set(v.part, entry);
      dirty = true;
    }
    if (entry.ragdollIgnored !== ragdollIgnored) {
      entry.col.setCollisionGroups(ragdollIgnored ? COLLISION_MASKS.VEHICLE_NO_RAGDOLL : COLLISION_MASKS.VEHICLE);
      entry.ragdollIgnored = ragdollIgnored;
      dirty = true;
    }
    const enabled = v.id !== ignoreVehicleId;
    if (entry.enabled !== enabled) {
      entry.col.setEnabled(enabled);
      entry.enabled = enabled;
      dirty = true;
    }
    if (enabled) {
      const moved = Number.isNaN(entry.x) || Math.abs(v.x - entry.x) > 0.015 || Math.abs(v.minY - entry.y) > 0.015 || Math.abs(v.z - entry.z) > 0.015 || Math.abs(v.yaw - entry.yaw) > 0.008;
      if (moved) {
        entry.col.setTranslation({ x: v.x, y: (v.minY + v.maxY) * 0.5, z: v.z });
        entry.col.setRotation({ x: 0, y: M.sin(v.yaw * 0.5), z: 0, w: M.cos(v.yaw * 0.5) });
        entry.x = v.x;
        entry.y = v.minY;
        entry.z = v.z;
        entry.yaw = v.yaw;
        dirty = true;
      }
    }
  }
  return dirty;
}

export function syncBuiltPieceColliders(
  RAPIER: typeof RapierModule,
  world: RapierWorld,
  builtColliders: Map<number, RapierCollider>,
  aliveBuildIds: Set<number>,
  pieces: readonly BuildPiece[],
): void {
  aliveBuildIds.clear();
  for (const piece of pieces) {
    aliveBuildIds.add(piece.id);
    if (builtColliders.has(piece.id)) continue;
    const bc = piece.kind === 'ramp'
      ? addStaticRampMesh(RAPIER, world, piece.x, piece.z, piece.yaw, BUILD_GRID.cell, BUILD_GRID.cell, BUILD_GRID.height, piece.y)
      : (() => {
          const box = buildPieceBox(piece);
          return addStaticBox(RAPIER, world, box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ);
        })();
    builtColliders.set(piece.id, bc);
  }
  for (const [id, colHandle] of builtColliders.entries()) {
    if (!aliveBuildIds.has(id)) {
      world.removeCollider(colHandle, true);
      builtColliders.delete(id);
    }
  }
}

export function addMalibuGroundSurfaces(
  RAPIER: typeof RapierModule,
  world: RapierWorld,
  malibu: MalibuWorld,
  worldBatch?: StaticMeshBatch,
  propBatch?: StaticMeshBatch,
): void {
  const flatWidth = TOWN.sidewalkWidth - STREET_EDGE_PROFILE.grassShoulder;
  const step = 4;
  const halfLen = 2.15;
  for (const road of malibu.roads) {
    if (road.kind === 'pier') {
      const len = road.length;
      const first = roadSample(road, 0);
      const last = roadSample(road, road.samples.length - 1);
      const minX = Math.min(first.x, last.x) - road.halfWidth;
      const maxX = Math.max(first.x, last.x) + road.halfWidth;
      const minZ = Math.min(first.z, last.z);
      const maxZ = Math.max(first.z, last.z) + Math.min(20, len * 0.05);
      if (worldBatch) worldBatch.addAabb(minX, -0.5, minZ, maxX, 0.006, maxZ);
      else addStaticBox(RAPIER, world, minX, -0.5, minZ, maxX, 0.006, maxZ);
      continue;
    }
    if (road.kind !== 'street') continue;
    for (let s = 2; s < road.length - 2; s += step) {
      const mid = roadSample(road, Math.round(s / road.spacing));
      const yaw = M.atan2(mid.tx, mid.tz);
      const qy = M.sin(yaw * 0.5);
      const qw = M.cos(yaw * 0.5);
      const prev = roadSample(road, Math.max(0, Math.round((s - halfLen) / road.spacing)));
      const next = roadSample(road, Math.min(road.samples.length - 1, Math.round((s + halfLen) / road.spacing)));
      for (const side of [-1, 1] as const) {
        const lat = side * (road.halfWidth + flatWidth * 0.5);
        const cx = mid.x + mid.nx * lat;
        const cz = mid.z + mid.nz * lat;
        const ax = prev.x + prev.nx * lat;
        const az = prev.z + prev.nz * lat;
        const bx = next.x + next.nx * lat;
        const bz = next.z + next.nz * lat;
        if (onAnyRoad(malibu.index, cx, cz, 0) || onAnyRoad(malibu.index, ax, az, 0) || onAnyRoad(malibu.index, bx, bz, 0)) continue;
        const h = Math.min(
          curbHeightAt(malibu, ax, az),
          curbHeightAt(malibu, cx, cz),
          curbHeightAt(malibu, bx, bz),
        );
        if (h < 0.06) continue;
        if (propBatch) {
          propBatch.addObb(cx, h * 0.5, cz, flatWidth * 0.5, h * 0.5, halfLen, yaw);
        } else {
          world.createCollider(
            RAPIER.ColliderDesc.cuboid(flatWidth * 0.5, h * 0.5, halfLen)
              .setTranslation(cx, h * 0.5, cz)
              .setRotation({ x: 0, y: qy, z: 0, w: qw })
              .setCollisionGroups(COLLISION_MASKS.WORLD_PROP),
          );
        }
      }
    }
  }
  for (const pad of malibu.commercialInteriors.floors) {
    if (worldBatch) worldBatch.addAabb(pad.minX, -0.1, pad.minZ, pad.maxX, pad.topY, pad.maxZ);
    else addStaticBox(RAPIER, world, pad.minX, -0.1, pad.minZ, pad.maxX, pad.topY, pad.maxZ);
  }
  for (const pad of malibu.residenceInteriors.floors) {
    if (worldBatch) worldBatch.addAabb(pad.minX, -0.1, pad.minZ, pad.maxX, pad.topY, pad.maxZ);
    else addStaticBox(RAPIER, world, pad.minX, -0.1, pad.minZ, pad.maxX, pad.topY, pad.maxZ);
  }
  for (const lot of malibu.houseLots) {
    const drive = lot.drive;
    if (!drive) continue;
    const padY = STREET_EDGE_PROFILE.houseDrivePadY;
    if (propBatch) {
      propBatch.addObb(drive.x, (padY - 0.24) * 0.5, drive.z, drive.width * 0.5 + 0.15, (padY + 0.24) * 0.5, drive.length * 0.5 + 0.35, drive.yaw);
    } else {
      const qy = M.sin(drive.yaw * 0.5);
      const qw = M.cos(drive.yaw * 0.5);
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(drive.width * 0.5 + 0.15, (padY + 0.24) * 0.5, drive.length * 0.5 + 0.35)
          .setTranslation(drive.x, (padY - 0.24) * 0.5, drive.z)
          .setRotation({ x: 0, y: qy, z: 0, w: qw })
          .setCollisionGroups(COLLISION_MASKS.WORLD_PROP),
      );
    }
  }
}
