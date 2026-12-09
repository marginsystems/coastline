import * as THREE from 'three';

const SHOP_SIGNS = [
  ['TIDE TABLE', 'BOOKS & PAPER', '#e1d7bd', '#343e3b'],
  ['BAY HARDWARE', 'TOOLS   /   SUPPLIES', '#405650', '#ecdfbb'],
  ['CANYON RECORDS', 'VINYL   /   TAPES', '#394554', '#e6d8be'],
  ['SURF REPAIR', 'BOARDS   /   FINS', '#e6d6af', '#64483a'],
] as const;

const SIGN = { width: 512, row: 128, title: 46, trade: 17, rule: 3, inset: 24 } as const;

export function shopSigns(): THREE.MeshStandardMaterial {
  const sheet = document.createElement('canvas');
  sheet.width = SIGN.width;
  sheet.height = SIGN.row * SHOP_SIGNS.length;
  const paint = sheet.getContext('2d');
  if (!paint) return new THREE.MeshStandardMaterial({ color: 0xc7c1ac });
  paint.textAlign = 'center';
  SHOP_SIGNS.forEach(([name, trade, enamel, ink], i) => {
    const top = i * SIGN.row;
    paint.fillStyle = enamel;
    paint.fillRect(0, top, SIGN.width, SIGN.row);
    paint.fillStyle = ink;
    paint.fillRect(SIGN.inset, top + SIGN.row * 0.64, SIGN.width - SIGN.inset * 2, SIGN.rule);
    paint.font = `bold ${SIGN.title}px Georgia, serif`;
    paint.fillText(name, SIGN.width / 2, top + SIGN.row * 0.54, SIGN.width - SIGN.inset * 2);
    paint.font = `bold ${SIGN.trade}px sans-serif`;
    paint.fillText(trade, SIGN.width / 2, top + SIGN.row * 0.85);
  });
  const map = new THREE.CanvasTexture(sheet);
  map.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.MeshStandardMaterial({ map, roughness: 0.72 });
  sign.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  float row = mod(floor(dot(instanceMatrix[3].xz, vec2(0.37, 0.19))), ${SHOP_SIGNS.length.toFixed(1)});
  vMapUv.y = (row + clamp(vMapUv.y, 0.025, 0.975)) / ${SHOP_SIGNS.length.toFixed(1)};
#endif`);
  };
  return sign;
}
