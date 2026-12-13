import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WALK_HEAD } from '../../../sim/world/street-dimensions.ts';
import { TOWN, type Crossing } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import type { propInstances } from './prop-instances.ts';
import type { pedestrianIndicator } from './town-crossing-paint.ts';
import { seededRandom } from '../random.ts';

const WALK = {
  ...WALK_HEAD,
  shell: 0x33393b, rim: 0x484f50, gasket: 0x14191b, black: 0x0d100e, zinc: 0x9ca4a6,
  bronze: 0x837458, alloy: 0xb0b1a7, button: 0xca790d, box: 0x203939,
  seed: 8295, segments: 12, stop: 1, walk: 2, empty: 0,
  cols: 4, rows: Math.ceil((4 + TOWN.clearSeconds) / 4), tile: 256, whiteU: 0.88, whiteV: 0.45,
  amber: '#ff7019', white: '#f8fff0', panel: '#0d1215', paint: '#c0bfac', print: '#070d13',
} as const;

type Indicator = ReturnType<typeof pedestrianIndicator>;

export function walkTiles(state: Indicator): [number, number] {
  return [state.stop ? WALK.stop : state.walk ? WALK.walk : WALK.empty,
    state.countdown ? WALK.walk + state.countdown : WALK.empty];
}

function symbol(c: CanvasRenderingContext2D, walk: boolean) {
  c.strokeStyle = c.fillStyle = walk ? WALK.white : WALK.amber;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  if (walk) {
    c.beginPath();
    c.ellipse(135, 43, 14, 17, 0, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 19;
    c.beginPath();
    c.moveTo(125, 78); c.lineTo(109, 144); c.lineTo(64, 221);
    c.moveTo(111, 142); c.lineTo(155, 170); c.lineTo(172, 221);
    c.moveTo(123, 82); c.lineTo(80, 108); c.lineTo(66, 144);
    c.moveTo(128, 84); c.lineTo(154, 114); c.lineTo(187, 124);
    c.stroke();
    c.beginPath();
    c.moveTo(124, 84); c.lineTo(114, 133); c.lineWidth = 35; c.stroke();
    return;
  }
  c.beginPath();
  c.moveTo(76, 117); c.lineTo(76, 61);
  c.bezierCurveTo(76, 44, 96, 44, 96, 61); c.lineTo(96, 110);
  for (const [x, y] of [[103, 39], [130, 53], [157, 75]] as const) {
    c.lineTo(x, 110); c.lineTo(x, y);
    c.bezierCurveTo(x, y - 16, x + 20, y - 16, x + 20, y);
    c.lineTo(x + 20, x === 157 ? 145 : 110);
  }
  c.quadraticCurveTo(178, 176, 159, 198); c.lineTo(159, 217); c.lineTo(97, 217);
  c.lineTo(97, 202); c.lineTo(50, 145); c.quadraticCurveTo(38, 120, 58, 126);
  c.lineTo(76, 146); c.closePath(); c.fill();
}

function plate(c: CanvasRenderingContext2D) {
  c.fillStyle = WALK.paint;
  c.fillRect(0, 0, 162, WALK.tile);
  c.lineWidth = 3; c.strokeStyle = WALK.print;
  c.beginPath(); c.roundRect(6, 6, 150, 244, 9); c.stroke();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const [index, text] of ['START', 'FINISH', 'WAIT'].entries()) {
    const y = 15 + 56 * index;
    c.fillStyle = WALK.panel; c.fillRect(12, y, 45, 45);
    c.save(); c.translate(12, y); c.scale(45 / WALK.tile, 45 / WALK.tile);
    symbol(c, index === 0); c.restore();
    c.fillStyle = WALK.print;
    c.font = 'bold 17px sans-serif'; c.fillText(text, 105, y + 13);
    c.font = 'bold 11px sans-serif'; c.fillText(['CHECK TRAFFIC', 'IF STARTED', 'FOR WALK'][index] ?? '', 105, y + 32, 87);
  }
  c.fillRect(10, 183, 141, 2);
  c.font = 'bold 17px sans-serif'; c.fillText('PUSH BUTTON', 81, 206);
  c.font = 'bold 15px sans-serif'; c.fillText('TO CROSS', 81, 227);
}

