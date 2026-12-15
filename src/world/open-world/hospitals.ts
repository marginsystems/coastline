import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import { doorStateByTag } from '../../../sim/world/doors.ts';
import { WARD, type Hospital } from '../../../sim/world/hospital.ts';
import type { World } from '../../../sim/world/world.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { createCrowd, loadCast } from './civilian.ts';
import { whenBootSettled } from '../../boot-gate.ts';

const DESIGN = {
  porcelain: 0xe3eeed, sea: 0x006d72, deep: 0x104255, mint: 0x92ccbf, rail: 0x90a5b2,
  walnut: 0xae7546, sand: 0xebd4af, tile: 0xb1c7cb, rubber: 0x213443, braces: 0x507287,
  sheet: 0x629fc0, lamp: 0xfcffef, close: 32, visible: 175, slide: 1.49, trackZ: -0.36,
  staff: [
    { role: 'doctor', x: -2.09, z: -7.12, yaw: 2.03, seed: 1584968, size: 1.02 },
    { role: 'nurse', x: -2.19, z: -10.21, yaw: 1.1, seed: 13205875, size: 0.98 },
    { role: 'nurse', x: 3.8, z: -3.54, yaw: -0.57, seed: 3345589, size: 1 },
  ],
} as const;

function label(parent: THREE.Group, text: string, x: number, y: number, z: number, w: number, h: number, inside = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round(canvas.width * h / w);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#103849';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const size = canvas.height * 0.61;
  ctx.fillStyle = '#7be9d3';
  ctx.fillRect(0, 0, 12, canvas.height);
  ctx.fillStyle = '#f9fffe';
  ctx.font = '800 ' + size + 'px Saira, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.toUpperCase(), 512, canvas.height * 0.53, 950);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
  sign.position.set(x, y, z);
  if (inside) sign.rotation.y = Math.PI;
  parent.add(sign);
}

