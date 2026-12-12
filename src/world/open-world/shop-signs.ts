import { FACADE } from '../../../sim/world/building-facade.ts';
import { seededRandom } from '../random.ts';
import * as THREE from 'three';
import { SHOP_CATALOG, SHOP_SIGN_NAMES, SHOP_TYPES, type ShopSpec, type ShopType, type SignFont } from '../../../sim/world/shop-catalog.ts';

export const SHOP_SIGN = {
  cellWidth: 896,
  cellHeight: 128,
  columns: 4,
  inset: 22,
  rule: 3,
  aspect: 7,
  plaquesPerCell: 3,
  plaqueScale: 2,
  firstHouse: 1201,
  bladeCell: 256,
  bladeColumns: 4,
  emissive: 0.48,
} as const;

const FONTS: Record<SignFont, { readonly face: string; readonly weight: string; readonly scale: number; readonly upper: boolean }> = {
  serif: { face: 'Georgia, "Times New Roman", serif', weight: 'bold', scale: 0.4, upper: false },
  sans: { face: '"Helvetica Neue", Helvetica, Arial, sans-serif', weight: 'bold', scale: 0.38, upper: true },
  script: { face: '"Snell Roundhand", "Brush Script MT", "Segoe Script", cursive', weight: 'bold', scale: 0.48, upper: false },
  slab: { face: 'Rockwell, "Roboto Slab", "Courier New", serif', weight: 'bold', scale: 0.4, upper: true },
  condensed: { face: '"Arial Narrow", "Avenir Next Condensed", Impact, sans-serif', weight: 'bold', scale: 0.46, upper: true },
};

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

const ADDRESS = {
  across: SHOP_SIGN.plaquesPerCell * SHOP_SIGN.plaqueScale,
  count: SHOP_SIGN.plaquesPerCell * SHOP_SIGN.plaqueScale ** 2,
} as const;

export const signRows = (homes = 0): number => Math.ceil((SHOP_SIGN_NAMES.length + homes / ADDRESS.count) / SHOP_SIGN.columns);

export function addressCell(index: number): number {
  return SHOP_SIGN_NAMES.length + index + 1;
}

export function addressTile(index: number) {
  const { columns, cellWidth, cellHeight, plaqueScale } = SHOP_SIGN;
  const cell = SHOP_SIGN_NAMES.length + Math.floor(index / ADDRESS.count);
  const width = cellWidth / ADDRESS.across, height = cellHeight / plaqueScale;
  const x = (cell % columns) * cellWidth + (index % ADDRESS.across) * width;
  const y = Math.floor(cell / columns) * cellHeight + Math.floor(index % ADDRESS.count / ADDRESS.across) * height;
  return { x, y, width, height };
}

function paintAddress(paint: CanvasRenderingContext2D, index: number): void {
  const { firstHouse, cellHeight, plaqueScale } = SHOP_SIGN;
  const rect = addressTile(TRADE_TILES + index);
  const width = rect.width * plaqueScale;
  const x = 0, y = 0;
  paint.save();
  paint.translate(rect.x, rect.y);
  paint.scale(1 / plaqueScale, 1 / plaqueScale);
  paint.fillStyle = '#10232b';
  paint.fillRect(x, y, width, cellHeight);
  paint.strokeStyle = '#ceaf70';
  paint.lineWidth = 3;
  paint.strokeRect(x + 8, y + 8, width - 16, cellHeight - 16);
  paint.fillStyle = '#ffedc1';
  paint.font = 'bold 87px Georgia, serif';
  paint.textAlign = 'center';
  paint.textBaseline = 'middle';
  paint.fillText(String(firstHouse + index), x + width / 2, y + cellHeight / 2);
  for (const offset of [21, width - 21]) {
    paint.beginPath();
    paint.arc(x + offset, y + cellHeight / 2, 4, 0, Math.PI * 2);
    paint.fill();
  }
  paint.restore();
}

export function signSize(available: number, height: number): readonly [number, number] {
  const width = Math.min(available, height * SHOP_SIGN.aspect);
  return [width, width / SHOP_SIGN.aspect];
}

