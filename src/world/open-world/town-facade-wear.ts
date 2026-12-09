import * as THREE from 'three';
import { between, seededRandom } from '../random.ts';

const WEAR = {
  size: [256, 96],
  chip: [70, 61],
  spokes: [0.18, 0.91, 2.06, 3.62, 4.23, 5.48],
  strokeWidth: 1.45,
  chipRadius: 5,
  spokeLength: [17, 66],
  spokeBend: 5,
  branchAlong: 13,
  branchAcross: 12,
  paintWidth: 4.8,
  loosePaintWidth: 1.8,
  abrasionPasses: 280,
  letters: [
    [[28, 28], [25, 64], [53, 62]],
    [[72, 62], [62, 55], [65, 37], [78, 28], [87, 38], [85, 54], [72, 62]],
    [[97, 32], [101, 63], [114, 48], [121, 62], [132, 28]],
    [[151, 34], [186, 26]],
    [[170, 32], [164, 65]],
    [[200, 31], [195, 62]],
    [[212, 59], [216, 33], [229, 32], [236, 40], [229, 53], [212, 59]],
    [[55, 73], [112, 69], [186, 70], [221, 63]],
  ],
} as const;

type Stroke = ReadonlyArray<readonly [number, number]>;
export type FacadeWear = 'crack' | 'mark';

function stroke(context: CanvasRenderingContext2D, points: Stroke): void {
  context.beginPath();
  points.forEach(([x, y], i) => i === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
  context.stroke();
}

export function facadeWearTexture(kind: FacadeWear): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = WEAR.size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create facade wear texture');
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const random = seededRandom(kind === 'crack' ? 271 : 192);
  if (kind === 'crack') {
    const [x, y] = WEAR.chip;
    context.fillStyle = 'rgba(71,78,77,0.71)';
    context.beginPath();
    context.arc(x, y, WEAR.chipRadius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = 'rgba(190,207,204,0.79)';
    context.lineWidth = WEAR.strokeWidth;
    for (const angle of WEAR.spokes) {
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const length = between(random, ...WEAR.spokeLength);
      const middle: [number, number] = [x + dx * length * 0.48 + dy * WEAR.spokeBend, y + dy * length * 0.48 - dx * WEAR.spokeBend];
      stroke(context, [[x, y], middle, [x + dx * length, y + dy * length]]);
      stroke(context, [middle, [middle[0] + dx * WEAR.branchAlong - dy * WEAR.branchAcross, middle[1] + dy * WEAR.branchAlong + dx * WEAR.branchAcross]]);
    }
  } else {
    context.strokeStyle = 'rgba(203,199,176,0.87)';
    context.lineWidth = WEAR.paintWidth;
    for (const line of WEAR.letters) stroke(context, line);
    context.strokeStyle = 'rgba(147,158,137,0.78)';
    context.lineWidth = WEAR.loosePaintWidth;
    stroke(context, [[14, 55], [11, 67], [16, 66]]);
    stroke(context, [[181, 61], [180, 69]]);
    context.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < WEAR.abrasionPasses; i++) {
      context.fillStyle = `rgba(0,0,0,${0.3 + random() * 0.66})`;
      context.fillRect(random() * canvas.width, random() * canvas.height, 1 + random() * 3, 1);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
