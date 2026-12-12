import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { DrainInletSpec } from '../../../sim/world/street-realism.ts';

const MOUSE = {
  fur: 0x796254, tip: 0x553a37, ear: 0xb57a71, pupil: 0x110d0b, toe: 0xbf9387, whisker: 0xb6a398,
  start: 0.375, peek: 0.057, edge: -0.35, forage: -0.79, travel: 0.75, bolt: 2.52, scamper: 1.42,
  swivel: 0.145, emerged: 0.66, pause: 3.3, safe: 12, spooked: 5.8, fidget: 4.75,
  stride: 0.118, spacing: 0.017, links: 7, lift: 0.006, floor: 0.004, grate: 0.025,
} as const;

function part() {
  const pieces: THREE.BufferGeometry[] = [];
  return {
    ellipsoid(hex: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0) {
      const g = new THREE.SphereGeometry(1, 12, 8);
      const point = g.getAttribute('position');
      const tint = new THREE.Color(hex);
      const shades = new THREE.Float32BufferAttribute(new Float32Array(point.count * 3), 3);
      for (let i = 0; i < point.count; i++) {
        const v = 0.83 + Math.sin(i * 22.9) * 0.13 + Math.max(0, -point.getY(i)) * 0.62;
        shades.setXYZ(i, tint.r * v, tint.g * v, tint.b * v);
      }
      g.setAttribute('color', shades);
      pieces.push(g.scale(sx, sy, sz).rotateY(yaw).translate(x, y, z));
    },
    finish(parent: THREE.Group, name: string) {
      const mesh = new THREE.Mesh(mergeGeometries(pieces), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }));
      for (const g of pieces) g.dispose();
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.name = name;
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    },
  };
}

