import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';
import { shoreAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { thinLines } from '../coast/thin-line.ts';
import { seededRandom } from '../random.ts';
import type { BeachTowel } from './coastal-people.ts';
import { boatModel, gullBody, gullWing, propPlane } from './coastal-models.ts';

const LIFE = {
  gullsPerFlock: [3, 4, 5, 3],
  gullReach: [112, 178],
  gullHeight: [8, 19],
  circuit: [23, 36],
  gullsAtNight: 1,
  callDistance: 92,
  callGap: [18, 38],
  callVolume: 0.19,
  callRate: [0.94, 1.08],
  fleet: [[-370, 151, 0, 3.5], [38, 229, 1, 2.1], [155, 117, 0, 3.9], [305, 280, 1, 2.3], [485, 160, 1, 2.7], [905, 148, 0, 3.8]],
  boatDrift: [25, 55],
  boatReach: [410, 680],
  boatLift: 0.13,
  wakeTint: 0x9eb8b9,
  aircraft: { height: 129, seaZ: 675, metresPerSecond: 37, startsAt: -220, length: 2610, repeat: 139, reach: 740, bannerLength: 22, bannerHeight: 4.2, trail: 27 },
  towelReach: [62, 108],
  towelSize: [0.87, 0.022, 1.75],
  towelDay: 0.33,
  towelRain: 0.6,
} as const;

interface Gull {
  readonly x: number; readonly z: number; readonly height: number; readonly period: number;
  readonly phase: number; readonly span: number; readonly depth: number; readonly size: number; readonly juvenile: boolean;
}

export interface GullCall { readonly volume: number; readonly rate: number; readonly pan: number }

function bannerMesh(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 80;
  const draw = canvas.getContext('2d');
  if (draw) {
    draw.fillStyle = '#d7d2be';
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.fillStyle = '#58615c';
    draw.fillRect(4, 5, 377, 8);
    draw.fillRect(4, 68, 377, 7);
    draw.font = 'bold 42px sans-serif';
    draw.textAlign = 'center';
    draw.textBaseline = 'middle';
    draw.fillText('RAINLINE FM', 192, 42);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const { bannerLength, bannerHeight, trail } = LIFE.aircraft;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(bannerLength, bannerHeight, 12, 1).rotateY(Math.PI / 2),
    new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.92 }));
  mesh.position.set(0, -1.8, -trail);
  return mesh;
}

function stripedTowel(): THREE.BufferGeometry {
  const mesh = new THREE.BoxGeometry(...LIFE.towelSize);
  const position = mesh.getAttribute('position'), uv = mesh.getAttribute('uv');
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / LIFE.towelSize[0] + 0.5, position.getZ(i) / LIFE.towelSize[2] + 0.5);
  return mesh;
}

export function coastalBatch(name: string, geometry: THREE.BufferGeometry, count: number, finish: THREE.Material, coloured: boolean): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, finish, count);
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;
  if (coloured) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}

