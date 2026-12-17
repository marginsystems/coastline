import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CoastlineSim } from '../../../sim/game.ts';
import { activeWeapon } from '../../../sim/inventory.ts';
import { clamp, damp, lerp, wrapAngle } from '../../../sim/math.ts';
import type { PlayerState } from '../../../sim/player.ts';
import { isHeroVehicleId } from '../../../sim/vehicle-catalog.ts';
import type { Vehicle } from '../../../sim/vehicles.ts';
import type { ActorFrameTracker } from '../../character/actor-frame.ts';
import type { CharacterRigPool } from '../../character/character-view.ts';
import type { GroundProbe } from '../../character/foot-plant.ts';
import { driverDoorTarget } from '../car-door.ts';
import type { FleetCar } from './fleet-view.ts';

const SERVICES = {
  navy: 0x132637, trousers: 0x0c1624, boots: 0x100e0e, cap: 0x0c1725, badge: 0xffc344, uniformRange: 42, footRange: 98,
  doorRate: 23,
  white: 0xf4f7ed, orange: 0xf46128, blue: 0x005887, glass: 0x133447, chrome: 0x8ca3af,
  redLight: 0xf32442, blueLight: 0x337cff, flash: 14,
} as const;

interface AmbulanceGeometries {
  readonly body: THREE.BufferGeometry;
  readonly blueLamps: THREE.BufferGeometry;
  readonly redLamps: THREE.BufferGeometry;
  readonly bodyMaterial: THREE.MeshStandardMaterial;
}

let ambulanceGeos: AmbulanceGeometries | undefined;

function buildAmbulanceGeometries(): AmbulanceGeometries {
  const C = SERVICES;
  const staticParts: THREE.BufferGeometry[] = [];
  const blueParts: THREE.BufferGeometry[] = [];
  const redParts: THREE.BufferGeometry[] = [];
  const tint = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();

  const makeBox = (x: number, y: number, z: number, w: number, h: number, d: number, rx: number, compressed: boolean): THREE.BufferGeometry => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const cz = compressed ? (z + 2.56) * 0.85 - 2.56 : z;
    pos.set(x, y, cz);
    quat.setFromEuler(euler.set(rx, 0, 0));
    scale.set(1, 1, compressed ? 0.85 : 1);
    geo.applyMatrix4(matrix.compose(pos, quat, scale));
    return geo;
  };

  const addStatic = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, compressed: boolean, rx = 0): void => {
    const geo = makeBox(x, y, z, w, h, d, rx, compressed);
    tint.setHex(color);
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    staticParts.push(geo);
  };

  addStatic(0, 1.52, -1.34, 2.04, 1.88, 2.47, C.white, true);
  addStatic(0, 0.8, -1.34, 2.08, 0.22, 2.5, C.orange, true);
  addStatic(0, 2.29, -1.34, 2.07, 0.065, 2.5, C.blue, true);
  addStatic(0, 0.46, -2.56, 2.05, 0.14, 0.21, C.chrome, true);
  addStatic(0, 2.02, 0.025, 1.88, 0.32, 0.29, C.white, true);
  addStatic(0, 1.78, -2.587, 0.04, 1.31, 0.038, C.chrome, true);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      addStatic(side * 1.035, 1.57, -1.34, 0.038, 0.93, 0.239, C.blue, true, i * Math.PI / 3);
    }
    addStatic(side * 1.062, 1.57, -1.34, 0.023, 0.65, 0.067, C.white, true);
    addStatic(side * 0.44, 1.65, -2.59, 0.67, 0.71, 0.06, C.glass, true);
    addStatic(side * 0.89, 1.02, -2.59, 0.14, 0.39, 0.08, C.redLight, true);
    const target = side > 0 ? redParts : blueParts;
    target.push(makeBox(side * 0.54, 2.14, 0.19, 0.67, 0.16, 0.12, 0, true));
    target.push(makeBox(side * 0.82, 2.3, -2.59, 0.25, 0.17, 0.09, 0, true));
    addStatic(side * 0.87, 1.62, -0.01, 0.09, 0.6, 0.1, C.white, true);
  }
  addStatic(0, 0.95, -2.58, 0.025, 1.88, 0.02, C.chrome, false);
  addStatic(0, 0.65, -2.585, 0.39, 0.14, 0.027, C.blue, false);
  for (const side of [-1, 1]) {
    addStatic(side * 0.13, 1.14, -2.59, 0.13, 0.042, 0.032, C.glass, false);
    addStatic(side * 0.87, 0.76, -2.59, 0.13, 0.081, 0.027, C.orange, false);
    addStatic(side * 1.031, 1.01, -1.54, 0.035, 0.046, 2.01, C.orange, false);
    addStatic(side * 1.036, 0.59, -1.51, 0.037, 0.038, 2.08, C.blue, false);
    addStatic(side * 1.039, 2.14, -0.69, 0.03, 0.088, 0.2, C.redLight, false);
    addStatic(side * 1.039, 2.14, -2.33, 0.03, 0.088, 0.2, C.redLight, false);
  }
  const body = mergeGeometries(staticParts, false) ?? new THREE.BoxGeometry(2, 1.8, 2.4);
  const blueLamps = mergeGeometries(blueParts, false) ?? new THREE.BoxGeometry(0.2, 0.2, 0.2);
  const redLamps = mergeGeometries(redParts, false) ?? new THREE.BoxGeometry(0.2, 0.2, 0.2);
  for (const g of [...staticParts, ...blueParts, ...redParts]) g.dispose();
  return {
    body,
    blueLamps,
    redLamps,
    bodyMaterial: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.37 }),
  };
}

