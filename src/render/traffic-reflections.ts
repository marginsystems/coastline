import * as THREE from 'three';
import { streetLight } from './street-light.ts';
import { vehicleFacadeFallback } from './street-reflections.ts';

export const TRAFFIC_REFLECTIONS = {
  finishes: ['Paint', 'Body', 'Glass'],
  finish: { spread: 0.05, treeline: 0.36 },
} as const;

const always = { value: 1 };
const reflecting = new WeakSet<THREE.Material>();

export function reflectStreet(cars: THREE.Object3D): void {
  cars.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial) || reflecting.has(material)) continue;
      if (!TRAFFIC_REFLECTIONS.finishes.some((name) => name === material.name)) continue;
      reflecting.add(material);
      vehicleFacadeFallback(material, always, streetLight.uStreetDay, TRAFFIC_REFLECTIONS.finish);
    }
  });
}
