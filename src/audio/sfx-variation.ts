import type { ShotSound } from './sounds.ts';

export const SFX_PACE = {
  blowoffCooldown: 1.8,
  blowoffMinHold: 0.4,
  backfireCooldown: 2.6,
  backfireChance: 0.38,
  boostStartCooldown: 1.35,
  boostEndCooldown: 1.35,
  boostEndMinHold: 0.45,
  gearShiftCooldown: 0.45,
  chirpCooldown: 0.85,
  passbyCooldown: 0.55,
  radioStaticCooldown: 0.18,
  pitchMin: 0.93,
  pitchMax: 1.07,
  volumeMin: 0.86,
  volumeMax: 1,
} as const;

export interface VariedShot {
  readonly sound: ShotSound;
  readonly volume: number;
  readonly rate: number;
}

export interface SfxVariator {
  pick(group: string, pool: readonly ShotSound[], nowSeconds: number, cooldownSeconds: number, baseVolume: number, random?: () => number): VariedShot | null;
}

export function createSfxVariator(): SfxVariator {
  const lastAt = new Map<string, number>();
  const lastIndex = new Map<string, number>();

  return {
    pick(group, pool, nowSeconds, cooldownSeconds, baseVolume, random = Math.random) {
      if (pool.length === 0) return null;
      const previous = lastAt.get(group);
      if (previous !== undefined && nowSeconds - previous < cooldownSeconds) return null;
      const prevIdx = lastIndex.get(group);
      let index = Math.floor(random() * pool.length);
      if (pool.length > 1 && index === prevIdx) {
        index = (index + 1 + Math.floor(random() * (pool.length - 1))) % pool.length;
      }
      const sound = pool[index];
      if (!sound) return null;
      lastAt.set(group, nowSeconds);
      lastIndex.set(group, index);
      const rate = SFX_PACE.pitchMin + (SFX_PACE.pitchMax - SFX_PACE.pitchMin) * random();
      const volume = baseVolume * (SFX_PACE.volumeMin + (SFX_PACE.volumeMax - SFX_PACE.volumeMin) * random());
      return { sound, volume, rate };
    },
  };
}
