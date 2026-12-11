import * as THREE from 'three';
import { between, seededRandom } from '../random.ts';

const WEAR = {
  crackSize: [256, 96],
  markSize: [512, 192],
  muralSize: [768, 320],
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
export type FacadeWear = 'crack' | 'mark' | 'mural';

function stroke(context: CanvasRenderingContext2D, points: Stroke): void {
  context.beginPath();
  points.forEach(([x, y], i) => i === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
  context.stroke();
}

function paintCoastalMural(context: CanvasRenderingContext2D, width: number, height: number, random: () => number): void {
  const sky = context.createLinearGradient(0, 14, 0, height - 14);
  sky.addColorStop(0, 'rgba(238,224,196,0.92)');
  sky.addColorStop(0.56, 'rgba(236,198,154,0.92)');
  sky.addColorStop(1, 'rgba(226,214,192,0.92)');
  context.fillStyle = sky;
  context.fillRect(10, 10, width - 20, height - 20);

  context.strokeStyle = 'rgba(28,62,88,0.88)';
  context.lineWidth = 8;
  context.strokeRect(18, 18, width - 36, height - 36);
  context.strokeStyle = 'rgba(188,78,52,0.82)';
  context.lineWidth = 3;
  context.strokeRect(28, 28, width - 56, height - 56);

  const sun = context.createRadialGradient(width * 0.5, 138, 16, width * 0.5, 138, 96);
  sun.addColorStop(0, 'rgba(244,194,94,0.92)');
  sun.addColorStop(0.68, 'rgba(216,104,64,0.88)');
  sun.addColorStop(1, 'rgba(216,104,64,0)');
  context.fillStyle = sun;
  context.beginPath();
  context.arc(width * 0.5, 138, 96, 0, Math.PI * 2);
  context.fill();

  const drawWave = (yBase: number, amp: number, colour: string): void => {
    context.fillStyle = colour;
    context.beginPath();
    context.moveTo(32, height - 32);
    for (let x = 32; x <= width - 32; x += 12) {
      const t = (x - 32) / (width - 64);
      const y = yBase + Math.sin(t * Math.PI * 4.5) * amp + Math.cos(t * Math.PI * 2.2) * (amp * 0.45);
      context.lineTo(x, y);
    }
    context.lineTo(width - 32, height - 32);
    context.closePath();
    context.fill();
  };
  drawWave(214, 11, 'rgba(38,108,128,0.88)');
  drawWave(234, 9, 'rgba(56,144,156,0.86)');
  drawWave(256, 7, 'rgba(232,226,208,0.82)');

  const drawPalm = (px: number, dir: number): void => {
    context.strokeStyle = 'rgba(26,48,64,0.86)';
    context.lineWidth = 7;
    context.beginPath();
    context.moveTo(px, height - 34);
    context.quadraticCurveTo(px + dir * 22, 166, px + dir * 10, 96);
    context.stroke();
    const cx = px + dir * 10;
    const cy = 96;
    context.lineWidth = 4;
    for (const [dx, dy] of [[-44, -8], [-38, 16], [-18, -28], [16, -26], [42, -10], [38, 18]] as const) {
      context.beginPath();
      context.moveTo(cx, cy);
      context.quadraticCurveTo(cx + dx * 0.55, cy + dy * 0.4 - 10, cx + dx, cy + dy);
      context.stroke();
    }
  };
  drawPalm(96, 1);
  drawPalm(width - 96, -1);

  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '900 72px Georgia, serif';
  context.fillStyle = 'rgba(24,44,62,0.88)';
  context.fillText('MALIBU COAST', width * 0.5 + 3, 126 + 3);
  context.fillStyle = 'rgba(248,240,222,0.95)';
  context.fillText('MALIBU COAST', width * 0.5, 126);
  context.strokeStyle = 'rgba(28,62,88,0.75)';
  context.lineWidth = 2;
  context.strokeText('MALIBU COAST', width * 0.5, 126);

  context.fillStyle = 'rgba(26,52,72,0.90)';
  context.fillRect(width * 0.5 - 196, 166, 392, 30);
  context.fillStyle = 'rgba(246,236,214,0.94)';
  context.font = '800 18px Arial, sans-serif';
  context.fillText('PACIFIC COAST HWY  ·  EST. 1938', width * 0.5, 182);

  context.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 620; i++) {
    context.fillStyle = `rgba(0,0,0,${0.14 + random() * 0.38})`;
    context.fillRect(random() * width, random() * height, 2 + random() * 8, 1 + random() * 3);
  }
  context.globalCompositeOperation = 'source-over';
}

export function facadeWearTexture(kind: FacadeWear): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = kind === 'crack' ? WEAR.crackSize : kind === 'mural' ? WEAR.muralSize : WEAR.markSize;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create facade wear texture');
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const random = seededRandom(kind === 'crack' ? 271 : kind === 'mural' ? 509 : 192);
  if (kind === 'mural') {
    paintCoastalMural(context, canvas.width, canvas.height, random);
  } else if (kind === 'crack') {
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
