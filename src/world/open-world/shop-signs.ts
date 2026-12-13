import { SHOPFRONT, type ShopUnit } from '../../../sim/world/shopfronts.ts';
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
  fasciaHeight: SHOPFRONT.fasciaHeight + 0.13,
  clearEnd: 0.52, minimumSpan: 8, showcaseBias: 0.72,
  insetWidth: 0.12, insetHeight: 0.045,
  plaquesPerCell: 3,
  plaqueScale: 2,
  firstHouse: 1201,
  bladeCell: 256,
  bladeColumns: 4,
  emissive: 0.48,
  dayGain: 0.04,
  nightGain: 1.4,
  coating: 0.82,
  weatherSeed: 3185,
  pocks: 310,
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

export function storefrontSign(width: number) {
  return signSize(width - SHOP_SIGN.insetWidth, SHOP_SIGN.fasciaHeight - SHOP_SIGN.insetHeight);
}

export function signCentre(unit: ShopUnit, width: number): number {
  const door = unit.bays.find(bay => bay.door)?.door;
  if (!door || unit.width < SHOP_SIGN.minimumSpan) return unit.u;
  const travel = Math.max(0, (unit.width - width) / 2 - SHOP_SIGN.clearEnd);
  const displays = unit.bays.filter(bay => bay.role === 'display');
  const showcase = displays.reduce((total, bay) => total + bay.u, 0) / Math.max(1, displays.length);
  const target = displays.length > 1 && unit.type === 'surf'
    ? THREE.MathUtils.lerp(unit.u, showcase, SHOP_SIGN.showcaseBias)
    : door.u;
  return THREE.MathUtils.clamp(target, unit.u - travel, unit.u + travel);
}

export function signStyle(type: ShopType, index: number) {
  if (type === 'surf' || type === 'records' || type === 'pharmacy' || type === 'bikes') return 'badge';
  if (type === 'gallery' || type === 'boutique' || type === 'laundromat') return 'plain';
  if (type === 'deli' || type === 'hardware' || type === 'market') return 'band';
  return index % 2 ? 'crest' : 'lined';
}

export function signGlow(daylight: number): number {
  return SHOP_SIGN.emissive * (SHOP_SIGN.nightGain * (1 - daylight) + SHOP_SIGN.dayGain * daylight);
}

function enamelMark(paint: CanvasRenderingContext2D, type: ShopType, spec: ShopSpec): void {
  const ink = css(spec.ink), base = css(spec.fascia);
  paint.save();
  paint.translate(75, 64);
  paint.fillStyle = ink;
  paint.beginPath();
  paint.arc(0, 0, 45, 0, 2 * Math.PI);
  paint.fill();
  paint.fillStyle = paint.strokeStyle = base;
  if (type === 'records') {
    for (const r of [24, 30, 36]) {
      paint.lineWidth = 1.7;
      paint.beginPath(); paint.arc(0, 0, r, 0, 2 * Math.PI); paint.stroke();
    }
    paint.beginPath(); paint.arc(0, 0, 16, 0, 2 * Math.PI); paint.fill();
    paint.fillStyle = ink;
    paint.fillRect(-2, -2, 4, 4);
  } else if (type === 'surf') {
    paint.beginPath(); paint.arc(7, -12, 15, 0, 2 * Math.PI); paint.fill();
    paint.lineWidth = 5;
    paint.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const y = 9 + i * 9, w = 35 - i * 6;
      paint.beginPath(); paint.moveTo(-w, y); paint.bezierCurveTo(-12, y - 13, 6, y + 13, w, y - 4); paint.stroke();
    }
  } else drawIcon(paint, type, 103);
  paint.restore();
}

