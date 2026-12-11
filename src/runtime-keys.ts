import type { BuildKind } from '../sim/building.ts';
import { BOUNTY_RULES } from '../sim/bounties.ts';
import type { CoastlineSim } from '../sim/game.ts';
import { pickQuickHeal } from '../sim/inventory.ts';
import { MOVE } from '../sim/player.ts';
import type { Vehicle } from '../sim/vehicles.ts';
import type { GameAudio } from './audio/audio.ts';
import { chaseViewLabel, type HybridCamera } from './camera/hybrid-camera.ts';
import type { FreeroamActivity } from './hud/freeroam-activity.ts';
import type { LobbyBoard } from './hud/lobby-board.ts';
import type { RainlineHud } from './hud/rainline-hud.ts';
import type { Controls } from './input.ts';
import type { GarageSession } from './open-world/garage-session.ts';
import type { Stage } from './render/stage.ts';

const RUNTIME_KEYS = {
  hornVolume: 0.7,
  weaponSlotCodes: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7'],
} as const;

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
  readonly resetRide: () => void;
  readonly tuneRadio: () => void;
  readonly skipRadio: () => void;
  readonly syncAudioSetting: (volume: number, muted: boolean) => void;
  readonly getBuildKind: () => BuildKind | null;
  readonly setBuildKind: (next: BuildKind | null) => void;
  readonly getBuildRotSteps: () => number;
  readonly setBuildRotSteps: (next: number) => void;
}

export function installRuntimeKeys(deps: RuntimeKeyDeps): void {
  deps.win.document.addEventListener('pointerlockchange', () => {
    if (deps.win.document.pointerLockElement !== null || deps.hud.menu.isOpen) return;
    const mode = deps.sim.primaryHuman().player.mode.kind;
    if (mode === 'on-foot' && deps.sim.primaryHuman().player.alive) deps.hud.menu.open();
  });
  deps.hud.menu.onClose(() => {
    if (deps.sim.primaryHuman().player.mode.kind !== 'on-foot' || typeof deps.canvas.requestPointerLock !== 'function') return;
    void Promise.resolve(deps.canvas.requestPointerLock()).catch(() => undefined);
  });
  deps.win.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const driving = deps.sim.primaryHuman().player.mode.kind === 'driving';
    if (e.code === 'Escape') {
      e.preventDefault();
      deps.hud.menu.toggle();
    } else if (deps.hud.menu.isOpen) {
      return;
    } else if (e.code === 'KeyP') {
      deps.lobbyBoard.toggle();
    } else if (e.code === 'KeyJ') {
      if (e.shiftKey) deps.freeroamActivity.cycleSprintCourse(driving);
      else deps.freeroamActivity.toggleSprint(deps.activeVehicle(), driving);
    } else if (e.code === 'KeyM') {
      const next = deps.hud.toggleMute();
      deps.syncAudioSetting(next.volume, next.muted);
      deps.hud.toast(next.muted ? 'Muted' : 'Sound on', 'good');
    } else if (e.code === 'KeyH' && driving) {
      deps.audio.play('horn', RUNTIME_KEYS.hornVolume);
    } else if (e.code === 'KeyH' && !driving && deps.sim.primaryHuman().player.alive) {
      const me = deps.sim.primaryHuman();
      const hv = (me.lastVehicleId !== null ? deps.sim.vehicles.find((v) => v.id === me.lastVehicleId) : undefined) ?? deps.sim.vehicles[0];
      const dist = hv ? Math.hypot(hv.car.x - me.player.x, hv.car.z - me.player.z) : 0;
      if (!hv || hv.hp <= 0) deps.hud.toast('Coupe wrecked · respawning soon', 'bad');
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
    } else if (e.code === 'KeyR' && driving && !deps.garageSession.inGarage) {
      deps.controls.queueCommand({ kind: 'reset-car' });
      const v = deps.activeVehicle();
      deps.resetRide();
      if (v) deps.cameraRig.snapCar(v.car);
      deps.stage.resetShutter();
    } else if (e.code === 'KeyU' && !driving && deps.sim.primaryHuman().player.alive) {
      const me = deps.sim.primaryHuman();
      if (me.player.ragdoll || me.inv.using) return;
      const pick = pickQuickHeal(me.inv, me.player.hp, me.player.shield, MOVE.maxHp, MOVE.maxShield);
      if (!pick) {
        const full = me.player.hp >= MOVE.maxHp && me.player.shield >= MOVE.maxShield;
        deps.hud.toast(full ? 'Full HP & Shield' : 'No heals in pack', 'good');
      } else {
        deps.setBuildKind(null);
        deps.controls.queueCommand({ kind: 'quick-heal' });
      }
    } else if (e.code === 'KeyN' && !driving && !deps.sim.primaryHuman().player.alive) {
      deps.controls.queueCommand({ kind: 'respawn' });
      deps.hud.toast('Respawned on Main Street', 'good');
    } else if (!driving && (e.code === 'KeyB' || e.code === 'Digit8')) {
      const next = deps.getBuildKind() ? null : 'wall';
      deps.setBuildKind(next);
      deps.hud.toast(next ? 'Build Hammer · Wall [Z] Ramp [X] Floor [V]' : 'Combat Mode', 'good');
    } else if (!driving && e.code === 'KeyZ') {
      deps.setBuildKind(deps.getBuildKind() === 'wall' ? null : 'wall');
    } else if (!driving && e.code === 'KeyX') {
      deps.setBuildKind(deps.getBuildKind() === 'ramp' ? null : 'ramp');
    } else if (!driving && e.code === 'KeyV') {
      deps.setBuildKind(deps.getBuildKind() === 'floor' ? null : 'floor');
    } else if (!driving && deps.getBuildKind() && e.code === 'KeyR') {
      deps.setBuildRotSteps((deps.getBuildRotSteps() + 1) & 3);
    } else if (!driving && (RUNTIME_KEYS.weaponSlotCodes as readonly string[]).includes(e.code)) {
      deps.setBuildKind(null);
    }
  });

  deps.canvas.addEventListener('mousedown', (e) => {
    const buildKind = deps.getBuildKind();
    if (!buildKind || deps.sim.primaryHuman().player.mode.kind !== 'on-foot') return;
    if (e.button === 0 && !deps.controls.lastClickWasLock) {
      deps.controls.queueCommand({ kind: 'place-build', buildKind, rotSteps: deps.getBuildRotSteps() });
    } else if (e.button === 2) {
      deps.controls.queueCommand({ kind: 'hammer-swing' });
    }
  });
}
