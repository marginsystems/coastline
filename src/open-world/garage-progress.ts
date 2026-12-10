import { creditDrift, GARAGE_ECONOMY, garageTune, parseGarageProgress, selectGarageUpgrade, serializeGarageProgress, type GarageProgress, type GarageUpgradeId } from '../../sim/world/garage-upgrades.ts';
import type { CarTune } from '../../sim/tuning.ts';

export interface GarageStorage {
  read(key: string): string | null;
  write(key: string, value: string): boolean;
}

export function createGarageLedger(storage: GarageStorage) {
  const key = GARAGE_ECONOMY.storageKey;
  let saved = storage.read(key);
  let current = parseGarageProgress(saved);
  let memoryOnly = false;
  const tunes = new Map<CarTune, CarTune>();

  function refresh(): void {
    if (memoryOnly) return;
    const next = storage.read(key);
    if (next === saved) return;
    saved = next;
    current = parseGarageProgress(next);
    tunes.clear();
  }

  function commit(next: GarageProgress): void {
    if (next === current) return;
    if (next.fitted !== current.fitted) tunes.clear();
    current = next;
    saved = serializeGarageProgress(current);
    memoryOnly = !storage.write(key, saved);
  }

  return {
    garage(): GarageProgress {
      refresh();
      return current;
    },
    bank(points: number): number {
      refresh();
      const next = creditDrift(current, points), earned = next.cash - current.cash;
      commit(next);
      return earned;
    },
    adjustCash(delta: number): number {
      refresh();
      if (!Number.isFinite(delta) || delta === 0) return current.cash;
      const nextCash = Math.min(GARAGE_ECONOMY.maxCash, Math.max(0, Math.round(current.cash + delta)));
      if (nextCash !== current.cash) commit({ ...current, cash: nextCash });
      return current.cash;
    },
    select(id: GarageUpgradeId): GarageProgress {
      refresh();
      commit(selectGarageUpgrade(current, id));
      return current;
    },
    sport(): boolean { return current.fitted.includes('dampers'); },
    tune(base: CarTune): CarTune {
      const fitted = tunes.get(base) ?? garageTune(base, current);
      tunes.set(base, fitted);
      return fitted;
    },
  };
}
