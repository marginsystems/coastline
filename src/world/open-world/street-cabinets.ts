import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { nearbyProps } from './prop-instances.ts';

const CASE = {
  mail: 0x214879, enamel: 0x305887, steel: 0xa5a49b, brass: 0xa78e5c, iron: 0x424a4d,
  ink: 0x101b25, green: 0x63726b, oxide: 0x645245, seed: 351, pixels: 512, rows: 4,
  vents: 7, textureSeed: 475, scratches: 640,
} as const;

function labels() {
  const canvas = document.createElement('canvas');
  canvas.width = CASE.pixels;
  canvas.height = CASE.pixels * CASE.rows;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Cabinet signage requires a canvas');
  const rand = seededRandom(CASE.textureSeed);
  const text = (label: string, y: number, size: number, shade: string, family = 'Arial') => {
    g.fillStyle = shade;
    g.font = 'bold ' + size + 'px ' + family;
    g.textAlign = 'center';
    g.fillText(label, 256, y);
  };
  const navy = '#1a3051', paper = '#e8e5d8';
  g.fillStyle = paper;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = navy;
  g.fillRect(0, 0, 512, 101);
  text('COLLECTION TIMES', 69, 40, paper);
  text('MONDAY – FRIDAY', 178, 34, navy);
  text('4 PM', 263, 76, navy);
  text('SATURDAY', 335, 34, navy);
  text('NOON', 407, 66, navy);
  text('NO SUNDAY COLLECTION', 468, 25, '#973a26');
  g.translate(0, CASE.pixels);
  g.fillStyle = navy;
  g.fillRect(0, 0, 512, 512);
  g.lineWidth = 8;
  g.strokeStyle = paper;
  g.strokeRect(55, 68, 402, 221);
  g.beginPath();
  g.moveTo(55, 68);
  g.lineTo(256, 216);
  g.lineTo(457, 68);
  g.stroke();
  text('U.S. MAIL', 397, 77, paper);
  g.fillStyle = '#b34b3a';
  g.fillRect(59, 435, 394, 14);
  g.translate(0, CASE.pixels);
  text('The Coast Times', 62, 57, '#233442', 'Georgia');
  g.fillStyle = '#27393b';
  g.fillRect(21, 80, 470, 4);
  text('MALIBU    /    LOCAL EDITION     •     75¢', 108, 19, navy);
  text('Big swell rolls in', 164, 50, '#142231', 'Georgia');
  g.fillStyle = '#a2b6bc';
  g.fillRect(22, 188, 311, 207);
  for (let i = 0; i < 120; i++) {
    g.fillStyle = i % 4 === 0 ? '#dae3e0' : '#4b7a83';
    g.fillRect(24 + rand() * 253, 264 + rand() * 125, 54, 2 + rand() * 6);
  }
  for (let x = 22; x < 487; x += 161) {
    for (let y = x < 340 ? 411 : 189; y < 495; y += 10) {
      g.fillStyle = '#455054';
      g.fillRect(x, y, 114 + rand() * 33, 5);
    }
  }
  g.translate(0, CASE.pixels);
  g.fillStyle = '#e2b452';
  g.fillRect(0, 0, 512, 138);
  text('CAUTION', 104, 82, '#392b1a');
  text('CITY LIGHTING', 231, 49, navy);
  text('SERVICE', 306, 50, navy);
  text('CB  •  217', 434, 68, '#384246');
  g.resetTransform();
  for (let i = 0; i < CASE.scratches; i++) {
    g.fillStyle = '#65503722';
    g.fillRect(rand() * 512, rand() * canvas.height, rand() * 11, 1 + rand() * 2);
  }
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 28, 28);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function paintedCase() {
  const parts: THREE.BufferGeometry[] = [];
  const rand = seededRandom(CASE.seed);
  function add(piece: THREE.BufferGeometry, color: number, x: number, y: number, z: number, label?: number) {
    const part = piece.index ? piece.toNonIndexed() : piece;
    part.translate(x, y, z);
    const pos = part.getAttribute('position'), uv = part.getAttribute('uv');
    const tint = new THREE.Color(color);
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      if (label === undefined) uv.setXY(i, 0.024, 0.994);
      else uv.setXY(i, 0.015 + 0.97 * uv.getX(i), 1 - (label + 0.985 - uv.getY(i) * 0.97) / CASE.rows);
      const shade = label !== undefined ? 1 : (0.67 + Math.min(pos.getY(i), 1) * 0.31) * (0.95 + rand() * 0.08);
      tint.clone().multiplyScalar(shade).toArray(colors, i * 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(part);
  }
  const box = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, r = 0) =>
    add(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), c, x, y, z);
  const plate = (row: number, w: number, h: number, x: number, y: number, z: number, angle = 0) =>
    add(new THREE.PlaneGeometry(w, h).rotateY(angle), 0xffffff, x, y, z, row);
  const rivet = (x: number, y: number, z: number, r = 0.009) =>
    add(new THREE.CylinderGeometry(r, r, 0.008, 6).rotateX(Math.PI / 2), CASE.steel, x, y, z);
  return { add, box, plate, rivet, finish: () => mergeGeometries(parts) };
}

