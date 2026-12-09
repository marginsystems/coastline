const WATER = {
  fillSeconds: 7,
  drainSeconds: 92,
} as const;

export function standingWater(level: number, rainfall: number, seconds: number): number {
  const target = Math.max(0, Math.min(1, rainfall));
  const time = target > level ? WATER.fillSeconds : WATER.drainSeconds;
  return level + (target - level) * -Math.expm1(-Math.max(0, seconds) / time);
}
