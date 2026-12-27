import * as THREE from 'three';
import { EJECT } from '../../sim/ejection.ts';
import { clamp, lerp, smoothstep } from '../../sim/math.ts';
import { vehicleSeatLayout } from '../../sim/vehicle-catalog.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { VEHICLES } from '../../sim/world/vehicle-contact.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

const PANE = {
  rows: 8, columns: 18, fragments: 2, width: 0.72, top: 0.96, sill: 0.59, rake: 0.33, base: 0.455,
  gravity: 17, scatter: 5.2, drag: 1.95, bounce: 0.24, friction: 0.29, radius: 0.016,
  breakTime: 0.045, life: 1.48, fade: 0.4, spin: 23, rim: 0.09, gleam: 1.7, opacity: 0.73,
  ice: 0x9fdbf5, dark: 0x466780, glint: 0xdffbff,
} as const;

function facet() {
  const geometry = new THREE.BufferGeometry();
  const points = [-1 / 3, -1 / 3, 0, 2 / 3, -1 / 3, 0, -1 / 3, 2 / 3, 0];
  const inner = points.map(x => x * (1 - PANE.rim));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...points, ...inner], 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute([...Array<number>(9).fill(PANE.gleam), ...Array<number>(9).fill(1)], 3));
  geometry.setIndex([0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4, 2, 0, 5, 0, 3, 5, 3, 4, 5]);
  return geometry;
}

export function createWindshieldBurst(scene: THREE.Scene, ground: (x: number, z: number) => number) {
  const count = PANE.columns * PANE.rows * PANE.fragments;
  const material = new THREE.MeshBasicMaterial({
    transparent: true, opacity: PANE.opacity, depthWrite: false, vertexColors: true, side: THREE.DoubleSide,
  });
  material.forceSinglePass = true;
  const mesh = new THREE.InstancedMesh(facet(), material, count);
  mesh.name = 'Windshield fragments';
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = mesh.visible = false;
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.layers.enable(0);
  scene.add(mesh);
  const chips = Array.from({ length: count }, () => ({
    start: new THREE.Vector3(), speed: new THREE.Vector3(), spin: new THREE.Vector3(),
    w: 0, h: 0, delay: 0, life: 0, face: 0, floor: 0, hit: Infinity, slide: 0,
  }));
  const basis = new THREE.Quaternion(), tilt = new THREE.Quaternion(), axis = new THREE.Euler();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3(), scale = new THREE.Vector3();
  const ice = new THREE.Color(PANE.ice), dark = new THREE.Color(PANE.dark), glint = new THREE.Color(PANE.glint);
  const colour = new THREE.Color();
  const travel = (time: number) => (1 - Math.exp(-time * PANE.drag)) / PANE.drag;
  let elapsed = 0, active = false;

  return {
    burst(vehicle: Vehicle) {
      const { car, air, kind } = vehicle;
      const shape = VEHICLES[kind];
      const seat = vehicleSeatLayout(kind);
      const width = shape.halfWidth * PANE.width;
      const depth = shape.halfLength * PANE.rake;
      const rise = shape.height * (PANE.top - PANE.sill);
      const diagonal = Math.hypot(rise, depth);
      const slope = -Math.atan2(depth, rise);
      const speed = clamp((car.structure?.speedBefore ?? car.speed) * EJECT.launchRatio, EJECT.low, EJECT.high);
      let seed = vehicle.id;
      const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
      basis.setFromEuler(axis.set(air.pitch, car.yaw, air.roll, 'YXZ'));
      elapsed = 0;
      active = true;
      chips.forEach((chip, i) => {
        const tile = Math.floor(i / PANE.fragments);
        const sign = i % 2 ? -1 : 1;
        const u = ((tile % PANE.columns) + 0.5 - sign / 6) / PANE.columns;
        const v = (Math.floor(tile / PANE.columns) + 0.5 - sign / 6) / PANE.rows;
        const x = (2 * u - 1) * width;
        const offset = x - seat.seatX;
        const spread = Math.hypot(offset, (v - 0.5) * diagonal);
        chip.start.set(x, shape.height * PANE.sill + rise * v, shape.halfLength * PANE.base - depth * v).applyQuaternion(basis);
        chip.start.x += car.x;
        chip.start.y += air.y;
        chip.start.z += car.z;
        chip.delay = spread * PANE.breakTime;
        chip.life = PANE.life * (0.54 + random() * 0.46);
        chip.face = slope;
        chip.floor = air.y;
        chip.hit = Infinity;
        chip.w = sign * width * 2 / PANE.columns;
        chip.h = sign * diagonal / PANE.rows;
        chip.speed.set(offset * 3 + (random() - 0.28) * PANE.scatter, 0.65 + 4.2 * v + random() * 3.2,
          speed * (0.66 + random() * 0.75) / (1 + spread)).applyQuaternion(basis);
        chip.spin.set(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(PANE.spin * 2);
      });
    },
    update(dt: number, age?: number) {
      if (!active) return;
      elapsed = age ?? elapsed + dt;
      let index = 0;
      for (const chip of chips) {
        const t = Math.max(0, elapsed - chip.delay);
        if (t >= chip.life) continue;
        const after = Math.max(0, t - chip.hit);
        const run = after ? chip.slide + PANE.friction * (travel(t) - chip.slide) : travel(t);
        point.copy(chip.start).addScaledVector(chip.speed, run);
        point.y = chip.start.y + t * (chip.speed.y - PANE.gravity * t * 0.5);
        if (!after && t * PANE.gravity > chip.speed.y) {
          chip.floor = ground(point.x, point.z) + PANE.radius;
          if (point.y < chip.floor) {
            chip.hit = t;
            chip.slide = run;
            point.y = chip.floor;
          }
        }
        if (after) {
          chip.floor = ground(point.x, point.z) + PANE.radius;
          point.y = chip.floor + Math.max(0, after * ((chip.hit * PANE.gravity - chip.speed.y) * PANE.bounce - PANE.gravity * after * 0.5));
        }
        const spin = travel(t - after + Math.min(after, 0.13));
        tilt.setFromEuler(axis.set(chip.face + chip.spin.x * spin, chip.spin.y * spin, chip.spin.z * spin)).premultiply(basis);
        const size = (1 - smoothstep(chip.life - PANE.fade, chip.life, t)) * lerp(1, 0.24 + 0.65 * Math.abs(chip.spin.y) / PANE.spin, smoothstep(0, 0.09, t));
        scale.set(chip.w * size, chip.h * size, 1);
        mesh.setMatrixAt(index, matrix.compose(point, tilt, scale));
        const flash = Math.abs(Math.sin(spin * (chip.spin.x + chip.spin.y) + chip.spin.z));
        colour.copy(dark).lerp(ice, flash).lerp(glint, flash ** 12).multiplyScalar(1 + flash ** 24);
        mesh.setColorAt(index++, colour);
      }
      mesh.count = index;
      mesh.visible = active = index > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
  };
}
