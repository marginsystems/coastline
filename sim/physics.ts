import type RapierModule from '@dimforge/rapier3d-deterministic-compat';
import type {
  Collider as RapierCollider,
  ColliderDesc as RapierColliderDesc,
  KinematicCharacterController,
  RigidBody as RapierRigidBody,
  World as RapierWorld,
} from '@dimforge/rapier3d-deterministic-compat';
import type { BuildPiece } from './building.ts';
import { DT } from './clock.ts';
import {
  addStaticBox,
  addStaticRampMesh,
  COLLISION_MASKS,
  DYNAMIC_SUBSTEP_DT,
  freezeDynamicBodies,
  interactionGroups,
  PHYSICS_GROUPS,
  syncBuiltPieceColliders,
  syncVehicleColliders,
  thawDynamicBodies,
  type FrozenBodySnapshot,
  type VehicleColliderEntry,
} from './physics-groups.ts';
export { COLLISION_MASKS, DYNAMIC_SUBSTEP_DT, interactionGroups, PHYSICS_GROUPS };
import { M } from './dmath.ts';
import type { Vec3 } from './vec.ts';
import { blockSolidsFor, roofTrimesh } from './world/building-colliders.ts';
import { doorSolids, type DoorDef } from './world/doors.ts';
import { interiorRoomFor } from './world/world-doors.ts';
import { fallenBarrelPose, type BeachBarrel } from './world/beach-barrels.ts';
import { beachSignBoxes, type BeachSign } from './world/beach-signs.ts';
import { lampFallAngle, lampBoxes } from './world/lamp-fall.ts';
import { looseShapes, looseTilt, type Knockable } from './world/loose-props.ts';
import { groceryDriveNear } from './world/grocery.ts';
import { MALIBU_OVERPASS } from './world/malibu.ts';
import { onAnyRoad, roadSample } from './world/roads.ts';
import { fallenHydrantPose } from './world/hydrant-fall.ts';
import type { Hydrant } from './world/street-scenery.ts';
import type { Storefront } from './world/storefront.ts';
import { signalBoxes, type SignalMast } from './world/traffic-signals.ts';
import { TOWN_LAMPS, type TownLamp } from './world/town-fixtures.ts';
import { curbHeightAt, STREET_EDGE_PROFILE } from './world/street-edge.ts';
import { TOWN } from './world/town.ts';
import { vehicleSurfaces, type VehicleSurface } from './vehicle-surfaces.ts';
import type { VehicleKind } from './world/vehicle-contact.ts';
import type { World as MalibuWorld } from './world/world.ts';
import { malibuGroundAt, WORLD_PHYS } from './world.ts';

export type Rapier = typeof RapierModule;

export const RAPIER_KCC = {
  capsuleRadius: 0.35,
  standHeight: 1.78,
  crouchHeight: 1.12,
  characterOffset: 0.02,
  capsuleFloat: 0.02,
  stepHeight: 0.45,
  groundSnap: 0.38,
  maxClimbDegrees: 52,
  walkableNormalY: 0.5,
} as const;

export interface VehiclePose {
  readonly vx?: number;
  readonly vz?: number;
  readonly id: number;
  readonly kind: VehicleKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface RayHit {
  readonly t: number;
  readonly ny: number;
  readonly storefront: Storefront | null;
}

export interface Physics {
  readonly kind: 'rapier';
  readonly version: string;
  readonly RAPIER: Rapier;
  readonly world: RapierWorld;
  readonly kcc: KinematicCharacterController;
  readonly col: RapierCollider;
  readonly disposed: boolean;
  sync(x: number, y: number, z: number, height: number): void;
  move(dx: number, dy: number, dz: number): { x: number; y: number; z: number; grounded: boolean };
  ray(o: Vec3, d: Vec3, maxDist: number, staticOnly?: boolean): RayHit | null;
  groundRay(x: number, y: number, z: number, maxDepth: number): number | null;
  syncVehicles(vehicles: readonly VehiclePose[], ignoreVehicleId?: number | null, parts?: readonly VehicleSurface[]): void;
  syncBuiltPieces(pieces: readonly BuildPiece[], version: number): void;
  syncStorefronts(): void;
  registerDynamicBody(body: RapierRigidBody): void;
  unregisterDynamicBody(body: RapierRigidBody): void;
  addPreStepHook(hook: (subDt: number) => void): () => void;
  setVehicleRagdollIgnored(vehicleId: number, ignored: boolean): void;
  isVehicleRagdollIgnored(vehicleId: number): boolean;
  setDynamicVehicleIds(ids: ReadonlySet<number>): void;
  stepDynamic(dt?: number): void;
  dispose(): void;
}

export function createRapierPhysics(RAPIER: Rapier, malibu: MalibuWorld): Physics {
  const addBox = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): RapierCollider =>
    addStaticBox(RAPIER, world, minX, minY, minZ, maxX, maxY, maxZ);
  const addRampMesh = (x: number, z: number, yaw: number, width: number, length: number, height: number, baseY = 0): void => {
    addStaticRampMesh(RAPIER, world, x, z, yaw, width, length, height, baseY);
  };
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.integrationParameters.dt = DYNAMIC_SUBSTEP_DT;
  const createStaticCollider = (desc: RapierColliderDesc): RapierCollider =>
    world.createCollider(desc.setCollisionGroups(COLLISION_MASKS.WORLD));
  const createPropCollider = (desc: RapierColliderDesc): RapierCollider =>
    world.createCollider(desc.setCollisionGroups(COLLISION_MASKS.WORLD_PROP));
  const b = malibu.map.bounds;

