import * as THREE from 'three';
import { seededRandom } from '../random.ts';

const TIMBER = { width: 768, height: 128, marks: 1390, seed: 3401, roughness: 0.79, bump: 0.002 } as const;

export function beachTimber() {
  const board = document.createElement('canvas');
  const { width, height, marks, seed, roughness, bump } = TIMBER;
  board.width = width;
  board.height = height;
  const ctx = board.getContext('2d');
  if (!ctx) throw new Error('Beach timber needs a 2D canvas');
  const random = seededRandom(seed);
  const shade = ctx.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, '#fff6df');
  shade.addColorStop(0.06, '#ddd7cf');
  shade.addColorStop(0.35, '#f6f2ee');
  shade.addColorStop(0.96, '#dfd8ce');
  shade.addColorStop(1, '#827467');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < marks; i++) {
    const y = random() * height, x = random() * (width + 260) - 260;
    const length = 4 + 362 * random() ** 2;
    ctx.strokeStyle = random() < 0.45 ? '#532d111c' : '#fffdee68';
    ctx.lineWidth = random() * 1.7 + 0.3;
    ctx.beginPath();
    for (let j = 0; j <= 16; j++) {
      const t = x + j * length / 16;
      const warp = 0.7 * (y - 76) * Math.exp(-(((t - 257) / 60) ** 2 + ((y - 76) / 24) ** 2));
      ctx.lineTo(t, y + warp + 2 * Math.sin(t * 0.018 + y * 0.1));
    }
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(board);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: bump, roughness });
}

const PANEL = { width: 768, height: 376, grit: 6700, seed: 3189, title: 84, available: 651 } as const;

export function beachSignFace(title: string, subtitle: string, background: string, access = false) {
  const board = document.createElement('canvas');
  const { width, height } = PANEL;
  board.width = width;
  board.height = height;
  const ctx = board.getContext('2d');
  if (!ctx) throw new Error('Beach signs need a 2D surface');
  const r = seededRandom(PANEL.seed + title.length);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = i % 2 ? '#fffddb0c' : '#16160813';
    ctx.fillRect(r() * width - 100, r() * height, 18 + r() * 220, 1 + r());
  }
  ctx.fillStyle = '#00000048';
  for (let y = height / 4; y < height; y += height / 4) ctx.fillRect(0, y, width, 2);
  ctx.strokeStyle = '#ebdcaf';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(23, 21, width - 46, height - 42, 12);
  ctx.stroke();
  const mid = width / 2;
  ctx.fillStyle = '#efb260';
  ctx.beginPath();
  ctx.arc(mid, 94, 47, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 5;
  for (const y of [101, 114]) {
    ctx.beginPath();
    for (let i = -86; i <= 86; i++) ctx.lineTo(mid + i, y + Math.sin(i * 0.075) * 3);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff4d6';
  const face = access ? 'Arial' : 'Georgia, serif';
  ctx.font = `bold ${PANEL.title}px ${face}`;
  const size = PANEL.title * Math.min(1, PANEL.available / ctx.measureText(title).width);
  ctx.font = `bold ${size}px ${face}`;
  ctx.fillText(title, mid, 191);
  ctx.fillStyle = '#edd497';
  ctx.font = 'bold 34px Arial';
  ctx.fillText(subtitle, mid, 281);
  for (const side of [-1, 1]) {
    ctx.fillRect(mid + side * 262 - 42, 279, 84, 3);
    for (const y of [49, height - 49]) {
      const x = mid + side * 332;
      ctx.fillStyle = '#1c1b1678';
      ctx.fillRect(x - 5, y, 10, 18);
      ctx.fillStyle = '#cec4a6';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (let i = 0; i < PANEL.grit; i++) {
    const drift = r() ** 2 * height / 2;
    ctx.fillStyle = i % 3 ? '#f6e7d23a' : '#2e241f57';
    ctx.fillRect(r() * width, r() < 0.5 ? drift : height - drift, 1 + r() * 4, 1 + r());
  }
  const map = new THREE.CanvasTexture(board);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.001, roughness: 0.77 });
}
