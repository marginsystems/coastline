import type { IUniform } from 'three';

export const WALL_WETNESS: IUniform<number> = { value: 0 };

export function setTownMasonryWetness(amount: number): void {
  WALL_WETNESS.value = Math.max(0, Math.min(1, amount));
}