export function rearMedicalCompartment() {
  const root = new THREE.Group(), C = SERVICES;
  root.name = 'Malibu EMS';
  ambulanceGeos ??= buildAmbulanceGeometries();
  const bodyMesh = new THREE.Mesh(ambulanceGeos.body, ambulanceGeos.bodyMaterial);
  bodyMesh.castShadow = true;
  bodyMesh.matrixAutoUpdate = false;
  const blueLamp = new THREE.Mesh(ambulanceGeos.blueLamps, new THREE.MeshStandardMaterial({ color: C.blueLight, roughness: 0.37 }));
  blueLamp.castShadow = true;
  blueLamp.matrixAutoUpdate = false;
  const redLamp = new THREE.Mesh(ambulanceGeos.redLamps, new THREE.MeshStandardMaterial({ color: C.redLight, roughness: 0.37 }));
  redLamp.castShadow = true;
  redLamp.matrixAutoUpdate = false;
  root.add(bodyMesh, blueLamp, redLamp);
  return { root, lamps: [blueLamp, redLamp] };
}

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

function uniform(model: THREE.Object3D) {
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
  if (mode.kind === 'exiting-vehicle' && passenger) {
    return -driverDoorTarget({ ...mode, exitX: 2 * v.car.x - mode.exitX, exitZ: 2 * v.car.z - mode.exitZ }, v.car);
  }
  return driverDoorTarget(mode, v.car) * (passenger ? -1 : 1);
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
  const ambulances: ReturnType<typeof rearMedicalCompartment>[] = [];
  const uniforms = new WeakSet<THREE.Object3D>();
  const hinges = new WeakMap<Vehicle, { driver: number; passenger: number }>();
  const prevPoses = new WeakMap<Vehicle, { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }>();
  const warmup = pool.getOrCreate(-1, SERVICES.navy, true);
  uniform(warmup.root);
  warmup.refreshAppearance();
  uniforms.add(warmup.root);
  warmup.root.visible = false;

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
  ): void => {
    const player = sim.primaryHuman().player;
    let shown = 0;
    const units = sim.street.patrols.units;
    const unitPoseFor = (v: Vehicle): Vehicle => {
      const curr: StreetPose = { x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, pitch: v.air.pitch, roll: v.air.roll };
      const prev = prevPoses.get(v);
      const pose = heroPose && v.id === heroPose.id ? heroPose : prev ? interpolateStreetPose(prev, curr, alpha) : curr;
      return {
        ...v,
        car: { ...v.car, x: pose.x, z: pose.z, yaw: pose.yaw },
        air: { ...v.air, y: pose.y, pitch: pose.pitch, roll: pose.roll },
      };
    };
    for (const unit of units.values()) {
      const shownCar = unitPoseFor(unit.car);
      for (const officer of unit.officers) {
        const p = officer.player;
        const walking = p.mode.kind === 'on-foot';
        if (Math.hypot(player.x - p.x, player.z - p.z) > (walking ? SERVICES.footRange : SERVICES.uniformRange)) continue;
        active.add(officer.id);
        const rig = pool.getOrCreate(officer.id, SERVICES.navy, true);
        if (!uniforms.has(rig.root)) { uniform(rig.root); rig.refreshAppearance(); uniforms.add(rig.root); }
        const shownOfficer = actorFrames ? actorFrames.samplePlayer(p, alpha) : p;
        rig.update({
          dt, simDt, alpha, simPlayer: p, player: shownOfficer, weapon: walking ? activeWeapon(officer.inv)?.id ?? null : null, activeHeal: null,
          hammerActive: false, hammerSwing: 0, openingChest: false, consuming: false, ads: officer.aiming,
          reloading: officer.inv.reloading > 0, reloadProgress: officer.inv.reloadTotal > 0 ? 1 - officer.inv.reloading / officer.inv.reloadTotal : 0,
          steerAngle: 0, ground, vehicle: shownCar, passenger: officer.side < 0, physics: sim.world.phys,
        });
      }
    }
    for (const v of sim.street.fleet) {
      if (isHeroVehicleId(v.kind)) continue;
      const car = v.car;
      const curr: StreetPose = { x: car.x, y: v.air.y, z: car.z, yaw: car.yaw, pitch: v.air.pitch, roll: v.air.roll };
      const prev = prevPoses.get(v);
      const pose: StreetPose = heroPose && v.id === heroPose.id
        ? heroPose
        : prev ? interpolateStreetPose(prev, curr, alpha) : curr;
      const unit = v.kind === 'cruiser' ? Array.from(units.values()).find((candidate) => candidate.car === v) : undefined;
      const hinge = hinges.get(v) ?? { driver: 0, passenger: 0 };
      hinges.set(v, hinge);
      let driver = Math.min(door(player.mode, v, false), driverDoorTarget({ kind: 'on-foot' }, car, v.doorHold > 0));
      let passenger = player.mode.kind === 'exiting-vehicle' ? door(player.mode, v, true) : 0;
      for (const actor of unit?.officers ?? []) {
        if (actor.side === 1) driver = Math.min(driver, door(actor.player.mode, v, false));
        else passenger = Math.max(passenger, door(actor.player.mode, v, true));
      }
      hinge.driver = damp(hinge.driver, driver, SERVICES.doorRate, dt);
      hinge.passenger = damp(hinge.passenger, passenger, SERVICES.doorRate, dt);
      const siren = unit && !unit.lostCar && unit.cop.mode === 'chase';
      if (v.id !== promotedVehicleId && (v.kind === 'cruiser' || sim.vehicles.includes(v))) {
        const braking = v.reservedBy !== null || (!unit && v.driverId === null && car.speed > 0.2) || Boolean(unit && unit.cop.reverseSeconds > 0);
        const steer = v.driverId !== null ? car.wheelAngle : (unit?.cop.yawRate ? clamp(unit.cop.yawRate * 0.42, -0.45, 0.45) : undefined);
        (v.kind === 'cruiser' ? police : traffic).push({
          structure: car.structure, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll,
          steer, paint: v.livery ?? null,
          strobe: !!siren, dim: v.hp <= 0, braking, boosting: car.boosting, charred: v.hp <= 0,
          exhaust: { key: v, speed: car.speed }, driverDoor: hinge.driver, passengerDoor: hinge.passenger,
        });
      }
      if (v.kind !== 'ambulance') continue;
      const body = ambulances[shown] ?? rearMedicalCompartment();
      if (!ambulances[shown]) { ambulances.push(body); scene.add(body.root); }
      shown++;
      body.root.visible = true;
      body.root.position.set(pose.x, pose.y, pose.z);
      body.root.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
      body.lamps.forEach((lamp, i) => {
        lamp.material.emissive.copy(lamp.material.color);
        lamp.material.emissiveIntensity = v.hp > 0 && Math.sin(seconds * SERVICES.flash) * (i === 0 ? 1 : -1) > 0 ? 2.8 : 0;
      });
    }
    for (const body of ambulances.slice(shown)) body.root.visible = false;
  };

  return { capture, render };
}
