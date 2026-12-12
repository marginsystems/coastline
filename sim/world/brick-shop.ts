import type { StreetBuilding } from './malibu.ts';

const SHOP = {
  scale: 10.4, door: 3.38, reveal: 0.997, pane: 4.05, pier: 4.19, jamb: 1.62, header: 3.42,
  step: 0.17, sill: 3.98,
} as const;

export function brickEntry(building: StreetBuilding) {
  if (building.model !== 'brick-shop' || building.yaw !== 0) return undefined;
  const { x, z, width, depth, height } = building;
  const scale = width / SHOP.scale;
  const edge = width / 2, bottom = -depth / 2, top = depth / 2;
  const door = SHOP.door * scale, lintel = SHOP.header * scale, gap = SHOP.reveal * scale;
  const box = (left: number, right: number, back: number, front: number, minY: number, maxY: number) =>
    ({ minX: x + left, maxX: x + right, minZ: z + back, maxZ: z + front, minY, maxY });
  const solids = [
    box(-edge, edge, bottom, door, 0, height),
    box(-edge, edge, door, top, lintel, height),
    box(-gap, gap, door, SHOP.sill * scale, 0, SHOP.step * scale),
  ];
  const pier = SHOP.jamb * scale;
  solids.push(
    box(-edge, -pier, door, SHOP.pane * scale, 0, lintel),
    box(-pier, -gap, door, SHOP.pier * scale, 0, lintel),
    box(gap, pier, door, SHOP.pier * scale, 0, lintel),
    box(pier, edge, door, SHOP.pane * scale, 0, lintel),
  );
  return { solids };
}
