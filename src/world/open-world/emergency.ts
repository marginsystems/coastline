import * as THREE from 'three';
import type { CoastlineSim } from '../../../sim/game.ts';
import { activeWeapon } from '../../../sim/inventory.ts';
import { damp } from '../../../sim/math.ts';
import type { PlayerState } from '../../../sim/player.ts';
import type { Vehicle } from '../../../sim/vehicles.ts';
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

function rearMedicalCompartment() {
  const root = new THREE.Group(), C = SERVICES;
  const panel = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.37 }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    root.add(mesh);
    return mesh;
  };
  root.name = 'Malibu EMS';
  panel(0, 1.52, -1.34, 2.04, 1.88, 2.47, C.white);
  panel(0, 0.8, -1.34, 2.08, 0.22, 2.5, C.orange);
  panel(0, 2.29, -1.34, 2.07, 0.065, 2.5, C.blue);
  panel(0, 0.46, -2.56, 2.05, 0.14, 0.21, C.chrome);
  panel(0, 2.02, 0.025, 1.88, 0.32, 0.29, C.white);
  panel(0, 1.78, -2.587, 0.04, 1.31, 0.038, C.chrome);
  const lamps: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const bar = panel(side * 1.035, 1.57, -1.34, 0.038, 0.93, 0.239, C.blue);
      bar.rotation.x = i * Math.PI / 3;
    }
    panel(side * 1.062, 1.57, -1.34, 0.023, 0.65, 0.067, C.white);
    panel(side * 0.44, 1.65, -2.59, 0.67, 0.71, 0.06, C.glass);
    panel(side * 0.89, 1.02, -2.59, 0.14, 0.39, 0.08, C.redLight);
    const color = side > 0 ? C.redLight : C.blueLight;
    lamps.push(panel(side * 0.54, 2.14, 0.19, 0.67, 0.16, 0.12, color));
    lamps.push(panel(side * 0.82, 2.3, -2.59, 0.25, 0.17, 0.09, color));
    panel(side * 0.87, 1.62, -0.01, 0.09, 0.6, 0.1, C.white);
  }
  for (const part of root.children) {
    part.position.z = (part.position.z + 2.56) * 0.85 - 2.56;
    part.scale.z *= 0.85;
  }
  panel(0, 0.95, -2.58, 0.025, 1.88, 0.02, C.chrome);
  panel(0, 0.65, -2.585, 0.39, 0.14, 0.027, C.blue);
  for (const side of [-1, 1]) {
    panel(side * 0.13, 1.14, -2.59, 0.13, 0.042, 0.032, C.glass);
    panel(side * 0.87, 0.76, -2.59, 0.13, 0.081, 0.027, C.orange);
    panel(side * 1.031, 1.01, -1.54, 0.035, 0.046, 2.01, C.orange);
    panel(side * 1.036, 0.59, -1.51, 0.037, 0.038, 2.08, C.blue);
    panel(side * 1.039, 2.14, -0.69, 0.03, 0.088, 0.2, C.redLight);
    panel(side * 1.039, 2.14, -2.33, 0.03, 0.088, 0.2, C.redLight);
  }
  return { root, lamps };
}

function uniform(model: THREE.Object3D) {
  const C = SERVICES, cap = new THREE.Group();
  const head = model.getObjectByName('DEF-head'), chest = model.getObjectByName('DEF-spine003');
  const fabric = new THREE.MeshStandardMaterial({ color: C.cap });
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.097, 0.1, 0.08, 14), fabric);
  top.scale.z = 1.16;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.174, 0.014, 0.114), fabric);
  visor.position.set(0, -0.033, 0.096);
  cap.add(top, visor);
  const pin = new THREE.Mesh(new THREE.BoxGeometry(0.037, 0.035, 0.013), new THREE.MeshStandardMaterial({ color: C.badge }));
  pin.position.set(0, 0, 0.113);
  cap.add(pin);
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.062, 0.012), new THREE.MeshStandardMaterial({ color: C.badge, metalness: 0.5 }));
  model.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh && o.material.name === 'MI_Peasant') {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const top = o.geometry.boundingBox?.max.y ?? 0;
      o.material.color.setHex(top < 0.6 ? C.boots : top < 1.1 ? C.trousers : C.navy);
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
  fit(head, cap, 0, 0.185, 0);
  fit(chest, badge, 0.085, -0.055, 0.148);
}