  addBox(b.minX - 40, -1.0, b.minZ - 40, b.maxX + 40, -0.03, b.maxZ + 40);

  for (const road of malibu.roads) {
    if (road.kind === 'pier') {
      const len = road.length;
      const first = roadSample(road, 0);
      const last = roadSample(road, road.samples.length - 1);
      addBox(
        Math.min(first.x, last.x) - road.halfWidth,
        -0.5,
        Math.min(first.z, last.z),
        Math.max(first.x, last.x) + road.halfWidth,
        0.006,
        Math.max(first.z, last.z) + Math.min(20, len * 0.05),
      );
      continue;
    }
    if (road.kind !== 'street') continue;
    const step = 18;
    for (let s = 14; s < road.length - 14; s += step) {
      const mid = roadSample(road, Math.round(s / road.spacing));
      const yaw = M.atan2(mid.tx, mid.tz);
      const qy = M.sin(yaw * 0.5);
      const qw = M.cos(yaw * 0.5);
      const curbTop = WORLD_PHYS.sidewalkCurbHeight;
      const flatWidth = TOWN.sidewalkWidth - STREET_EDGE_PROFILE.grassShoulder;
      for (const side of [-1, 1] as const) {
        const lat = side * (road.halfWidth + flatWidth * 0.5);
        const cx = mid.x + mid.nx * lat;
        const cz = mid.z + mid.nz * lat;
        if (malibu.garages.some((g) => M.hypot(g.x - cx, g.z - cz) < 12)) continue;
        if (malibu.grocery && groceryDriveNear(malibu.grocery, cx, cz, step * 0.5 + TOWN.sidewalkWidth)) continue;
        if (onAnyRoad(malibu.index, cx, cz, 0) || curbHeightAt(malibu, cx, cz) < 0.02) continue;
        createPropCollider(
          RAPIER.ColliderDesc.cuboid(flatWidth * 0.5, curbTop * 0.5, step * 0.44)
            .setTranslation(cx, curbTop * 0.5, cz)
            .setRotation({ x: 0, y: qy, z: 0, w: qw }),
        );
      }
    }
  }