function furnish(ward: Hospital) {
  const C = DESIGN, group = new THREE.Group();
  group.position.set(ward.x, WARD.floor, ward.z);
  group.name = ward.name + ' Hospital';
  const pieces: { matrix: THREE.Matrix4; color: number }[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) => {
    pieces.push({ matrix: new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z), color });
  };
  const half = WARD.width / 2, top = WARD.height - WARD.floor, mid = -WARD.depth / 2;
  box(0, -0.05, mid, WARD.width, 0.1, WARD.depth, C.tile);
  box(0, top, mid, WARD.width, 0.05, WARD.depth, C.porcelain);
  box(0, top / 2, -WARD.depth, WARD.width, top, 0.09, C.porcelain);
  box(0, 1.21, -WARD.depth + 0.08, WARD.width, 0.56, 0.09, C.mint);
  for (let i = 1; i < 13; i++) {
    box(0, 0.002, -i, WARD.width, 0.004, 0.012, C.rail);
    box(i - half, 0.002, mid, 0.012, 0.004, WARD.depth, C.rail);
  }
  for (const side of [-1, 1]) {
    box(side * 1.35, 0.005, -4.2, 0.095, 0.008, 8.36, C.sea);
    box(side * half, top / 2, mid, 0.09, top, WARD.depth, C.porcelain);
    box(side * (half - 0.08), 0.89, mid, 0.12, 0.21, WARD.depth, C.sea);
    box(side * 4.31, top / 2, -5, 5.38, top, 0.2, C.porcelain);
    box(side * 4.31, 0.89, -5, 5.39, 0.16, 0.25, C.mint);
    box(side * 1.61, 1.34, -5, 0.12, 2.68, 0.29, C.sea);
    box(side * (half + WARD.opening) / 2, 1.31, -0.08, half - WARD.opening, 2.62, 0.16, C.mint);
    box(side * 4.24, 1.57, -0.18, 5.4, 1.42, 0.08, C.braces);
    for (let k = 0; k < 3; k++) {
      box(side * (2.43 + k * 1.81), 1.44, 0.04, 1.69, 1.98, 0.13, C.deep);
      box(side * (2.43 + k * 1.81), 1.53, -0.23, 1.69, 1.33, 0.08, C.tile);
    }
    for (let j = 1; j < 5; j++) {
      box(side * 2.36, top - 0.055, -j * 2.66, 1.82, 0.07, 0.63, C.rail);
      box(side * 2.36, top - 0.09, -j * 2.66, 1.73, 0.04, 0.55, C.lamp);
    }
    for (let i = 0; i < 15; i++) {
      box(side * (3.57 + i * 0.111), 1.62, -10.4 + (i % 2) * 0.08, 0.12, 2.72, 0.1, i % 2 ? C.mint : C.tile);
    }
    box(side * 4.3, 3.09, -10.37, 1.86, 0.06, 0.06, C.rail);
  }
  box(0, 3.04, -5, 3.24, 0.92, 0.23, C.sea);
  box(0, 3.07, -0.08, WARD.width, 0.96, 0.24, C.deep);
  box(0, 4.33, 0.085, WARD.width, 1.61, 0.25, C.porcelain);
  box(0, 3.64, 1.01, WARD.width, 0.25, 2.1, C.sea);
  box(0, 3.43, 1.46, 9.5, 0.09, 0.48, C.lamp);
  box(-5.2, 3.01, 0.13, 0.28, 0.93, 0.14, C.mint);
  box(-5.2, 3.01, 0.13, 0.93, 0.28, 0.15, C.mint);
  label(group, ward.name + '  •  Hospital', 0, 3, 0.16, 8.5, 0.85);
  label(group, 'Exit  ↑', 0, 2.94, -0.235, 2.48, 0.53, true);
  label(group, '↑  Lobby  /  Exit', 0, 2.91, -5.14, 3.15, 0.56, true);
  label(group, 'Recovery   01', 0, 2.91, -4.86, 3.15, 0.56);
  label(group, '01     •     Recovery', 0, 2.05, -12.4, 3.58, 0.55);
  const z = WARD.bedZ, mattress = WARD.mattress;
  box(0, 0.28, z, 2.31, 0.11, 0.99, C.rail);
  box(0, mattress - 0.063, z, WARD.bedWidth, 0.126, WARD.bedDepth, C.porcelain);
  box(-0.79, mattress + 0.021, z, 0.44, 0.042, 0.75, C.sand);
  box(0.95, mattress + 0.025, z, 0.36, 0.05, 0.99, C.sheet);
  for (const side of [-1, 1]) {
    box(side * 1.145, 0.46, z, 0.058, 0.44, 1, C.rail);
    box(side * 1.145, 0.68, z, 0.084, 0.055, 1, C.sea);
    for (const pos of [-1, 1]) {
      box(side * 0.96, 0.17, z + pos * 0.38, 0.062, 0.2, 0.062, C.rail);
      box(side * 0.96, 0.062, z + pos * 0.38, 0.135, 0.125, 0.09, C.rubber);
    }
  }
  box(-1.44, 1.02, z - 0.66, 0.035, 2.04, 0.035, C.rail);
  box(-1.44, 2.04, z - 0.66, 0.41, 0.035, 0.035, C.rail);
  box(-1.28, 1.84, z - 0.66, 0.18, 0.33, 0.085, C.porcelain);
  box(-1.28, 1.77, z - 0.61, 0.16, 0.15, 0.02, C.mint);
  box(-1.28, 1.46, z - 0.65, 0.012, 0.47, 0.012, C.rail);
  box(-1.44, 0.05, z - 0.66, 0.52, 0.1, 0.088, C.braces);
  box(-1.44, 0.05, z - 0.66, 0.088, 0.1, 0.52, C.braces);
  box(-1.97, 0.44, z, 0.76, 0.88, 0.58, C.walnut);
  box(-1.97, 0.89, z, 0.82, 0.05, 0.64, C.sand);
  box(-1.97, 1.17, z, 0.58, 0.45, 0.22, C.rail);
  box(-1.97, 1.17, z + 0.12, 0.53, 0.39, 0.035, C.rubber);
  for (let i = 0; i < 36; i++) {
    const pulse = [0, 0, 0, 1, -2, 6, -4, 1, 0, 0, 1, 0][i % 12] ?? 0;
    box(-2.2 + i * 0.013, 1.2 + pulse * 0.018, z + 0.14, 0.014, 0.015 + 0.012 * Math.abs(pulse), 0.015, 0x50ffc3);
  }
  box(WARD.counter, 0.48, WARD.stationZ, 3.42, 0.95, 0.69, C.walnut);
  box(WARD.counter, 1, WARD.stationZ, 3.5, 0.07, 0.76, C.porcelain);
  box(4.59, 1.32, WARD.stationZ, 0.66, 0.45, 0.1, C.rubber);
  box(4.59, 1.09, WARD.stationZ, 0.08, 0.19, 0.07, C.rail);
  label(group, 'Admissions', WARD.counter, 0.62, WARD.stationZ + 0.36, 2.4, 0.43);
  for (const x of [-5.33, -4.5, -3.67, -2.84]) {
    box(x, 0.39, -1.8, 0.78, 0.16, 0.64, C.sea);
    box(x, 0.68, -1.49, 0.78, 0.55, 0.11, C.sea);
    for (const leg of [-0.29, 0.29]) box(x + leg, 0.17, -1.8, 0.055, 0.35, 0.54, C.rail);
  }
  const shell = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({
    roughness: 0.62, emissive: 0x233232,
  }), pieces.length);
  pieces.forEach((part, i) => { shell.setMatrixAt(i, part.matrix); shell.setColorAt(i, new THREE.Color(part.color)); });
  shell.receiveShadow = true;
  group.add(shell);
  const doors = [-1, 1].map((side) => {
    const door = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.BoxGeometry(WARD.opening, 2.58, 0.04), new THREE.MeshStandardMaterial({
      color: C.mint, transparent: true, opacity: 0.32, depthWrite: false,
    }));
    glass.position.y = 1.29;
    door.add(glass);
    const frame = new THREE.MeshStandardMaterial({ color: C.deep });
    for (const y of [0.08, 1.14, 2.53]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(WARD.opening, 0.096, 0.075), frame);
      strip.position.y = y;
      door.add(strip);
    }
    door.position.set(side * WARD.opening / 2, 0, C.trackZ);
    group.add(door);
    return { side, door };
  });
  return { group, doors, ward, lastSlide: -1 };
}