function paintName(paint: CanvasRenderingContext2D, left: number, top: number, name: string, spec: ShopSpec): void {
  const { cellWidth: width, cellHeight: height, inset, rule } = SHOP_SIGN;
  const font = FONTS[spec.font];
  paint.fillStyle = css(spec.fascia);
  paint.fillRect(left, top, width, height);
  paint.strokeStyle = css(spec.ink);
  paint.globalAlpha = 0.55;
  paint.lineWidth = rule;
  paint.strokeRect(left + inset / 2, top + inset / 3, width - inset, height - inset * 2 / 3);
  paint.globalAlpha = 1;
  paint.fillStyle = css(spec.ink);
  paint.textAlign = 'center';
  paint.textBaseline = 'alphabetic';
  const title = font.upper ? name.toUpperCase() : name;
  const start = height * font.scale * 1.24;
  paint.font = `${font.weight} ${start}px ${font.face}`;
  const size = start * Math.min(1, (width - inset * 3) / Math.max(1, paint.measureText(title).width));
  paint.font = `${font.weight} ${size}px ${font.face}`;
  paint.fillText(title, left + width / 2, top + height * 0.59);
  paint.font = `bold ${Math.round(height * 0.155)}px "Helvetica Neue", Arial, sans-serif`;
  paint.fillText(spec.trade, left + width / 2, top + height * 0.84);
}

const TRADE_LABELS = ['DING REPAIR', 'FRESH DAILY', 'OPEN DAILY', 'LOCAL GOODS', 'VINYL & TAPES'] as const;
export const TRADE_TILES = FACADE.dock.maxBays + TRADE_LABELS.length;
export function tradeTile(type: ShopType): number {
  const label = type === 'surf' ? 0 : type === 'bakery' || type === 'cafe' ? 1 : type === 'boutique' || type === 'florist' ? 3 : type === 'records' ? 4 : 2;
  return addressCell(FACADE.dock.maxBays + label);
}

function paintTrade(paint: CanvasRenderingContext2D, index: number): void {
  const random = seededRandom(index + 91);
  const { x, y, width: w, height: h } = addressTile(index);
  const freight = index < FACADE.dock.maxBays;
  const label = freight ? `BAY 0${index + 1}` : TRADE_LABELS[index - FACADE.dock.maxBays] ?? '';
  paint.save();
  paint.translate(x, y);
  paint.fillStyle = freight ? '#d1bb84' : '#153432';
  paint.fillRect(0, 0, w, h);
  paint.fillStyle = freight ? '#302b23' : '#f3e4c6';
  paint.strokeStyle = paint.fillStyle;
  paint.lineWidth = 1.75;
  paint.strokeRect(4, 4, w - 8, h - 8);
  paint.textBaseline = 'middle';
  paint.textAlign = 'center';
  paint.font = freight ? 'bold 34px sans-serif' : 'bold 21px sans-serif';
  paint.fillText(label, w / 2, h * 0.41, w - 26);
  paint.font = 'bold 10px sans-serif';
  paint.fillText(freight ? 'KEEP CLEAR' : 'M A L I B U', w / 2, h * 0.76);
  for (const u of [10, w - 10]) for (const v of [10, h - 10]) {
    paint.fillStyle = '#45372d';
    paint.fillRect(u - 2, v - 2, 4, 4);
    paint.fillStyle = '#bfac84';
    paint.fillRect(u - 1.5, v - 2, 3, 2);
  }
  paint.fillStyle = '#765941';
  for (let i = 0; i < 420; i++) {
    paint.globalAlpha = 0.33 * random();
    paint.fillRect(random() * (w - 4), random() * (h - 3), 0.8 + 2.7 * random(), 0.35 + random());
  }
  paint.restore();
}

export function shopSignMaterial(homes = 0): THREE.MeshStandardMaterial {
  const { cellWidth, cellHeight, columns } = SHOP_SIGN;
  const rows = signRows(homes + TRADE_TILES);
  const sheet = document.createElement('canvas');
  sheet.width = cellWidth * columns;
  sheet.height = cellHeight * rows;
  const paint = sheet.getContext('2d');
  if (paint) {
    let index = 0;
    for (const type of SHOP_TYPES) {
      for (const name of SHOP_CATALOG[type].names) {
        paintName(paint, (index % columns) * cellWidth, Math.floor(index / columns) * cellHeight, name, SHOP_CATALOG[type]);
        index++;
      }
    }
    for (let i = 0; i < TRADE_TILES; i++) paintTrade(paint, i);
    for (let i = 0; i < homes; i++) paintAddress(paint, i);
  }
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const sign = new THREE.MeshStandardMaterial({ map, roughness: 0.6, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: SHOP_SIGN.emissive });
  sign.customProgramCacheKey = () => `malibu-shop-fascia-sign-${rows}`;
  sign.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  float signCell = floor(length(instanceMatrix[2].xyz) + 0.5) - 1.0;
  float signU = mix(0.005, 0.995, uv.x);
  float signV = mix(0.005, 0.995, uv.y);
  float address = signCell - ${SHOP_SIGN_NAMES.length.toFixed(1)};
  if (address >= 0.0) {
    const float count = ${ADDRESS.count.toFixed(1)};
    const float across = ${ADDRESS.across.toFixed(1)};
    signU = (signU + mod(address, across)) / across;
    signV = 1.0 - (1.0 - signV + floor(mod(address, count) / across)) / ${SHOP_SIGN.plaqueScale.toFixed(1)};
    signCell = ${SHOP_SIGN_NAMES.length.toFixed(1)} + floor(address / count);
  }
  float signColumn = mod(signCell, ${columns.toFixed(1)});
  float signRow = floor(signCell / ${columns.toFixed(1)});
  vMapUv = vec2((signColumn + signU) / ${columns.toFixed(1)}, 1.0 - (signRow + 1.0 - signV) / ${rows.toFixed(1)});
  vEmissiveMapUv = vMapUv;
#endif`);
  };
  return sign;
}

