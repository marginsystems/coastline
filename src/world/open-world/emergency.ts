import { type DriverPose } from '../../../net/contact-playback.ts';
import * as THREE from 'three';
import type { CoastlineSim } from '../../../sim/game.ts';
import { activeWeapon } from '../../../sim/inventory.ts';
import { clamp, damp, lerp, wrapAngle } from '../../../sim/math.ts';
import type { PlayerState } from '../../../sim/player.ts';
import { isHeroVehicleId } from '../../../sim/vehicle-catalog.ts';
import type { Vehicle } from '../../../sim/vehicles.ts';
import type { ActorFrameTracker } from '../../character/actor-frame.ts';
import type { CharacterRigPool } from '../../character/character-view.ts';
import type { GroundProbe } from '../../character/foot-plant.ts';
import { doorTarget, driverDoorTarget } from '../car-door.ts';
import type { FleetCar } from './fleet-view.ts';

const SERVICES = {
  navy: 0x132637, trousers: 0x0c1624, boots: 0x100e0e, cap: 0x0c1725, badge: 0xffc344, uniformRange: 42, footRange: 98,
  doorRate: 23, jumpMetres: 15,
} as const;

function patrolAccessories() {
  const fabric = new THREE.MeshStandardMaterial({ color: SERVICES.cap, roughness: 0.84 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0c1521, roughness: 0.36 });
  const gold = new THREE.MeshStandardMaterial({ color: SERVICES.badge, metalness: 0.54, roughness: 0.38 });
  const seal = new THREE.MeshStandardMaterial({ color: SERVICES.navy });
  const cap = new THREE.Group();
  const profile = [[0.087, -0.04], [0.092, -0.033], [0.093, -0.007], [0.092, 0.008], [0.082, 0.028],
    [0.06, 0.042], [0.027, 0.051], [0, 0.053]] as const;
  const crown = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 32), fabric);
  crown.scale.z = 1.27;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.092, 0.022, 32), trim);
  band.position.y = -0.025;
  band.scale.z = 1.27;
  const bill = new THREE.CylinderGeometry(0.091, 0.09, 0.005, 32);
  const pos = bill.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) - 2.1 * pos.getX(i) ** 2);
  bill.computeVertexNormals();
  const visor = new THREE.Mesh(bill, trim);
  visor.scale.z = 0.89;
  visor.position.set(0, -0.036, 0.097);
  visor.rotation.x = 0.11;
  cap.add(crown, band, visor);
  const badge = new THREE.Group();
  const outline = new THREE.Shape();
  outline.moveTo(0, 0.026);
  outline.lineTo(0.021, 0.018);
  outline.quadraticCurveTo(0.023, -0.014, 0, -0.026);
  outline.quadraticCurveTo(-0.023, -0.014, -0.021, 0.018);
  outline.closePath();
  const shield = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.003, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 1 }), gold);
  const inset = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), seal);
  inset.position.z = 0.0045;
  const centre = new THREE.Mesh(new THREE.CircleGeometry(0.008, 6), gold);
  centre.position.z = 0.005;
  badge.add(shield, inset, centre);
  const pin = badge.clone();
  pin.scale.setScalar(0.65);
  pin.position.set(0, 0.001, 0.118);
  pin.rotation.x = -0.29;
  cap.add(pin);
  return { cap, badge };
}

let accessories: ReturnType<typeof patrolAccessories> | undefined;

export function applyPatrolUniform(model: THREE.Object3D) {
  const C = SERVICES;
  accessories ??= patrolAccessories();
  const head = model.getObjectByName('DEF-head'), chest = model.getObjectByName('DEF-spine003');
  model.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh && o.material instanceof THREE.MeshStandardMaterial) {
      if (o.name.startsWith('Hair_')) o.visible = o.name === 'Hair_short04';
      if (o.name !== 'Footwear' && o.name !== 'Trousers' && o.name !== 'Shirt') return;
      o.material.color.setHex(o.name === 'Footwear' ? C.boots : o.name === 'Trousers' ? C.trousers : C.navy);
      o.material.map = null;
      o.material.needsUpdate = true;
    }
  });
  const fit = (joint: THREE.Object3D | undefined, part: THREE.Object3D, x: number, y: number, z: number) => {
    if (!joint) return;
    const factor = 1 / joint.getWorldScale(new THREE.Vector3()).x;
    part.scale.setScalar(factor);
    part.position.set(x, y, z).multiplyScalar(factor);
    joint.add(part);
  };
  fit(head, accessories.cap.clone(), 0, 0.181, -0.013);
  fit(chest, accessories.badge.clone(), 0.084, 0.016, 0.131);
}

function door(mode: PlayerState['mode'], v: Vehicle, passenger: boolean) {
  if (!('vehicleId' in mode) || mode.vehicleId !== v.id) return 0;
  const side = passenger ? -1 : 1;
  return doorTarget(mode, v.car, side) * side;
}

export interface StreetPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

export interface HeroStreetPose extends StreetPose {
  readonly id: number;
}

export function interpolateStreetPose(prev: StreetPose, curr: StreetPose, alpha: number): StreetPose {
  if (Math.hypot(curr.x - prev.x, curr.z - prev.z) > SERVICES.jumpMetres) return curr;
  const t = clamp(alpha, 0, 1);
  return {
    x: lerp(prev.x, curr.x, t),
    y: lerp(prev.y, curr.y, t),
    z: lerp(prev.z, curr.z, t),
    yaw: prev.yaw + wrapAngle(curr.yaw - prev.yaw) * t,
    pitch: lerp(prev.pitch, curr.pitch, t),
    roll: lerp(prev.roll, curr.roll, t),
  };
}

