import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CitizenBody } from '../../../sim/world/citizens.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { CitizenAccessory } from './citizen-looks.ts';

export const ACCESSORY = {
  lens: 0x11151b, frame: 0x26282e,
  cap: 0x274c6b, brim: 0x1f3d57,
  straw: 0xdec899, ribbon: 0x3f657a,
  pack: 0x3b4d5e, pocket: 0x2f3e4c, strap: 0x202730,
  cup: 0xf4efe4, sleeve: 0xa67c52, lid: 0x222529,
  wood: 0x5c3c24, rubber: 0x1b1c20,
  hivis: 0xd8ee3c, reflective: 0xdfe6ea,
  caneLength: 0.86,
  bandLow: 1.04, bandHigh: 1.16,
} as const;

export type AccessoryPiece = Exclude<CitizenAccessory, 'hivis'>;
type Mount = 'head' | 'chest' | 'hand';
type Vec = readonly [number, number, number];

const MOUNTS: Record<AccessoryPiece, Mount> = {
  sunglasses: 'head', cap: 'head', sunhat: 'head', backpack: 'chest', coffee: 'hand', cane: 'hand',
};

const PLACES: Record<CitizenBody, Partial<Record<AccessoryPiece, Vec>>> = {
  man: { sunglasses: [0, 0.088, 0.104], cap: [0, 0.145, 0.004], sunhat: [0, 0.15, 0.004], backpack: [0, 0.01, -0.16] },
  woman: { sunglasses: [0, 0.082, 0.104], cap: [0, 0.139, 0.004], sunhat: [0, 0.144, 0.004], backpack: [0, 0.01, -0.15] },
};

function painted(geometry: THREE.BufferGeometry, hex: number, at: Vec = [0, 0, 0], tilt = 0): THREE.BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  if (plain !== geometry) geometry.dispose();
  plain.deleteAttribute('uv');
  if (tilt) plain.rotateX(tilt);
  plain.translate(...at);
  const count = plain.getAttribute('position').count;
  const colour = new THREE.Color(hex);
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  plain.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return plain;
}

export function paintedParts(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries([...parts]);
  for (const part of parts) part.dispose();
  return merged;
}

const tube = (points: readonly Vec[], radius: number, steps: number, sides = 6): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), steps, radius, sides);

const both = (build: (side: -1 | 1) => THREE.BufferGeometry[]): THREE.BufferGeometry[] => [...build(-1), ...build(1)];

const BUILDERS: Record<AccessoryPiece, () => THREE.BufferGeometry> = {
  sunglasses: () => paintedParts([
    ...both((side) => [
      painted(new THREE.CylinderGeometry(0.024, 0.022, 0.006, 14).rotateX(Math.PI / 2).scale(1.05, 0.84, 1), ACCESSORY.lens, [side * 0.031, 0, 0.002]),
      painted(new THREE.TorusGeometry(0.024, 0.0028, 6, 16).scale(1.05, 0.84, 1), ACCESSORY.frame, [side * 0.031, 0, 0.004]),
      painted(tube([[side * 0.056, 0.007, 0.002], [side * 0.072, 0.007, -0.03], [side * 0.076, 0.005, -0.075], [side * 0.075, -0.004, -0.098]], 0.0028, 10, 5), ACCESSORY.frame),
    ]),
    painted(new THREE.BoxGeometry(0.018, 0.005, 0.005), ACCESSORY.frame, [0, 0.005, 0.005]),
  ]),
  cap: () => paintedParts([
    painted(new THREE.SphereGeometry(0.118, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.54).scale(0.93, 0.92, 1.1), ACCESSORY.cap),
    painted(new THREE.SphereGeometry(0.009, 8, 6), ACCESSORY.brim, [0, 0.109, 0]),
    painted(new THREE.CylinderGeometry(0.084, 0.086, 0.006, 22).scale(1.04, 1, 1.1), ACCESSORY.brim, [0, 0.0, 0.112], 0.12),
  ]),
  sunhat: () => paintedParts([
    painted(new THREE.LatheGeometry([[0, 0.118], [0.058, 0.115], [0.094, 0.096], [0.109, 0.052], [0.115, 0.004], [0.16, -0.006], [0.206, -0.02], [0.232, -0.039]]
      .map(([x = 0, y = 0]) => new THREE.Vector2(x, y)), 26).scale(1, 1, 1.06), ACCESSORY.straw),
    painted(new THREE.CylinderGeometry(0.1135, 0.1165, 0.022, 26, 1, true).scale(1, 1, 1.06), ACCESSORY.ribbon, [0, 0.02, 0]),
  ]),
  backpack: () => paintedParts([
    painted(new RoundedBoxGeometry(0.27, 0.37, 0.13, 3, 0.045), ACCESSORY.pack),
    painted(new RoundedBoxGeometry(0.2, 0.15, 0.06, 2, 0.025), ACCESSORY.pocket, [0, -0.075, -0.07]),
    painted(new THREE.TorusGeometry(0.028, 0.006, 6, 12, Math.PI), ACCESSORY.strap, [0, 0.182, 0.02]),
    ...both((side) => [painted(tube([
      [side * 0.085, 0.15, 0.06], [side * 0.1, 0.205, 0.13], [side * 0.108, 0.165, 0.235],
      [side * 0.112, 0.06, 0.272], [side * 0.125, -0.05, 0.235], [side * 0.135, -0.12, 0.13], [side * 0.11, -0.14, 0.05],
    ], 0.0125, 20), ACCESSORY.strap)]),
  ]),
  coffee: () => paintedParts([
    painted(new THREE.CylinderGeometry(0.036, 0.027, 0.105, 16), ACCESSORY.cup),
    painted(new THREE.CylinderGeometry(0.0345, 0.0305, 0.044, 16), ACCESSORY.sleeve, [0, 0.002, 0]),
    painted(new THREE.CylinderGeometry(0.0375, 0.0385, 0.012, 16), ACCESSORY.lid, [0, 0.057, 0]),
  ]),
  cane: () => paintedParts([
    painted(new THREE.CylinderGeometry(0.011, 0.009, ACCESSORY.caneLength, 9), ACCESSORY.wood, [0, -ACCESSORY.caneLength / 2, 0]),
    painted(new THREE.CylinderGeometry(0.013, 0.014, 0.035, 9), ACCESSORY.rubber, [0, 0.017 - ACCESSORY.caneLength, 0]),
    painted(tube([[0, -0.03, 0], [0, -0.004, 0.002], [0, 0.012, 0.022], [0, 0.012, 0.052], [0, 0.002, 0.074]], 0.0125, 12, 8), ACCESSORY.wood),
  ]),
};

