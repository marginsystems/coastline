import type { ShopType } from '../../../sim/world/shop-catalog.ts';

export const SHOP_INTERIOR = {
  atlasUrl: 'textures/shop-rooms.webp',
  atlasCols: 4,
  atlasRows: 4,
  ceiling: 3.1,
  depth: [1.15, 1.94],
  sideRoom: 0.32,
  dayGlow: 0.57,
  nightGlow: 0.82,
  lampSpacing: 1.56,
  floorBoard: 0.19,
  glassSpecularTint: [0.64, 0.82, 0.96],
} as const;

export const ATLAS_TILE: Record<ShopType, number> = {
  cafe: 0, boutique: 1, hardware: 2, laundromat: 3,
  bakery: 4, deli: 5, icecream: 6, surf: 7,
  bikes: 8, gallery: 9, books: 10, pharmacy: 11,
  market: 12, florist: 13, records: 14,
};
