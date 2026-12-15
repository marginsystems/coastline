import * as THREE from 'three';
import type { CarInput, CarState } from '../../sim/car.ts';
import { clamp, damp } from '../../sim/math.ts';
import { SPECIAL_VEHICLES, type SpecialVehicleId } from '../../sim/vehicle-catalog.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { CarDamage } from './car-damage.ts';
import { CAR_WRECK, type CarVisual, type WheelPoint } from './car-model.ts';
import { contactShadowTexture } from './textures.ts';

export const SPECIAL_LOOK = {
  jetShadow: [4.8, 7.6] as readonly [number, number],
  ufoShadow: [4.4, 4.4] as readonly [number, number],
  cartShadow: [1.8, 2.7] as readonly [number, number],
  bananaShadow: [2.4, 5.8] as readonly [number, number],
  duckShadow: [2.9, 5.1] as readonly [number, number],
  couchShadow: [2.9, 3.6] as readonly [number, number],
  shadowY: 0.02,
  shadowOpacity: 0.72,
  flamePulseHz: 42,
  ufoSpinRate: 2.2,
  vaporMinSpeed: 54,
  gearRetractRate: 7.5,
  gearRetractLift: 0.34,
  steerAngle: 0.56,
  wheelspinBoost: 14,
  headlightIntensity: 26,
  headlightReach: 55,
  hoodRearLift: 0.14,
} as const;

const WRECK_CHAR_COLOR = new THREE.Color(CAR_WRECK.charColour);
let sharedShadowTexture: THREE.Texture | null = null;

function specialShadowTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  sharedShadowTexture ??= contactShadowTexture();
  return sharedShadowTexture;
}

interface SpecialWheel {
  readonly pivot: THREE.Group;
  readonly spin: THREE.Object3D;
  readonly front: boolean;
  readonly restY: number;
  readonly radius: number;
}

interface FlameRig {
  readonly mesh: THREE.Mesh;
  readonly inner: THREE.Mesh;
  readonly baseLen: number;
}

interface BuildResult {
  readonly chassis: THREE.Group;
  readonly wheels: SpecialWheel[];
  readonly wheelPoints: WheelPoint[];
  readonly flames: FlameRig[];
  readonly exhausts: THREE.Vector3[];
  readonly paintMats: THREE.MeshStandardMaterial[];
  readonly navLights: THREE.MeshStandardMaterial[];
  readonly gearGroup?: THREE.Group;
  readonly spinRing?: THREE.Group;
  readonly tractorBeam?: THREE.Mesh;
  readonly wingVapors?: THREE.Mesh[];
  readonly shadowSize: readonly [number, number];
  readonly glowPos: readonly [number, number, number];
  readonly glowColor: number;
  readonly debrisColors: number[];
}

function makeMat(
  color: number,
  roughness: number,
  metalness: number,
  emissive = 0x000000,
  emissiveIntensity = 0,
  opacity = 1,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    transparent: opacity < 1,
    opacity,
  });
  return mat;
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  castShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeWheel(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  width: number,
  tireMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  front: boolean,
): SpecialWheel {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  const spin = new THREE.Group();
  pivot.add(spin);
  addMesh(spin, new THREE.CylinderGeometry(radius, radius, width, 16), tireMat, 0, 0, 0, 0, 0, Math.PI * 0.5);
  addMesh(spin, new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.014, 12), rimMat, 0, 0, 0, 0, 0, Math.PI * 0.5, false);
  addMesh(spin, new THREE.BoxGeometry(width + 0.02, radius * 0.9, radius * 0.16), rimMat, 0, 0, 0, 0, 0, 0, false);
  parent.add(pivot);
  return { pivot, spin, front, restY: y, radius };
}