function door(mode: PlayerState['mode'], v: Vehicle, passenger: boolean) {
  if (mode.kind === 'on-foot' || mode.vehicleId !== v.id) return 0;
  if (mode.kind === 'exiting-vehicle' && passenger) {
    return -driverDoorTarget({ ...mode, exitX: 2 * v.car.x - mode.exitX, exitZ: 2 * v.car.z - mode.exitZ }, v.car);
  }
  return driverDoorTarget(mode, v.car) * (passenger ? -1 : 1);
}

export function emergencyView(scene: THREE.Scene, pool: CharacterRigPool) {
  const ambulances: ReturnType<typeof rearMedicalCompartment>[] = [];
  const uniforms = new WeakSet<THREE.Object3D>();
  const hinges = new WeakMap<Vehicle, { driver: number; passenger: number }>();
  return (sim: CoastlineSim, active: Set<number>, traffic: FleetCar[], police: FleetCar[], ground: GroundProbe, dt: number, seconds: number) => {
    const player = sim.primaryHuman().player;
    let shown = 0;
    const units = sim.street.patrols.units;
    for (const unit of units.values()) {
      for (const officer of unit.officers) {
        const p = officer.player;
        const walking = p.mode.kind === 'on-foot';
        if (Math.hypot(player.x - p.x, player.z - p.z) > (walking ? SERVICES.footRange : SERVICES.uniformRange)) continue;
        active.add(officer.id);
        const rig = pool.getOrCreate(officer.id, SERVICES.navy, true);
        if (!uniforms.has(rig.root)) { uniform(rig.root); uniforms.add(rig.root); }
        rig.update({
          dt, player: p, weapon: walking ? activeWeapon(officer.inv)?.id ?? null : null, activeHeal: null,
          hammerActive: false, hammerSwing: 0, openingChest: false, consuming: false, ads: officer.aiming,
          reloading: officer.inv.reloading > 0, reloadProgress: officer.inv.reloadTotal > 0 ? 1 - officer.inv.reloading / officer.inv.reloadTotal : 0,
          steerAngle: 0, ground, vehicle: unit.car, passenger: officer.side < 0,
        });
      }
    }
    for (const v of sim.street.fleet) {
      if (v.kind === 'coupe') continue;
      const car = v.car;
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
      if (v.kind === 'cruiser' || sim.vehicles.includes(v)) {
        (v.kind === 'cruiser' ? police : traffic).push({
          structure: car.structure, x: car.x, y: v.air.y, z: car.z, yaw: car.yaw, pitch: v.air.pitch, paint: v.livery ?? null,
          strobe: !!siren, dim: v.hp <= 0, braking: v.reservedBy !== null, charred: v.hp <= 0,
          exhaust: { key: v, speed: car.speed }, driverDoor: hinge.driver, passengerDoor: hinge.passenger,
        });
      }
      if (v.kind !== 'ambulance') continue;
      const body = ambulances[shown] ?? rearMedicalCompartment();
      if (!ambulances[shown]) { ambulances.push(body); scene.add(body.root); }
      shown++;
      body.root.visible = true;
      body.root.position.set(car.x, v.air.y, car.z);
      body.root.rotation.set(v.air.pitch, car.yaw, v.air.roll, 'YXZ');
      body.lamps.forEach((lamp, i) => {
        lamp.material.emissive.copy(lamp.material.color);
        lamp.material.emissiveIntensity = v.hp > 0 && Math.sin(seconds * SERVICES.flash) * (i < 2 ? 1 : -1) > 0 ? 2.8 : 0;
      });
    }
    for (const body of ambulances.slice(shown)) body.root.visible = false;
  };
}