export function buildHospitals(world: World) {
  const group = new THREE.Group(), C = DESIGN;
  const rooms = Array.from(world.hospitals.values(), (ward, idx) => ({
    ...furnish(ward),
    doorState: doorStateByTag(world.doors, `hospital:${idx}`),
  }));
  for (const room of rooms) {
    group.add(room.group);
    freezeStaticTransforms(room.group);
  }
  let staff: ReturnType<typeof createCrowd> | undefined;
  void whenBootSettled().then(() => loadCast()).then((cast) => { staff = createCrowd(cast, group); });
  return {
    group,
    update(x: number, z: number, time: number) {
      staff?.begin();
      for (const room of rooms) {
        const { ward } = room;
        const distance = Math.hypot(ward.x - x, ward.z - z);
        room.group.visible = distance < C.visible;
        if (distance > C.close) continue;
        const slide = smoothstep(0, 1, room.doorState?.open ?? 0);
        if (slide !== room.lastSlide) {
          room.lastSlide = slide;
          for (const { side, door } of room.doors) {
            door.position.set(side * (WARD.opening / 2 + slide * C.slide), 0, C.trackZ);
            door.updateMatrix();
            door.updateMatrixWorld(true);
          }
        }
        for (const person of C.staff) {
          const ped = { x: ward.x + person.x, y: WARD.floor, z: ward.z + person.z, yaw: person.yaw, stride: 0, walking: false, waiting: true };
          staff?.next(person.seed).pose(ped, person.seed, person.role, time, 0, 0, distance, person.size);
        }
      }
      staff?.finish();
    },
  };
}