function walkMap() {
  const { tile, cols, rows } = WALK;
  const canvas = document.createElement('canvas');
  canvas.width = cols * tile;
  canvas.height = rows * tile;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Crossing display requires canvas');
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i <= WALK.walk + TOWN.clearSeconds + 1; i++) {
    c.save();
    c.translate(i % cols * tile, Math.floor(i / cols) * tile);
    if (i > WALK.walk + TOWN.clearSeconds) plate(c);
    else {
      c.fillStyle = WALK.panel; c.fillRect(0, 0, tile, tile);
      if (i === WALK.walk || i === WALK.stop) symbol(c, i === WALK.walk);
      if (i > WALK.walk) {
        c.font = 'bold 226px monospace';
        c.fillStyle = WALK.amber;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(i - WALK.walk), 128, 143);
      }
      c.fillStyle = '#060913aa';
      for (let j = 0; j < tile; j += 6) {
        c.fillRect(j, 0, 1.6, tile);
        c.fillRect(0, j, tile, 1.6);
      }
    }
    c.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function crossingHardware() {
  const parts: THREE.BufferGeometry[] = [];
  const rand = seededRandom(WALK.seed);
  const { tile, cols, rows, y, pitch, shell, gasket, zinc, alloy, rim, pole, depth } = WALK;
  const plaque = WALK.walk + TOWN.clearSeconds + 1;
  function fit(shape: THREE.BufferGeometry, x: number, h: number, z: number, paint: number, panel = 0) {
    const piece = shape.index ? shape.toNonIndexed() : shape;
    if (piece !== shape) shape.dispose();
    piece.translate(x, h, z);
    const uv = piece.getAttribute('uv'), pos = piece.getAttribute('position');
    const colour = new THREE.Color(paint);
    const tint = new Float32Array(3 * uv.count);
    const channel = new Float32Array(uv.count);
    const variation = 0.91 + rand() * 0.13;
    for (let i = 0; i < uv.count; i++) {
      const face = pos.getY(i);
      const edge = Math.max(0, piece.getAttribute('normal').getY(i));
      const light = panel ? 1 : variation * (0.82 + edge * 0.2 + Math.min(1, face / 0.34) * 0.14);
      tint[i * 3] = colour.r * light;
      tint[i * 3 + 1] = colour.g * light;
      tint[i * 3 + 2] = colour.b * light;
      if (panel === plaque) {
        channel[i] = -1;
        uv.setXY(i, (plaque % cols + (1 + uv.getX(i) * 160) / tile) / cols,
          1 - (Math.floor(plaque / cols) + 0.99 - uv.getY(i) * 0.98) / rows);
      } else if (panel) {
        channel[i] = panel;
      } else {
        uv.setXY(i, (plaque % cols + WALK.whiteU) / cols, 1 - (Math.floor(plaque / cols) + WALK.whiteV) / rows);
      }
    }
    piece.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    piece.setAttribute('aWalkPanel', new THREE.BufferAttribute(channel, 1));
    parts.push(piece);
  }
  const box = (w: number, h: number, d: number, radius = 0) => radius
    ? new RoundedBoxGeometry(w, h, d, 1, radius)
    : new THREE.BoxGeometry(w, h, d);
  const lathe = (radius: number, h: number, n: number = WALK.segments) => new THREE.CylinderGeometry(radius, radius, h, n);
  const cap = (radius: number, d: number, n?: number) => lathe(radius, d, n).rotateX(Math.PI / 2);
  fit(lathe(pole, 1.61), 0, 0.955, 0, zinc);
  fit(new THREE.CylinderGeometry(0.075, WALK.foot, WALK.footing, WALK.segments), 0, WALK.footing / 2, 0, 0x646963);
  fit(lathe(0.09, 0.017), 0, 0.205, 0, 0x474a48);
  fit(lathe(0.068, 0.038), 0, 0.233, 0, rim);
  for (const h of [0.948, 1.12, 1.38, 1.61, 1.706]) fit(lathe(0.061, 0.021), 0, h, 0, alloy);
  const centre = pitch / 2;
  fit(box(WALK.width, WALK.height, 0.214, 0.041), centre, y, 0, shell);
  fit(box(0.672, 0.366, 0.027, 0.012), centre, y, -0.111, rim);
  for (const dx of [-0.29, 0, 0.29]) {
    fit(box(0.015, 0.326, 0.012), centre + dx, y, -0.126, shell);
    for (const dy of [-0.146, 0.146]) fit(cap(0.008, 0.009, 6), centre + dx, y + dy, -0.133, alloy);
  }
  for (let i = -1; i <= 1; i++) fit(box(0.122, 0.008, 0.007), centre - 0.146, y + i * 0.021 - 0.08, -0.127, gasket);
  fit(box(0.072, 0.033, 0.005), centre + 0.191, y - 0.122, -0.126, WALK.bronze);
  fit(box(0.739, 0.442, 0.033, 0.014), centre, y, 0.105, gasket);
  fit(box(0.732, 0.434, 0.016, 0.007), centre, y, 0.121, rim);
  for (const index of [0, 1]) {
    const x = index * pitch;
    fit(box(0.347, 0.385, 0.012, 0.005), x, y, 0.129, WALK.black);
    const roadFace = new THREE.PlaneGeometry(0.326, 0.358);
    fit(roadFace, x, y, depth, 0xffffff, index + 1);
    for (const dx of [-0.149, 0.149]) {
      for (const dy of [-0.2, 0.2]) fit(cap(0.006, 0.009, 6), x + dx, y + dy, 0.132, alloy);
    }
  }
  fit(box(0.72, 0.012, 0.123).rotateX(0.092), centre, y + 0.21, 0.179, shell);
  for (const side of [-1, 1]) {
    fit(box(0.012, 0.35, 0.08), centre + side * 0.354, y + 0.029, 0.164, shell);
    for (const dy of [-0.125, 0.125]) fit(lathe(0.016, 0.069, 8), centre + side * 0.366, y + dy, 0.09, rim);
  }
  fit(box(0.18, 0.226, 0.087, 0.025), 0, 1.032, -0.084, WALK.box);
  fit(cap(0.072, 0.029, 20), 0, 1.04, -0.133, gasket);
  fit(cap(0.061, 0.016, 18), 0, 1.04, -0.151, alloy);
  fit(cap(0.055, 0.016, 18), 0, 1.04, -0.161, WALK.black);
  fit(cap(0.045, 0.026, 18), 0, 1.04, -0.17, WALK.button);
  fit(box(0.19, 0.3, 0.017, 0.008), 0, 1.334, -0.065, rim);
  const sidewalkInstructions = new THREE.PlaneGeometry(0.183, 0.29).rotateY(Math.PI);
  fit(sidewalkInstructions, 0, 1.334, -0.074, 0xffffff, plaque);
  for (const h of [1.2, 1.468]) fit(cap(0.006, 0.006, 6), 0, h, -0.076, WALK.bronze);
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geometry;
}

