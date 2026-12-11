import * as THREE from 'three';
import { between, seededRandom } from '../random.ts';

const WEAR = {
  crackSize: [256, 96],
  markSize: [512, 192],
  chip: [70, 61],
  spokes: [0.18, 0.91, 2.06, 3.62, 4.23, 5.48],
  strokeWidth: 1.45,
  chipRadius: 5,
  spokeLength: [17, 66],
  spokeBend: 5,
  branchAlong: 13,
  branchAcross: 12,
  abrasionPasses: 420,
  letters: [
    [[44, 52], [36, 134], [92, 128]],
    [[126, 132], [108, 110], [116, 68], [142, 52], [164, 72], [156, 114], [126, 132]],
    [[182, 58], [190, 130], [218, 92], [234, 128], [254, 54]],
    [[278, 66], [344, 48]],
    [[314, 60], [302, 132]],
    [[366, 58], [358, 128]],
    [[388, 124], [396, 60], [424, 56], [438, 76], [424, 106], [388, 124]],
    [[82, 152], [208, 142], [342, 146], [426, 132]],
  ],
  drips: [[44, 132, 34], [128, 132, 26], [190, 128, 42], [304, 130, 38], [392, 122, 28], [422, 132, 22]],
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
  [canvas.width, canvas.height] = kind === 'crack' ? WEAR.crackSize : WEAR.markSize;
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
    context.fillStyle = 'rgba(232,216,184,0.86)';
    context.fillRect(448, 34, 48, 66);
    context.fillStyle = 'rgba(210,74,56,0.82)';
    context.fillRect(452, 42, 40, 18);
    context.fillStyle = 'rgba(34,42,54,0.78)';
    context.fillRect(454, 66, 36, 8);
    context.fillRect(454, 78, 28, 6);
    context.fillStyle = 'rgba(42,138,154,0.82)';
    context.fillRect(10, 42, 34, 48);
    context.fillStyle = 'rgba(244,234,210,0.85)';
    context.fillRect(14, 52, 26, 12);

    context.strokeStyle = 'rgba(24,26,32,0.86)';
    context.lineWidth = 17;
    for (const line of WEAR.letters) stroke(context, line);

    const gradient = context.createLinearGradient(0, 46, 0, 148);
    gradient.addColorStop(0, 'rgba(242,182,78,0.92)');
    gradient.addColorStop(0.55, 'rgba(226,92,66,0.90)');
    gradient.addColorStop(1, 'rgba(72,158,178,0.88)');
    context.strokeStyle = gradient;
    context.lineWidth = 10.5;
    for (const line of WEAR.letters) stroke(context, line);

    context.strokeStyle = 'rgba(248,244,232,0.82)';
    context.lineWidth = 2.6;
    for (const line of WEAR.letters) stroke(context, line.map(([px, py]) => [px - 3, py - 3] as const));

    context.strokeStyle = 'rgba(226,92,66,0.72)';
    context.lineWidth = 3.2;
    for (const [dx, dy, len] of WEAR.drips) stroke(context, [[dx, dy], [dx + 1, dy + len]]);

    context.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < WEAR.abrasionPasses; i++) {
      context.fillStyle = `rgba(0,0,0,${0.22 + random() * 0.56})`;
      context.fillRect(random() * canvas.width, random() * canvas.height, 1 + random() * 4, 1 + random() * 2);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
