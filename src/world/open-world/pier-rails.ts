import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LooseProp } from '../../../sim/world/loose-props.ts';
import { pierReceiver } from '../../render/pier-lights.ts';
import { PIER } from '../../../sim/world/pier.ts';
import { rigidFixture } from './instance-views.ts';
import type { propInstances } from './prop-instances.ts';

const FITTINGS = {
  paint: [0xe0d7c5, 0xd5d0c4, 0xc8c6b9, 0xe9e1ca], post: 0xd5d3c9, cap: 0x274759, bolt: 0x746955, cast: 0x223739,
  collar: 0x516661, reflector: 0xf7bf6a, socketHeight: 0.235, lampY: PIER.globeY, globe: PIER.globe, light: 0xffe1b1,
  lampProfile: [[PIER.foot, 0], [PIER.foot, 0.047], [0.107, 0.064], [0.091, 0.081], [0.088, 0.43], [0.093, 0.45], [0.093, 0.51],
    [0.064, 0.56], [0.05, 2.88], [0.072, 2.89], [0.072, 2.97], [0.14, 3.05], [0.14, 3.084]],
  hood: [[PIER.hood, 3.35], [PIER.hood, 3.37], [0.17, 3.395], [0.065, 3.456], [0.038, 3.46], [0.034, 3.52], [0, 3.52]],
} as const;

type Part = { prop: LooseProp; pose: THREE.Matrix4; tint: number };

export function buildPierRails(bays: readonly LooseProp[], moving: ReturnType<typeof propInstances>, cedar: THREE.Material) {
  const group = new THREE.Group();
  if (!bays.length) return group;
  group.name = 'Malibu pier edge assemblies';
  const wood: Part[] = [], trim: Part[] = [], lights: Part[] = [], standards: Part[] = [], pins: Part[] = [];
  const f = FITTINGS;
  bays.forEach((prop, i) => {
    const root = new THREE.Matrix4().makeRotationY(prop.yaw).setPosition(prop.x, prop.y, prop.z);
    const part = (list: Part[], color: number, x: number, y: number, z: number, w = 1, h = 1, d = 1, yaw = 0) => {
      const pose = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
      list.push({ prop, pose: pose.premultiply(root), tint: color });
    };
    if (prop.model === 'pier-light') {
      part(standards, f.cast, 0, 0, 0);
      part(lights, f.light, 0, f.lampY, 0);
      for (const x of [-0.112, 0.112]) {
        for (const z of [-0.112, 0.112]) part(trim, f.cast, x, f.lampY - 0.02, z, 0.014, 0.284, 0.014);
      }
      return;
    }
    if (prop.model !== 'pier-rail' || !prop.parts?.length) throw new Error('Missing pier timber geometry');
    for (const [j, p] of prop.parts.entries()) {
      const [w, h, d] = p.size;
      const shade = f.paint[(i * 7 + j * 5) % f.paint.length] ?? f.post;
      const at = prop.height / 2 + p.y;
      if (j === 0) part(wood, f.post, 0, at, 0, w, h, d);
      else {
        part(wood, shade, 0, at, 0, d, h, w, Math.PI / 2);
        part(pins, f.bolt, 0, at, 0);
      }
    }
    const edge = PIER.post + 0.023;
    part(trim, f.cap, 0, prop.height - 0.002, 0, edge, 0.036, edge);
    part(trim, f.collar, 0, f.socketHeight / 2, 0, edge, f.socketHeight, edge);
    part(trim, f.cast, 0, 0.016, 0, edge + 0.028, 0.032, edge + 0.028);
    if (i % 3 === 0) part(trim, f.reflector, 0, 0.902, 0, PIER.post + 0.004, 0.044, 0.066);
  });
  const layer = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, parts: Part[]) => {
    const mesh = new THREE.InstancedMesh(geo, pierReceiver(mat), parts.length);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = parts === wood || parts === standards;
    const tint = new THREE.Color();
    parts.forEach(({ pose, tint: color }, i) => {
      mesh.setMatrixAt(i, pose);
      mesh.setColorAt(i, tint.setHex(color));
    });
    group.add(rigidFixture(moving.batch(mesh, parts)));
  };
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.54, metalness: 0.49 });
  const lantern = mergeGeometries([f.lampProfile, f.hood].map((profile) =>
    new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 16)));
  layer('Whitewashed timber rails', new THREE.BoxGeometry(), cedar, wood);
  layer('Post shoes, caps and lamp cages', new THREE.BoxGeometry(), metal, trim);
  layer('Pier carriage bolts', new THREE.CylinderGeometry(0.016, 0.016, PIER.post + 0.012, 6).rotateZ(Math.PI / 2), metal, pins);
  layer('Pier lamp standards', lantern, metal, standards);
  const glass = new THREE.MeshStandardMaterial({ roughness: 0.28 });
  glass.defines = { ...glass.defines, PIER_GLOBE: '' };
  layer('Pier lamp glass', new THREE.SphereGeometry(f.globe, 16, 10), glass, lights);
  return group;
}