export function collectionBox() {
  const { add, box, plate, rivet, finish } = paintedCase();
  box(CASE.mail, 0, 0.599, 0, 0.514, 0.928, 0.472, 0.014);
  add(new THREE.CylinderGeometry(0.239, 0.239, 0.518, 26, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), CASE.mail, 0, 1.06, 0);
  box(CASE.enamel, 0, 1.058, 0, 0.52, 0.019, 0.484);
  for (const s of [-1, 1]) {
    for (const end of [-1, 1]) {
      box(CASE.mail, s * 0.191, 0.083, end * 0.174, 0.114, 0.166, 0.107);
      box(CASE.iron, s * 0.191, 0.009, end * 0.174, 0.128, 0.018, 0.124);
    }
    plate(1, 0.32, 0.32, s * 0.258, 0.769, 0, s * Math.PI / 2);
    box(CASE.steel, s * 0.153, 0.977, 0.282, 0.02, 0.018, 0.059);
    for (const y of [0.189, 0.674, 0.794, 1.007]) rivet(s * 0.218, y, 0.251);
  }
  box(CASE.ink, 0, 0.435, 0.237, 0.474, 0.564, 0.008);
  box(CASE.mail, 0, 0.435, 0.242, 0.46, 0.55, 0.012);
  for (const y of [0.246, 0.618]) box(CASE.iron, -0.231, y, 0.25, 0.018, 0.113, 0.018);
  box(CASE.steel, 0, 0.9, 0.243, 0.467, 0.264, 0.021, 0.006);
  box(CASE.ink, 0, 0.906, 0.256, 0.402, 0.077, 0.01);
  box(CASE.iron, 0, 0.82, 0.261, 0.401, 0.035, 0.011);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.328, 10).rotateZ(Math.PI / 2), CASE.steel, 0, 0.977, 0.307);
  rivet(0.18, 0.446, 0.254, 0.022);
  box(CASE.ink, 0.18, 0.446, 0.259, 0.006, 0.021, 0.003);
  plate(0, 0.221, 0.221, 0, 0.491, 0.25);
  plate(1, 0.259, 0.259, 0, 0.782, -0.238, Math.PI);
  return finish();
}

export function newspaperBox() {
  const { box, plate, rivet, finish } = paintedCase();
  box(CASE.iron, 0, 0.036, 0, 0.44, 0.072, 0.412, 0.012);
  box(CASE.enamel, 0, 0.242, 0, 0.301, 0.379, 0.322, 0.012);
  box(CASE.enamel, 0, 0.726, 0, 0.465, 0.628, 0.38, 0.015);
  box(CASE.iron, 0, 0.682, 0.192, 0.438, 0.486, 0.018);
  box(CASE.steel, 0, 0.683, 0.2, 0.428, 0.477, 0.016);
  box(CASE.ink, 0, 0.687, 0.212, 0.393, 0.427, 0.01);
  plate(2, 0.365, 0.401, 0, 0.687, 0.218);
  box(CASE.steel, 0, 0.929, 0.222, 0.238, 0.021, 0.035);
  box(CASE.iron, 0.141, 0.986, 0.194, 0.119, 0.06, 0.02);
  box(CASE.ink, 0.145, 0.981, 0.209, 0.068, 0.01, 0.01);
  for (const s of [-1, 1]) {
    rivet(s * 0.204, 0.47, 0.212);
    rivet(s * 0.204, 0.887, 0.212);
    plate(2, 0.24, 0.26, s * 0.234, 0.738, 0, s * Math.PI / 2);
  }
  return finish();
}

export function lightCabinet() {
  const { box, plate, rivet, finish } = paintedCase();
  box(0x969087, 0, 0.078, 0, 0.86, 0.156, 0.66, 0.022);
  box(CASE.iron, 0, 0.178, 0, 0.775, 0.069, 0.56);
  box(CASE.green, 0, 0.72, 0, 0.75, 1.124, 0.55, 0.016);
  box(CASE.iron, 0, 1.252, 0, 0.772, 0.014, 0.566);
  box(0x728078, 0, 1.279, 0, 0.799, 0.042, 0.599, 0.01);
  box(CASE.iron, 0, 0.727, 0.277, 0.704, 0.988, 0.014);
  box(CASE.green, 0, 0.727, 0.286, 0.692, 0.972, 0.012);
  plate(3, 0.139, 0.14, 0, 0.94, 0.294);
  box(CASE.iron, 0.288, 0.708, 0.297, 0.039, 0.171, 0.017);
  box(CASE.steel, 0.288, 0.719, 0.313, 0.017, 0.107, 0.021);
  for (const y of [0.344, 0.737, 1.106]) box(CASE.iron, -0.356, y, 0.287, 0.029, 0.084, 0.022);
  for (const s of [-1, 1]) {
    for (let i = 0; i < CASE.vents; i++) {
      box(CASE.iron, s * 0.376, 1.152 - i * 0.029, 0, 0.009, 0.011, 0.39);
      box(CASE.green, s * 0.383, 1.163 - i * 0.029, 0, 0.019, 0.012, 0.39);
    }
    for (const y of [0.272, 1.176]) rivet(s * 0.31, y, 0.295);
  }
  return finish();
}

export function buildStreetCabinets(world: World) {
  const plan = world.scenery.sidewalk.street;
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ map: labels(), vertexColors: true, metalness: 0.26, roughness: 0.56 });
  const jobs = [
    [plan.mailboxes, collectionBox, 'Post boxes'],
    [plan.newsboxes, newspaperBox, 'Local broadsheet stands'],
    [plan.utilities, lightCabinet, 'Louvered street cabinets'],
  ] as const;
  const batches = jobs.map(([spots, model, name]) => {
    const batch = nearbyProps(world, spots, ({ x, z }) => new THREE.Color().setScalar(0.92 + Math.sin(3.82 * x + z) * 0.12));
    batch.batch(model(), paint, name).castShadow = true;
    group.add(batch.group);
    return batch;
  });
  return { group, update(x: number, z: number) { for (const batch of batches) batch.update(x, z); } };
}
