import * as THREE from 'three';
import { LAMP_POOLS } from '../coast/lamps.ts';

export const GRASS_LAMPS = { metres: 2, margin: 4, share: 0.38 } as const;

export interface GrassLamp {
  readonly x: number;
  readonly z: number;
  readonly reach: readonly [east: number, north: number, west: number, south: number];
}

export const GRASS_LAMP_GLSL = `uniform sampler2D uGrassLight;
  uniform vec4 uGrassArea;
  uniform vec3 uGrassGlow;
  vec3 grassLight(vec2 at) {
    vec2 spot = (at - uGrassArea.xy) * uGrassArea.zw;
    if (uGrassGlow.x <= 0.0 || min(spot.x, spot.y) < 0.0 || max(spot.x, spot.y) > 1.0) return vec3(0.0);
    return uGrassGlow * texture2D(uGrassLight, spot).r;
  }`;

function lightMap(light: ArrayLike<number>, width: number, height: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(Uint8Array.from(light, (value) => Math.round(Math.min(1, value) * 255)), width, height, THREE.RedFormat, THREE.UnsignedByteType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

export const grassLamps = {
  uGrassLight: { value: lightMap([0], 1, 1) },
  uGrassArea: { value: new THREE.Vector4(0, 0, 1, 1) },
  uGrassGlow: { value: new THREE.Vector3() },
};

export function grassLightAt({ x, z, reach: [east, north, west, south] }: GrassLamp, atX: number, atZ: number): number {
  const { core, edge: [from, to] } = LAMP_POOLS.spot, dx = atX - x, dz = atZ - z;
  const across = dx > 0 ? east : west, along = dz > 0 ? south : north;
  if (across <= 0 || along <= 0) return 0;
  const reach = (dx / across) ** 2 + (dz / along) ** 2;
  return (1 - THREE.MathUtils.smoothstep(Math.sqrt(reach), from, to)) / (1 + reach * core);
}

export function paintGrassLight(lamps: readonly GrassLamp[]): void {
  const { metres, margin } = GRASS_LAMPS, area = new THREE.Box2();
  for (const { x, z, reach: [east, north, west, south] } of lamps) {
    area.expandByPoint(new THREE.Vector2(x - west, z - north)).expandByPoint(new THREE.Vector2(x + east, z + south));
  }
  if (area.isEmpty()) area.set(new THREE.Vector2(), new THREE.Vector2(1, 1));
  area.expandByScalar(margin);
  const size = area.getSize(new THREE.Vector2()), width = Math.ceil(size.x / metres), height = Math.ceil(size.y / metres);
  const stepX = size.x / width, stepZ = size.y / height, light = new Float32Array(width * height);
  for (const lamp of lamps) {
    const { x, z, reach: [east, north, west, south] } = lamp;
    const firstCol = Math.max(0, Math.floor((x - west - area.min.x) / stepX)), lastCol = Math.min(width - 1, Math.ceil((x + east - area.min.x) / stepX));
    const firstRow = Math.max(0, Math.floor((z - north - area.min.y) / stepZ)), lastRow = Math.min(height - 1, Math.ceil((z + south - area.min.y) / stepZ));
    for (let row = firstRow; row <= lastRow; row++) for (let col = firstCol; col <= lastCol; col++) {
      const at = row * width + col;
      light[at] = (light[at] ?? 0) + grassLightAt(lamp, area.min.x + (col + 0.5) * stepX, area.min.y + (row + 0.5) * stepZ);
    }
  }
  grassLamps.uGrassLight.value.dispose();
  grassLamps.uGrassLight.value = lightMap(light, width, height);
  grassLamps.uGrassArea.value.set(area.min.x, area.min.y, 1 / size.x, 1 / size.y);
}

export function glowGrass([red, green, blue]: readonly [number, number, number], gain: number): void {
  grassLamps.uGrassGlow.value.set(red, green, blue).multiplyScalar(gain * GRASS_LAMPS.share);
}
