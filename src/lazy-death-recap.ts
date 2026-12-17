import { whenBootSettled } from './boot-gate.ts';
import type {
  DeathRecapSession,
  DeathRecapSessionDeps,
  IncomingDamageInput,
  PlayerKillInput,
} from './death-recap-session.ts';

export const LAZY_DEATH_RECAP = {
  retryCooldownMs: 3000,
  maxPendingDamage: 64,
} as const;

export interface LazyDeathRecapOptions {
  readonly ready?: Promise<void>;
  readonly load?: () => Promise<(deps: DeathRecapSessionDeps) => DeathRecapSession>;
  readonly nowMs?: () => number;
  readonly retryCooldownMs?: number;
}

export function createLazyDeathRecapSession(
  deps: DeathRecapSessionDeps,
  options: LazyDeathRecapOptions = {},
): DeathRecapSession {
  let loaded: DeathRecapSession | null = null;
  let loading = false;
  let readySettled = false;
  let failedAt: number | null = null;
  const pendingDamage: IncomingDamageInput[] = [];
  let pendingKill: PlayerKillInput | null = null;
  const ready = options.ready ?? whenBootSettled();
  const load = options.load ?? (() => import('./death-recap-session.ts').then((m) => m.createDeathRecapSession));
  const nowMs = options.nowMs ?? Date.now;
  const retryCooldownMs = options.retryCooldownMs ?? LAZY_DEATH_RECAP.retryCooldownMs;

  const ensureLoaded = (): void => {
    if (loaded || loading) return;
    if (failedAt !== null && nowMs() - failedAt < retryCooldownMs) return;
    loading = true;
    void load()
      .then((factory) => {
        loading = false;
        failedAt = null;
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
        failedAt = nowMs();
        console.error(err);
      });
  };

  void ready.then(() => {
    readySettled = true;
    ensureLoaded();
  });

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
      if (pendingDamage.length >= LAZY_DEATH_RECAP.maxPendingDamage) pendingDamage.shift();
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
      if (!loaded && readySettled) ensureLoaded();
      loaded?.step(rawDt);
    },
    cameraPose(victimPose) {
      return loaded ? loaded.cameraPose(victimPose) : null;
    },
    reset() {
      pendingDamage.length = 0;
      pendingKill = null;
      loaded?.reset();
    },
  };
}