interface Stock {
  readonly shapes: Map<AccessoryPiece, THREE.BufferGeometry>;
  readonly matte: THREE.MeshStandardMaterial;
  readonly gloss: THREE.MeshStandardMaterial;
}

let stock: Stock | null = null;

function shared(): Stock {
  stock ??= {
    shapes: new Map(),
    matte: new THREE.MeshStandardMaterial({ name: 'Citizen accessory', vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }),
    gloss: new THREE.MeshStandardMaterial({ name: 'Citizen lenses', vertexColors: true, roughness: 0.2, metalness: 0.1, side: THREE.DoubleSide }),
  };
  return stock;
}

export function accessoryMesh(accessory: AccessoryPiece): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const { shapes, matte, gloss } = shared();
  let geometry = shapes.get(accessory);
  if (!geometry) {
    geometry = BUILDERS[accessory]();
    geometry.computeBoundingSphere();
    shapes.set(accessory, geometry);
  }
  const mesh = new THREE.Mesh(geometry, accessory === 'sunglasses' ? gloss : matte);
  mesh.name = 'Citizen ' + accessory;
  mesh.castShadow = accessory !== 'sunglasses';
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  receiveBuildingSun(mesh);
  return mesh;
}

const REFLECTIVE = new THREE.Color(ACCESSORY.reflective).toArray().map((part) => part.toFixed(3)).join(', ');

export function reflectiveBands(shirt: THREE.MeshStandardMaterial): { value: number } {
  const bands = { value: 0 };
  const previous = shirt.onBeforeCompile;
  const key = shirt.customProgramCacheKey();
  shirt.customProgramCacheKey = () => `${key}|bands`;
  shirt.onBeforeCompile = (shader, renderer) => {
    previous.call(shirt, shader, renderer);
    shader.uniforms['uBands'] = bands;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShirtRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShirtRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBands;\nvarying vec3 vShirtRest;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float bandAcross = abs(vShirtRest.x);
        float bandLevel = min(abs(vShirtRest.y - ${ACCESSORY.bandLow}), abs(vShirtRest.y - ${ACCESSORY.bandHigh}));
        float bandRing = 1.0 - smoothstep(0.018, 0.021, bandLevel);
        float bandBrace = (1.0 - smoothstep(0.018, 0.021, abs(bandAcross - 0.1))) * step(${ACCESSORY.bandHigh}, vShirtRest.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${REFLECTIVE}), max(bandRing, bandBrace) * step(bandAcross, 0.19) * uBands);`);
  };
  return bands;
}

export function accessorySamples(): THREE.Group {
  const group = new THREE.Group();
  group.add(accessoryMesh('sunglasses'), accessoryMesh('coffee'));
  return group;
}

export function createAccessoryKit(root: THREE.Object3D, head: THREE.Object3D, chest: THREE.Object3D, body: CitizenBody) {
  const parents: Record<Mount, THREE.Object3D> = { head, chest, hand: root };
  const meshes = new Map<AccessoryPiece, THREE.Mesh>();
  let worn: AccessoryPiece | null = null;
  return {
    wear(accessory: AccessoryPiece | null): THREE.Mesh | null {
      if (accessory !== worn) {
        const previous = worn && meshes.get(worn);
        if (previous) previous.visible = false;
        worn = accessory;
      }
      if (!accessory) return null;
      let mesh = meshes.get(accessory);
      if (!mesh) {
        mesh = accessoryMesh(accessory);
        const place = PLACES[body][accessory];
        if (place) mesh.position.set(...place);
        parents[MOUNTS[accessory]].add(mesh);
        meshes.set(accessory, mesh);
      }
      mesh.visible = true;
      return MOUNTS[accessory] === 'hand' ? mesh : null;
    },
    dispose() {
      for (const mesh of meshes.values()) mesh.removeFromParent();
      meshes.clear();
    },
  };
}
