import { BUILD_GRID, computeBuildPreview, type BuildKind } from '../sim/building.ts';
import { BOUNTY_RULES } from '../sim/bounties.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { availableFireModes, cycleFireMode, defaultFireMode, fireModeLabel } from '../sim/gunplay.ts';
import { activeWeapon, pickQuickHeal } from '../sim/inventory.ts';
import { MOVE, type PlayerMode } from '../sim/player.ts';
import { THROWABLE_DEFS } from '../sim/throwables.ts';
import { CAR_TUNE_IDS } from '../sim/tuning.ts';
import { VEHICLE_SIM, type Vehicle } from '../sim/vehicles.ts';
import type { GameAudio } from './audio/audio.ts';
import { chaseViewLabel, type HybridCamera } from './camera/hybrid-camera.ts';
import type { FreeroamActivity } from './hud/freeroam-activity.ts';
import type { LobbyBoard } from './hud/lobby-board.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import { TOUCH } from './hud/touch-text.ts';
import type { Controls } from './input.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import type { Stage } from './render/stage.ts';
import type { ThrowableController } from './throwable-controller.ts';

const RUNTIME_KEYS = {
  hornVolume: 0.7,
  clickVolume: 0.42,
  rotateRate: 1.18,
  weaponSlotCodes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7'],
} as const;

export function canUseOnFootShortcut(modeKind: PlayerMode['kind'], alive: boolean): boolean {
  return alive && modeKind === 'on-foot';
}

export interface PointerCaptureGate {
  readonly modeKind: PlayerMode['kind'];
  readonly alive: boolean;
  readonly menuOpen: boolean;
  readonly mapOpen: boolean;
  readonly inGarage: boolean;
  readonly phoneOpen: boolean;
  readonly touch?: boolean;
}

export function canCaptureGameplayPointer(state: PointerCaptureGate): boolean {
  if (state.touch || !state.alive || state.menuOpen || state.mapOpen || state.inGarage || state.phoneOpen) return false;
  return state.modeKind === 'on-foot' || state.modeKind === 'driving' || state.modeKind === 'entering-vehicle' || state.modeKind === 'exiting-vehicle';
}

export function shouldOpenMenuOnPointerUnlock(state: PointerCaptureGate): boolean {
  return canCaptureGameplayPointer(state) && (state.modeKind === 'on-foot' || state.modeKind === 'driving');
}

export type BuildClickCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

export function evaluateBuildClick(materials: number, previewValid: boolean): BuildClickCheck {
  if (materials < BUILD_GRID.materialCost) {
    return { ok: false, message: `Need ${BUILD_GRID.materialCost} Wood  ·  [RMB] Hammer to harvest` };
  }
  if (!previewValid) {
    return { ok: false, message: 'Blocked  ·  Rotate [T] or move clear' };
  }
  return { ok: true };
}

export function formatWreckedRecallToast(
  wreckTimer: number,
  localDistToWreck: number,
  otherObserverBlocked = false,
  localDistToSpawn = Number.POSITIVE_INFINITY,
  spawnBlocked = false,
): string {
  const remaining = VEHICLE_SIM.wreckRespawnSeconds - wreckTimer;
  if (remaining > 0) {
    return `Coupe wrecked · respawning in ${Math.max(1, Math.ceil(remaining))}s`;
  }
  const localClear = VEHICLE_SIM.wreckClearRadius - localDistToWreck;
  if (localClear > 0) {
    const metres = Math.max(1, Math.ceil(localClear));
    return otherObserverBlocked
      ? `Step back (${metres}m) and clear area near wreck to respawn coupe`
      : `Step back from wreck (${metres}m) to respawn coupe`;
  }
  if (otherObserverBlocked) {
    return 'Coupe waiting for area near wreck to clear';
  }
  const spawnClear = VEHICLE_SIM.wreckClearRadius - localDistToSpawn;
  if (spawnClear > 0) {
    const metres = Math.max(1, Math.ceil(spawnClear));
    return spawnBlocked
      ? `Step back (${metres}m) and clear spawn area to respawn coupe`
      : `Step back from spawn (${metres}m) to respawn coupe`;
  }
  if (spawnBlocked) {
    return 'Coupe waiting for spawn area to clear';
  }
  return 'Coupe respawning now';
}

