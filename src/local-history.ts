import type { BotActor } from '../sim/bots.ts';
import { restoreLocal } from '../sim/game-actors.ts';
import { readStorage, writeStorage } from './page.ts';

const HISTORY = 'coastline.freeroam.locals.v1';

function readFallen(bots: readonly BotActor[], fallen: Map<number, string>): void {
  const raw = readStorage(HISTORY);
  if (!raw) return;
  try {
    const saved: unknown = JSON.parse(raw);
    if (!Array.isArray(saved)) return;
    for (const entry of saved) {
      if (!Array.isArray(entry)) continue;
      const [id, name]: unknown[] = entry;
      if (typeof id !== 'number' || typeof name !== 'string' || !bots.some((b) => b.id === id && b.name === name)) continue;
      fallen.set(id, name);
    }
  } catch {
    return;
  }
}

export function createLocalHistory(bots: readonly BotActor[], fallen: Map<number, string>) {
  readFallen(bots, fallen);
  for (const bot of bots) if (fallen.get(bot.id) === bot.name) restoreLocal(bot, fallen);
  let saved = fallen.size;
  return function save() {
    if (saved === fallen.size) return;
    saved = fallen.size;
    writeStorage(HISTORY, JSON.stringify([...fallen]));
  };
}
