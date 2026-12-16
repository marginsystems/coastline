import { whenBootSettled } from './boot-gate.ts';
import type {
  DeathRecapSession,
  DeathRecapSessionDeps,
  IncomingDamageInput,
  PlayerKillInput,
} from './death-recap-session.ts';

export interface LazyDeathRecapOptions {
  readonly ready?: Promise<void>;
  readonly load?: () => Promise<(deps: DeathRecapSessionDeps) => DeathRecapSession>;
}

export function createLazyDeathRecapSession(
  deps: DeathRecapSessionDeps,
  options: LazyDeathRecapOptions = {},
): DeathRecapSession {
  let loaded: DeathRecapSession | null = null;
  let loading = false;
  const pendingDamage: IncomingDamageInput[] = [];
  let pendingKill: PlayerKillInput | null = null;
  const ready = options.ready ?? whenBootSettled();
  const load = options.load ?? (() => import('./death-recap-session.ts').then((m) => m.createDeathRecapSession));

  const ensureLoaded = (): void => {
    if (loaded || loading) return;
    loading = true;
    void load()
      .then((factory) => {
        const session = factory(deps);
        loaded = session;
        for (const sample of pendingDamage) session.recordDamage(sample);
        pendingDamage.length = 0;
        if (pendingKill) {
          const kill = pendingKill;
          pendingKill = null;
          session.onPlayerKilled(kill);
        }
      })
      .catch((err: unknown) => {
        loading = false;
        console.error(err);
      });
  };

  void ready.then(() => ensureLoaded());

  return {
    get timeScale() {
      return loaded ? loaded.timeScale : 1;
    },
    get active() {
      return loaded ? loaded.active : false;
    },
    get canManualRespawn() {
      return loaded ? loaded.canManualRespawn : true;
    },
    recordDamage(sample) {
      if (loaded) {
        loaded.recordDamage(sample);
        return;
      }
      pendingDamage.push(sample);
      ensureLoaded();
    },
    onPlayerKilled(info) {
      if (loaded) {
        loaded.onPlayerKilled(info);
        return;
      }
      pendingKill = info;
      ensureLoaded();
    },
    step(rawDt) {
      loaded?.step(rawDt);
    },
    cameraPose() {
      return loaded ? loaded.cameraPose() : null;
    },
    reset() {
      pendingDamage.length = 0;
      pendingKill = null;
      loaded?.reset();
    },
  };
}
