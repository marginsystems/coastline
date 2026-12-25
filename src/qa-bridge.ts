import * as THREE from 'three';
import { strikeCar } from '../sim/car.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { launchPlayerRagdoll, placePlayerOnFoot } from '../sim/player.ts';
import { isPlayerVehicleId, vehicleMaxHp, type PlayerVehicleId } from '../sim/vehicle-catalog.ts';
import { damageVehicle, isVehicleBurning } from '../sim/vehicle-wreck.ts';
import { driverDoorWorld, type Vehicle } from '../sim/vehicles.ts';
import { placeCar } from '../sim/world/drive.ts';
import { COMMERCIAL_INTERIOR } from '../sim/world/commercial-layout.ts';
import { faceToWorld, shopPavingHeight } from '../sim/world/shopfronts.ts';
import { nearestRoad, roadSample } from '../sim/world/roads.ts';
import { curbHeightAt } from '../sim/world/street-edge.ts';
import { WORLD_CLOCK } from '../sim/world/world-clock.ts';
import type { CharacterRigPool } from './character/character-view.ts';
import { groundProbeFor } from './character/ground-probe.ts';
import type { MainLoopState } from './frame-loop.ts';
import type { LivingCitySession } from './living-city-session.ts';
import type { AtmosphereController } from './render/atmosphere-control.ts';
import type { Stage } from './render/stage.ts';
import type { HeroCarManager } from './world/hero-car-manager.ts';
import type { OpenWorldVenue } from './world/open-world/venue.ts';

export interface QaVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface QaCameraOverride {
  pos: QaVec3;
  lookAt: QaVec3;
}

export interface QaBridgeDeps {
  readonly sim: CoastlineSim;
  readonly stage: Stage;
  readonly state: MainLoopState;
  readonly openWorld: OpenWorldVenue;
  readonly livingCity: LivingCitySession;
  readonly heroCar: HeroCarManager;
  readonly rigPool: CharacterRigPool;
  readonly atmosphere: AtmosphereController;
  readonly activeVehicle: () => Vehicle | null;
  readonly equipVehicle: (id: PlayerVehicleId) => void;
  readonly setCameraOverride: (next: QaCameraOverride | null) => void;
}

export interface QaFrameMetrics {
  readonly avgFps: number;
  readonly avgFrameMs: number;
  readonly p95FrameMs: number;
  readonly samples: number;
}

export function computeQaFrameMetrics(frameTimesMs: readonly number[]): QaFrameMetrics {
  if (frameTimesMs.length === 0) return { avgFps: 0, avgFrameMs: 0, p95FrameMs: 0, samples: 0 };
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  let sum = 0;
  for (const ms of sorted) sum += ms;
  const avgFrameMs = sum / sorted.length;
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return {
    avgFps: avgFrameMs > 0 ? 1000 / avgFrameMs : 0,
    avgFrameMs,
    p95FrameMs: sorted[p95Idx] ?? avgFrameMs,
    samples: sorted.length,
  };
}

export function applyQaCameraOverride(camera: THREE.PerspectiveCamera, override: QaCameraOverride | null): void {
  if (!override) return;
  camera.position.set(override.pos.x, override.pos.y, override.pos.z);
  camera.lookAt(override.lookAt.x, override.lookAt.y, override.lookAt.z);
  camera.updateMatrixWorld();
}

