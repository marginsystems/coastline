export const TOWER_BALCONY = {
  minHeight: 12,
  minFloorSpacing: 2,
  maxRows: 12,
  depth: 2.38,
  slab: 0.39,
  rail: 1.12,
  widthShare: 0.39,
  offset: 0.21,
  doorJamb: 0.16,
  doorSill: 0.035,
  doorHead: 0.81,
} as const;

export function towerBalconyFloors(height: number, windowModuleHeight: number): {
  readonly storeys: number;
  readonly spacing: number;
} {
  const storeys = Math.max(1, Math.floor(0.5 + height / windowModuleHeight));
  return {
    storeys,
    spacing: Math.max(TOWER_BALCONY.minFloorSpacing, Math.ceil((storeys - 1) / TOWER_BALCONY.maxRows)),
  };
}
