import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Point = readonly [number, number, number];

const COLOURS = {
  white: 0xe1e0d5, pearl: 0xf1ebe0, wing: 0x879096, tip: 0x313b43, beak: 0xc49b57, canopy: 0x435b67,
  hull: 0x648085, trim: 0x314a53, sails: 0xd6d6c4, sailShade: 0xb5c1bd, varnish: 0xa08265,
  stripe: 0x8e554a, nav: 0xa64a3c, tyre: 0x393e43,
} as const;

function ellipsoid(offset: Point, scale: Point): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, 10, 6).scale(...scale).translate(...offset);
}

function box(offset: Point, size: Point): THREE.BufferGeometry {
  return new THREE.BoxGeometry(...size).translate(...offset);
}

function surface(...corners: Point[]): THREE.BufferGeometry {
  const vertices: number[] = [];
  for (let i = 1; i < corners.length - 1; i++) {
    const root = corners[0], a = corners[i], b = corners[i + 1];
    if (root && a && b) vertices.push(...root, ...a, ...b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

type Panel = readonly [THREE.BufferGeometry, number];

function combine(parts: readonly Panel[]): THREE.BufferGeometry {
  const meshes = parts.map(([geometry, tint]) => {
    const mesh = geometry.index ? geometry.toNonIndexed() : geometry;
    mesh.deleteAttribute('uv');
    const count = mesh.getAttribute('position').count;
    const colours = new Float32Array(count * 3);
    const color = new THREE.Color(tint);
    for (let i = 0; i < count; i++) color.toArray(colours, i * 3);
    mesh.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    if (geometry !== mesh) geometry.dispose();
    return mesh;
  });
  const model = mergeGeometries(meshes);
  for (const mesh of meshes) mesh.dispose();
  return model;
}

export function gullBody(): THREE.BufferGeometry {
  return combine([
    [ellipsoid([0, 0, 0], [0.105, 0.095, 0.26]), COLOURS.white],
    [ellipsoid([0, 0.071, 0.21], [0.073, 0.083, 0.105]), COLOURS.pearl],
    [ellipsoid([0, 0.049, 0.312], [0.03, 0.028, 0.083]), COLOURS.beak],
    [surface([-0.067, 0, -0.15], [-0.102, 0.013, -0.37], [0.1, 0.013, -0.37], [0.063, 0, -0.15]), COLOURS.white],
  ]);
}

export function gullWing(side: number): THREE.BufferGeometry {
  const wing = (...points: Point[]) => surface(...points.map(([x, y, z]): Point => [x * side, y, z]));
  return combine([
    [wing([0.055, 0, 0.13], [0.32, 0.033, 0.15], [0.53, 0.029, 0.07], [0.53, 0, -0.073], [0.21, -0.022, -0.2], [0.055, 0, -0.11]), COLOURS.wing],
    [wing([0.53, 0.029, 0.07], [0.7, 0.015, -0.008], [0.83, -0.018, -0.13], [0.74, -0.009, -0.113], [0.76, -0.012, -0.16],
      [0.63, 0, -0.137], [0.53, 0, -0.073]), COLOURS.tip],
    [wing([0.65, 0.017, -0.015], [0.7, 0.017, -0.018], [0.747, 0.006, -0.068], [0.697, 0.009, -0.061]), COLOURS.white],
  ]);
}

function deckHull(beam: number, length: number, shade: number): Panel[] {
  const sides: Panel[] = [];
  const bow: Point = [0, 0.56, length * 0.54], stem: Point = [0, -0.22, length * 0.41];
  for (const side of [-1, 1]) {
    const rail: Point = [side * beam * 0.5, 0.35, length * 0.1];
    const stern: Point = [side * beam * 0.36, 0.31, -length / 2];
    const chine: Point = [side * beam * 0.39, -0.23, length * 0.09];
    const aft: Point = [side * beam * 0.3, -0.22, -length * 0.48];
    sides.push([surface(bow, rail, chine, stem), shade], [surface(rail, stern, aft, chine), shade]);
    sides.push([surface([0, 0.35, -length / 2], stern, rail, bow), COLOURS.varnish]);
  }
  sides.push([surface([-beam * 0.36, 0.31, -length / 2], [beam * 0.36, 0.31, -length / 2],
    [beam * 0.3, -0.22, -length * 0.48], [-beam * 0.3, -0.22, -length * 0.48]), shade]);
  return sides;
}

export function boatModel(sail: boolean): THREE.BufferGeometry {
  if (!sail) return combine([
    ...deckHull(3.1, 8.8, COLOURS.hull),
    [box([0, 0.85, 0.55], [2.6, 0.97, 3.56]), COLOURS.white],
    [box([0, 1.43, 0.42], [2.21, 0.35, 2.76]), COLOURS.canopy],
    [box([0, 1.69, 0.37], [2.49, 0.18, 2.91]), COLOURS.pearl],
    [box([0, 0.67, -3.37], [1.5, 0.64, 0.46]), COLOURS.white],
    [box([0, 0.43, -4.12], [0.52, 0.73, 0.46]), COLOURS.trim],
  ]);
  return combine([
    ...deckHull(3, 9.6, COLOURS.pearl),
    [box([0, 0.58, -0.35], [1.89, 0.45, 2.8]), COLOURS.white],
    [box([0, 4.99, 0.5], [0.16, 9.5, 0.15]), COLOURS.trim],
    [surface([0, 9.26, 0.43], [-0.35, 5.6, -1.16], [-0.26, 1.74, -3.45], [0, 1.65, 0.39]), COLOURS.sails],
    [surface([0, 8.13, 0.68], [0.49, 4.6, 2.39], [0.22, 1.49, 4.54], [0, 1.58, 0.87]), COLOURS.sailShade],
    [surface([-0.294, 2.55, -2.96], [-0.304, 3.03, -2.73], [0.014, 2.99, 0.4], [0.014, 2.53, 0.4]), COLOURS.stripe],
  ]);
}

export function propPlane(): THREE.BufferGeometry {
  return combine([
    [ellipsoid([0, 0, 0.2], [0.68, 0.67, 3.9]), COLOURS.pearl],
    [ellipsoid([0, 0.48, 0.91], [0.63, 0.44, 1.66]), COLOURS.canopy],
    [ellipsoid([0, 0.02, 3.94], [0.23, 0.24, 0.41]), COLOURS.trim],
    [surface([-5.5, 0.54, 0.38], [-5.4, 0.5, 1.32], [-1.1, 0.74, 1.96], [1.1, 0.74, 1.96], [5.4, 0.5, 1.32], [5.5, 0.54, 0.38], [0, 0.73, -0.49]), COLOURS.white],
    [surface([-1.79, 0.13, -3.65], [-1.68, 0.15, -2.99], [0, 0.22, -2.63], [1.68, 0.15, -2.99], [1.79, 0.13, -3.65]), COLOURS.pearl],
    [surface([0, 0.14, -2.22], [0, 1.41, -3.38], [0, 1.31, -3.89], [0, 0.11, -3.63]), COLOURS.stripe],
    [ellipsoid([-0.98, -0.69, 0.62], [0.15, 0.28, 0.29]), COLOURS.tyre],
    [ellipsoid([0.98, -0.69, 0.62], [0.15, 0.28, 0.29]), COLOURS.tyre],
    [ellipsoid([0, -0.62, 2.65], [0.14, 0.24, 0.24]), COLOURS.tyre],
  ]);
}
