import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../../../sim/world/world.ts';
import { nearbyProps } from './prop-instances.ts';

const VERGE_RAIL = {
  span: 2.88, post: 0.112, inset: 0.124, height: 0.94, cap: 0.023, steel: 0x84837d,
  plate: 0x595854, rails: [0.385, 0.732], beds: 9,
} as const;

export function vergePanel() {
  const wood: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [];
  const { span, post, inset, height, cap, beds } = VERGE_RAIL;
  const grain = (g: THREE.BoxGeometry, course: number, upright: boolean) => {
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), normal = g.getAttribute('normal');
    const colors: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const along = upright ? y / height : z / span;
      const across = Math.abs(normal.getX(i)) > 0.5 ? (upright ? z : y) : x;
      uv.setXY(i, 0.5 + along * 0.98, 1 - (course + 0.5 + across * 8.2) / beds);
      const gain = upright ? Math.min(1, 0.36 + (along + 0.5) * 1.93) : 0.84 + y * 2.2;
      colors.push(gain * 0.94, gain, gain * 1.16);
      if (upright && y > height * 0.49) pos.setY(i, y - (z / post + 0.5) * cap);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    wood.push(g);
  };
  const steel = (piece: THREE.BufferGeometry, shade: number) => {
    const c = new THREE.Color(shade);
    const values = new Float32Array(piece.getAttribute('position').count * 3);
    for (let i = 0; i < values.length; i += 3) c.toArray(values, i);
    piece.setAttribute('color', new THREE.BufferAttribute(values, 3));
    metal.push(piece);
  };
  for (const side of [-1, 1]) {
    const z = side * (span / 2 - inset);
    const timber = new THREE.BoxGeometry(0.088, height, post, 1, 4, 1);
    grain(timber, side > 0 ? 4 : 1, true);
    timber.translate(-0.016, height / 2, z);
    for (const y of VERGE_RAIL.rails) {
      steel(new THREE.CylinderGeometry(0.022, 0.022, 0.004, 10).rotateZ(Math.PI / 2).translate(0.057, y, z), VERGE_RAIL.plate);
      steel(new THREE.CylinderGeometry(0.011, 0.012, 0.008, 6).rotateZ(Math.PI / 2).translate(0.062, y, z), VERGE_RAIL.steel);
      steel(new THREE.CylinderGeometry(0.015, 0.017, 0.009, 6).rotateZ(Math.PI / 2).translate(-0.063, y, z), VERGE_RAIL.plate);
    }
  }
  for (const [i, y] of VERGE_RAIL.rails.entries()) {
    const timber = new THREE.BoxGeometry(0.04, 0.109, span);
    grain(timber, i ? 6 : 8, false);
    timber.translate(0.036, y, 0);
  }
  const planks = mergeGeometries(wood), pins = mergeGeometries(metal);
  for (const g of [...wood, ...metal]) g.dispose();
  if (!planks || !pins) throw new Error('Missing fence hardware');
  return { planks, pins };
}

export function vergeFence(world: World, map: THREE.Texture) {
  const panels = world.scenery.sidewalk.street.fencePosts;
  const local = nearbyProps(world, panels,
    ({ x, z }) => new THREE.Color(0.82, 0.88, 0.94).multiplyScalar(0.87 + 0.24 * Math.sin(31 * x + 23 * z)),
    p => new THREE.Matrix4().makeRotationY(p.yaw).scale(new THREE.Vector3(1, 1, p.prop.halfLength * 2 / VERGE_RAIL.span)).setPosition(p.x, p.y, p.z));
  const { planks, pins } = vergePanel();
  local.batch(planks, new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.88 }), 'Verge cedar rails and posts').castShadow = true;
  local.batch(pins, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.58 }), 'Verge carriage bolts');
  return local;
}