function makeFlame(parent: THREE.Object3D, x: number, y: number, z: number, radius: number, length: number, outerHex: number, innerHex: number): FlameRig {
  const outerGeo = new THREE.ConeGeometry(radius, length, 12, 1, true);
  outerGeo.translate(0, -length * 0.5, 0);
  outerGeo.rotateX(Math.PI * 0.5);
  const outerMat = new THREE.MeshBasicMaterial({
    color: outerHex,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(outerGeo, outerMat);
  mesh.position.set(x, y, z);
  mesh.visible = false;
  parent.add(mesh);

  const innerGeo = new THREE.ConeGeometry(radius * 0.52, length * 0.68, 10, 1, true);
  innerGeo.translate(0, -length * 0.34, 0);
  innerGeo.rotateX(Math.PI * 0.5);
  const innerMat = new THREE.MeshBasicMaterial({
    color: innerHex,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const inner = new THREE.Mesh(innerGeo, innerMat);
  inner.position.set(x, y, z);
  inner.visible = false;
  parent.add(inner);

  return { mesh, inner, baseLen: length };
}

function buildJet(): BuildResult {
  const chassis = new THREE.Group();
  const bodyMat = makeMat(0xeef3f8, 0.22, 0.58);
  const accentMat = makeMat(0xff5e3a, 0.26, 0.42);
  const darkMat = makeMat(0x1f2733, 0.42, 0.65);
  const canopyMat = makeMat(0x20374d, 0.08, 0.92, 0x3b6e8c, 0.22, 0.78);
  const chromeMat = makeMat(0xcbd5e1, 0.16, 0.92);
  const portLight = makeMat(0xff2a2a, 0.2, 0.1, 0xff2a2a, 3.2);
  const starboardLight = makeMat(0x22f56e, 0.2, 0.1, 0x22f56e, 3.2);

  addMesh(chassis, new THREE.CylinderGeometry(0.42, 0.54, 4.3, 16), bodyMat, 0, 0.88, -0.05, Math.PI * 0.5);
  addMesh(chassis, new THREE.ConeGeometry(0.42, 1.85, 16), darkMat, 0, 0.88, 3.02, Math.PI * 0.5);
  addMesh(chassis, new THREE.BoxGeometry(0.95, 0.16, 1.4), accentMat, 0, 0.92, 1.25);

  const canopy = addMesh(chassis, new THREE.SphereGeometry(0.44, 16, 12), canopyMat, 0, 1.22, 0.82);
  canopy.scale.set(0.84, 0.72, 2.35);

  addMesh(chassis, new THREE.BoxGeometry(0.44, 0.36, 1.7), darkMat, 0.62, 0.78, -0.3);
  addMesh(chassis, new THREE.BoxGeometry(0.44, 0.36, 1.7), darkMat, -0.62, 0.78, -0.3);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.45, 0.8);
  wingShape.lineTo(3.25, -1.25);
  wingShape.lineTo(3.25, -1.95);
  wingShape.lineTo(0.45, -1.7);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.1, bevelEnabled: false });
  wingGeo.rotateX(Math.PI * 0.5);
  addMesh(chassis, wingGeo, bodyMat, 0, 0.86, 0.15);

  const leftWingShape = new THREE.Shape();
  leftWingShape.moveTo(-0.45, 0.8);
  leftWingShape.lineTo(-0.45, -1.7);
  leftWingShape.lineTo(-3.25, -1.95);
  leftWingShape.lineTo(-3.25, -1.25);
  leftWingShape.closePath();
  const leftWingGeo = new THREE.ExtrudeGeometry(leftWingShape, { depth: 0.1, bevelEnabled: false });
  leftWingGeo.rotateX(Math.PI * 0.5);
  addMesh(chassis, leftWingGeo, bodyMat, 0, 0.86, 0.15);

  addMesh(chassis, new THREE.BoxGeometry(0.14, 0.12, 1.05), accentMat, 3.22, 0.82, -1.42);
  addMesh(chassis, new THREE.BoxGeometry(0.14, 0.12, 1.05), accentMat, -3.22, 0.82, -1.42);
  addMesh(chassis, new THREE.SphereGeometry(0.08, 10, 8), portLight, 3.25, 0.84, -0.9, 0, 0, 0, false);
  addMesh(chassis, new THREE.SphereGeometry(0.08, 10, 8), starboardLight, -3.25, 0.84, -0.9, 0, 0, 0, false);

  addMesh(chassis, new THREE.BoxGeometry(0.1, 1.08, 1.15), accentMat, 0.54, 1.46, -2.02, -0.22, 0, -0.28);
  addMesh(chassis, new THREE.BoxGeometry(0.1, 1.08, 1.15), accentMat, -0.54, 1.46, -2.02, -0.22, 0, 0.28);
  addMesh(chassis, new THREE.BoxGeometry(2.55, 0.08, 0.65), darkMat, 0, 0.86, -2.28);

  addMesh(chassis, new THREE.CylinderGeometry(0.36, 0.44, 0.58, 16), chromeMat, 0, 0.88, -2.42, Math.PI * 0.5);
  const burnerGlow = makeMat(0x38bdf8, 0.1, 0.2, 0x38bdf8, 2.5);
  addMesh(chassis, new THREE.CircleGeometry(0.32, 14), burnerGlow, 0, 0.88, -2.72, 0, Math.PI, 0, false);

  const gearGroup = new THREE.Group();
  chassis.add(gearGroup);
  addMesh(gearGroup, new THREE.CylinderGeometry(0.05, 0.05, 0.58, 8), darkMat, 0, 0.44, 1.85);
  addMesh(gearGroup, new THREE.CylinderGeometry(0.05, 0.05, 0.56, 8), darkMat, 1.05, 0.44, -0.85);
  addMesh(gearGroup, new THREE.CylinderGeometry(0.05, 0.05, 0.56, 8), darkMat, -1.05, 0.44, -0.85);

  const tireMat = makeMat(0x16191f, 0.82, 0.08);
  const rimMat = makeMat(0xcbd5e1, 0.28, 0.78);
  const wheels = [
    makeWheel(gearGroup, 0, 0.22, 1.85, 0.22, 0.16, tireMat, rimMat, true),
    makeWheel(gearGroup, 1.05, 0.25, -0.85, 0.25, 0.2, tireMat, rimMat, false),
    makeWheel(gearGroup, -1.05, 0.25, -0.85, 0.25, 0.2, tireMat, rimMat, false),
  ];
  const wheelPoints: WheelPoint[] = [
    { x: 0, z: 1.85, rear: false },
    { x: 1.05, z: -0.85, rear: true },
    { x: -1.05, z: -0.85, rear: true },
  ];
  const flames = [makeFlame(chassis, 0, 0.88, -2.74, 0.34, 2.6, 0xff6b2b, 0x7dd3fc)];
  const vaporGeo = new THREE.ConeGeometry(0.055, 3.8, 8, 1, true);
  vaporGeo.translate(0, -1.9, 0);
  vaporGeo.rotateX(Math.PI * 0.5);
  const vaporMat = new THREE.MeshBasicMaterial({
    color: 0xe8f6ff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const wingVapors = [3.22, -3.22].map((wx) => {
    const v = new THREE.Mesh(vaporGeo, vaporMat);
    v.position.set(wx, 0.83, -1.98);
    v.visible = false;
    chassis.add(v);
    return v;
  });
  return {
    chassis,
    wheels,
    wheelPoints,
    flames,
    exhausts: [new THREE.Vector3(0, 0.88, -2.78)],
    paintMats: [bodyMat],
    navLights: [portLight, starboardLight, burnerGlow],
    gearGroup,
    wingVapors,
    shadowSize: SPECIAL_LOOK.jetShadow,
    glowPos: [0, 0.88, -3.1],
    glowColor: 0xff7b36,
    debrisColors: [0xeef3f8, 0xff5e3a, 0x1f2733],
  };
}

function buildCart(): BuildResult {
  const chassis = new THREE.Group();
  const chromeMat = makeMat(0xdce3ec, 0.18, 0.92);
  const redPlastic = makeMat(0xdc2626, 0.34, 0.12);
  const rocketRed = makeMat(0xe11d48, 0.22, 0.52);
  const darkMetal = makeMat(0x272b33, 0.45, 0.72);
  const lampMat = makeMat(0xfff7d6, 0.1, 0.2, 0xfff3b0, 3.6);

  addMesh(chassis, new THREE.BoxGeometry(1.06, 0.06, 1.72), chromeMat, 0, 0.26, 0);
  addMesh(chassis, new THREE.BoxGeometry(0.06, 0.72, 0.06), chromeMat, 0.5, 0.62, -0.78, -0.18);
  addMesh(chassis, new THREE.BoxGeometry(0.06, 0.72, 0.06), chromeMat, -0.5, 0.62, -0.78, -0.18);
  addMesh(chassis, new THREE.BoxGeometry(0.06, 0.56, 0.06), chromeMat, 0.44, 0.54, 0.76, 0.14);
  addMesh(chassis, new THREE.BoxGeometry(0.06, 0.56, 0.06), chromeMat, -0.44, 0.54, 0.76, 0.14);

  const basketYs = [0.46, 0.68, 0.9];
  for (const by of basketYs) {
    addMesh(chassis, new THREE.BoxGeometry(1.02, 0.032, 0.032), chromeMat, 0, by, 0.82);
    addMesh(chassis, new THREE.BoxGeometry(1.06, 0.032, 0.032), chromeMat, 0, by, -0.72);
    addMesh(chassis, new THREE.BoxGeometry(0.032, 0.032, 1.56), chromeMat, 0.51, by, 0.05);
    addMesh(chassis, new THREE.BoxGeometry(0.032, 0.032, 1.56), chromeMat, -0.51, by, 0.05);
  }
  for (let i = -3; i <= 3; i++) {
    const z = i * 0.21;
    addMesh(chassis, new THREE.BoxGeometry(0.025, 0.46, 0.025), chromeMat, 0.51, 0.68, z, 0, 0, 0, false);
    addMesh(chassis, new THREE.BoxGeometry(0.025, 0.46, 0.025), chromeMat, -0.51, 0.68, z, 0, 0, 0, false);
  }
  for (let i = -2; i <= 2; i++) {
    addMesh(chassis, new THREE.BoxGeometry(0.025, 0.46, 0.025), chromeMat, i * 0.21, 0.68, 0.82, 0, 0, 0, false);
  }
  addMesh(chassis, new THREE.BoxGeometry(1.0, 0.03, 1.48), chromeMat, 0, 0.45, 0.04);

  addMesh(chassis, new THREE.CylinderGeometry(0.045, 0.045, 1.12, 12), redPlastic, 0, 1.06, -0.84, 0, 0, Math.PI * 0.5);
  addMesh(chassis, new THREE.BoxGeometry(0.92, 0.28, 0.05), redPlastic, 0, 0.78, -0.56, 0.2);
  addMesh(chassis, new THREE.BoxGeometry(0.16, 0.16, 0.12), lampMat, 0, 0.9, 0.86, 0, 0, 0, false);

  for (const sx of [-0.36, 0.36]) {
    addMesh(chassis, new THREE.CylinderGeometry(0.14, 0.15, 0.82, 14), rocketRed, sx, 0.52, -0.94, Math.PI * 0.5);
    addMesh(chassis, new THREE.ConeGeometry(0.14, 0.26, 14), chromeMat, sx, 0.52, -0.42, Math.PI * 0.5);
    addMesh(chassis, new THREE.CylinderGeometry(0.11, 0.16, 0.18, 12), darkMetal, sx, 0.52, -1.42, Math.PI * 0.5);
  }

  const tireMat = makeMat(0x16191f, 0.82, 0.08);
  const rimMat = makeMat(0xdc2626, 0.28, 0.78);
  const wheels = [
    makeWheel(chassis, 0.48, 0.14, 0.68, 0.14, 0.08, tireMat, rimMat, true),
    makeWheel(chassis, -0.48, 0.14, 0.68, 0.14, 0.08, tireMat, rimMat, true),
    makeWheel(chassis, 0.5, 0.15, -0.66, 0.15, 0.09, tireMat, rimMat, false),
    makeWheel(chassis, -0.5, 0.15, -0.66, 0.15, 0.09, tireMat, rimMat, false),
  ];
  const wheelPoints: WheelPoint[] = [
    { x: 0.48, z: 0.68, rear: false },
    { x: -0.48, z: 0.68, rear: false },
    { x: 0.5, z: -0.66, rear: true },
    { x: -0.5, z: -0.66, rear: true },
  ];
  const flames = [
    makeFlame(chassis, -0.36, 0.52, -1.52, 0.14, 1.25, 0xff5a1f, 0xfef08a),
    makeFlame(chassis, 0.36, 0.52, -1.52, 0.14, 1.25, 0xff5a1f, 0xfef08a),
  ];
  return {
    chassis,
    wheels,
    wheelPoints,
    flames,
    exhausts: [new THREE.Vector3(-0.36, 0.52, -1.54), new THREE.Vector3(0.36, 0.52, -1.54)],
    paintMats: [rocketRed],
    navLights: [lampMat],
    shadowSize: SPECIAL_LOOK.cartShadow,
    glowPos: [0, 0.52, -1.7],
    glowColor: 0xff6229,
    debrisColors: [0xdce3ec, 0xdc2626, 0xe11d48],
  };
}

function buildBanana(): BuildResult {
  const chassis = new THREE.Group();
  const bananaYellow = makeMat(0xfacc15, 0.2, 0.18);
  const brightYellow = makeMat(0xfde047, 0.16, 0.24);
  const stemBrown = makeMat(0x4a3118, 0.72, 0.06);
  const seatDark = makeMat(0x1e222b, 0.62, 0.2);
  const glassMat = makeMat(0x1f364d, 0.06, 0.9, 0x000000, 0, 0.68);
  const chromeMat = makeMat(0xd4dce6, 0.16, 0.92);
  const headMat = makeMat(0xfff6c7, 0.1, 0.2, 0xfff3b0, 3.2);

  const segments: readonly (readonly [number, number, number, number, number])[] = [
    [-1.75, 0.88, 0.36, 0.95, 0.42],
    [-0.95, 0.62, 0.52, 1.05, 0.18],
    [0.0, 0.52, 0.58, 1.15, 0.0],
    [0.98, 0.62, 0.52, 1.05, -0.18],
    [1.8, 0.9, 0.36, 0.95, -0.44],
  ];
  for (const [z, y, r, len, tilt] of segments) {
    const seg = addMesh(chassis, new THREE.CylinderGeometry(r * 0.94, r, len, 14), bananaYellow, 0, y, z, Math.PI * 0.5 + tilt);
    seg.scale.set(1.22, 1, 0.88);
  }
  const frontTip = addMesh(chassis, new THREE.ConeGeometry(0.32, 0.68, 12), brightYellow, 0, 1.15, 2.38, Math.PI * 0.5 - 0.58);
  frontTip.scale.set(1.1, 1, 0.85);
  addMesh(chassis, new THREE.CylinderGeometry(0.11, 0.16, 0.34, 10), stemBrown, 0, 1.36, 2.66, Math.PI * 0.5 - 0.72);

  const rearTip = addMesh(chassis, new THREE.ConeGeometry(0.32, 0.74, 12), brightYellow, 0, 1.14, -2.35, -Math.PI * 0.5 + 0.56);
  rearTip.scale.set(1.1, 1, 0.85);
  addMesh(chassis, new THREE.CylinderGeometry(0.1, 0.14, 0.24, 10), stemBrown, 0, 1.34, -2.62, -Math.PI * 0.5 + 0.68);

  addMesh(chassis, new THREE.BoxGeometry(0.84, 0.34, 1.05), seatDark, 0, 0.74, -0.05);
  addMesh(chassis, new THREE.BoxGeometry(0.76, 0.24, 0.06), glassMat, 0, 1.06, 0.56, -0.48);
  addMesh(chassis, new THREE.BoxGeometry(1.38, 0.06, 0.24), stemBrown, 0, 1.24, -1.96, 0.15);

  addMesh(chassis, new THREE.SphereGeometry(0.09, 10, 8), headMat, 0.44, 0.74, 1.98, 0, 0, 0, false);
  addMesh(chassis, new THREE.SphereGeometry(0.09, 10, 8), headMat, -0.44, 0.74, 1.98, 0, 0, 0, false);

  addMesh(chassis, new THREE.CylinderGeometry(0.08, 0.09, 0.42, 10), chromeMat, 0.32, 0.46, -2.18, Math.PI * 0.5);
  addMesh(chassis, new THREE.CylinderGeometry(0.08, 0.09, 0.42, 10), chromeMat, -0.32, 0.46, -2.18, Math.PI * 0.5);

  const tireMat = makeMat(0x16191f, 0.82, 0.08);
  const rimMat = makeMat(0xfacc15, 0.28, 0.78);
  const wheels = [
    makeWheel(chassis, 0.78, 0.32, 1.28, 0.32, 0.24, tireMat, rimMat, true),
    makeWheel(chassis, -0.78, 0.32, 1.28, 0.32, 0.24, tireMat, rimMat, true),
    makeWheel(chassis, 0.82, 0.35, -1.26, 0.35, 0.28, tireMat, rimMat, false),
    makeWheel(chassis, -0.82, 0.35, -1.26, 0.35, 0.28, tireMat, rimMat, false),
  ];
  const wheelPoints: WheelPoint[] = [
    { x: 0.78, z: 1.28, rear: false },
    { x: -0.78, z: 1.28, rear: false },
    { x: 0.82, z: -1.26, rear: true },
    { x: -0.82, z: -1.26, rear: true },
  ];
  const flames = [
    makeFlame(chassis, 0.32, 0.46, -2.4, 0.11, 0.95, 0xff8a1f, 0xfff59d),
    makeFlame(chassis, -0.32, 0.46, -2.4, 0.11, 0.95, 0xff8a1f, 0xfff59d),
  ];
  return {
    chassis,
    wheels,
    wheelPoints,
    flames,
    exhausts: [new THREE.Vector3(0.32, 0.46, -2.42), new THREE.Vector3(-0.32, 0.46, -2.42)],
    paintMats: [bananaYellow],
    navLights: [headMat],
    shadowSize: SPECIAL_LOOK.bananaShadow,
    glowPos: [0, 0.46, -2.6],
    glowColor: 0xffa726,
    debrisColors: [0xfacc15, 0xfde047, 0x4a3118],
  };
}

function buildDuck(): BuildResult {
  const chassis = new THREE.Group();
  const duckYellow = makeMat(0xffd60a, 0.16, 0.08);
  const beakOrange = makeMat(0xff6d00, 0.22, 0.08);
  const shadesBlack = makeMat(0x0b0f17, 0.06, 0.88);
  const chromeMat = makeMat(0xdce3ec, 0.16, 0.92);
  const seatDark = makeMat(0x1f2430, 0.6, 0.2);

  const body = addMesh(chassis, new THREE.SphereGeometry(1.06, 20, 16), duckYellow, 0, 0.82, -0.15);
  body.scale.set(1.04, 0.74, 1.62);

  const tail = addMesh(chassis, new THREE.ConeGeometry(0.46, 0.85, 12), duckYellow, 0, 1.18, -1.78, -0.78);
  tail.scale.set(1.15, 1, 0.85);

  const leftWing = addMesh(chassis, new THREE.SphereGeometry(0.58, 14, 12), duckYellow, 0.96, 0.88, -0.25, 0, 0.18, -0.22);
  leftWing.scale.set(0.38, 0.65, 1.48);
  const rightWing = addMesh(chassis, new THREE.SphereGeometry(0.58, 14, 12), duckYellow, -0.96, 0.88, -0.25, 0, -0.18, 0.22);
  rightWing.scale.set(0.38, 0.65, 1.48);

  addMesh(chassis, new THREE.CylinderGeometry(0.42, 0.56, 0.68, 16), duckYellow, 0, 1.32, 1.05, 0.14);
  const head = addMesh(chassis, new THREE.SphereGeometry(0.58, 18, 14), duckYellow, 0, 1.78, 1.16);
  head.scale.set(1.02, 0.96, 1.08);

  const upperBill = addMesh(chassis, new THREE.SphereGeometry(0.34, 14, 10), beakOrange, 0, 1.7, 1.82);
  upperBill.scale.set(1.22, 0.42, 1.42);
  const lowerBill = addMesh(chassis, new THREE.SphereGeometry(0.28, 12, 8), beakOrange, 0, 1.56, 1.76);
  lowerBill.scale.set(1.05, 0.3, 1.24);

  addMesh(chassis, new THREE.BoxGeometry(0.34, 0.22, 0.08), shadesBlack, 0.26, 1.86, 1.7);
  addMesh(chassis, new THREE.BoxGeometry(0.34, 0.22, 0.08), shadesBlack, -0.26, 1.86, 1.7);
  addMesh(chassis, new THREE.BoxGeometry(0.22, 0.05, 0.06), chromeMat, 0, 1.9, 1.71);
  addMesh(chassis, new THREE.BoxGeometry(0.05, 0.05, 0.62), shadesBlack, 0.46, 1.88, 1.4);
  addMesh(chassis, new THREE.BoxGeometry(0.05, 0.05, 0.62), shadesBlack, -0.46, 1.88, 1.4);

  addMesh(chassis, new THREE.BoxGeometry(0.82, 0.28, 0.85), seatDark, 0, 1.18, -0.15);
  addMesh(chassis, new THREE.CylinderGeometry(0.2, 0.26, 0.42, 14), chromeMat, 0, 0.56, -1.94, Math.PI * 0.5);

  const tireMat = makeMat(0x16191f, 0.82, 0.08);
  const rimMat = makeMat(0xff6d00, 0.28, 0.78);
  const wheels = [
    makeWheel(chassis, 0.82, 0.28, 1.08, 0.28, 0.22, tireMat, rimMat, true),
    makeWheel(chassis, -0.82, 0.28, 1.08, 0.28, 0.22, tireMat, rimMat, true),
    makeWheel(chassis, 0.84, 0.28, -1.04, 0.28, 0.22, tireMat, rimMat, false),
    makeWheel(chassis, -0.84, 0.28, -1.04, 0.28, 0.22, tireMat, rimMat, false),
  ];
  const wheelPoints: WheelPoint[] = [
    { x: 0.82, z: 1.08, rear: false },
    { x: -0.82, z: 1.08, rear: false },
    { x: 0.84, z: -1.04, rear: true },
    { x: -0.84, z: -1.04, rear: true },
  ];
  const flames = [makeFlame(chassis, 0, 0.56, -2.18, 0.22, 1.45, 0x38bdf8, 0xe0f2fe)];
  return {
    chassis,
    wheels,
    wheelPoints,
    flames,
    exhausts: [new THREE.Vector3(0, 0.56, -2.2)],
    paintMats: [duckYellow],
    navLights: [],
    shadowSize: SPECIAL_LOOK.duckShadow,
    glowPos: [0, 0.56, -2.4],
    glowColor: 0x38bdf8,
    debrisColors: [0xffd60a, 0xff6d00, 0x0b0f17],
  };
}

function buildUfo(): BuildResult {
  const chassis = new THREE.Group();
  const hullMat = makeMat(0xcbd5e1, 0.16, 0.88);
  const darkRim = makeMat(0x1b2434, 0.34, 0.72);
  const domeMat = makeMat(0x34d399, 0.08, 0.25, 0x10b981, 0.48, 0.56);
  const cyanLamp = makeMat(0x38f9d7, 0.12, 0.1, 0x38f9d7, 3.6);
  const magentaLamp = makeMat(0xf472b6, 0.12, 0.1, 0xf472b6, 3.6);
  const coreLamp = makeMat(0x67e8f9, 0.1, 0.1, 0x22d3ee, 4.0);

  const upper = addMesh(chassis, new THREE.CylinderGeometry(1.18, 2.02, 0.36, 28), hullMat, 0, 0.74, 0);
  upper.receiveShadow = true;
  addMesh(chassis, new THREE.CylinderGeometry(2.02, 1.24, 0.28, 28), darkRim, 0, 0.42, 0);
  addMesh(chassis, new THREE.TorusGeometry(1.98, 0.09, 10, 32), hullMat, 0, 0.57, 0, Math.PI * 0.5);

  const dome = addMesh(chassis, new THREE.SphereGeometry(1.06, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat, 0, 0.86, 0, 0, 0, 0, false);
  dome.scale.set(1, 0.88, 1);

  addMesh(chassis, new THREE.CylinderGeometry(0.68, 0.82, 0.12, 18), coreLamp, 0, 0.26, 0, 0, 0, 0, false);

  const spinRing = new THREE.Group();
  spinRing.position.set(0, 0.58, 0);
  chassis.add(spinRing);
  const lampCount = 8;
  for (let i = 0; i < lampCount; i++) {
    const ang = (i / lampCount) * Math.PI * 2;
    const mat = i % 2 === 0 ? cyanLamp : magentaLamp;
    addMesh(spinRing, new THREE.SphereGeometry(0.11, 10, 8), mat, Math.sin(ang) * 1.98, 0, Math.cos(ang) * 1.98, 0, 0, 0, false);
  }

  const beamGeo = new THREE.ConeGeometry(1.45, 2.6, 18, 1, true);
  beamGeo.translate(0, -1.3, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38f9d7,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const tractorBeam = new THREE.Mesh(beamGeo, beamMat);
  tractorBeam.position.set(0, 0.24, 0);
  chassis.add(tractorBeam);

  const wheelPoints: WheelPoint[] = [
    { x: 1.1, z: 1.1, rear: false },
    { x: -1.1, z: 1.1, rear: false },
    { x: 1.1, z: -1.1, rear: true },
    { x: -1.1, z: -1.1, rear: true },
  ];
  return {
    chassis,
    wheels: [],
    wheelPoints,
    flames: [],
    exhausts: [new THREE.Vector3(0, 0.24, 0)],
    paintMats: [hullMat],
    navLights: [cyanLamp, magentaLamp, coreLamp],
    spinRing,
    tractorBeam,
    shadowSize: SPECIAL_LOOK.ufoShadow,
    glowPos: [0, 0.15, 0],
    glowColor: 0x22d3ee,
    debrisColors: [0xcbd5e1, 0x38f9d7, 0xf472b6],
  };
}

function buildCouch(): BuildResult {
  const chassis = new THREE.Group();
  const velvetMat = makeMat(0x8e1f41, 0.84, 0.05);
  const cushionMat = makeMat(0xa6264d, 0.86, 0.04);
  const woodMat = makeMat(0x5c3a21, 0.62, 0.08);
  const oakMat = makeMat(0x9a6b3f, 0.52, 0.08);
  const goldPillow = makeMat(0xf4b942, 0.88, 0.02);
  const tealPillow = makeMat(0x2ec4b6, 0.88, 0.02);
  const chromeMat = makeMat(0xdce3ec, 0.16, 0.92);
  const darkMetal = makeMat(0x1e242d, 0.48, 0.72);
  const cupRed = makeMat(0xef4444, 0.28, 0.08);
  const lampShade = makeMat(0xfff1c9, 0.4, 0.05, 0xffd88a, 2.2);

  addMesh(chassis, new THREE.BoxGeometry(2.14, 0.14, 2.55), darkMetal, 0, 0.26, -0.05);
  addMesh(chassis, new THREE.BoxGeometry(2.26, 0.28, 1.38), velvetMat, 0, 0.46, -0.22);
  for (const cx of [-0.66, 0, 0.66]) {
    addMesh(chassis, new THREE.BoxGeometry(0.62, 0.22, 1.16), cushionMat, cx, 0.68, -0.14);
    addMesh(chassis, new THREE.CylinderGeometry(0.11, 0.11, 0.6, 10), cushionMat, cx, 0.68, 0.42, 0, 0, Math.PI * 0.5);
    addMesh(chassis, new THREE.BoxGeometry(0.62, 0.54, 0.24), cushionMat, cx, 0.96, -0.78, -0.18);
  }
  addMesh(chassis, new THREE.BoxGeometry(2.26, 0.56, 0.18), velvetMat, 0, 0.92, -0.92, -0.12);
  for (const sx of [-1.06, 1.06]) {
    addMesh(chassis, new THREE.BoxGeometry(0.24, 0.52, 1.44), velvetMat, sx, 0.78, -0.2);
    addMesh(chassis, new THREE.CylinderGeometry(0.14, 0.14, 1.46, 12), cushionMat, sx, 1.04, -0.2, Math.PI * 0.5);
    addMesh(chassis, new THREE.CylinderGeometry(0.06, 0.045, 0.16, 8), woodMat, sx * 0.92, 0.28, 0.36);
    addMesh(chassis, new THREE.CylinderGeometry(0.06, 0.045, 0.16, 8), woodMat, sx * 0.92, 0.28, -0.78);
  }
  const pLeft = addMesh(chassis, new THREE.BoxGeometry(0.36, 0.34, 0.14), goldPillow, 0.78, 0.96, -0.46, -0.22, -0.48, 0.14);
  pLeft.scale.set(1, 1, 0.85);
  const pRight = addMesh(chassis, new THREE.BoxGeometry(0.36, 0.34, 0.14), tealPillow, -0.78, 0.96, -0.46, -0.22, 0.48, -0.14);
  pRight.scale.set(1, 1, 0.85);

  addMesh(chassis, new THREE.BoxGeometry(1.52, 0.08, 0.68), oakMat, 0, 0.66, 1.08);
  for (const [lx, lz] of [[-0.64, 0.82], [0.64, 0.82], [-0.64, 1.32], [0.64, 1.32]] as const) {
    addMesh(chassis, new THREE.CylinderGeometry(0.035, 0.03, 0.36, 8), woodMat, lx, 0.46, lz);
  }
  addMesh(chassis, new THREE.CylinderGeometry(0.06, 0.045, 0.15, 10), cupRed, 0.42, 0.77, 1.06);
  addMesh(chassis, new THREE.BoxGeometry(0.08, 0.025, 0.22), darkMetal, -0.36, 0.72, 1.04, 0, 0.32, 0, false);

  addMesh(chassis, new THREE.CylinderGeometry(0.025, 0.03, 1.24, 10), chromeMat, -1.06, 1.34, -0.78);
  addMesh(chassis, new THREE.CylinderGeometry(0.14, 0.26, 0.3, 14, 1, true), lampShade, -1.06, 1.98, -0.78, 0, 0, 0, false);

  addMesh(chassis, new THREE.CylinderGeometry(0.03, 0.03, 0.78, 10), chromeMat, 0, 0.78, 0.56, 0.56);
  addMesh(chassis, new THREE.TorusGeometry(0.18, 0.026, 8, 18), darkMetal, 0, 1.14, 0.3, 0.56);

  for (const sx of [-0.56, 0.56]) {
    addMesh(chassis, new THREE.CylinderGeometry(0.085, 0.095, 0.54, 12), chromeMat, sx, 0.38, -1.18, Math.PI * 0.5);
  }

  const tireMat = makeMat(0x16191f, 0.82, 0.08);
  const rimMat = makeMat(0xf4b942, 0.28, 0.78);
  const wheels = [
    makeWheel(chassis, 0.98, 0.26, 1.02, 0.26, 0.22, tireMat, rimMat, true),
    makeWheel(chassis, -0.98, 0.26, 1.02, 0.26, 0.22, tireMat, rimMat, true),
    makeWheel(chassis, 1.02, 0.28, -0.96, 0.28, 0.24, tireMat, rimMat, false),
    makeWheel(chassis, -1.02, 0.28, -0.96, 0.28, 0.24, tireMat, rimMat, false),
  ];
  const wheelPoints: WheelPoint[] = [
    { x: 0.98, z: 1.02, rear: false },
    { x: -0.98, z: 1.02, rear: false },
    { x: 1.02, z: -0.96, rear: true },
    { x: -1.02, z: -0.96, rear: true },
  ];
  const flames = [
    makeFlame(chassis, -0.56, 0.38, -1.48, 0.13, 1.15, 0xff6b2b, 0xfef08a),
    makeFlame(chassis, 0.56, 0.38, -1.48, 0.13, 1.15, 0xff6b2b, 0xfef08a),
  ];
  return {
    chassis,
    wheels,
    wheelPoints,
    flames,
    exhausts: [new THREE.Vector3(-0.56, 0.38, -1.5), new THREE.Vector3(0.56, 0.38, -1.5)],
    paintMats: [velvetMat, cushionMat],
    navLights: [lampShade],
    shadowSize: SPECIAL_LOOK.couchShadow,
    glowPos: [0, 0.38, -1.6],
    glowColor: 0xff8a1f,
    debrisColors: [0x8e1f41, 0xf4b942, 0x9a6b3f],
  };
}

function buildSpecial(kind: SpecialVehicleId): BuildResult {
  if (kind === 'jet') return buildJet();
  if (kind === 'ufo') return buildUfo();
  if (kind === 'cart') return buildCart();
  if (kind === 'banana') return buildBanana();
  if (kind === 'couch') return buildCouch();
  return buildDuck();
}

export function createSpecialVehicleVisual(kind: SpecialVehicleId): CarVisual {
  const built = buildSpecial(kind);
  const root = new THREE.Group();
  root.name = `special-${kind}`;
  root.add(built.chassis);

  const shadowTex = specialShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    color: shadowTex ? 0xffffff : 0x080c12,
    transparent: true,
    opacity: SPECIAL_LOOK.shadowOpacity,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(built.shadowSize[0], built.shadowSize[1]), shadowMat);
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.y = SPECIAL_LOOK.shadowY;
  shadow.layers.set(UNREFLECTED_LAYER);
  root.add(shadow);

  const damage = new CarDamage(built.chassis);
  const def = SPECIAL_VEHICLES[kind];
  const hoodRear: readonly [number, number, number] = [
    def.hoodMount[0],
    def.hoodMount[1] + SPECIAL_LOOK.hoodRearLift,
    -def.hoodMount[2],
  ];

  const baseColors = built.paintMats.map((m) => m.color.clone());
  let wrecked = false;
  let flameLevel = 0;
  let gearRetract = 0;
  let phase = 0;

  return {
    root,
    overlays: [shadow],
    damage,
    wheels: built.wheelPoints,
    exhausts: built.exhausts,
    debrisColours: built.debrisColors.map((hex) => new THREE.Color(hex)),
    place(x, z, yaw) {
      root.position.set(x, root.position.y, z);
      root.rotation.y = yaw;
    },
    localToWorld(x, y, z, out) {
      return root.localToWorld(out.set(x, y, z));
    },
    hoodCameraWorld(out, lookingBack) {
      const [hx, hy, hz] = lookingBack ? hoodRear : def.hoodMount;
      return built.chassis.localToWorld(out.set(hx, hy, hz));
    },
    updateDriverDoor() {},
    resetRide() {
      flameLevel = 0;
      gearRetract = 0;
    },
    setWrecked(isWrecked) {
      wrecked = isWrecked;
      built.paintMats.forEach((mat, i) => {
        const base = baseColors[i];
        if (!base) return;
        if (isWrecked) {
          mat.color.copy(base).lerp(WRECK_CHAR_COLOR, CAR_WRECK.charShare);
          mat.roughness = CAR_WRECK.roughness;
        } else {
          mat.color.copy(base);
          mat.roughness = 0.2;
        }
      });
    },
    setDaylight(day) {
      const nightGlow = 1.6 + (1 - clamp(day, 0, 1)) * 2.4;
      for (const mat of built.navLights) mat.emissiveIntensity = wrecked ? 0 : nightGlow;
    },
    update(car: CarState, input: CarInput, _wallAhead: number, dt: number, ride) {
      phase += dt * SPECIAL_LOOK.flamePulseHz;
      const grounded = ride?.grounded ?? true;
      const airborne = !grounded;

      if (built.gearGroup) {
        const targetRetract = airborne ? 1 : 0;
        gearRetract = damp(gearRetract, targetRetract, SPECIAL_LOOK.gearRetractRate, dt);
        built.gearGroup.position.y = gearRetract * SPECIAL_LOOK.gearRetractLift;
        built.gearGroup.visible = gearRetract < 0.92;
      }

      if (built.spinRing) {
        built.spinRing.rotation.y += (SPECIAL_LOOK.ufoSpinRate + (car.boosting ? 5.2 : car.speed * 0.05)) * dt;
      }
      if (built.tractorBeam) {
        built.tractorBeam.visible = !wrecked;
        const beamPulse = 0.88 + 0.12 * Math.sin(phase * 0.35);
        const beamScale = car.boosting ? 1.45 : 1;
        built.tractorBeam.scale.set(beamScale * beamPulse, beamScale, beamScale * beamPulse);
      }
      if (built.wingVapors) {
        const vaporShare = !wrecked && airborne && car.speed > SPECIAL_LOOK.vaporMinSpeed
          ? clamp((car.speed - SPECIAL_LOOK.vaporMinSpeed) / 40, 0, 1) * (car.boosting ? 1.45 : 0.85)
          : 0;
        for (const v of built.wingVapors) {
          v.visible = vaporShare > 0.05;
          if (v.visible) v.scale.set(1, 1, 0.4 + vaporShare * 1.1);
        }
      }

      shadow.visible = !airborne || root.position.y < 12;
      shadowMat.opacity = airborne
        ? SPECIAL_LOOK.shadowOpacity * clamp(1 - root.position.y / 12, 0, 1)
        : SPECIAL_LOOK.shadowOpacity;

      for (const w of built.wheels) {
        w.pivot.rotation.y = w.front ? clamp(car.wheelAngle, -SPECIAL_LOOK.steerAngle, SPECIAL_LOOK.steerAngle) : 0;
        if (grounded) {
          const spinSpeed = (car.forwardSpeed + car.wheelSpin * SPECIAL_LOOK.wheelspinBoost) / Math.max(0.1, w.radius);
          w.spin.rotation.x += spinSpeed * dt;
        }
      }

      const wantFlame = !wrecked && (car.boosting || (kind === 'jet' && (input.throttle > 0.1 || airborne && car.speed > 18)) || kind === 'ufo');
      const targetFlame = car.boosting ? 1.35 : wantFlame ? (kind === 'ufo' ? 0.65 : 0.55) : 0;
      flameLevel = damp(flameLevel, targetFlame, 14, dt);
      const pulse = 0.86 + 0.14 * Math.sin(phase);
      for (const fl of built.flames) {
        const active = flameLevel > 0.04;
        fl.mesh.visible = active;
        fl.inner.visible = active;
        if (active) {
          fl.mesh.scale.set(0.85 + 0.25 * flameLevel, 0.85 + 0.25 * flameLevel, flameLevel * pulse);
          fl.inner.scale.set(0.9, 0.9, flameLevel * (0.9 + 0.1 * Math.cos(phase * 1.3)));
        }
      }
      damage.bind(car.structure);
    },
  };
}