export function emergencyView(scene: THREE.Scene, pool: CharacterRigPool) {
  const uniforms = new WeakSet<THREE.Object3D>();
  const hinges = new WeakMap<Vehicle, { driver: number; passenger: number }>();
  const prevPoses = new WeakMap<Vehicle, { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }>();

  const capture = (sim: CoastlineSim): void => {
    for (const v of sim.street.fleet) {
      if (isHeroVehicleId(v.kind)) continue;
      const existing = prevPoses.get(v);
      if (existing) {
        existing.x = v.car.x;
        existing.y = v.air.y;
        existing.z = v.car.z;
        existing.yaw = v.car.yaw;
        existing.pitch = v.air.pitch;
        existing.roll = v.air.roll;
      } else {
        prevPoses.set(v, { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll });
      }
    }
  };

  const render = (
    sim: CoastlineSim,
    active: Set<number>,
    traffic: FleetCar[],
    police: FleetCar[],
    ground: GroundProbe,
    dt: number,
    seconds: number,
    alpha = 1,
    heroPose?: HeroStreetPose,
    promotedVehicleId?: number,
    actorFrames?: ActorFrameTracker,
    simDt?: number,
    driver?: DriverPose,
  ): void => {
    const player = sim.primaryHuman().player;
    const units = sim.street.patrols.units;
    const poses = new Map<Vehicle, StreetPose>();
    const poseFor = (v: Vehicle): StreetPose => {
      if (heroPose && v.id === heroPose.id) return heroPose;
      const shown = poses.get(v);
      if (shown) return shown;
      const curr = { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll };
      const prev = prevPoses.get(v);
      return prev ? interpolateStreetPose(prev, curr, alpha) : curr;
    };
    const unitPoseFor = (v: Vehicle): Vehicle => {
      const pose = poseFor(v);
      return {
        ...v,
        car: { ...v.car, x: pose.x, z: pose.z, yaw: pose.yaw },
        air: { ...v.air, y: pose.y, pitch: pose.pitch, roll: pose.roll },
      };
    };
    for (const unit of units.values()) {
      if (driver && heroPose && !unit.lostCar && sim.police.cops.includes(unit.cop)) {
        const { x, z, yaw } = unit.cop;
        poses.set(unit.car, { x, z, yaw, y: sim.world.groundAt(x, z), pitch: unit.car.air.pitch, roll: unit.car.air.roll });
      }
      const shownCar = unitPoseFor(unit.car);
      for (const officer of unit.officers) {
        const p = officer.player;
        const walking = p.mode.kind === 'on-foot';
        if (Math.hypot(player.x - p.x, player.z - p.z) > (walking ? SERVICES.footRange : SERVICES.uniformRange)) continue;
        active.add(officer.id);
        const rig = pool.getOrCreate(officer.id, SERVICES.navy, true);
        if (!uniforms.has(rig.root)) { applyPatrolUniform(rig.root); rig.refreshAppearance(); uniforms.add(rig.root); }
        const shownOfficer = actorFrames ? actorFrames.samplePlayer(p, alpha) : p;
        rig.update({
          dt, simDt, alpha, simPlayer: p, player: shownOfficer, weapon: walking ? activeWeapon(officer.inv)?.id ?? null : null, activeHeal: null,
          hammerActive: false, hammerSwing: 0, openingChest: false, consuming: false, ads: officer.aiming,
          reloading: officer.inv.reloading > 0, reloadProgress: officer.inv.reloadTotal > 0 ? 1 - officer.inv.reloading / officer.inv.reloadTotal : 0,
          steerAngle: shownCar.car.wheelAngle, ground, vehicle: shownCar, passenger: officer.side < 0, physics: sim.world.phys,
        });
      }
    }
    for (const v of sim.street.fleet) {
      if (isHeroVehicleId(v.kind)) continue;
      const car = v.car;
      const pose = poseFor(v);
      const unit = v.kind === 'cruiser' ? Array.from(units.values()).find((candidate) => candidate.car === v) : undefined;
      const hinge = hinges.get(v) ?? { driver: 0, passenger: 0 };
      hinges.set(v, hinge);
      let driver = Math.min(door(player.mode, v, false), driverDoorTarget({ kind: 'on-foot' }, car, v.doorHold > 0));
      let passenger = door(player.mode, v, true);
      for (const actor of unit?.officers ?? []) {
        if (actor.side === 1) driver = Math.min(driver, door(actor.player.mode, v, false));
        else passenger = Math.max(passenger, door(actor.player.mode, v, true));
      }
      hinge.driver = damp(hinge.driver, driver, SERVICES.doorRate, dt);
      hinge.passenger = damp(hinge.passenger, passenger, SERVICES.doorRate, dt);
      const siren = unit && !unit.lostCar && unit.cop.mode === 'chase';
      if (v.id !== promotedVehicleId && (v.kind === 'cruiser' || sim.vehicles.includes(v))) {
        const braking = Boolean(unit?.cop.braking) || v.reservedBy !== null || (!unit && v.driverId === null && car.speed > 0.2) || Boolean(unit && unit.cop.reverseSeconds > 0);
        const steer = car.wheelAngle;
        (v.kind === 'cruiser' ? police : traffic).push({
          structure: car.structure, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll,
          steer, paint: v.livery ?? null,
          ambulance: v.kind === 'ambulance', strobe: !!siren || v.kind === 'ambulance', dim: v.hp <= 0, braking, boosting: car.boosting, charred: v.hp <= 0,
          exhaust: { key: v, speed: car.speed }, driverDoor: hinge.driver, passengerDoor: hinge.passenger,
        });
      }
    }
  };

  return { capture, render };
}