export function installQaBridge(deps: QaBridgeDeps): { recordFrameMs(ms: number): void } {
  const { sim, stage, state, openWorld, livingCity, heroCar, rigPool, atmosphere, activeVehicle, equipVehicle, setCameraOverride } = deps;
  const frameWindow: number[] = [];
  const maxFrames = 120;
  const groundProbe = groundProbeFor(sim.world, sim.builds);
  const boneVec = new THREE.Vector3();

  const boneY = (root: THREE.Object3D, name: string): number | null => {
    const obj = root.getObjectByName(name) ?? root.getObjectByName(name.replace('.', ''));
    if (!obj) return null;
    obj.getWorldPosition(boneVec);
    return boneVec.y;
  };

  const readDoorAngle = (): number => {
    const pivot = heroCar.current.root.getObjectByName('DriverDoorPivot');
    return pivot ? pivot.rotation.y : 0;
  };
  const readFrontWheelSteer = (): number => {
    const fl = heroCar.current.root.getObjectByName('WheelFL');
    const fr = heroCar.current.root.getObjectByName('WheelFR');
    if (fl && fr) return (fl.rotation.y + fr.rotation.y) * 0.5;
    return fl?.rotation.y ?? fr?.rotation.y ?? 0;
  };

  const openDoorsNear = (x: number, z: number, radius = 14): number => {
    const doors = sim.world.malibu.doors;
    let opened = 0;
    for (let i = 0; i < doors.defs.length; i++) {
      const def = doors.defs[i];
      const st = doors.states[i];
      if (!def || !st) continue;
      if (Math.hypot(def.x - x, def.z - z) > radius) continue;
      st.open = 1;
      st.targetOpen = true;
      st.revision += 1;
      opened++;
    }
    return opened;
  };

  const api = {
    resetFrameWindow() {
      frameWindow.length = 0;
    },
    poseSample() {
      const human = sim.primaryHuman();
      const p = human.player;
      const v = activeVehicle();
      const rig = rigPool.getOrCreate(human.id);
      rig.root.updateMatrixWorld(true);
      const hips = rig.root.getObjectByName('DEF-hips');
      const hipsAt = hips ? hips.getWorldPosition(new THREE.Vector3()) : null;
      const cam = stage.camera.position;
      return {
        t: performance.now(),
        mode: p.mode.kind,
        stopping: p.mode.kind === 'driving' ? p.mode.stopping ?? null : null,
        ragdoll: p.ragdoll !== null,
        player: { x: p.x, y: p.y, z: p.z },
        hips: hipsAt ? { x: hipsAt.x, y: hipsAt.y, z: hipsAt.z } : null,
        camera: { x: cam.x, y: cam.y, z: cam.z },
        car: v ? { x: v.car.x, z: v.car.z, speed: v.car.speed, forwardSpeed: v.car.forwardSpeed, driverId: v.driverId } : null,
      };
    },
    snapshot() {
      const human = sim.primaryHuman();
      const p = human.player;
      const v = activeVehicle();
      const rig = rigPool.getOrCreate(human.id);
      rig.root.updateMatrixWorld(true);
      const lFoot = boneY(rig.root, 'DEF-foot.L');
      const rFoot = boneY(rig.root, 'DEF-foot.R');
      const lToe = boneY(rig.root, 'DEF-toe.L');
      const rToe = boneY(rig.root, 'DEF-toe.R');
      const hipsY = boneY(rig.root, 'DEF-hips');
      const headY = boneY(rig.root, 'DEF-head');
      const candidates = [lFoot, rFoot, lToe, rToe].filter((y): y is number => y !== null);
      const minFootY = candidates.length > 0 ? Math.min(...candidates) : null;
      const probeY = groundProbe(p.x, p.y + 0.65, p.z);
      const groundY = sim.world.groundAt(p.x, p.z);
      const curbY = curbHeightAt(sim.world.malibu, p.x, p.z);
      const shopPavingY = shopPavingHeight(sim.world.malibu, p.x, p.z);
      const perf = computeQaFrameMetrics(frameWindow);
      const drawn = stage.drawnSize();
      const q = stage.activeQuality();
      const ri = stage.renderer.info.render;
      const mem = stage.renderer.info.memory;
      const sceneStats = stage.sceneStats();
      return {
        elapsed: state.elapsed,
        perf,
        drawn,
        renderInfo: {
          calls: ri.calls,
          triangles: ri.triangles,
          sceneCalls: sceneStats.calls,
          sceneTriangles: sceneStats.triangles,
          dynamicLevel: sceneStats.dynamicLevel,
          msaaSamples: sceneStats.msaaSamples,
          shadowStride: sceneStats.shadowStride,
          lateShaders: sceneStats.lateShaders,
          cpuMs: state.lastCpuMs ?? 0,
          simMs: state.lastSimMs ?? 0,
          renderSubmitMs: state.lastRenderMs ?? 0,
          geometries: mem.geometries,
          textures: mem.textures,
        },
        quality: {
          name: q.name,
          ambientOcclusion: q.ambientOcclusion,
          msaaSamples: q.msaaSamples,
          shadowMapSize: q.shadowMapSize,
          treeDetailMetres: q.treeDetailMetres,
          grassDensity: q.grassDensity,
        },
        player: {
          x: p.x,
          y: p.y,
          z: p.z,
          vx: p.vx,
          vy: p.vy,
          vz: p.vz,
          yaw: p.yaw,
          pitch: p.pitch,
          grounded: p.grounded,
          hp: p.hp,
          shield: p.shield,
          alive: p.alive,
          mode: p.mode.kind,
          ragdoll: p.ragdoll ? { ...p.ragdoll } : null,
        },
        feet: {
          lFoot,
          rFoot,
          lToe,
          rToe,
          hipsY,
          headY,
          minFootY,
          probeY,
          groundY,
          curbY,
          shopPavingY,
        },
        vehicle: v ? {
          id: v.id,
          kind: v.kind,
          x: v.car.x,
          y: v.air.y,
          z: v.car.z,
          yaw: v.car.yaw,
          pitch: v.air.pitch,
          roll: v.air.roll,
          vx: v.car.vx,
          vz: v.car.vz,
          speed: v.car.speed,
          forwardSpeed: v.car.forwardSpeed,
          wheelAngle: v.car.wheelAngle,
          hp: v.hp,
          maxHp: vehicleMaxHp(v.kind),
          damage: v.car.damage,
          doorHold: v.doorHold,
          driverId: v.driverId,
          airborne: v.air.airborne,
          curbStrike: v.air.curbStrike,
          rapierOffsets: v.air.rapierOffsets ? [...v.air.rapierOffsets] : null,
          debrisKeys: v.car.structure ? Object.keys(v.car.structure.debris) : [],
          hoodDebris: v.car.structure?.debris.hood
            ? {
              x: v.car.structure.debris.hood.x,
              y: v.car.structure.debris.hood.y,
              z: v.car.structure.debris.hood.z,
              age: v.car.structure.debris.hood.age,
            }
            : null,
          burning: isVehicleBurning(v),
          crush: v.car.structure ? { ...v.car.structure.crush } : null,
          doorAngle: readDoorAngle(),
          frontWheelSteer: readFrontWheelSteer(),
          wheelCount: heroCar.current.wheels.length,
          hasLightbar: Boolean(heroCar.current.root.getObjectByName('CarLightbar')),
          heroActiveId: heroCar.activeId,
          heroDesiredId: heroCar.desiredId,
        } : null,
        worldStats: {
          vehicles: sim.vehicles.length,
          fleet: sim.street.fleet.length,
          cops: sim.police.cops.length,
          shops: sim.world.malibu.commercialInteriors.shops.length,
          houseLots: sim.world.malibu.houseLots.length,
          driveLots: sim.world.malibu.houseLots.filter((l) => l.drive !== null).length,
        },
      };
    },
    profileScene() {
      const frustum = new THREE.Frustum();
      const proj = new THREE.Matrix4().multiplyMatrices(stage.camera.projectionMatrix, stage.camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(proj, stage.camera.coordinateSystem);
      let shadowFrustum: THREE.Frustum | null = null;
      stage.scene.traverse((o) => {
        if (o instanceof THREE.DirectionalLight && o.castShadow) {
          const sProj = new THREE.Matrix4().multiplyMatrices(o.shadow.camera.projectionMatrix, o.shadow.camera.matrixWorldInverse);
          shadowFrustum = new THREE.Frustum().setFromProjectionMatrix(sProj, o.shadow.camera.coordinateSystem);
        }
      });
      const drawnByMesh: { name: string; group: string; tris: number; inst: boolean; culled: boolean; shadow: boolean }[] = [];
      const shadowByMesh: { name: string; group: string; tris: number; inst: boolean; culled: boolean }[] = [];
      const groupCounts = new Map<string, { meshes: number; shadowMeshes: number; tris: number }>();
      let inFrustumMeshes = 0;
      let inFrustumTris = 0;
      let inShadowMeshes = 0;
      let inShadowTris = 0;
      const topLabel = (obj: THREE.Object3D): string => {
        let cur: THREE.Object3D | null = obj;
        let label = obj.name || obj.type;
        while (cur && cur.parent && cur.parent !== stage.scene) {
          if (cur.name) label = cur.name;
          cur = cur.parent;
        }
        return (cur?.name || label) || 'unnamed';
      };
      const walk = (obj: THREE.Object3D): void => {
        if (!obj.visible) return;
        if (obj instanceof THREE.Mesh) {
          const isInst = obj instanceof THREE.InstancedMesh;
          const count = isInst ? obj.count : 1;
          if (count > 0) {
            const geo = obj.geometry;
            const idx = geo.index;
            const pos = geo.getAttribute('position');
            const triPer = idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
            const tris = Math.round(triPer * count);
            const inCam = !obj.frustumCulled || frustum.intersectsObject(obj);
            const gLabel = topLabel(obj);
            if (inCam) {
              inFrustumMeshes++;
              inFrustumTris += tris;
              drawnByMesh.push({ name: obj.name || 'unnamed', group: gLabel, tris, inst: isInst, culled: obj.frustumCulled, shadow: obj.castShadow });
              const cur = groupCounts.get(gLabel) ?? { meshes: 0, shadowMeshes: 0, tris: 0 };
              cur.meshes++;
              cur.tris += tris;
              groupCounts.set(gLabel, cur);
            }
            if (obj.castShadow && (!obj.frustumCulled || !shadowFrustum || shadowFrustum.intersectsObject(obj))) {
              inShadowMeshes++;
              inShadowTris += tris;
              shadowByMesh.push({ name: obj.name || 'unnamed', group: gLabel, tris, inst: isInst, culled: obj.frustumCulled });
              const cur = groupCounts.get(gLabel) ?? { meshes: 0, shadowMeshes: 0, tris: 0 };
              cur.shadowMeshes++;
              groupCounts.set(gLabel, cur);
            }
          }
        }
        for (const child of obj.children) walk(child);
      };
      walk(stage.scene);
      drawnByMesh.sort((a, b) => b.tris - a.tris);
      shadowByMesh.sort((a, b) => b.tris - a.tris);
      const topGroupsByCount = Array.from(groupCounts.entries(), ([group, v]) => ({ group, ...v }))
        .sort((a, b) => b.meshes - a.meshes)
        .slice(0, 15);
      return {
        inFrustumMeshes,
        inFrustumTris,
        inShadowMeshes,
        inShadowTris,
        sceneStats: stage.sceneStats(),
        topGroupsByCount,
        topDrawn: drawnByMesh.slice(0, 20),
        topShadow: shadowByMesh.slice(0, 15),
      };
    },
    setCamera(pos: QaVec3 | null, lookAt: QaVec3 | null) {
      if (!pos || !lookAt) {
        setCameraOverride(null);
        return;
      }
      setCameraOverride({ pos, lookAt });
    },
    clearCamera() {
      setCameraOverride(null);
    },
    openDoorsNear,
    listShops(limit = 10) {
      return sim.world.malibu.commercialInteriors.shops.slice(0, limit).map((shop) => {
        const inside = faceToWorld(shop, (shop.uMin + shop.uMax) * 0.5, -Math.min(2.2, shop.depth * 0.5));
        const outside = faceToWorld(shop, shop.doorU, 1.5);
        const door = faceToWorld(shop, shop.doorU, 0.08);
        return {
          id: shop.unit.id,
          name: shop.unit.name,
          floorY: shop.floorY,
          floorTopY: COMMERCIAL_INTERIOR.floorTopY,
          insideX: inside.x,
          insideZ: inside.z,
          doorX: door.x,
          doorZ: door.z,
          outsideX: outside.x,
          outsideZ: outside.z,
          yaw: shop.yaw,
          insideGroundAt: sim.world.groundAt(inside.x, inside.z),
          insideSurfaceBelow: sim.world.groundBelow(inside.x, shop.floorY + 0.8, inside.z, 2),
          insideProbe: groundProbe(inside.x, shop.floorY + 0.8, inside.z),
        };
      });
    },
    listHouseDriveways(limit = 10) {
      const out: {
        readonly index: number;
        readonly style: string;
        readonly driveX: number;
        readonly driveZ: number;
        readonly curbX: number;
        readonly curbZ: number;
        readonly roadX: number;
        readonly roadZ: number;
        readonly exitYaw: number;
        readonly curbAtDrive: number;
        readonly driveGroundY: number;
      }[] = [];
      for (let i = 0; i < sim.world.malibu.houseLots.length && out.length < limit; i++) {
        const lot = sim.world.malibu.houseLots[i];
        if (!lot?.drive) continue;
        const d = lot.drive;
        const hit = nearestRoad(sim.world.malibu.index, d.x, d.z, 26);
        if (!hit || hit.road.kind !== 'street') continue;
        const pt = roadSample(hit.road, hit.index);
        const side = hit.lateral < 0 ? -1 : 1;
        const curbDist = hit.road.halfWidth + 1.2;
        const curbX = pt.x + pt.nx * side * curbDist;
        const curbZ = pt.z + pt.nz * side * curbDist;
        const dx = pt.x - d.x;
        const dz = pt.z - d.z;
        const exitYaw = Math.atan2(dx, dz);
        out.push({
          index: i,
          style: lot.style,
          driveX: d.x,
          driveZ: d.z,
          curbX,
          curbZ,
          roadX: pt.x,
          roadZ: pt.z,
          exitYaw,
          curbAtDrive: curbHeightAt(sim.world.malibu, curbX, curbZ),
          driveGroundY: sim.world.groundAt(d.x, d.z),
        });
      }
      return out;
    },
    listSidewalkCurbPoints(limit = 12) {
      const out: {
        readonly road: string;
        readonly residential: boolean;
        readonly s: number;
        readonly x: number;
        readonly z: number;
        readonly yaw: number;
        readonly visualCurbY: number;
        readonly groundAtY: number;
        readonly groundBelowY: number | null;
        readonly probeY: number | null;
      }[] = [];
      for (const road of sim.world.malibu.roads) {
        if (road.kind !== 'street' || road.length < 70) continue;
        for (const s of [23, 41, 59]) {
          if (out.length >= limit || s >= road.length - 18) continue;
          const pt = roadSample(road, Math.round(s / road.spacing));
          const lat = road.halfWidth + 1.1;
          const x = pt.x + pt.nx * lat;
          const z = pt.z + pt.nz * lat;
          const visualCurbY = curbHeightAt(sim.world.malibu, x, z);
          if (visualCurbY < 0.08) continue;
          out.push({
            road: road.id,
            residential: Boolean(road.residential),
            s,
            x,
            z,
            yaw: Math.atan2(pt.tx, pt.tz),
            visualCurbY,
            groundAtY: sim.world.groundAt(x, z),
            groundBelowY: sim.world.groundBelow(x, 0.9, z, 2),
            probeY: groundProbe(x, 0.9, z),
          });
        }
      }
      return out;
    },
    placePlayerOnFoot(x: number, y: number, z: number, yaw = 0) {
      const human = sim.primaryHuman();
      const p = human.player;
      for (const v of sim.vehicles) {
        if (v.driverId === human.id) v.driverId = null;
        if (v.reservedBy === human.id) v.reservedBy = null;
      }
      openDoorsNear(x, z, 12);
      placePlayerOnFoot(p, x, y, z, yaw, false);
      state.buildKind = null;
    },
    placeVehicle(x: number, z: number, yaw: number, speed = 0) {
      const v = activeVehicle();
      if (!v) return false;
      placeCar(v.car, v.air, x, z, yaw);
      v.air.y = sim.world.groundAt(x, z);
      v.car.vx = Math.sin(yaw) * speed;
      v.car.vz = Math.cos(yaw) * speed;
      v.car.speed = Math.abs(speed);
      v.car.forwardSpeed = speed;
      state.prevCar = { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll };
      return true;
    },
    seatPlayerInActiveVehicle() {
      const human = sim.primaryHuman();
      const v = activeVehicle();
      if (!v) return false;
      for (const other of sim.vehicles) {
        if (other.driverId === human.id) other.driverId = null;
        if (other.reservedBy === human.id) other.reservedBy = null;
      }
      v.driverId = human.id;
      v.reservedBy = null;
      human.player.mode = { kind: 'driving', vehicleId: v.id };
      human.player.x = v.car.x;
      human.player.y = v.air.y;
      human.player.z = v.car.z;
      human.player.ragdoll = null;
      state.buildKind = null;
      return true;
    },
    async selectHeroVehicle(kind: string) {
      if (!isPlayerVehicleId(kind)) return false;
      equipVehicle(kind);
      const deadline = performance.now() + 8000;
      while (heroCar.activeId !== kind && performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
      }
      return heroCar.activeId === kind;
    },
    setTimeOfDay(hour: number) {
      const minutes = ((hour % 24) + 24) % 24 * 60;
      atmosphere.setClockAnchor({ epochMs: Date.now(), timeScale: WORLD_CLOCK.defaultScale, offsetMinutes: minutes });
    },
    damageActiveVehicle(amount: number) {
      const v = activeVehicle();
      if (!v) return null;
      const destroyed = damageVehicle(v, amount);
      return { hp: v.hp, damage: v.car.damage, destroyed };
    },
    strikeActiveNose(speed: number) {
      const v = activeVehicle();
      if (!v) return null;
      const nx = Math.sin(v.car.yaw);
      const nz = Math.cos(v.car.yaw);
      strikeCar(v.car, speed, nx, nz, 0);
      return { crush: v.car.structure ? { ...v.car.structure.crush } : null, debris: v.car.structure ? Object.keys(v.car.structure.debris) : [] };
    },
    triggerEjection(speed = 28) {
      const human = sim.primaryHuman();
      const p = human.player;
      const v = activeVehicle();
      if (!v) return false;
      const yaw = v.car.yaw;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      v.driverId = null;
      v.reservedBy = null;
      v.car.vx *= 0.12;
      v.car.vz *= 0.12;
      v.car.speed *= 0.12;
      v.car.forwardSpeed *= 0.12;
      placePlayerOnFoot(p, v.car.x + fx * 1.6, v.air.y + 1.15, v.car.z + fz * 1.6, yaw, false);
      launchPlayerRagdoll(p, fx * speed, 3.8, fz * speed, 3.2);
      if (p.ragdoll) {
        p.ragdoll.ejected = true;
        p.ragdoll.source = v.id;
      }
      return true;
    },
    listStreetTargets() {
      const out: { readonly kind: string; readonly id: number; readonly x: number; readonly z: number; readonly yaw: number; readonly speed: number }[] = [];
      for (const v of sim.street.fleet) {
        if (v.kind === 'sedan' || v.kind === 'cruiser') {
          out.push({ kind: v.kind, id: v.id, x: v.car.x, z: v.car.z, yaw: v.car.yaw, speed: v.car.speed });
        }
      }
      return out.slice(0, 20);
    },
    listWalkers(limit = 16) {
      return livingCity.collectWalkers().slice(0, limit).map((w) => ({ x: w.x, z: w.z }));
    },
    triggerPedestrianHit(speed = 15, x = -2.2, z = 148) {
      const v = activeVehicle();
      const act = livingCity.activity.sim.active;
      let chosen = null;
      for (const agent of act.values()) {
        if (!agent.inVehicle && agent.phase !== 'at-home' && agent.phase !== 'at-work' && agent.phase !== 'sleeping') {
          chosen = agent;
          break;
        }
      }
      if (!chosen) {
        for (const agent of act.values()) {
          if (!agent.inVehicle) {
            chosen = agent;
            break;
          }
        }
      }
      if (!chosen || !v || speed < 2.2) return null;
      const savedChosen = { inVehicle: chosen.inVehicle, phase: chosen.phase, x: chosen.x, z: chosen.z, yaw: chosen.yaw };
      const savedCar = {
        x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw,
        vx: v.car.vx, vz: v.car.vz, speed: v.car.speed, forwardSpeed: v.car.forwardSpeed,
        prevCar: state.prevCar,
      };
      chosen.inVehicle = false;
      chosen.phase = 'walking-to-lunch';
      chosen.x = x;
      chosen.z = z;
      chosen.yaw = Math.PI * 0.5;
      const yaw = 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      placeCar(v.car, v.air, x, z - 2.4, yaw);
      v.air.y = sim.world.groundAt(x, z - 2.4);
      v.car.vx = fx * speed;
      v.car.vz = fz * speed;
      v.car.speed = speed;
      v.car.forwardSpeed = speed;
      state.prevCar = { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll };
      const hit = livingCity.activity.bumpWalkers(x, z - 0.55, fx * speed, fz * speed, yaw, speed, 540);
      if (!hit) {
        chosen.inVehicle = savedChosen.inVehicle;
        chosen.phase = savedChosen.phase;
        chosen.x = savedChosen.x;
        chosen.z = savedChosen.z;
        chosen.yaw = savedChosen.yaw;
        placeCar(v.car, v.air, savedCar.x, savedCar.z, savedCar.yaw);
        v.air.y = savedCar.y;
        v.car.vx = savedCar.vx;
        v.car.vz = savedCar.vz;
        v.car.speed = savedCar.speed;
        v.car.forwardSpeed = savedCar.forwardSpeed;
        state.prevCar = savedCar.prevCar;
        return {
          hit: false,
          citizenId: null,
          x,
          y: sim.world.groundAt(x, z),
          z,
        };
      }
      const struck = act.get(hit.citizenId);
      const hx = struck ? struck.x : x;
      const hz = struck ? struck.z : z;
      return {
        hit: true,
        citizenId: hit.citizenId,
        x: hx,
        y: sim.world.groundAt(hx, hz),
        z: hz,
      };
    },
    findWalkerNear(refX: number, refZ: number, citizenId?: number | null) {
      const targetSlot = typeof citizenId === 'number' ? openWorld.visitorKeyOffset + citizenId : null;
      let byId: { readonly x: number; readonly y: number; readonly z: number; readonly fallen: number; readonly down: number } | null = null;
      let best: { readonly x: number; readonly y: number; readonly z: number; readonly fallen: number; readonly down: number } | null = null;
      let bestD2 = Infinity;
      livingCity.offerWalkers((pose, _seed, style, slotKey) => {
        if (style === 'driver') return;
        const sample = { x: pose.x, y: pose.y, z: pose.z, fallen: pose.fallen ?? 0, down: pose.fall?.down ?? 0 };
        if (targetSlot !== null && slotKey === targetSlot) {
          byId = sample;
          return;
        }
        const d2 = (pose.x - refX) ** 2 + (pose.z - refZ) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = sample;
        }
      }, refX, refZ);
      return targetSlot !== null ? byId : best;
    },
    boardStreetVehicle(kind: 'sedan' | 'cruiser') {
      const human = sim.primaryHuman();
      const savedPlayer = { x: human.player.x, y: human.player.y, z: human.player.z, yaw: human.player.yaw };
      const px = human.player.x;
      const pz = human.player.z;
      for (const v of sim.vehicles) {
        if (v.driverId === human.id) v.driverId = null;
        if (v.reservedBy === human.id) v.reservedBy = null;
      }
      sim.street.refresh(true);
      const candidates = sim.street.fleet
        .filter((v) => v.kind === kind && v.hp > 0)
        .sort((a, b) => {
          const aRoad = sim.world.surfaceAt(a.car.x, a.car.z) === 'road' ? 0 : 1;
          const bRoad = sim.world.surfaceAt(b.car.x, b.car.z) === 'road' ? 0 : 1;
          if (aRoad !== bRoad) return aRoad - bRoad;
          const aDist = (a.car.x - px) ** 2 + (a.car.z - pz) ** 2;
          const bDist = (b.car.x - px) ** 2 + (b.car.z - pz) ** 2;
          return aDist - bDist;
        });
      for (const target of candidates) {
        const door = driverDoorWorld(target, sim.world);
        const prev = { speed: target.car.speed, forwardSpeed: target.car.forwardSpeed, vx: target.car.vx, vz: target.car.vz };
        target.car.speed = 0;
        target.car.forwardSpeed = 0;
        target.car.vx = 0;
        target.car.vz = 0;
        placePlayerOnFoot(human.player, door.x, door.y, door.z, target.car.yaw, false);
        const ok = sim.street.board(human.id, human.player, target, 0, []);
        if (ok) return { ok, id: target.id, kind: target.kind, x: target.car.x, z: target.car.z };
        target.car.speed = prev.speed;
        target.car.forwardSpeed = prev.forwardSpeed;
        target.car.vx = prev.vx;
        target.car.vz = prev.vz;
        placePlayerOnFoot(human.player, savedPlayer.x, savedPlayer.y, savedPlayer.z, savedPlayer.yaw, false);
      }
      if (kind === 'sedan') {
        const cols = [...sim.citizenBridge.colliders]
          .filter((c) => !c.wrecked)
          .sort((a, b) => {
            const aRoad = sim.world.surfaceAt(a.x, a.z) === 'road' ? 0 : 1;
            const bRoad = sim.world.surfaceAt(b.x, b.z) === 'road' ? 0 : 1;
            if (aRoad !== bRoad) return aRoad - bRoad;
            const aDist = (a.x - px) ** 2 + (a.z - pz) ** 2;
            const bDist = (b.x - px) ** 2 + (b.z - pz) ** 2;
            return aDist - bDist;
          });
        for (const col of cols.slice(0, 8)) {
          const prevSpeed = col.speed;
          const prevVx = col.vx;
          const prevVz = col.vz;
          col.speed = 0;
          col.vx = 0;
          col.vz = 0;
          sim.street.refresh(true);
          const fx = Math.sin(col.yaw);
          const fz = Math.cos(col.yaw);
          const doorX = col.x + fz * 1.65 - fx * 0.15;
          const doorZ = col.z - fx * 1.65 - fz * 0.15;
          placePlayerOnFoot(human.player, doorX, sim.world.groundAt(doorX, doorZ), doorZ, col.yaw, false);
          const target = sim.street.nearest(human.player);
          if (target && target.kind === 'sedan') {
            const door = driverDoorWorld(target, sim.world);
            const prev = { speed: target.car.speed, forwardSpeed: target.car.forwardSpeed, vx: target.car.vx, vz: target.car.vz };
            target.car.speed = 0;
            target.car.forwardSpeed = 0;
            target.car.vx = 0;
            target.car.vz = 0;
            placePlayerOnFoot(human.player, door.x, door.y, door.z, target.car.yaw, false);
            const ok = sim.street.board(human.id, human.player, target, 0, []);
            if (ok) return { ok, id: target.id, kind: target.kind, x: target.car.x, z: target.car.z };
            target.car.speed = prev.speed;
            target.car.forwardSpeed = prev.forwardSpeed;
            target.car.vx = prev.vx;
            target.car.vz = prev.vz;
          }
          col.speed = prevSpeed;
          col.vx = prevVx;
          col.vz = prevVz;
          placePlayerOnFoot(human.player, savedPlayer.x, savedPlayer.y, savedPlayer.z, savedPlayer.yaw, false);
        }
      }
      return null;
    },
  };

  Reflect.set(window, '__coastlineQA', api);
  return {
    recordFrameMs(ms: number) {
      if (!Number.isFinite(ms) || ms <= 0 || ms > 500) return;
      frameWindow.push(ms);
      if (frameWindow.length > maxFrames) frameWindow.shift();
    },
  };
}