export interface RuntimeKeyDeps {
  readonly win: Window;
  readonly canvas: HTMLCanvasElement;
  readonly sim: CoastlineSim;
  readonly controls: Controls;
  readonly hud: RainlineHud;
  readonly audio: GameAudio;
  readonly cameraRig: HybridCamera;
  readonly stage: Stage;
  readonly garageSession: GarageSession;
  readonly lobbyBoard: LobbyBoard;
  readonly freeroamActivity: FreeroamActivity;
  readonly activeVehicle: () => Vehicle | null;
  readonly tuneRadio: () => void;
  readonly skipRadio: () => void;
  readonly syncAudioSetting: (volume: number, muted: boolean) => void;
  readonly getBuildKind: () => BuildKind | null;
  readonly setBuildKind: (next: BuildKind | null) => void;
  readonly getBuildRotSteps: () => number;
  readonly setBuildRotSteps: (next: number) => void;
  readonly throwables?: ThrowableController;
  readonly composingMessage?: () => boolean;
  readonly canManualRespawn?: () => boolean;
  readonly phone?: { readonly open: boolean };
}

export function installRuntimeKeys(deps: RuntimeKeyDeps): void {
  const captureState = (): PointerCaptureGate => {
    const me = deps.sim.primaryHuman().player;
    return {
      modeKind: me.mode.kind,
      alive: me.alive,
      menuOpen: deps.hud.menu.isOpen,
      mapOpen: deps.garageSession.mapOpen,
      inGarage: deps.garageSession.inGarage,
      phoneOpen: Boolean(deps.phone?.open),
      touch: TOUCH,
    };
  };
  deps.win.document.addEventListener('pointerlockchange', () => {
    if (deps.win.document.pointerLockElement !== null || deps.composingMessage?.()) return;
    if (shouldOpenMenuOnPointerUnlock(captureState())) {
      deps.lobbyBoard.close();
      deps.hud.menu.open();
    }
  });
  const requestGameplayLock = (): void => {
    if (!canCaptureGameplayPointer(captureState()) || typeof deps.canvas.requestPointerLock !== 'function') return;
    void Promise.resolve(deps.canvas.requestPointerLock()).catch(() => undefined);
  };
  deps.hud.menu.onClose(requestGameplayLock);
  deps.garageSession.onMapClose(requestGameplayLock);
  deps.garageSession.onGarageClose?.(requestGameplayLock);
  deps.controls.onWeaponSwap(() => {
    if (!deps.hud.menu.isOpen && deps.sim.primaryHuman().player.mode.kind === 'on-foot') deps.setBuildKind(null);
  });
  deps.win.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const me = deps.sim.primaryHuman();
    const modeKind = me.player.mode.kind;
    const driving = modeKind === 'driving';
    const onFoot = canUseOnFootShortcut(modeKind, me.player.alive) && me.player.recovery <= 0;
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!deps.hud.menu.isOpen && deps.garageSession.mapOpen) {
        deps.garageSession.closeMap();
      } else if (!deps.hud.menu.isOpen && deps.lobbyBoard.open) {
        deps.lobbyBoard.close();
      } else {
        deps.garageSession.closeMap();
        deps.lobbyBoard.close();
        deps.hud.menu.toggle();
      }
    } else if (deps.hud.menu.isOpen) {
      return;
    } else if (e.code === 'KeyO') {
      deps.lobbyBoard.close();
      deps.garageSession.toggleMap();
    } else if (e.code === 'KeyM') {
      const next = deps.hud.toggleMute();
      deps.syncAudioSetting(next.volume, next.muted);
      deps.hud.toast(next.muted ? 'Muted' : 'Sound on', 'good');
    } else if (deps.garageSession.mapOpen) {
      return;
    } else if (e.code === 'KeyP') {
      deps.lobbyBoard.toggle();
    } else if (e.code === 'KeyJ') {
      if (e.shiftKey) deps.freeroamActivity.cycleSprintCourse(driving);
      else deps.freeroamActivity.toggleSprint(deps.activeVehicle(), driving);
    } else if (e.code === 'KeyH' && driving) {
      deps.audio.play('horn', RUNTIME_KEYS.hornVolume);
    } else if (e.code === 'KeyH' && onFoot) {
      const hv = (me.lastVehicleId !== null ? deps.sim.vehicles.find((v) => v.id === me.lastVehicleId) : undefined) ?? deps.sim.vehicles[0];
      const dist = hv ? Math.hypot(hv.car.x - me.player.x, hv.car.z - me.player.z) : 0;
      const spawnDist = hv ? Math.hypot(hv.spawn.x - me.player.x, hv.spawn.z - me.player.z) : Number.POSITIVE_INFINITY;
      let otherObserverBlocked = false;
      let spawnBlocked = false;
      if (hv && hv.hp <= 0) {
        for (const human of deps.sim.humans.values()) {
          if (human.id === me.id) continue;
          if (Math.hypot(hv.car.x - human.player.x, hv.car.z - human.player.z) < VEHICLE_SIM.wreckClearRadius) {
            otherObserverBlocked = true;
          }
          if (Math.hypot(hv.spawn.x - human.player.x, hv.spawn.z - human.player.z) < VEHICLE_SIM.wreckClearRadius) {
            spawnBlocked = true;
          }
        }
        if (!spawnBlocked) {
          spawnBlocked = deps.sim.vehicles.some(
            (other) => other.id !== hv.id && Math.hypot(other.car.x - hv.spawn.x, other.car.z - hv.spawn.z) < VEHICLE_SIM.spawnVehicleClearRadius,
          );
        }
      }
      if (!hv) deps.hud.toast('No coupe available', 'bad');
      else if (hv.hp <= 0) deps.hud.toast(formatWreckedRecallToast(hv.wreckTimer, dist, otherObserverBlocked, spawnDist, spawnBlocked), 'bad');
      else if (me.recallCooldown > 0) deps.hud.toast(`Coupe recall in ${Math.ceil(me.recallCooldown)}s`, 'good');
      else if (dist < BOUNTY_RULES.recallMinDist) deps.hud.toast(`Coupe is already nearby (${Math.round(dist)}m)`, 'good');
      else deps.controls.queueCommand({ kind: 'recall-car' });
    } else if (e.code === 'KeyV' && driving) {
      const view = deps.cameraRig.cycleDriveView();
      deps.stage.resetShutter();
      deps.hud.toast(`Camera  ${chaseViewLabel(view)}`, 'good');
    } else if (e.code === 'KeyQ' && driving) {
      deps.tuneRadio();
    } else if (e.code === 'KeyE' && driving) {
      deps.skipRadio();
    } else if (e.code === 'KeyL' && driving && !deps.garageSession.inGarage) {
      const dark = deps.garageSession.toggleHeadlights();
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
      deps.hud.toast(dark ? 'Headlights  OFF (Stealth)' : 'Headlights  ON', 'good');
    } else if (e.code === 'KeyU' && driving && !deps.garageSession.inGarage) {
      const result = deps.garageSession.toggleUnderglow();
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
      deps.hud.toast(result.message, result.active ? 'best' : 'good');
    } else if (e.code === 'KeyT' && driving && !deps.garageSession.inGarage) {
      const idx = CAR_TUNE_IDS.indexOf(deps.hud.tune);
      const next = CAR_TUNE_IDS[(idx + 1) % CAR_TUNE_IDS.length] ?? 'street';
      deps.hud.setTune(next);
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
    } else if (e.code === 'KeyR' && driving && !deps.garageSession.inGarage) {
      deps.controls.queueCommand({ kind: 'reset-car' });
    } else if (e.code === 'KeyG' && driving && !deps.garageSession.inGarage) {
      deps.controls.queueCommand({ kind: 'toggle-transmission' });
    } else if (e.code === 'KeyZ' && driving && !deps.garageSession.inGarage && me.manualDrive.mode === 'manual') {
      deps.controls.queueCommand({ kind: 'shift-down' });
    } else if (e.code === 'KeyX' && driving && !deps.garageSession.inGarage && me.manualDrive.mode === 'manual') {
      deps.controls.queueCommand({ kind: 'shift-up' });
    } else if (onFoot && e.code === 'KeyI') {
      deps.hud.toast(me.player.walking ? 'Jog' : 'Walk · Shift to sprint', 'good');
    } else if (onFoot && e.code === 'Digit0' && !deps.getBuildKind() && !me.inv.using) {
      deps.hud.toast(me.inv.activeSlot === 0 ? 'Draw' : 'Hands free · G Dance · K Gesture · L Fold arms', 'good');
    } else if (e.code === 'KeyU' && onFoot) {
      if (me.player.ragdoll || me.inv.using) return;
      const pick = pickQuickHeal(me.inv, me.player.hp, me.player.shield, MOVE.maxHp, MOVE.maxShield);
      if (!pick) {
        const full = me.player.hp >= MOVE.maxHp && me.player.shield >= MOVE.maxShield;
        deps.hud.toast(full ? 'Full HP & Shield' : 'No heals in pack', 'good');
      } else {
        deps.setBuildKind(null);
        deps.controls.queueCommand({ kind: 'quick-heal' });
      }
    } else if (e.code === 'KeyN' && deps.sim.mode === 'freeroam' && !driving && !me.player.alive && (deps.canManualRespawn?.() ?? true)) {
      deps.controls.queueCommand({ kind: 'respawn' });
    } else if (onFoot && (e.code === 'KeyB' || e.code === 'KeyZ' || e.code === 'Digit8')) {
      const next = deps.getBuildKind() ? null : 'wall';
      deps.setBuildKind(next);
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
      deps.hud.toast(next ? 'Build Hammer · Stairs [Q] Wall [R] Floor [E]' : 'Combat Mode', 'good');
    } else if (onFoot && e.code === 'KeyX') {
      deps.setBuildKind(deps.getBuildKind() === 'ramp' ? null : 'ramp');
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
    } else if (onFoot && deps.getBuildKind() && (e.code === 'KeyQ' || e.code === 'KeyR' || e.code === 'KeyE')) {
      deps.setBuildKind(e.code === 'KeyQ' ? 'ramp' : e.code === 'KeyR' ? 'wall' : 'floor');
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
    } else if (onFoot && deps.getBuildKind() && e.code === 'KeyT') {
      deps.setBuildRotSteps((deps.getBuildRotSteps() + 1) & 3);
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume, RUNTIME_KEYS.rotateRate);
    } else if (onFoot && !deps.getBuildKind() && e.code === 'KeyT') {
      if ((me.inv.throwables[me.inv.activeThrowable] ?? 0) <= 0) {
        const cur = THROWABLE_DEFS[me.inv.activeThrowable];
        deps.hud.toast(`Out of ${cur.name}s  ·  [9] Cycle`, 'bad');
      } else {
        deps.throwables?.startCook(deps.sim, deps.getBuildKind());
      }
    } else if (onFoot && !deps.getBuildKind() && e.code === 'Backquote') {
      const w = activeWeapon(me.inv);
      if (w && availableFireModes(w.id).length > 1) {
        const curMode = me.gunplay.weaponId === w.id ? me.gunplay.fireMode : defaultFireMode(w.id);
        const nextMode = cycleFireMode(w.id, curMode);
        deps.controls.queueCommand({ kind: 'cycle-fire-mode' });
        deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
        deps.hud.toast(`Fire Mode  ·  ${fireModeLabel(nextMode)}`, 'good');
      }
    } else if (onFoot && !deps.getBuildKind() && e.code === 'Digit9') {
      deps.throwables?.cancelCook();
      deps.controls.queueCommand({ kind: 'cycle-throwable' });
      deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
    } else if (!driving && (e.code === 'KeyQ' || (RUNTIME_KEYS.weaponSlotCodes as readonly string[]).includes(e.code))) {
      deps.setBuildKind(null);
    }
  });

  deps.win.addEventListener('keyup', (e) => {
    if (e.code === 'KeyT' && deps.throwables?.cooking) {
      deps.throwables.releaseCook(deps.controls);
    }
  });
  deps.win.addEventListener('blur', () => {
    deps.throwables?.cancelCook();
  });

  deps.canvas.addEventListener('mousedown', (e) => {
    const buildKind = deps.getBuildKind();
    const me = deps.sim.primaryHuman();
    if (!buildKind || deps.hud.menu.isOpen || deps.garageSession.mapOpen || me.player.mode.kind !== 'on-foot' || !me.player.alive) return;
    if (e.button === 0 && !deps.controls.lastClickWasLock) {
      const rotSteps = deps.getBuildRotSteps();
      const preview = computeBuildPreview(
        buildKind, me.player.x, me.player.y, me.player.z, me.player.yaw, rotSteps,
        deps.sim.world, deps.sim.builds, deps.sim.vehicles,
      );
      const verdict = evaluateBuildClick(me.materials, preview.valid);
      if (!verdict.ok) {
        deps.audio.play('ui-click', RUNTIME_KEYS.clickVolume);
        deps.hud.toast(verdict.message, 'bad');
        return;
      }
      deps.controls.queueCommand({ kind: 'place-build', buildKind, rotSteps });
    } else if (e.button === 2) {
      deps.controls.queueCommand({ kind: 'hammer-swing' });
    }
  });
}