export function createFieldMouse() {
  const root = new THREE.Group(), pivot = new THREE.Group();
  root.name = 'Field mouse';
  root.visible = false;
  root.add(pivot);
  const body = part(), head = part(), paws = part();
  body.ellipsoid(MOUSE.fur, 0.01, 0, 0, 0.057, 0.034, 0.032);
  body.ellipsoid(0x998276, -0.004, -0.012, 0, 0.045, 0.023, 0.029);
  body.ellipsoid(MOUSE.fur, -0.025, 0.001, 0, 0.036, 0.031, 0.029);
  head.ellipsoid(MOUSE.fur, -0.012, 0, 0, 0.035, 0.027, 0.025);
  head.ellipsoid(MOUSE.fur, -0.036, -0.009, 0, 0.021, 0.014, 0.015);
  head.ellipsoid(MOUSE.tip, -0.056, -0.008, 0, 0.005, 0.004, 0.006);
  for (const sign of [-1, 1]) {
    head.ellipsoid(MOUSE.fur, -0.002, 0.022, sign * 0.019, 0.008, 0.016, 0.013, sign * 0.52);
    head.ellipsoid(MOUSE.ear, -0.006, 0.022, sign * 0.022, 0.006, 0.013, 0.009, sign * 0.52);
    head.ellipsoid(MOUSE.pupil, -0.03, 0.005, sign * 0.021, 0.005, 0.005, 0.004);
    for (const angle of [1.17, 1.65]) head.ellipsoid(MOUSE.whisker, -0.045, -0.009, sign * 0.021, 0.019, 0.0006, 0.00055, sign * angle);
    body.ellipsoid(MOUSE.fur, 0.03, -0.009, sign * 0.019, 0.024, 0.028, 0.017);
    body.ellipsoid(MOUSE.fur, -0.034, -0.022, sign * 0.014, 0.009, 0.017, 0.008);
    head.ellipsoid(0xddddda, -0.033, 0.0074, sign * 0.0234, 0.001, 0.001, 0.001);
    paws.ellipsoid(MOUSE.toe, -0.044, 0, 0.014 * sign, 0.013, 0.005, 0.005);
    paws.ellipsoid(MOUSE.toe, 0.027, 0, 0.024 * sign, 0.018, 0.005, 0.006);
  }
  const torso = body.finish(pivot, 'Mottled coat');
  const face = head.finish(pivot, 'Sniffing');
  const feet = paws.finish(pivot, 'Scamper');
  const tail = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5), new THREE.MeshStandardMaterial({ color: MOUSE.ear }), MOUSE.links);
  tail.layers.set(UNREFLECTED_LAYER);
  tail.frustumCulled = false;
  pivot.add(tail);
  const link = new THREE.Object3D();
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x1c1410, transparent: true, opacity: 0.44, depthWrite: false }));
  shadow.material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vShadow;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvShadow = position.xz;');
    shader.fragmentShader = 'varying vec2 vShadow;\n' + shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.a *= 1.0 - smoothstep(0.32, 1.0, length(vShadow));');
  };
  shadow.scale.set(0.087, 1, 0.047);
  shadow.layers.set(UNREFLECTED_LAYER);
  pivot.add(shadow);
  let position: number = MOUSE.start, age = 0, scareTime = 0, turn = 0, step = 0;
  return {
    root,
    reset() {
      root.visible = false;
      position = MOUSE.start;
      age = scareTime = turn = step = 0;
    },
    update(site: DrainInletSpec, time: number, dt: number, scared: boolean) {
      if (scared) scareTime = MOUSE.spooked;
      scareTime = Math.max(0, scareTime - dt);
      if (position === MOUSE.start && scareTime > 0) {
        root.visible = false;
        age = turn = 0;
        return;
      }
      age += dt;
      const retreat = scareTime > 0 || age > MOUSE.pause;
      turn = THREE.MathUtils.clamp(turn + (retreat ? 1 : -1) * dt / MOUSE.swivel, 0, 1);
      const target = retreat ? MOUSE.start : age < MOUSE.emerged ? MOUSE.peek : MOUSE.forage;
      const speed = retreat ? MOUSE.bolt : age > MOUSE.emerged ? MOUSE.scamper : MOUSE.travel;
      const travel = retreat && turn < 0.68 ? 0 : THREE.MathUtils.clamp(target - position, -dt * speed, dt * speed);
      position = Math.abs(target - position) <= Math.abs(travel) ? target : position + travel;
      if (retreat && position === MOUSE.start && age > MOUSE.safe) {
        age = turn = 0;
      }
      root.visible = position < MOUSE.start;
      if (!root.visible) return;
      step += Math.abs(travel) * Math.PI * 2 / MOUSE.stride;
      const run = Math.min(1, Math.abs(travel) / Math.max(0.001, dt));
      const sniff = Math.sin(time * MOUSE.fidget);
      root.position.set(site.x, site.y, site.z);
      root.rotation.y = site.yaw;
      const rise = THREE.MathUtils.smoothstep(position, MOUSE.edge - 0.07, MOUSE.edge);
      const crouch = THREE.MathUtils.lerp(MOUSE.floor, MOUSE.grate, rise);
      pivot.position.set(position, crouch, 0.11 * Math.cos(position * 3.9));
      pivot.rotation.y = Math.PI * THREE.MathUtils.smoothstep(turn, 0, 1) + Math.sin(position * 3.9) * 0.32;
      shadow.position.y = 0.001;
      torso.position.y = 0.04 + Math.sin(time * 13) * 0.001 + run * MOUSE.lift * Math.abs(Math.sin(step));
      torso.scale.x = 1 + run * Math.cos(step) * 0.09;
      face.position.set(-0.043, torso.position.y + 0.004 + sniff * 0.005, 0);
      face.rotation.set(0, (1 - run) * 0.44 * sniff, 0.18 + 0.09 * Math.sin(time * 27));
      feet.position.set(0.011 * run * Math.sin(step), 0.006 + run * Math.abs(Math.cos(step)) * 0.006, 0);
      feet.scale.x = 1 + run * Math.cos(step) * 0.4;
      for (let i = 0; i < MOUSE.links; i++) {
        const u = i / MOUSE.links, w = 0.0045 - 0.003 * u;
        link.position.set(0.06 + i * MOUSE.spacing, 0.005 + 0.029 * (1 - u) ** 3, 0.027 * u * Math.sin(time * 5 - u * 4));
        link.rotation.set(0, u * 0.66 * Math.cos(time * 5 - u * 4), -0.62 * (1 - u) ** 2);
        link.scale.set(0.015, w, w);
        link.updateMatrix();
        tail.setMatrixAt(i, link.matrix);
      }
      tail.instanceMatrix.needsUpdate = true;
    },
  };
}