function drawIcon(paint: CanvasRenderingContext2D, type: ShopType, size: number): void {
  const s = size;
  paint.beginPath();
  switch (type) {
    case 'bakery':
      paint.ellipse(0, 0, s * 0.3, s * 0.17, 0, 0, Math.PI * 2);
      paint.fill();
      paint.globalCompositeOperation = 'destination-out';
      for (const at of [-0.14, 0, 0.14]) paint.fillRect(s * at - s * 0.015, -s * 0.12, s * 0.03, s * 0.2);
      paint.globalCompositeOperation = 'source-over';
      return;
    case 'surf':
      paint.ellipse(0, 0, s * 0.09, s * 0.36, 0.35, 0, Math.PI * 2);
      paint.fill();
      return;
    case 'florist':
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2;
        paint.moveTo(Math.cos(a) * s * 0.15 + s * 0.1, Math.sin(a) * s * 0.15);
        paint.arc(Math.cos(a) * s * 0.15, Math.sin(a) * s * 0.15, s * 0.1, 0, Math.PI * 2);
      }
      paint.fill();
      return;
    case 'books':
      paint.moveTo(-s * 0.3, -s * 0.18); paint.lineTo(0, -s * 0.1); paint.lineTo(s * 0.3, -s * 0.18);
      paint.lineTo(s * 0.3, s * 0.2); paint.lineTo(0, s * 0.27); paint.lineTo(-s * 0.3, s * 0.2);
      paint.fill();
      return;
    case 'pharmacy':
      paint.fillRect(-s * 0.08, -s * 0.28, s * 0.16, s * 0.56);
      paint.fillRect(-s * 0.28, -s * 0.08, s * 0.56, s * 0.16);
      return;
    case 'hardware':
      paint.save(); paint.rotate(-0.6);
      paint.fillRect(-s * 0.035, -s * 0.12, s * 0.07, s * 0.42);
      paint.fillRect(-s * 0.16, -s * 0.2, s * 0.32, s * 0.1);
      paint.restore();
      return;
    case 'boutique':
      paint.lineWidth = s * 0.04;
      paint.moveTo(-s * 0.3, s * 0.15); paint.lineTo(0, -s * 0.08); paint.lineTo(s * 0.3, s * 0.15); paint.closePath();
      paint.moveTo(0, -s * 0.08); paint.arc(0, -s * 0.16, s * 0.07, Math.PI / 2, Math.PI * 1.9, true);
      paint.stroke();
      return;
    case 'cafe':
      paint.fillRect(-s * 0.18, -s * 0.05, s * 0.3, s * 0.26);
      paint.lineWidth = s * 0.04;
      paint.arc(s * 0.14, s * 0.08, s * 0.07, -Math.PI / 2, Math.PI / 2);
      paint.stroke();
      paint.beginPath();
      for (const at of [-0.09, 0.03]) { paint.moveTo(s * at, -s * 0.12); paint.quadraticCurveTo(s * (at + 0.06), -s * 0.2, s * at, -s * 0.3); }
      paint.stroke();
      return;
    case 'deli':
      paint.moveTo(-s * 0.3, s * 0.18); paint.lineTo(s * 0.3, s * 0.18); paint.lineTo(s * 0.18, -s * 0.18); paint.closePath();
      paint.fill();
      paint.globalCompositeOperation = 'destination-out';
      paint.beginPath(); paint.arc(0, s * 0.06, s * 0.05, 0, Math.PI * 2); paint.arc(s * 0.15, s * 0.1, s * 0.035, 0, Math.PI * 2); paint.fill();
      paint.globalCompositeOperation = 'source-over';
      return;
    case 'bikes':
      paint.lineWidth = s * 0.04;
      paint.arc(-s * 0.18, s * 0.1, s * 0.13, 0, Math.PI * 2);
      paint.moveTo(s * 0.31, s * 0.1); paint.arc(s * 0.18, s * 0.1, s * 0.13, 0, Math.PI * 2);
      paint.moveTo(-s * 0.18, s * 0.1); paint.lineTo(-s * 0.02, -s * 0.12); paint.lineTo(s * 0.18, s * 0.1); paint.lineTo(0, s * 0.1); paint.closePath();
      paint.stroke();
      return;
    case 'records':
      paint.arc(0, 0, s * 0.3, 0, Math.PI * 2);
      paint.fill();
      paint.globalCompositeOperation = 'destination-out';
      paint.beginPath(); paint.arc(0, 0, s * 0.03, 0, Math.PI * 2); paint.fill();
      paint.globalCompositeOperation = 'source-over';
      return;
    case 'icecream':
      paint.moveTo(-s * 0.13, -s * 0.02); paint.lineTo(0, s * 0.32); paint.lineTo(s * 0.13, -s * 0.02); paint.closePath();
      paint.moveTo(s * 0.15, -s * 0.12); paint.arc(0, -s * 0.12, s * 0.15, 0, Math.PI * 2);
      paint.fill();
      return;
    case 'gallery':
      paint.lineWidth = s * 0.045;
      paint.strokeRect(-s * 0.26, -s * 0.2, s * 0.52, s * 0.4);
      paint.moveTo(-s * 0.2, s * 0.14); paint.lineTo(-s * 0.04, -s * 0.06); paint.lineTo(s * 0.06, s * 0.04); paint.lineTo(s * 0.12, -s * 0.02); paint.lineTo(s * 0.2, s * 0.14);
      paint.fill();
      return;
    case 'laundromat':
      paint.lineWidth = s * 0.04;
      paint.strokeRect(-s * 0.22, -s * 0.26, s * 0.44, s * 0.52);
      paint.moveTo(s * 0.13, s * 0.04); paint.arc(0, s * 0.04, s * 0.13, 0, Math.PI * 2);
      paint.stroke();
      return;
    case 'market':
      paint.arc(0, s * 0.05, s * 0.22, 0, Math.PI * 2);
      paint.fill();
      paint.beginPath(); paint.ellipse(s * 0.08, -s * 0.22, s * 0.1, s * 0.045, -0.5, 0, Math.PI * 2); paint.fill();
      return;
  }
}

