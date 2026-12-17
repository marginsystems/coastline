import { rigidFixture } from './instance-views.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onGround } from '../ground-layers.ts';
import type { Fixture } from '../../../sim/world/grocery-store.ts';
import type { MarketBodies } from './market-bodies.ts';

const TROLLEY = {
  tube: 0.012, rim: 0.009, wire: 0.0038, spokes: 13, crossbars: 4, bars: 8, tyreRadius: 0.058,
  frame: 0xbcc4c6, grip: 0xb33722, tyre: 0x252528,
} as const;

export type Cart = Pick<Fixture, 'x' | 'y' | 'z' | 'yaw'> & { readonly owner: Fixture };
type Point = [number, number, number];

function rod(a: Point, b: Point, radius: number, sides = 6) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const axis = end.clone().sub(start);
  const midpoint = start.lerp(end, 0.5);
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
  return new THREE.CylinderGeometry(radius, radius, axis.length(), sides, 1, true)
    .applyQuaternion(rotation).translate(midpoint.x, midpoint.y, midpoint.z);
}

export function cartGeometry() {
  const { tube, rim, wire, spokes, crossbars, bars, tyreRadius } = TROLLEY;
  const frame: THREE.BufferGeometry[] = [], tyres: THREE.BufferGeometry[] = [];
  const point = (side: number, t: number, h: number): Point => [
    side * (0.195 + 0.047 * t + 0.034 * h),
    0.54 - t * 0.06 + h * (0.32 + 0.105 * t),
    -0.385 + 0.723 * t - (1 - t) * 0.064 * h,
  ];
  for (const s of [-1, 1]) {
    const foot: Point = [0.24 * s, 0.154, 0.36], hinge: Point = [0.256 * s, 0.914, 0.367];
    frame.push(rod(foot, hinge, tube), rod(hinge, [0.256 * s, 0.979, 0.46], tube));
    frame.push(rod(foot, [s * 0.199, 0.154, -0.354], tube), rod(foot, point(s, 0.12, 0), tube));
    for (let i = 0; i <= spokes; i++) {
      const t = i / spokes;
      frame.push(rod(point(s, t, 0), point(s, t, 1), i === 0 || i === spokes ? rim : wire, 4));
    }
    for (let i = 0; i <= crossbars; i++) {
      const h = i / crossbars, r = i === 0 || i === crossbars ? rim : wire;
      frame.push(rod(point(s, 0, h), point(s, 1, h), r), rod(point(-1, s > 0 ? 1 : 0, h), point(1, s > 0 ? 1 : 0, h), r));
    }
    for (const front of [false, true]) {
      const x = s * (front ? 0.197 : 0.237), z = front ? -0.344 : 0.364;
      const axle = (r: number, width: number) => new THREE.CylinderGeometry(r, r, width, 12).rotateZ(Math.PI / 2).translate(x, tyreRadius, z);
      tyres.push(axle(tyreRadius, 0.039));
      frame.push(axle(0.032, 0.042));
      for (const dx of [-0.024, 0.024]) frame.push(rod([x + dx, tyreRadius, z], [x + dx, 0.155, z - 0.02], tube));
    }
  }
  for (let i = 1; i < bars; i++) {
    const x = 2 * i / bars - 1;
    frame.push(rod(point(x, 1, 0), point(x, 0, 0), wire, 4));
    for (const t of [0, 1]) frame.push(rod(point(x, t, 0), point(x, t, 1), wire, 4));
  }
  frame.push(rod([-0.2, 0.154, -0.354], [0.2, 0.154, -0.354], tube));
  const handle = new THREE.CylinderGeometry(0.02, 0.02, 0.578, 10).rotateZ(Math.PI / 2).translate(0, 0.979, 0.455);
  return { steel: mergeGeometries(frame), tyres: mergeGeometries(tyres), handle };
}

export function baskets(carts: Cart[], moving: MarketBodies) {
  const { steel, tyres, handle } = cartGeometry();
  const owners = carts.map((c) => c.owner);
  function batch(geometry: THREE.BufferGeometry, color: number, metalness: number, roughness: number, name: string) {
    const material = new THREE.MeshStandardMaterial({ color, metalness, roughness });
    const mesh = new THREE.InstancedMesh(geometry, material, carts.length);
    const pose = new THREE.Matrix4();
    carts.forEach(({ x, y, z, yaw }, i) => mesh.setMatrixAt(i, pose.makeRotationY(yaw).setPosition(x, y, z)));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = 'Saltgrass cart ' + name;
    return moving.batch(onGround(rigidFixture(mesh), 'contact'), owners);
  }
  return [
    batch(steel, TROLLEY.frame, 0.63, 0.34, 'baskets'),
    batch(tyres, TROLLEY.tyre, 0.03, 0.88, 'wheels'),
    batch(handle, TROLLEY.grip, 0.06, 0.53, 'handles'),
  ];
}
