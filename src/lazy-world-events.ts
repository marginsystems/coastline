import { whenBootSettled } from './boot-gate.ts';
import type { WorldEventsSession, WorldEventsSessionDeps } from './world-events-session.ts';

export interface LazyWorldEventsOptions {
  readonly ready?: Promise<void>;
  readonly load?: () => Promise<(deps: WorldEventsSessionDeps) => WorldEventsSession>;
}

export function createLazyWorldEventsSession(
  deps: WorldEventsSessionDeps,
  options: LazyWorldEventsOptions = {},
): WorldEventsSession {
  let loaded: WorldEventsSession | null = null;
  const ready = options.ready ?? whenBootSettled();
  const load = options.load ?? (() => import('./world-events-session.ts').then((m) => m.createWorldEventsSession));

  void ready
    .then(() => load())
    .then((factory) => { loaded = factory(deps); })
    .catch((err: unknown) => { console.error(err); });

  return {
    step(heroVeh, isDriving, elapsed, dt) {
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
