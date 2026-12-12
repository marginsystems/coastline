import type { BuildKind } from '../sim/building.ts';
import type { CoastlineSim } from '../sim/game.ts';
import {
  sampleThrowArc,
  THROWABLE_DEFS,
  THROWABLE_SIM,
  type ThrowableArcSample,
  type ThrowableKind,
} from '../sim/throwables.ts';
import type { CombatSfx } from './audio/combat-sfx.ts';
import type { ThrowableCookHud } from './hud/onfoot-hud.ts';
import type { Controls } from './input.ts';

const COOK_TUNE = {
  eyeHeight: 1.48,
  crouchEyeHeight: 1.02,
  forwardOffset: 0.55,
  autoReleaseMarginSec: 0.14,
} as const;

export interface ThrowableControllerFrame {
  readonly preview: ThrowableArcSample | null;
  readonly previewKind: ThrowableKind;
  readonly cookHud: ThrowableCookHud | null;
}

export interface ThrowableController {
  readonly cooking: boolean;
  startCook(sim: CoastlineSim, buildKind: BuildKind | null): boolean;
  releaseCook(controls: Controls): boolean;
  cancelCook(): void;
  step(sim: CoastlineSim, controls: Controls, buildKind: BuildKind | null, dt: number): ThrowableControllerFrame;
}

export function createThrowableController(combatSfx: CombatSfx): ThrowableController {
  let activeKind: ThrowableKind | null = null;
  let cookSeconds = 0;

  const release = (controls: Controls): boolean => {
    if (!activeKind) return false;
    controls.queueCommand({ kind: 'throw-grenade', throwable: activeKind, cookSeconds });
    activeKind = null;
    cookSeconds = 0;
    return true;
  };

  return {
    get cooking() {
      return activeKind !== null;
    },
    startCook(sim, buildKind) {
      if (activeKind || buildKind !== null) return false;
      const h = sim.primaryHuman();
      const p = h.player;
      if (!p.alive || p.mode.kind !== 'on-foot' || p.ragdoll || p.swimming || p.recovery > 0) return false;
      const kind = h.inv.activeThrowable;
      if ((h.inv.throwables[kind] ?? 0) <= 0) return false;
      activeKind = kind;
      cookSeconds = 0;
      combatSfx.playPinPull?.();
      return true;
    },
    releaseCook: release,
    cancelCook() {
      activeKind = null;
      cookSeconds = 0;
    },
    step(sim, controls, buildKind, dt) {
      const h = sim.primaryHuman();
      const p = h.player;
      if (!activeKind) {
        return { preview: null, previewKind: h.inv.activeThrowable, cookHud: null };
      }
      if (buildKind !== null || !p.alive || p.mode.kind !== 'on-foot' || p.ragdoll || p.swimming || (h.inv.throwables[activeKind] ?? 0) <= 0) {
        activeKind = null;
        cookSeconds = 0;
        return { preview: null, previewKind: h.inv.activeThrowable, cookHud: null };
      }
      const def = THROWABLE_DEFS[activeKind];
      cookSeconds += Math.max(0, dt);
      const maxCook = Math.max(0.2, def.fuse - THROWABLE_SIM.minCookFuse - COOK_TUNE.autoReleaseMarginSec);
      if (cookSeconds >= maxCook) {
        const firedKind = activeKind;
        release(controls);
        return { preview: null, previewKind: firedKind, cookHud: null };
      }
      const yaw = controls.yaw;
      const pitch = controls.pitch;
      const eyeY = p.y + (p.crouched ? COOK_TUNE.crouchEyeHeight : COOK_TUNE.eyeHeight);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const wallDist = sim.world.shotRayDist({ x: p.x, y: eyeY, z: p.z }, { x: fx, y: 0, z: fz }, COOK_TUNE.forwardOffset + 0.16);
      const reach = Math.max(0.05, Math.min(COOK_TUNE.forwardOffset, wallDist - 0.16));
      const origin = {
        x: p.x + fx * reach,
        y: eyeY,
        z: p.z + fz * reach,
      };
      const preview = sampleThrowArc(origin, yaw, pitch, activeKind, sim.world, p.vx, p.vz);
      const remaining = Math.max(THROWABLE_SIM.minCookFuse, def.fuse - cookSeconds);
      return {
        preview,
        previewKind: activeKind,
        cookHud: {
          kind: activeKind,
          progress: Math.min(1, cookSeconds / Math.max(0.2, def.fuse - THROWABLE_SIM.minCookFuse)),
          remaining,
        },
      };
    },
  };
}
