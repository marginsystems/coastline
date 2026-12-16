import { whenBootSettled } from './boot-gate.ts';
import type { WorldEventsSession, WorldEventsSessionDeps } from './world-events-session.ts';

export const LAZY_WORLD_EVENTS = {
  retryCooldownMs: 3000,
} as const;

export interface LazyWorldEventsOptions {
  readonly ready?: Promise<void>;
  readonly load?: () => Promise<(deps: WorldEventsSessionDeps) => WorldEventsSession>;
  readonly nowMs?: () => number;
  readonly retryCooldownMs?: number;
}

export function createLazyWorldEventsSession(
  deps: WorldEventsSessionDeps,
  options: LazyWorldEventsOptions = {},
): WorldEventsSession {
  let loaded: WorldEventsSession | null = null;
  let readySettled = false;
  let loading = false;
  let failedAt: number | null = null;
  const ready = options.ready ?? whenBootSettled();
  const load = options.load ?? (() => import('./world-events-session.ts').then((m) => m.createWorldEventsSession));
  const nowMs = options.nowMs ?? Date.now;
  const retryCooldownMs = options.retryCooldownMs ?? LAZY_WORLD_EVENTS.retryCooldownMs;

  const ensureLoaded = (): void => {
    if (loaded || loading) return;
    if (failedAt !== null && nowMs() - failedAt < retryCooldownMs) return;
    loading = true;
    void load()
      .then((factory) => {
        loading = false;
        failedAt = null;
        loaded = factory(deps);
      })
      .catch((err: unknown) => {
        loading = false;
        failedAt = nowMs();
        console.error(err);
      });
  };

  void ready.then(() => {
    readySettled = true;
    ensureLoaded();
  });

  return {
    step(heroVeh, isDriving, elapsed, dt) {
      if (!loaded && readySettled) ensureLoaded();
      loaded?.step(heroVeh, isDriving, elapsed, dt);
    },
    handlePlayerShot(origin, dir, maxDist, damage) {
      return loaded ? loaded.handlePlayerShot(origin, dir, maxDist, damage) : null;
    },
    handleThrowableDetonate(ownerId, throwable, x, y, z, radius) {
      loaded?.handleThrowableDetonate(ownerId, throwable, x, y, z, radius);
    },
    collectMarkers(extraDots) {
      return loaded ? loaded.collectMarkers(extraDots) : null;
    },
  };
}