function crossingFinish() {
  const map = walkMap();
  const finish = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.74, metalness: 0.18 });
  finish.addEventListener('dispose', () => map.dispose());
  finish.customProgramCacheKey = () => 'malibu-crossing-head';
  finish.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aWalkPanel;
attribute vec2 aWalkTiles;
varying float vWalkSurface;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vWalkSurface = aWalkPanel;
if (aWalkPanel > 0.5) {
  float tile = aWalkPanel < 1.5 ? aWalkTiles.x : aWalkTiles.y;
  const vec2 sheet = vec2(${WALK.cols.toFixed(1)}, ${WALK.rows.toFixed(1)});
  vec2 origin = vec2(mod(tile, sheet.x), sheet.y - 1.0 - floor(tile / sheet.x));
  vMapUv = (origin + mix(vec2(0.045), vec2(0.955), uv)) / sheet;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vWalkSurface;`)
      .replace('#include <opaque_fragment>', `if (vWalkSurface < -0.5) {
  outgoingLight = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * 0.76;
} else if (vWalkSurface > 0.5) {
  float facing = abs(dot(normal, normalize(vViewPosition)));
  outgoingLight = outgoingLight * 0.085 + diffuseColor.rgb * (0.52 + 1.65 * smoothstep(0.08, 0.85, facing));
}
#include <opaque_fragment>`);
  };
  return finish;
}

export function crossingBatch(world: World, crossings: readonly Crossing[], loose: ReturnType<typeof propInstances>, finish: THREE.Material = crossingFinish()) {
  const geometry = crossingHardware();
  const count = crossings.length * 2;
  const mesh = new THREE.InstancedMesh(geometry, finish, count);
  mesh.name = 'Malibu walk signals';
  mesh.castShadow = mesh.receiveShadow = true;
  const tiles = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aWalkTiles', tiles);
  const rest = new THREE.Matrix4();
  crossings.forEach((point, i) => {
    for (let side = 0; side < 2; side++) {
      const owner = world.scenery.sidewalk.signals[i]?.[side];
      if (!owner) throw new Error('Missing walk signal body');
      const lateral = (owner.x - point.x) * point.nx + (owner.z - point.z) * point.nz;
      const yaw = owner.yaw - Math.sign(lateral) * Math.PI / 2;
      const row = i * 2 + side;
      mesh.setMatrixAt(row, rest.makeRotationY(yaw).setPosition(owner.x, owner.y, owner.z));
      loose.bind(owner, mesh, row);
    }
  });
  return {
    mesh,
    show(index: number, state: Indicator) {
      const [symbol, digit] = walkTiles(state);
      tiles.setXY(index * 2, symbol, digit);
      tiles.setXY(index * 2 + 1, symbol, digit);
      tiles.needsUpdate = true;
    },
  };
}