export function buildCoastalLife(world: World, sea: number, towels: readonly BeachTowel[]) {
  const group = new THREE.Group();
  group.name = 'Malibu coastal activity';
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79, side: THREE.DoubleSide });
  const colouredMaterial = material.clone();
  const planeMaterial = material.clone();
  const make = (name: string, geometry: THREE.BufferGeometry, count: number, finish: THREE.Material = material, coloured = false): THREE.InstancedMesh => {
    const mesh = coastalBatch(name, geometry, count, finish, coloured);
    group.add(mesh);
    return mesh;
  };
  const random = seededRandom(world.map.seed ^ 0x935d);
  const gulls: Gull[] = (world.map.shoreBays ?? []).flatMap(([x, reach], bay) =>
    Array.from({ length: LIFE.gullsPerFlock[bay] ?? LIFE.gullsPerFlock[0] }, (_, index) => ({
      x: x + (random() - 0.5) * reach * 0.52, z: shoreAt(world.map, x) - reach * 0.13 + random() * 25,
      height: lerp(...LIFE.gullHeight, random()), period: lerp(...LIFE.circuit, random()), phase: random() * Math.PI * 2,
      span: 18 + random() * 33, depth: 11 + random() * 15, size: 0.87 + random() * 0.25, juvenile: index > 0 && random() < 0.27,
    })));
  const bodies = make('Western gulls', gullBody(), gulls.length, colouredMaterial, true);
  const right = make('Gull right wings', gullWing(1), gulls.length), left = make('Gull left wings', gullWing(-1), gulls.length);
  const boats = [make('Offshore cabin boats', boatModel(false), LIFE.fleet.length, colouredMaterial, true), make('Offshore sailing boats', boatModel(true), LIFE.fleet.length, colouredMaterial, true)];
  const wakeMaterial = new THREE.MeshBasicMaterial({ color: LIFE.wakeTint, transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  wakeMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWake;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWake = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWake;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float split = abs(vWake.x - 0.5);
float width = vWake.y * 0.34 + 0.035;
float line = 1.0 - smoothstep(0.014, 0.069, abs(split - width));
float broken = 0.66 + 0.34 * sin(vWake.y * 43.0 + sin(vWake.x * 86.0));
diffuseColor.a *= line * broken * smoothstep(0.0, 0.09, vWake.y) * (1.0 - smoothstep(0.53, 1.0, vWake.y));`);
  };
  const wakes = make('Cabin boat wakes', new THREE.PlaneGeometry(14, 32).rotateX(-Math.PI / 2), LIFE.fleet.length, wakeMaterial);
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.97 });
  cloth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTowel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTowel = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTowel;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float endBand = smoothstep(0.035, 0.05, abs(vTowel.y - 0.5)) - smoothstep(0.35, 0.38, abs(vTowel.y - 0.5));
float hems = smoothstep(0.42, 0.46, abs(vTowel.y - 0.5));
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.58 + 0.26, min(0.83, hems + endBand * 0.08));
diffuseColor.rgb *= 0.96 + 0.045 * sin(vTowel.x * 148.0) * sin(vTowel.y * 183.0);`);
  };
  const towelsMesh = make('Striped beach towels', stripedTowel(), towels.length, cloth, true);
  const plane = new THREE.Group();
  const planeModel = new THREE.Mesh(propPlane(), planeMaterial);
  const banner = bannerMesh();
  const { trail, bannerLength, bannerHeight } = LIFE.aircraft;
  const hem = -trail + bannerLength / 2;
  const tow = thinLines([
    { from: [0, 0, -3.69], to: [0, -0.88, hem + 2.7], width: 0.027 },
    { from: [0, -0.88, hem + 2.7], to: [0, -1.8 + bannerHeight / 2, hem], width: 0.027 },
    { from: [0, -0.88, hem + 2.7], to: [0, -1.8 - bannerHeight / 2, hem], width: 0.027 },
  ], [0.42, 0.42, 0.38]);
  plane.add(planeModel, banner, tow.mesh);
  plane.traverse((node) => node.layers.set(UNREFLECTED_LAYER));
  plane.name = 'Coastal high-wing prop plane';
  group.add(plane);
  const fleet = LIFE.fleet.map(([x, water, style, speed], index) => ({
    x, water, style, speed, phase: random() * Math.PI * 2, span: lerp(...LIFE.boatDrift, random()), tint: index % 2 === 0 ? 0xffffff : 0xeee0d0,
  }));
  const scratch = new THREE.Object3D(), wing = new THREE.Matrix4(), body = new THREE.Matrix4(), tint = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0), towelNormal = new THREE.Vector3(), towelYaw = new THREE.Quaternion();
  const batches = [bodies, left, right, ...boats, towelsMesh, wakes];
  const dynamicBatches = [bodies, left, right, ...boats, wakes];
  let callX = 0, callZ = 0, nextCall = 0, distance = Number.POSITIVE_INFINITY;
  let lastTowelX = Infinity, lastTowelZ = Infinity, lastTowelTier = -1, lastTowelAllowed = false;
  const uploadColor = (mesh: THREE.InstancedMesh): void => {
    if (!mesh.visible || !mesh.instanceColor) return;
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
    mesh.instanceColor.needsUpdate = true;
  };
  const updateCounts = (towelsDirty: boolean): void => {
    for (const mesh of dynamicBatches) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    uploadColor(bodies);
    for (const mesh of boats) uploadColor(mesh);
    if (towelsDirty) {
      towelsMesh.visible = towelsMesh.count > 0;
      if (towelsMesh.visible) {
        towelsMesh.instanceMatrix.clearUpdateRanges();
        towelsMesh.instanceMatrix.addUpdateRange(0, towelsMesh.count * 16);
        towelsMesh.instanceMatrix.needsUpdate = true;
        uploadColor(towelsMesh);
      }
    }
  };

  return {
    group,
    overlays: [...batches, planeModel, banner, tow.mesh],
    update(px: number, pz: number, seconds: number, detail: number, day: number, rain: number, width: number, height: number) {
      for (const mesh of dynamicBatches) mesh.count = 0;
      distance = Number.POSITIVE_INFINITY;
      const tier = detail >= 70 ? 1 : 0;
      for (const [index, gull] of gulls.entries()) {
        if ((day < 0.16 || rain > 0.89) && index % (LIFE.gullsAtNight + 3) !== 0) continue;
        const phase = seconds * Math.PI * 2 / gull.period + gull.phase;
        const gx = gull.x + Math.cos(phase) * gull.span, gz = gull.z + Math.sin(phase) * gull.depth;
        const d = Math.hypot(gx - px, gz - pz);
        if (d > LIFE.gullReach[tier]) continue;
        if (d < distance) { callX = gx; callZ = gz; distance = d; }
        const yaw = Math.atan2(-Math.sin(phase) * gull.span, Math.cos(phase) * gull.depth);
        const flap = smoothstep(0.13, 0.66, Math.sin(seconds * 0.83 + gull.phase)) * Math.sin(seconds * 13.6 + gull.phase) * 0.68;
        scratch.position.set(gx, gull.height + Math.sin(phase * 2) * 1.18, gz);
        scratch.rotation.set(Math.cos(phase * 2) * 0.086, yaw, -0.22, 'YXZ');
        scratch.scale.setScalar(gull.size);
        scratch.updateMatrix();
        body.copy(scratch.matrix);
        bodies.setMatrixAt(bodies.count, body);
        bodies.setColorAt(bodies.count++, tint.setHex(gull.juvenile ? 0xb5a393 : 0xffffff));
        for (const [side, mesh] of [[-1, left], [1, right]] as const) {
          wing.makeRotationZ(side * (flap + 0.073)).premultiply(body);
          mesh.setMatrixAt(mesh.count++, wing);
        }
      }
      for (const entry of fleet) {
        const phase = seconds * entry.speed / entry.span + entry.phase;
        const x = entry.x + Math.sin(phase) * entry.span;
        const z = shoreAt(world.map, entry.x) + entry.water + Math.cos(phase) * 15;
        if ((x - px) ** 2 + (z - pz) ** 2 > LIFE.boatReach[tier] ** 2) continue;
        const yaw = Math.atan2(Math.cos(phase) * entry.span, -Math.sin(phase) * 15);
        scratch.position.set(x, sea + 0.08 + Math.sin(seconds * 1.18 + entry.phase) * LIFE.boatLift, z);
        scratch.rotation.set(Math.cos(seconds * 0.93 + entry.phase) * 0.032, yaw, Math.sin(seconds * 1.08 + entry.phase) * 0.057 + entry.style * 0.11, 'YXZ');
        scratch.scale.setScalar(1);
        scratch.updateMatrix();
        const model = boats[entry.style];
        if (model) {
          model.setMatrixAt(model.count, scratch.matrix);
          model.setColorAt(model.count++, tint.setHex(entry.tint));
        }
        if (entry.style === 0) {
          scratch.position.set(x - Math.sin(yaw) * 19, sea + 0.075, z - Math.cos(yaw) * 19);
          scratch.rotation.set(0, yaw, 0);
          scratch.updateMatrix();
          wakes.setMatrixAt(wakes.count++, scratch.matrix);
        }
      }
      const towelAllowed = day >= LIFE.towelDay && rain <= LIFE.towelRain;
      const towelsDirty = px !== lastTowelX || pz !== lastTowelZ || tier !== lastTowelTier || towelAllowed !== lastTowelAllowed;
      if (towelsDirty) {
        towelsMesh.count = 0;
        if (towelAllowed) for (const towel of towels) {
          if ((towel.x - px) ** 2 + (towel.z - pz) ** 2 >= LIFE.towelReach[tier] ** 2) continue;
          scratch.position.set(towel.x, towel.y + 0.041, towel.z);
          towelNormal.set(-towel.gradeX, 1, -towel.gradeZ).normalize();
          scratch.quaternion.setFromUnitVectors(up, towelNormal).multiply(towelYaw.setFromAxisAngle(up, towel.yaw));
          scratch.scale.setScalar(1);
          scratch.updateMatrix();
          towelsMesh.setMatrixAt(towelsMesh.count, scratch.matrix);
          towelsMesh.setColorAt(towelsMesh.count++, tint.setHex(towel.tint));
        }
        lastTowelX = px;
        lastTowelZ = pz;
        lastTowelTier = tier;
        lastTowelAllowed = towelAllowed;
      }
      const a = LIFE.aircraft, loop = Math.floor(seconds / a.repeat), t = seconds % a.repeat;
      const heading = loop % 2 === 0 ? 1 : -1;
      const flightX = a.startsAt + (heading > 0 ? t * a.metresPerSecond : a.length - t * a.metresPerSecond);
      plane.visible = rain < 0.84 && t * a.metresPerSecond < a.length
        && (px - flightX) ** 2 + (pz - a.seaZ) ** 2 < a.reach ** 2;
      if (plane.visible) {
        plane.position.set(flightX, a.height + Math.sin(t * 0.078) * 7, a.seaZ + Math.sin(t * 0.048) * 37);
        plane.rotation.set(0.017 * Math.sin(t * 0.42), heading * Math.PI / 2, 0.032 * Math.cos(t * 0.58), 'YXZ');
        banner.visible = tow.mesh.visible = loop % 3 === 0 && day > 0.39;
        if (tow.mesh.visible) tow.setViewport(width, height);
        banner.rotation.x = Math.sin(t * 5.1) * 0.12;
      }
      updateCounts(towelsDirty);
    },
    gullCall(seconds: number, x: number, z: number, rightX: number, rightZ: number, rain: number): GullCall | null {
      if (seconds < nextCall || distance >= LIFE.callDistance || rain > 0.82) return null;
      nextCall = seconds + lerp(...LIFE.callGap, random());
      const pan = clamp(((callX - x) * rightX + (callZ - z) * rightZ) / LIFE.callDistance, -0.85, 0.85);
      return { volume: LIFE.callVolume * (1 - smoothstep(9, LIFE.callDistance, distance)) * (1 - rain * 0.7),
        rate: lerp(...LIFE.callRate, random()), pan };
    },
    dispose() {
      for (const batch of batches) {
        batch.geometry.dispose();
        batch.dispose();
      }
      planeModel.geometry.dispose();
      banner.geometry.dispose();
      tow.mesh.geometry.dispose();
      if (tow.mesh.material instanceof THREE.Material) tow.mesh.material.dispose();
      material.dispose();
      colouredMaterial.dispose();
      planeMaterial.dispose();
      wakeMaterial.dispose();
      cloth.dispose();
      if (banner.material instanceof THREE.MeshStandardMaterial) {
        banner.material.map?.dispose();
        banner.material.dispose();
      }
    },
  };
}