  const storefrontPanes = new Map<number, { readonly pane: RapierCollider; readonly storefront: Storefront; enabled: boolean }>();
  for (const block of malibu.blocks) {
    const sf = malibu.storefronts.get(block);
    const room = interiorRoomFor(malibu, block);
    for (const solid of blockSolidsFor(block, room, malibu.structures)) {
      addBox(solid.minX, solid.minY, solid.minZ, solid.maxX, solid.maxY, solid.maxZ);
    }
    if (!sf) continue;
    for (const p of sf.panes) {
      const paneCol = addBox(p.minX, p.minY, p.minZ, p.maxX, p.maxY, p.maxZ);
      paneCol.setCollisionGroups(COLLISION_MASKS.WORLD_PROP);
      const enabled = !sf.impact;
      paneCol.setEnabled(enabled);
      storefrontPanes.set(paneCol.handle, { pane: paneCol, storefront: sf, enabled });
    }
  }
  const doorStorefronts = new Map<number, Storefront>();
  const storefrontById = new Map<string, Storefront>();
  for (const sf of malibu.storefronts.values()) storefrontById.set(sf.id, sf);
  interface DoorColliderEntry {
    readonly def: DoorDef;
    readonly cols: RapierCollider[];
    readonly storefront: Storefront | undefined;
    lastOpen: number;
    lastBroken: boolean;
  }
  const doorCollidersById = new Map<number, DoorColliderEntry>();
  const dynamicDoorColliders: DoorColliderEntry[] = [];
  for (const def of malibu.doors.defs) {
    if (def.kind === 'elevator') continue;
    const initial = doorSolids(def, malibu.doors.states[def.id] ?? { open: 0, targetOpen: false, swingSign: def.swingDir, shattered: false, revision: 0 });
    const count = def.kind === 'sliding' && def.doubleLeaf ? 2 : 1;
    const cols: RapierCollider[] = [];
    const doorSf = def.storefrontId ? storefrontById.get(def.storefrontId) : undefined;
    for (let i = 0; i < count; i++) {
      const s = initial[i];
      const hx = s ? Math.max(0.03, s.halfX) : Math.max(0.03, def.width * 0.5);
      const hy = s ? Math.max(0.03, (s.maxY - s.minY) * 0.5) : Math.max(0.03, def.height * 0.5);
      const hz = s ? Math.max(0.03, s.halfZ) : Math.max(0.03, def.thickness * 0.5);
      const col = createStaticCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz)
          .setTranslation(s ? s.x : def.x, s ? (s.minY + s.maxY) * 0.5 : def.y + hy, s ? s.z : def.z)
          .setRotation({ x: 0, y: M.sin((s ? s.yaw : def.yaw) * 0.5), z: 0, w: M.cos((s ? s.yaw : def.yaw) * 0.5) }),
      );
      if (!s) col.setEnabled(false);
      if (doorSf) doorStorefronts.set(col.handle, doorSf);
      cols.push(col);
    }
    const initState = malibu.doors.states[def.id];
    const entry: DoorColliderEntry = {
      def,
      cols,
      storefront: doorSf,
      lastOpen: (initState?.open ?? 0) * (initState?.swingSign ?? def.swingDir),
      lastBroken: Boolean(initState?.shattered),
    };
    doorCollidersById.set(def.id, entry);
    if (doorSf || def.ownerProp) dynamicDoorColliders.push(entry);
  }
  const dirtyDoorIds = new Set<number>();
  const onDoorChanged = (doorId: number): void => {
    dirtyDoorIds.add(doorId);
  };
  malibu.doors.listeners.add(onDoorChanged);
  const glassColliders = new Map<number, RapierCollider>();
  for (const pane of malibu.interiorGlass.panes) {
    const s = pane.solid;
    const hy = Math.max(0.03, (s.maxY - s.minY) * 0.5);
    const gc = createStaticCollider(
      RAPIER.ColliderDesc.cuboid(Math.max(0.03, s.halfX), hy, Math.max(0.03, s.halfZ))
        .setTranslation(s.x, (s.minY + s.maxY) * 0.5, s.z)
        .setRotation({ x: 0, y: M.sin(s.yaw * 0.5), z: 0, w: M.cos(s.yaw * 0.5) }),
    );
    if (malibu.interiorGlass.broken[pane.id] === 1) gc.setEnabled(false);
    glassColliders.set(pane.id, gc);
  }
  const dirtyGlassIds = new Set<number>();
  const onGlassChanged = (paneId: number): void => {
    dirtyGlassIds.add(paneId);
  };
  malibu.interiorGlass.listeners.add(onGlassChanged);
  for (const solid of malibu.structures.solids) {
    const hy = Math.max(0.05, (solid.maxY - solid.minY) * 0.5);
    const cy = (solid.minY + solid.maxY) * 0.5;
    createStaticCollider(
      RAPIER.ColliderDesc.cuboid(Math.max(0.05, solid.halfX), hy, Math.max(0.05, solid.halfZ))
        .setTranslation(solid.x, cy, solid.z)
        .setRotation({ x: 0, y: M.sin(solid.yaw * 0.5), z: 0, w: M.cos(solid.yaw * 0.5) }),
    );
  }
  if (malibu.structures.roofs.length > 0) {
    const chunkMetres = 160;
    const chunks = new Map<number, typeof malibu.structures.roofs[number][]>();
    for (const roof of malibu.structures.roofs) {
      const cx = Math.floor(roof.x / chunkMetres);
      const cz = Math.floor(roof.z / chunkMetres);
      const key = (cx + 1024) * 2048 + (cz + 1024);
      const list = chunks.get(key);
      if (list) list.push(roof);
      else chunks.set(key, [roof]);
    }
    for (const group of chunks.values()) {
      const meshes = group.map(roofTrimesh);
      let totalVerts = 0;
      let totalIndices = 0;
      for (const mesh of meshes) {
        totalVerts += mesh.vertices.length;
        totalIndices += mesh.indices.length;
      }
      const vertices = new Float32Array(totalVerts);
      const indices = new Uint32Array(totalIndices);
      let vOff = 0;
      let iOff = 0;
      let vBase = 0;
      for (const mesh of meshes) {
        vertices.set(mesh.vertices, vOff);
        for (let k = 0; k < mesh.indices.length; k++) {
          indices[iOff + k] = (mesh.indices[k] ?? 0) + vBase;
        }
        vOff += mesh.vertices.length;
        vBase += mesh.vertices.length / 3;
        iOff += mesh.indices.length;
      }
      createStaticCollider(RAPIER.ColliderDesc.trimesh(vertices, indices));
    }
  }
  for (const ramp of malibu.structures.ramps) {
    addRampMesh(ramp.x, ramp.z, ramp.yaw, ramp.width, ramp.length, ramp.height, ramp.baseY);
  }

  for (const support of malibu.overpassSupports) {
    const yaw = M.atan2(support.sine, support.cosine);
    createStaticCollider(
      RAPIER.ColliderDesc.cuboid(support.bounds.maxX, MALIBU_OVERPASS.clearance * 0.5, support.bounds.maxZ)
        .setTranslation(support.x, MALIBU_OVERPASS.clearance * 0.5, support.z)
        .setRotation({ x: 0, y: M.sin(yaw * 0.5), z: 0, w: M.cos(yaw * 0.5) }),
    );
  }

  const lampColliders = new Map<TownLamp, RapierCollider[]>();
  const lampAngles = new Map<TownLamp, { slideStamp: number | undefined; angle: number }>();
  for (const post of malibu.lampPosts) {
    const shapes = lampBoxes(post).map(({ centre, rotation, halfX, halfY, halfZ }, i) => {
      const desc = i === 0 ? RAPIER.ColliderDesc.cylinder(halfY, halfX) : RAPIER.ColliderDesc.cuboid(halfX, halfY, halfZ);
      return createPropCollider(desc.setTranslation(centre.x, centre.y, centre.z).setRotation(rotation));
    });
    lampColliders.set(post, shapes);
    createPropCollider(
      RAPIER.ColliderDesc.cuboid(TOWN_LAMPS.baseWidth * 0.5, TOWN_LAMPS.baseHeight * 0.5, TOWN_LAMPS.baseWidth * 0.5)
        .setTranslation(post.x, post.base + TOWN_LAMPS.baseHeight * 0.5, post.z)
        .setRotation({ x: 0, y: M.sin(post.yaw * 0.5), z: 0, w: M.cos(post.yaw * 0.5) }),
    );
  }

  for (const { deck } of malibu.scenery.cafePatios) {
    addBox(deck.minX, deck.minY, deck.minZ, deck.maxX, deck.maxY, deck.maxZ);
  }

  const hydrantColliders = new Map<Hydrant, { collider: RapierCollider; elapsed: number }>();
  const barrelColliders = new Map<BeachBarrel, { collider: RapierCollider; elapsed: number }>();
  const signColliders = new Map<BeachSign, { colliders: RapierCollider[]; elapsed: number }>();
  const signalColliders = new Map<SignalMast, { colliders: RapierCollider[]; seconds: number }>();
  const looseColliders = new Map<Knockable, { colliders: RapierCollider[]; x: number; z: number; grade: number | undefined; yaw: number; tilt: number; fallX: number; fallZ: number; synced: boolean }>();
  for (const obstacle of malibu.scenery.obstacles) {
    if (obstacle.kind === 'beach-sign') {
      const fall = malibu.signFalls.get(obstacle);
      const colliders = beachSignBoxes(obstacle, fall).map(({ halfX, halfY, halfZ, centre, rotation }) =>
        createPropCollider(RAPIER.ColliderDesc.cuboid(halfX, halfY, halfZ).setTranslation(centre.x, centre.y, centre.z).setRotation(rotation)));
      signColliders.set(obstacle, { colliders, elapsed: fall?.elapsed ?? 0 });
      continue;
    }
    if (obstacle.kind === 'signal-mast') {
      const fall = malibu.signalFalls.get(obstacle);
      const colliders = signalBoxes(obstacle, fall).map(({ halfX, halfY, halfZ, centre, rotation }) =>
        createPropCollider(RAPIER.ColliderDesc.cuboid(halfX, halfY, halfZ).setTranslation(centre.x, centre.y, centre.z).setRotation(rotation)));
      signalColliders.set(obstacle, { colliders, seconds: fall?.seconds ?? 0 });
      continue;
    }
    if (obstacle.kind === 'loose' || obstacle.kind === 'bin') {
      const colliders = looseShapes(obstacle, malibu.looseMotions.get(obstacle)).map(({ centre, rotation, halfX, halfY, halfZ }) =>
        createPropCollider(RAPIER.ColliderDesc.cuboid(halfX, halfY, halfZ).setTranslation(centre.x, centre.y, centre.z).setRotation(rotation)));
      looseColliders.set(obstacle, { colliders, x: 0, z: 0, grade: undefined, yaw: 0, tilt: 0, fallX: 0, fallZ: 0, synced: false });
      continue;
    }
    const halfHeight = obstacle.height * 0.5;
    const collider = 'radius' in obstacle
      ? RAPIER.ColliderDesc.cylinder(halfHeight, obstacle.radius)
      : RAPIER.ColliderDesc.cuboid(obstacle.halfWidth, halfHeight, obstacle.halfLength)
        .setRotation({ x: 0, y: M.sin(obstacle.yaw * 0.5), z: 0, w: M.cos(obstacle.yaw * 0.5) });
    const breakable = obstacle.kind === 'hydrant' || obstacle.kind === 'beach-barrel';
    const placed = (breakable ? createPropCollider : createStaticCollider)(collider.setTranslation(obstacle.x, obstacle.y + halfHeight, obstacle.z));
    if (obstacle.kind === 'hydrant') hydrantColliders.set(obstacle, { collider: placed, elapsed: 0 });
    if (obstacle.kind === 'beach-barrel') barrelColliders.set(obstacle, { collider: placed, elapsed: 0 });

  }

  for (const ramp of malibu.ramps) {
    addRampMesh(ramp.x, ramp.z, ramp.yaw, ramp.width, ramp.length, ramp.height);
  }

  for (const mound of malibu.mounds) {
    if (mound.height > 4) {
      createStaticCollider(
        RAPIER.ColliderDesc.cylinder(mound.height * 0.5, Math.min(mound.rx, mound.rz) * 0.72)
          .setTranslation(mound.x, mound.height * 0.5, mound.z),
      );
    }
  }

  const wallH = 30;
  addBox(b.minX - 4, 0, b.minZ, b.minX, wallH, b.maxZ);
  addBox(b.maxX, 0, b.minZ, b.maxX + 4, wallH, b.maxZ);
  addBox(b.minX, 0, b.minZ - 4, b.maxX, wallH, b.minZ);
  addBox(b.minX, 0, b.maxZ, b.maxX, wallH, b.maxZ + 4);

  const vehicleHandles = new Set<number>();
  const vehicleColliders = new Map<number, VehicleColliderEntry>();
  const ragdollIgnoredVehicles = new Map<number, number>();
  let dynamicVehicleIds: ReadonlySet<number> = new Set();
  const dynamicBodies = new Set<RapierRigidBody>();
  const preStepHooks = new Set<(subDt: number) => void>();
  let isDisposed = false;
  const frozenScratch: FrozenBodySnapshot[] = [];
  const builtColliders = new Map<number, RapierCollider>();
  let appliedBuildVersion = -1;
  const r = RAPIER_KCC.capsuleRadius;
  const standing = new RAPIER.Capsule((RAPIER_KCC.standHeight - 2 * r) * 0.5, r);
  const crouched = new RAPIER.Capsule((RAPIER_KCC.crouchHeight - 2 * r) * 0.5, r);
  let curH: number = RAPIER_KCC.standHeight;
  const col = world.createCollider(
    RAPIER.ColliderDesc.capsule((curH - 2 * r) * 0.5, r)
      .setTranslation(0, 2, 0)
      .setCollisionGroups(COLLISION_MASKS.KCC)
      .setSolverGroups(0),
  );
  const kcc = world.createCharacterController(RAPIER_KCC.characterOffset);
  kcc.setUp({ x: 0, y: 1, z: 0 });
  kcc.setSlideEnabled(true);
  kcc.enableAutostep(RAPIER_KCC.stepHeight, 0.14, true);
  kcc.enableSnapToGround(RAPIER_KCC.groundSnap);
  kcc.setMaxSlopeClimbAngle((RAPIER_KCC.maxClimbDegrees * M.PI) / 180);
  kcc.setMinSlopeSlideAngle((RAPIER_KCC.maxClimbDegrees * M.PI) / 180);
  kcc.setApplyImpulsesToDynamicBodies(false);
  const aliveBuildIds = new Set<number>();
  const downOrigin = { x: 0, y: 0, z: 0 };
  const downRay = new RAPIER.Ray(downOrigin, { x: 0, y: -1, z: 0 });
  const shotOrigin = { x: 0, y: 0, z: 0 };
  const shotDir = { x: 0, y: 0, z: 1 };
  const shotRay = new RAPIER.Ray(shotOrigin, shotDir);
  const staticFilter = (collider: RapierCollider): boolean => !vehicleHandles.has(collider.handle);
  const updateLampColliders = (): boolean => {
    let dirty = false;
    for (const [post, fall] of malibu.lampFalls) {
      const shapes = lampColliders.get(post);
      const slideStamp = fall.slide?.stamp;
      const angle = lampFallAngle(fall);
      const prev = lampAngles.get(post);
      if (!shapes || (prev && prev.slideStamp === slideStamp && prev.angle === angle)) continue;
      lampBoxes(post, fall).forEach(({ centre, rotation }, i) => {
        shapes[i]?.setTranslation(centre);
        shapes[i]?.setRotation(rotation);
      });
      if (prev) {
        prev.slideStamp = slideStamp;
        prev.angle = angle;
      } else {
        lampAngles.set(post, { slideStamp, angle });
      }
      dirty = true;
    }
    return dirty;
  };

  const updateHydrantColliders = (): boolean => {
    let dirty = false;
    for (const [hydrant, fall] of malibu.hydrantFalls) {
      const shape = hydrantColliders.get(hydrant);
      if (!shape || shape.elapsed === (fall.slide?.stamp ?? fall.elapsed)) continue;
      const { centre, rotation } = fallenHydrantPose(hydrant, fall);
      shape.collider.setTranslation(centre);
      shape.collider.setRotation(rotation);
      shape.elapsed = fall.slide?.stamp ?? fall.elapsed;
      dirty = true;
    }
    return dirty;
  };

  const updateBarrelColliders = (): boolean => {
    let dirty = false;
    for (const [barrel, fall] of malibu.barrelFalls) {
      const shape = barrelColliders.get(barrel);
      if (!shape || shape.elapsed === (fall.slide?.stamp ?? fall.elapsed)) continue;
      const { centre, rotation } = fallenBarrelPose(barrel, fall);
      shape.collider.setTranslation(centre);
      shape.collider.setRotation(rotation);
      shape.elapsed = fall.slide?.stamp ?? fall.elapsed;
      dirty = true;
    }
    return dirty;
  };

  const updateSignColliders = (): boolean => {
    let dirty = false;
    for (const [sign, fall] of malibu.signFalls) {
      const shape = signColliders.get(sign);
      if (!shape || shape.elapsed === (fall.slide?.stamp ?? fall.elapsed)) continue;
      beachSignBoxes(sign, fall).forEach(({ centre, rotation }, index) => {
        const collider = shape.colliders[index];
        collider?.setTranslation(centre);
        collider?.setRotation(rotation);
      });
      shape.elapsed = fall.slide?.stamp ?? fall.elapsed;
      dirty = true;
    }
    return dirty;
  };

  const updateSignalColliders = (): boolean => {
    let dirty = false;
    for (const [mast, fall] of malibu.signalFalls) {
      const shape = signalColliders.get(mast);
      if (!shape || shape.seconds === (fall.slide?.stamp ?? fall.seconds)) continue;
      signalBoxes(mast, fall).forEach(({ centre, rotation }, index) => {
        if (index === 0) return;
        const collider = shape.colliders[index];
        collider?.setTranslation(centre);
        collider?.setRotation(rotation);
      });
      shape.seconds = fall.slide?.stamp ?? fall.seconds;
      dirty = true;
    }
    return dirty;
  };

  const updateLooseColliders = (): boolean => {
    let dirty = false;
    for (const [prop, motion] of malibu.looseMotions) {
      const shape = looseColliders.get(prop);
      if (!shape) continue;
      const tilt = looseTilt(motion);
      if (
        shape.synced &&
        shape.x === motion.x &&
        shape.z === motion.z &&
        shape.grade === motion.grade &&
        shape.yaw === motion.yaw &&
        shape.tilt === tilt &&
        shape.fallX === motion.fallX &&
        shape.fallZ === motion.fallZ
      ) continue;
      looseShapes(prop, motion).forEach(({ centre, rotation }, i) => {
        const collider = shape.colliders[i];
        if (!collider) throw new Error('Missing loose collider');
        collider.setTranslation(centre);
        collider.setRotation(rotation);
      });
      shape.x = motion.x;
      shape.z = motion.z;
      shape.grade = motion.grade;
      shape.yaw = motion.yaw;
      shape.tilt = tilt;
      shape.fallX = motion.fallX;
      shape.fallZ = motion.fallZ;
      shape.synced = true;
      dirty = true;
    }
    return dirty;
  };

  const stepWorld = (): void => {
    world.physicsPipeline.step(
      world.gravity,
      world.integrationParameters,
      world.islands,
      world.broadPhase,
      world.narrowPhase,
      world.bodies,
      world.colliders,
      world.softBodies,
      world.impulseJoints,
      world.multibodyJoints,
      world.ccdSolver,
    );
  };

  let worldDirty = false;
  const flushWorld = (): void => {
    if (!worldDirty) return;
    if (dynamicBodies.size === 0) {
      stepWorld();
    } else {
      freezeDynamicBodies(dynamicBodies, RAPIER.RigidBodyType.KinematicPositionBased, frozenScratch);
      stepWorld();
      thawDynamicBodies(frozenScratch, RAPIER.RigidBodyType.Dynamic);
    }
    worldDirty = false;
  };

  updateLampColliders();
  updateHydrantColliders();
  updateBarrelColliders();
  stepWorld();

  const syncDoorEntry = (entry: DoorColliderEntry): boolean => {
    const state = malibu.doors.states[entry.def.id];
    const open = (state?.open ?? 0) * (state?.swingSign ?? entry.def.swingDir);
    const broken = Boolean(state?.shattered) || Boolean(entry.storefront?.impact) || Boolean(entry.def.ownerProp && malibu.looseMotions.has(entry.def.ownerProp as Knockable));
    if (open === entry.lastOpen && broken === entry.lastBroken) return false;
    entry.lastOpen = open;
    entry.lastBroken = broken;
    const solids = broken || !state ? [] : doorSolids(entry.def, state);
    for (let i = 0; i < entry.cols.length; i++) {
      const c = entry.cols[i];
      if (!c) continue;
      const s = solids[i];
      if (!s) {
        c.setEnabled(false);
        continue;
      }
      const hy = Math.max(0.03, (s.maxY - s.minY) * 0.5);
      c.setEnabled(true);
      if (entry.def.kind === 'rollup' || entry.def.kind === 'sliding') {
        c.setHalfExtents({ x: Math.max(0.03, s.halfX), y: hy, z: Math.max(0.03, s.halfZ) });
      }
      c.setTranslation({ x: s.x, y: (s.minY + s.maxY) * 0.5, z: s.z });
      c.setRotation({ x: 0, y: M.sin(s.yaw * 0.5), z: 0, w: M.cos(s.yaw * 0.5) });
    }
    return true;
  };

  const updateDoorColliders = (forceDynamic: boolean): boolean => {
    if (!forceDynamic && dirtyDoorIds.size === 0) return false;
    let dirty = false;
    if (dirtyDoorIds.size > 0) {
      for (const id of dirtyDoorIds) {
        const entry = doorCollidersById.get(id);
        if (entry && syncDoorEntry(entry)) dirty = true;
      }
      dirtyDoorIds.clear();
    }
    if (forceDynamic) {
      for (const entry of dynamicDoorColliders) {
        if (syncDoorEntry(entry)) dirty = true;
      }
    }
    return dirty;
  };

  const syncStorefronts = (): void => {
    let dirty = malibu.lampFalls.size > 0 && updateLampColliders();
    if (malibu.hydrantFalls.size > 0 && updateHydrantColliders()) dirty = true;
    if (malibu.barrelFalls.size > 0 && updateBarrelColliders()) dirty = true;
    if (malibu.signFalls.size > 0 && updateSignColliders()) dirty = true;
    if (malibu.signalFalls.size > 0 && updateSignalColliders()) dirty = true;
    let looseChanged = false;
    if (malibu.looseMotions.size > 0 && updateLooseColliders()) {
      dirty = true;
      looseChanged = true;
    }
    let storefrontBroke = false;
    for (const entry of storefrontPanes.values()) {
      if (entry.enabled && entry.storefront.impact) {
        entry.pane.setEnabled(false);
        entry.enabled = false;
        dirty = true;
        storefrontBroke = true;
      }
    }
    if (updateDoorColliders(storefrontBroke || looseChanged)) dirty = true;
    if (dirtyGlassIds.size > 0) {
      for (const paneId of dirtyGlassIds) {
        const gc = glassColliders.get(paneId);
        if (gc) {
          gc.setEnabled(malibu.interiorGlass.broken[paneId] !== 1);
          dirty = true;
        }
      }
      dirtyGlassIds.clear();
    }
    if (dirty) worldDirty = true;
  };

  return {
    kind: 'rapier',
    version: RAPIER.version(),
    RAPIER,
    world,
    kcc,
    col,
    get disposed() {
      return isDisposed;
    },
    sync(x, y, z, height) {
      syncStorefronts();
      if (Math.abs(height - curH) > 0.05) {
        col.setShape(height < 1.4 ? crouched : standing);
        curH = height;
      }
      col.setTranslation({ x, y: y + curH * 0.5 + RAPIER_KCC.capsuleFloat, z });
    },
    move(dx, dy, dz) {
      flushWorld();
      kcc.computeColliderMovement(col, { x: dx, y: dy, z: dz }, undefined, COLLISION_MASKS.QUERY_NO_RAGDOLL);
      const m = kcc.computedMovement();
      return { x: m.x, y: m.y, z: m.z, grounded: kcc.computedGrounded() };
    },
    ray(o, d, maxDist, staticOnly = false) {
      syncStorefronts();
      flushWorld();
      shotOrigin.x = o.x;
      shotOrigin.y = o.y;
      shotOrigin.z = o.z;
      shotDir.x = d.x;
      shotDir.y = d.y;
      shotDir.z = d.z;
      const hit = world.castRayAndGetNormal(
        shotRay,
        maxDist,
        true,
        undefined,
        staticOnly ? COLLISION_MASKS.QUERY_WORLD_ONLY : COLLISION_MASKS.QUERY_NO_RAGDOLL,
        col,
        undefined,
        staticOnly ? staticFilter : undefined,
      );
      return hit
        ? {
            t: hit.timeOfImpact,
            ny: hit.normal.y,
            storefront: storefrontPanes.get(hit.collider.handle)?.storefront ?? doorStorefronts.get(hit.collider.handle) ?? null,
          }
        : null;
    },
    groundRay(x, y, z, maxDepth) {
      flushWorld();
      downOrigin.x = x;
      downOrigin.y = y;
      downOrigin.z = z;
      const hit = world.castRayAndGetNormal(
        downRay,
        maxDepth,
        true,
        undefined,
        COLLISION_MASKS.QUERY_NO_RAGDOLL,
        col,
      );
      const analytic = malibuGroundAt(malibu, x, z);
      const rapierY = hit && hit.normal.y > RAPIER_KCC.walkableNormalY ? y - hit.timeOfImpact : null;
      if (rapierY !== null && rapierY >= analytic - 0.06) return rapierY;
      return y >= analytic - 0.05 && y - maxDepth <= analytic ? analytic : rapierY;
    },
    syncVehicles(vehicles, ignoreVehicleId = null, parts = vehicleSurfaces(vehicles)) {
      if (syncVehicleColliders(RAPIER, world, vehicleColliders, vehicleHandles, ragdollIgnoredVehicles, dynamicVehicleIds, parts, ignoreVehicleId)) {
        worldDirty = true;
      }
    },
    syncBuiltPieces(pieces, version) {
      if (version === appliedBuildVersion) return;
      appliedBuildVersion = version;
      syncBuiltPieceColliders(RAPIER, world, builtColliders, aliveBuildIds, pieces);
      worldDirty = true;
    },
    syncStorefronts,
    registerDynamicBody(body) {
      dynamicBodies.add(body);
    },
    unregisterDynamicBody(body) {
      dynamicBodies.delete(body);
    },
    addPreStepHook(hook) {
      preStepHooks.add(hook);
      return () => {
        preStepHooks.delete(hook);
      };
    },
    setVehicleRagdollIgnored(vehicleId, ignored) {
      const prev = ragdollIgnoredVehicles.get(vehicleId) ?? 0;
      const next = ignored ? prev + 1 : Math.max(0, prev - 1);
      if (next > 0) ragdollIgnoredVehicles.set(vehicleId, next);
      else ragdollIgnoredVehicles.delete(vehicleId);
      const nowIgnored = next > 0;
      let dirty = false;
      for (const entry of vehicleColliders.values()) {
        if (entry.vehicleId !== vehicleId || entry.ragdollIgnored === nowIgnored) continue;
        entry.col.setCollisionGroups(nowIgnored ? COLLISION_MASKS.VEHICLE_NO_RAGDOLL : COLLISION_MASKS.VEHICLE);
        entry.ragdollIgnored = nowIgnored;
        dirty = true;
      }
      if (dirty) worldDirty = true;
    },
    isVehicleRagdollIgnored(vehicleId) {
      return (ragdollIgnoredVehicles.get(vehicleId) ?? 0) > 0;
    },
    setDynamicVehicleIds(ids) {
      dynamicVehicleIds = ids;
    },
    stepDynamic(dt = DT) {
      if (dynamicBodies.size === 0 && preStepHooks.size === 0) return;
      const substeps = Math.max(1, Math.min(4, Math.round(dt / DYNAMIC_SUBSTEP_DT)));
      world.integrationParameters.dt = DYNAMIC_SUBSTEP_DT;
      for (let i = 0; i < substeps; i++) {
        for (const hook of preStepHooks) hook(DYNAMIC_SUBSTEP_DT);
        stepWorld();
      }
      worldDirty = false;
    },
    dispose() {
      if (isDisposed) return;
      isDisposed = true;
      preStepHooks.clear();
      dynamicBodies.clear();
      ragdollIgnoredVehicles.clear();
      malibu.doors.listeners.delete(onDoorChanged);
      malibu.interiorGlass.listeners.delete(onGlassChanged);
      world.free();
    },
  };
}
