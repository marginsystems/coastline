import * as THREE from 'three';
import { SHOP_CATALOG, SHOP_SIGN_NAMES, SHOP_TYPES, type ShopType } from '../../../sim/world/shop-catalog.ts';
import type { ArchitecturePart } from './town-architecture.ts';

const INK = {
  width: 288, height: 144, columns: 8, inset: 12, rows: Math.ceil((SHOP_SIGN_NAMES.length + 1) / 8),
  colour: '#f7edcc', lettering: '#263335', trim: '#e6bd7f', line: 2.7, top: 30, middle: 78,
  doorSpan: 0.53, caseSpan: 1.14, panelShare: 0.67,
} as const;

export const SHOP_INK = 'aShopInk';
export const glassLettering = new WeakMap<ArchitecturePart, number>();

function paintLettering(c: CanvasRenderingContext2D, type: ShopType, name: string) {
  const { width, height, middle, inset } = INK;
  const spec = SHOP_CATALOG[type];
  const classic = spec.font === 'serif' || spec.font === 'script';
  const label = classic ? name : name.toUpperCase();
  c.shadowColor = '#291c17';
  c.shadowOffsetY = 2;
  c.shadowBlur = 3;
  c.fillStyle = INK.colour;
  c.strokeStyle = INK.trim;
  c.lineWidth = INK.line;
  c.textAlign = 'center';
  c.font = classic ? 'italic bold 43px Georgia, serif' : 'bold 40px sans-serif';
  const scale = Math.min(1, (width - 2 * inset) / Math.max(1, c.measureText(label).width));
  c.save();
  c.translate(width / 2, middle);
  c.scale(scale, Math.max(scale, 0.73));
  c.fillText(label, 0, 0);
  c.restore();
  c.font = 'bold 14px sans-serif';
  c.fillText(spec.trade, width / 2, height - 42, width - 4 * inset);
  for (const side of [-1, 1]) {
    c.beginPath();
    c.moveTo(width / 2 + side * 30, INK.top);
    c.lineTo(width / 2 + side * 81, INK.top);
    c.stroke();
  }
  c.beginPath();
  if (type === 'surf' || type === 'icecream') {
    for (let i = 0; i < 3; i++) {
      const x = width / 2 - 21 + i * 14;
      c.moveTo(x, INK.top + 1);
      c.bezierCurveTo(x + 3, INK.top - 10, x + 11, INK.top + 10, x + 14, INK.top + 1);
    }
  } else {
    c.arc(width / 2, INK.top, 10, 0, Math.PI * 2);
    c.moveTo(width / 2 + 5, INK.top);
    c.arc(width / 2, INK.top, 5, 0, Math.PI * 2);
  }
  c.stroke();
}

export function inkAtlas() {
  if (typeof document === 'undefined') return null;
  const sheet = document.createElement('canvas');
  const { width, height, columns, rows } = INK;
  sheet.width = width * columns;
  sheet.height = height * rows;
  const c = sheet.getContext('2d');
  if (!c) return null;
  c.fillStyle = INK.lettering;
  c.fillRect(21, 15, width - 42, height - 30);
  c.strokeStyle = INK.trim;
  c.lineWidth = 3;
  c.strokeRect(28, 22, width - 56, height - 44);
  c.fillStyle = INK.colour;
  c.textAlign = 'center';
  c.font = 'bold 26px Georgia, serif';
  c.fillText('OPEN DAILY', width / 2, 60);
  c.font = 'bold 19px sans-serif';
  c.fillText('9 AM   –   6 PM', width / 2, 94);
  let tile = 0;
  for (const type of SHOP_TYPES) {
    for (const name of SHOP_CATALOG[type].names) {
      tile++;
      c.save();
      c.translate((tile % columns) * width, Math.floor(tile / columns) * height);
      paintLettering(c, type, name);
      c.restore();
    }
  }
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export const LETTERING_VERTEX = `
float paneWidth = length(instanceMatrix[0].xyz);
float paneHeight = length(instanceMatrix[1].xyz);
float span = min(paneWidth * ${INK.panelShare}, aShopInk < 0.0 ? ${INK.doorSpan} : ${INK.caseSpan});
vec2 panel = (uv - vec2(0.5, aShopInk < 0.0 ? 0.67 : 0.587)) * vec2(paneWidth, paneHeight * 2.0) / max(span, 0.001);
float cell = max(aShopInk, 0.0);
vInk = vec3(panel + 0.5, abs(normal.z) * abs(aShopInk));
vInkTile = vec2(mod(cell, ${INK.columns}.0), ${INK.rows - 1}.0 - floor(cell / ${INK.columns}.0));`;

export const LETTERING_FRAGMENT = `
vec2 letters = (vInkTile + vInk.xy) / vec2(${INK.columns}.0, ${INK.rows}.0);
vec2 dxInk = dFdx(letters), dyInk = dFdy(letters);
if (vInk.z > 0.5 && vPaneBroken < 0.5 && all(lessThan(abs(vInk.xy - 0.5), vec2(0.49)))) {
  vec4 decal = textureGrad(uShopInk, letters, dxInk, dyInk);
  float weight = decal.a * (1.0 - smoothstep(30.0, 49.0, length(vViewPosition)));
  float density = mix(diffuseColor.a, 1.0, weight);
  outgoingLight = mix(outgoingLight, decal.rgb * (0.22 + 0.68 * uPaneDay), weight / max(density, 0.001));
  diffuseColor.a = density;
}`;
