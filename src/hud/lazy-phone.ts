import type * as THREE from 'three';
import type { CoastlineSim } from '../../sim/game.ts';
import { whenBootSettled } from '../boot-gate.ts';
import type { FramePhone } from '../frame-loop.ts';
import type { LobbyBoard } from './lobby-board.ts';
import type { PhoneController, PhoneHooks } from './phone.ts';
import type { RainlineHud } from './rainline-hud.ts';

const PHONE_LOAD_RETRY_MS = 3000;

export interface LazyPhoneOptions {
  readonly ready?: Promise<void>;
  readonly win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly nowMs?: () => number;
  readonly load?: () => Promise<(
    parent: HTMLElement,
    sim: CoastlineSim,
    camera: THREE.Camera,
    hud: RainlineHud,
    board: LobbyBoard,
    hooks?: PhoneHooks,
  ) => PhoneController>;
}

function isPhoneAvailable(sim: CoastlineSim, hud: RainlineHud, board: LobbyBoard): boolean {
  const p = sim.primaryHuman().player;
  const okMode = p.mode.kind === 'on-foot' || p.mode.kind === 'driving';
  return sim.mode === 'freeroam' && okMode && p.alive && !p.ragdoll && !p.recovery && !p.swimming && !p.mantle && !hud.menu.isOpen && !board.open;
}

export function createLazyPhone(
  parent: HTMLElement,
  sim: CoastlineSim,
  camera: THREE.Camera,
  hud: RainlineHud,
  board: LobbyBoard,
  hooks: PhoneHooks = {},
  options: LazyPhoneOptions = {},
): FramePhone {
  let loaded: PhoneController | null = null;
  let loading = false;
  let pendingOpen = false;
  let failedAt: number | null = null;
  const win = options.win ?? window;
  const ready = options.ready ?? whenBootSettled();
  const nowMs = options.nowMs ?? Date.now;
  const load = options.load ?? (() => import('./phone.ts').then((m) => m.createPhone));

  const onBootstrapKey = (e: KeyboardEvent): void => {
    if (loaded || e.repeat || (e.code !== 'ArrowUp' && e.code !== 'KeyN')) return;
    if (typeof HTMLInputElement !== 'undefined' && e.target instanceof HTMLInputElement) return;
    if (typeof HTMLTextAreaElement !== 'undefined' && e.target instanceof HTMLTextAreaElement) return;
    if (!isPhoneAvailable(sim, hud, board)) return;
    if (!ensureLoaded()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pendingOpen = true;
  };

  const ensureLoaded = (): boolean => {
    if (loaded || loading) return true;
    if (failedAt !== null && nowMs() - failedAt < PHONE_LOAD_RETRY_MS) return false;
    loading = true;
    void load()
      .then((factory) => {
        loading = false;
        failedAt = null;
        win.removeEventListener('keydown', onBootstrapKey, true);
        const controller = factory(parent, sim, camera, hud, board, hooks);
        loaded = controller;
        if (pendingOpen) {
          pendingOpen = false;
          if (isPhoneAvailable(sim, hud, board)) controller.openMenu();
        }
      })
      .catch((err: unknown) => {
        loading = false;
        pendingOpen = false;
        failedAt = nowMs();
        console.error(err);
      });
    return true;
  };

  win.addEventListener('keydown', onBootstrapKey, true);
  void ready.then(() => { ensureLoaded(); });

  return {
    get open() {
      return loaded ? loaded.open : false;
    },
    step(pedestrians) {
      if (pendingOpen && !isPhoneAvailable(sim, hud, board)) pendingOpen = false;
      loaded?.step(pedestrians);
    },
    showPickup() {
      loaded?.showPickup();
    },
  };
}
