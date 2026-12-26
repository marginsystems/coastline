import type * as THREE from 'three';

export interface OpenSky {
  readonly map: THREE.Texture | null;
  readonly intensity: number;
}

const TOWN_SKY: OpenSky = { map: null, intensity: 1 };

let current = TOWN_SKY;

export const openSky = (): OpenSky => current;

export function showOpenSky(map: THREE.Texture, intensity: number): void {
  current = { map, intensity };
}

export function hideOpenSky(map: THREE.Texture | null): void {
  if (map && current.map === map) current = TOWN_SKY;
}