export function bladeSignMaterial(): THREE.MeshStandardMaterial {
  const { bladeCell: cell, bladeColumns: columns } = SHOP_SIGN;
  const rows = Math.ceil(SHOP_TYPES.length / columns);
  const sheet = document.createElement('canvas');
  sheet.width = cell * columns;
  sheet.height = cell * rows;
  const paint = sheet.getContext('2d');
  if (paint) {
    SHOP_TYPES.forEach((type, i) => {
      const spec = SHOP_CATALOG[type];
      paint.save();
      paint.translate((i % columns + 0.5) * cell, (Math.floor(i / columns) + 0.5) * cell);
      paint.fillStyle = css(spec.fascia);
      paint.beginPath();
      paint.arc(0, 0, cell * 0.47, 0, Math.PI * 2);
      paint.fill();
      paint.strokeStyle = css(spec.ink);
      paint.lineWidth = cell * 0.03;
      paint.beginPath();
      paint.arc(0, 0, cell * 0.42, 0, Math.PI * 2);
      paint.stroke();
      paint.fillStyle = css(spec.ink);
      paint.strokeStyle = css(spec.ink);
      drawIcon(paint, type, cell);
      paint.restore();
    });
  }
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  const blade = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: SHOP_SIGN.emissive });
  blade.customProgramCacheKey = () => 'malibu-shop-blade-sign';
  blade.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBladeCell;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  vMapUv = vec2((mod(aBladeCell, ${columns.toFixed(1)}) + uv.x) / ${columns.toFixed(1)}, 1.0 - (floor(aBladeCell / ${columns.toFixed(1)}) + 1.0 - uv.y) / ${rows.toFixed(1)});
  vEmissiveMapUv = vMapUv;`);
  };
  return blade;
}
