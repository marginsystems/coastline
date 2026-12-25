import * as THREE from 'three';

export const GROUND_LAYERS = {
  terrain: { rank: 0, renderOrder: 0, offset: 0, lift: -0.05 },
  sand: { rank: 1, renderOrder: 0, offset: 0, lift: 0 },
  pavement: { rank: 2, renderOrder: 0, offset: 0, lift: 0 },
  solid: { rank: 3, renderOrder: 0, offset: 0, lift: 0 },
  verge: { rank: 4, renderOrder: 0, offset: -1, lift: -0.012 },
  lot: { rank: 5, renderOrder: 4, offset: -2, lift: 0 },
  wear: { rank: 6, renderOrder: 5, offset: -3, lift: 0.008 },
  paint: { rank: 7, renderOrder: 6, offset: -4, lift: 0.012 },
  marks: { rank: 8, renderOrder: 7, offset: -5, lift: 0.014 },
  contact: { rank: 9, renderOrder: 8, offset: -6, lift: 0.02 },
} as const;

export const GROUND_DEPTH = {
  coplanarMetres: 0.01,
  layerKey: 'groundLayer',
  seatSamples: 4,
} as const;

export type GroundLayer = keyof typeof GROUND_LAYERS;

export interface GroundOffset {
  readonly polygonOffset: boolean;
  readonly polygonOffsetFactor: number;
  readonly polygonOffsetUnits: number;
}

export const isGroundLayer = (name: unknown): name is GroundLayer => typeof name === 'string' && Object.hasOwn(GROUND_LAYERS, name);

export function groundOffset(layer: GroundLayer): GroundOffset {
  const { offset } = GROUND_LAYERS[layer];
  return { polygonOffset: offset !== 0, polygonOffsetFactor: offset, polygonOffsetUnits: offset };
}

export const groundLift = (layer: GroundLayer): number => GROUND_LAYERS[layer].lift;

export const groundRenderOrder = (layer: GroundLayer): number => GROUND_LAYERS[layer].renderOrder;

export function onGround<T extends THREE.Object3D>(object: T, layer: GroundLayer): T {
  object.userData[GROUND_DEPTH.layerKey] = layer;
  object.renderOrder = groundRenderOrder(layer);
  if (object instanceof THREE.Mesh) {
    const materials: readonly THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) Object.assign(material, groundOffset(layer));
  }
  return object;
}

export function groundLayerOf(object: THREE.Object3D): GroundLayer | null {
  const layer: unknown = object.userData[GROUND_DEPTH.layerKey];
  return isGroundLayer(layer) ? layer : null;
}

export function highestUnder(height: (x: number, z: number) => number, x: number, z: number, radius: number): number {
  const steps = GROUND_DEPTH.seatSamples;
  let top = -Infinity;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) top = Math.max(top, height(x + radius * (2 * i / steps - 1), z + radius * (2 * j / steps - 1)));
  }
  return top;
}