function paintName(paint: CanvasRenderingContext2D, left: number, top: number, name: string, type: ShopType, index: number): void {
  const { cellWidth: width, cellHeight: height, inset, rule } = SHOP_SIGN;
  const spec = SHOP_CATALOG[type], style = signStyle(type, index);
  const font = FONTS[spec.font], ink = css(spec.ink), base = css(spec.fascia);
  const random = seededRandom(index + SHOP_SIGN.weatherSeed);
  const badge = style === 'badge', band = style === 'band';
  paint.save();
  paint.translate(left, top);
  paint.beginPath();
  paint.rect(0, 0, width, height);
  paint.clip();
  paint.fillStyle = base;
  paint.fillRect(0, 0, width, height);
  paint.strokeStyle = paint.fillStyle = ink;
  paint.lineWidth = rule;
  if (badge) enamelMark(paint, type, spec);
  if (style === 'lined') {
    paint.globalAlpha = 0.76;
    paint.strokeRect(inset / 2, 9, width - inset, height - 18);
    paint.lineWidth = 1;
    paint.strokeRect(inset / 2 + 5, 14, width - inset - 10, height - 28);
  }
  if (band) paint.fillRect(0, 88, width, 34);
  if (style === 'crest') {
    for (const x of [58, width - 58]) {
      paint.save();
      paint.translate(x, height / 2);
      paint.rotate(Math.PI / 4);
      paint.strokeRect(-14, -14, 28, 28);
      paint.fillRect(-7, -7, 14, 14);
      paint.restore();
    }
  }
  const centre = badge ? width / 2 + 57 : width / 2;
  const available = width - (badge ? 184 : style === 'crest' ? 204 : 72);
  paint.textAlign = 'center';
  paint.textBaseline = 'alphabetic';
  const title = font.upper ? name.toUpperCase() : name;
  const start = height * font.scale * 1.36;
  paint.font = `${font.weight} ${start}px ${font.face}`;
  const size = start * Math.min(1, available / Math.max(1, paint.measureText(title).width));
  paint.font = `${font.weight} ${size}px ${font.face}`;
  const glyph = paint.measureText(title);
  const baseline = 48 + (glyph.actualBoundingBoxAscent - glyph.actualBoundingBoxDescent) / 2;
  paint.globalAlpha = 0.63;
  paint.fillStyle = '#19191b';
  paint.fillText(title, centre + 1, baseline + 3, available);
  paint.globalAlpha = 1;
  paint.fillStyle = ink;
  paint.fillText(title, centre, baseline, available);
  paint.font = 'bold 19px Arial, sans-serif';
  paint.fillStyle = band ? base : ink;
  paint.fillText(spec.trade, centre, band ? 112 : 98, available);
  const glaze = paint.createLinearGradient(0, 0, 0, height);
  glaze.addColorStop(0, '#160e0acc');
  glaze.addColorStop(0.13, '#160e0a32');
  glaze.addColorStop(0.54, '#fff6e706');
  glaze.addColorStop(0.93, '#2b1a120c');
  glaze.addColorStop(1, '#2b1a126c');
  paint.fillStyle = glaze;
  paint.fillRect(0, 0, width, height);
  paint.fillStyle = '#3c2418';
  for (let i = 0; i < SHOP_SIGN.pocks; i++) {
    paint.globalAlpha = 0.07 + random() * 0.19;
    paint.fillRect(random() * width, random() * height, 0.6 + random() * 3.8, 0.35 + random());
  }
  paint.globalAlpha = 1;
  for (const x of [22, width - 22]) for (const y of [21, height - 21]) {
    paint.fillStyle = '#39291b44'; paint.fillRect(x - 2, y, 4, 4 + random() * 11);
    paint.fillStyle = '#161a1bc9'; paint.beginPath(); paint.arc(x, y, 3.2, 0, 2 * Math.PI); paint.fill();
    paint.fillStyle = '#eddcbca6'; paint.fillRect(x - 1.7, y - 2, 3, 2);
  }
  paint.restore();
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
        paintName(paint, (index % columns) * cellWidth, Math.floor(index / columns) * cellHeight, name, type, index);
        index++;
      }
    }
    for (let i = 0; i < TRADE_TILES; i++) paintTrade(paint, i);
    for (let i = 0; i < homes; i++) paintAddress(paint, i);
  }
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const sign = new THREE.MeshStandardMaterial({ map, roughness: SHOP_SIGN.coating, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: SHOP_SIGN.emissive });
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
