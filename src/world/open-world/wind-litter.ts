import * as THREE from 'three';
import type { DrainInletSpec } from '../../../sim/world/street-realism.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';

const FILM = {
  columns: 9, rows: 13, step: 1 / 90, returnRate: 92, drag: 8, neighbour: 180, lift: 9.8,
  width: 0.241, length: 0.414, pinned: 0.026, floor: 0.012, ceiling: 0.203, heavy: 0.9,
} as const;

export function trappedLiner() {
  const { rows, columns } = FILM;
  const piece = new THREE.PlaneGeometry(1, 1, columns - 1, rows - 1);
  const pos = piece.getAttribute('position');
  const color = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
  const speed = new Float32Array(pos.count), height = new Float32Array(pos.count), initial = new Float32Array(pos.count);
  const root = new THREE.Group();
  root.name = 'Bin liner caught on the grate';
  const mesh = new THREE.Mesh(piece, new THREE.MeshStandardMaterial({
    color: 0x3d4646, roughness: 0.36, vertexColors: true, side: THREE.DoubleSide,
  }));
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);
  for (let i = 0; i < pos.count; i++) {
    const v = Math.floor(i / columns) / (rows - 1);
    const u = (i % columns) / (columns - 1) - 0.5;
    const crease = Math.sin(u * 31 + v * 4.7);
    const crumple = 0.018 * Math.sin(v * 26 + u * 8) + 0.014 * crease;
    const rise = Math.max(FILM.floor, 0.044 + crumple - 0.074 * u * u - v * 0.028);
    initial[i] = height[i] = THREE.MathUtils.lerp(FILM.pinned, rise, Math.min(1, v * 6));
    pos.setXYZ(i, u * FILM.width * (0.43 + 0.58 * Math.sin(v * 2.4)) + 0.017 * Math.sin(v * 8),
      initial[i] ?? 0, -v * FILM.length + (0.01 + 0.043 * v) * Math.cos(u * 24));
    const tint = 0.67 + 0.24 * crease;
    color.setXYZ(i, tint, tint, tint);
  }
  piece.setAttribute('color', color);
  piece.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.08, -0.18), 0.42);
  piece.computeVertexNormals();
  let last: DrainInletSpec | undefined;
  let accumulator = 0;
  return {
    root,
    update(site: DrainInletSpec, time: number, dt: number, wet: number, distance: number) {
      if (last !== site) {
        height.set(initial);
        speed.fill(0);
        root.rotation.y = site.yaw;
        mesh.position.set(-0.15, 0, -0.576);
        root.position.set(site.x, site.y, site.z);
        last = site;
      }
      const draft = 1 - THREE.MathUtils.smoothstep(distance, 0.7, 3.4);
      const wind = Math.max(0, 0.49 + 0.52 * Math.sin(time * 2.35 + site.x) + 0.29 * Math.sin(time * 4.3 + site.z) + draft);
      accumulator += dt;
      while (accumulator >= FILM.step) {
        accumulator -= FILM.step;
        const clock = time - accumulator;
        for (let i = columns; i < pos.count; i++) {
          const h = height[i] ?? 0;
          const row = Math.floor(i / columns), v = row / (rows - 1);
          const previous = height[i - columns] ?? h, next = height[i + columns] ?? h;
          const left = i % columns === 0 ? h : height[i - 1] ?? h;
          const right = i % columns === columns - 1 ? h : height[i + 1] ?? h;
          const tether = (next + previous + left + right - 4 * h) * FILM.neighbour;
          const forcing = wind * FILM.lift * v * (1 + 0.56 * Math.sin(clock * 19 - v * 11 + (i % columns) * 0.29));
          const lift = forcing * (1 - wet * FILM.heavy);
          const slack = (initial[i] ?? 0) * (1 - wet * 0.55);
          const velocity = speed[i] ?? 0;
          speed[i] = velocity + FILM.step * (lift + tether + (slack - h) * FILM.returnRate - FILM.drag * velocity);
        }
        for (let i = columns; i < pos.count; i++) {
          const min = i < columns * 4 ? FILM.pinned : FILM.floor;
          const y = THREE.MathUtils.clamp((height[i] ?? 0) + FILM.step * (speed[i] ?? 0), min, FILM.ceiling);
          if (y === min || y === FILM.ceiling) speed[i] = 0;
          height[i] = y;
          pos.setY(i, y);
        }
      }
      pos.needsUpdate = true;
      piece.computeVertexNormals();
    },
  };
}
