import { nearestHospital } from '../../sim/world/hospital.ts';
import { createReticle, spreadRadius } from './crosshair.ts';
import { BUILD_GRID, findBuildPieceInFront, formatBuildPiecePrompt, type BuildKind } from '../../sim/building.ts';
import { SIM_RULES, type CoastlineSim } from '../../sim/game.ts';
import { ACTIVE_RELOAD, availableFireModes, fireModeLabel, type WeaponFireMode } from '../../sim/gunplay.ts';
import { activeWeapon, HEAL_BY_SLOT, HEALS, pickQuickHeal, type HealId, type Inventory } from '../../sim/inventory.ts';
import { MOVE, type PlayerMode } from '../../sim/player.ts';
import { findActiveSupplyDropTarget, type ActiveSupplyDropTarget } from '../../sim/supply-drops.ts';
import { THROWABLE_DEFS, type ThrowableKind } from '../../sim/throwables.ts';
import { WEAPONS, type WeaponId } from '../../sim/weapons.ts';
import { compassBearing } from '../sim-events.ts';
import { createNetPill } from './net-pill.ts';
import { createSniperScope } from './sniper-scope.ts';
import type { ActivityObjectiveView } from './freeroam-activity.ts';
import { createSprintStrip } from './sprint-strip.ts';
import { keyless, TOUCH } from './touch-text.ts';

export const ONFOOT_HUD_TUNE = {
  lowHpThreshold: 30,
  lowAmmoRatio: 0.25,
  heartbeatIntervalSeconds: 1.05,
  quickHealHpThreshold: 70,
  quickHealShieldThreshold: 25,
  opacityZeroCutoff: 0.001,
  opacityFullCutoff: 0.999,
  hintSeconds: 14,
} as const;

export function formatBarScale(value: number, max = 100): string {
  const ratio = Number.isFinite(value) && max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return `scaleX(${ratio.toFixed(3)})`;
}

export function formatOpacity(value: number): string {
  if (!Number.isFinite(value) || value <= ONFOOT_HUD_TUNE.opacityZeroCutoff) return '0';
  if (value >= ONFOOT_HUD_TUNE.opacityFullCutoff) return '1';
  return value.toFixed(3);
}

export function keyHintTimeLeft(left: number, dt: number, idle: boolean): number {
  return idle ? ONFOOT_HUD_TUNE.hintSeconds : Math.max(0, left - dt);
}

const QUICK_HEAL_SHORT: Readonly<Record<HealId, string>> = {
  small_hp: 'BANDAGE',
  large_hp: 'FIRST AID',
  medkit: 'MED KIT',
  small_shield: 'MINI SHIELD',
  large_shield: 'BIG SHIELD',
};

export interface QuickHealSuggestion {
  readonly heal: HealId;
  readonly slot: number;
  readonly stat: 'hp' | 'shield';
  readonly label: string;
}

export function selectQuickHealSuggestion(
  inv: Inventory,
  hp: number,
  shield: number,
  alive = true,
): QuickHealSuggestion | null {
  if (!alive || inv.using) return null;
  if (hp > ONFOOT_HUD_TUNE.quickHealHpThreshold && shield > ONFOOT_HUD_TUNE.quickHealShieldThreshold) return null;
  const heal = pickQuickHeal(inv, hp, shield, MOVE.maxHp, MOVE.maxShield);
  if (!heal) return null;
  const def = HEALS[heal];
  return {
    heal,
    slot: def.slot,
    stat: def.stat,
    label: `[U] ${QUICK_HEAL_SHORT[heal]}`,
  };
}

export interface EliminationRecap {
  readonly killerName: string;
  readonly weapon: string;
  readonly distanceMetres?: number;
}

export function formatEliminatedBanner(recap: EliminationRecap | null, secondsLeft: number | null): string {
  const respawnPart = secondsLeft !== null ? ` · RESPAWNING IN ${Math.max(0.1, secondsLeft).toFixed(1)}s` : '';
  if (!recap) return `ELIMINATED${respawnPart}`;
  const distPart = recap.distanceMetres !== undefined && recap.distanceMetres > 0 ? ` · ${recap.distanceMetres}m` : '';
  return `ELIMINATED BY ${recap.killerName} · ${recap.weapon}${distPart}${respawnPart}`;
}

export function shouldShowSniperScope(
  modeKind: PlayerMode['kind'],
  weaponId: WeaponId | null,
  ads: boolean,
  buildKind: BuildKind | null,
  alive: boolean,
  ragdoll: boolean,
): boolean {
  return modeKind === 'on-foot' && weaponId === 'sniper' && ads && buildKind === null && alive && !ragdoll;
}

export function formatEmptyMagPrompt(weaponName: string, reserveAmmo: number): string {
  return reserveAmmo > 0 ? `[R] Reload ${weaponName}` : `${weaponName} Empty · [Q] Switch Weapon`;
}

export function formatObjectiveDistance(fromX: number, fromZ: number, toX: number, toZ: number): string {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.round(Math.hypot(dx, dz));
  return dist > 0 ? `${dist}m ${compassBearing(dx, dz)}` : '0m';
}

export function formatSupplyDropObjective(
  target: Pick<ActiveSupplyDropTarget, 'stage' | 'x' | 'z'>,
  fromX: number,
  fromZ: number,
  reward: number = SIM_RULES.supplyChestReward,
): string {
  const title = target.stage === 'landed' ? 'SUPPLY DROP LANDED' : 'SUPPLY DROP';
  return `${title} · ${formatObjectiveDistance(fromX, fromZ, target.x, target.z)} · $${reward}`;
}

export interface OnFootHudAudioCues {
  onHeartbeat(intensity: number): void;
  onHealComplete(): void;
}

export interface ThrowableCookHud {
  readonly kind: ThrowableKind;
  readonly progress: number;
  readonly remaining: number;
}

export interface OnFootHud {
  update(
    sim: CoastlineSim,
    buildKind: BuildKind | null,
    locked: boolean,
    ads: boolean,
    dt: number,
    objectiveOverride?: ActivityObjectiveView | null,
    holdBreath?: boolean,
    throwableCook?: ThrowableCookHud | null,
    suppressDeadBanner?: boolean,
  ): void;
  flashHit(tier: 'body' | 'head' | 'kill' | 'shield' | 'shieldBreak'): void;
  flashDamaged(shieldBroken: boolean): void;
  setEliminatedBy(recap: EliminationRecap): void;
  kickCrosshair(px: number): void;
  pushFeed(text: string, tone?: 'kill' | 'feat'): void;
  setMultiplayerStatus(text: string, online: boolean): void;
  onToggleMultiplayer(handler: () => void): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
};

export function createOnFootHud(root: HTMLElement, audioCues?: OnFootHudAudioCues, camera?: { readonly fov: number }): OnFootHud {
  const wrap = el('div', 'onfoot-hud');

  const damageVignette = el('div', 'of-dmg-vignette');
  const shieldFlash = el('div', 'of-shield-flash');
  const deadBanner = el('div', 'of-dead-banner');
  const mpHandlers: (() => void)[] = [];
  const netPill = createNetPill('SOLO · CONNECT MULTIPLAYER', () => {
    for (const h of mpHandlers) h();
  });
  const objectivePill = el('div', 'of-objective');
  const sprintStrip = createSprintStrip(root);

  const crosshair = el('div', 'of-crosshair');
  for (let i = 0; i < 4; i++) crosshair.append(document.createElement('i'));
  const sniperScope = createSniperScope(wrap);
  const reloadRing = el('div', 'of-reload-ring');
  const activeReloadBand = el('div', 'of-active-reload-band');
  const cookRing = el('div', 'of-cook-ring');
  const empStallPill = el('div', 'emp-stall-pill');
  const empStallLabel = el('span', '', 'EMP STALLED');
  const empStallTimer = el('span', 'emp-stall-timer', '0.0s');
  empStallPill.append(empStallLabel, empStallTimer);
  const hitmarker = el('div', 'of-hitmarker');
  const prompt = el('div', 'of-prompt');
  const lockHint = el('div', 'of-lock-hint', 'Click\u00a0to\u00a0aim · ↑\u00a0Phone · V\u00a0Zoom · R\u00a0Reload · T\u00a0Throw · F\u00a0Car · Z\u00a0Build · Enter\u00a0Talk');
  const feed = el('div', 'of-feed');

  const bottom = el('div', 'of-bottom');
  const vitals = el('div', 'of-vitals');
  const hpFill = el('div', 'of-bar-fill hp');
  const shFill = el('div', 'of-bar-fill sh');
  const hpVal = el('span', 'of-val hp-val', '100');
  const shVal = el('span', 'of-val', '50');
  const woodVal = el('span', 'of-wood', 'WOOD 300');
  const statsVal = el('span', 'of-stats', '$0 · 0K');
  const stanceTag = el('span', 'of-stance', '');
  const healNudge = el('span', 'of-heal-nudge', '');
  const throwBadge = el('div', 'of-throwable-badge');
  throwBadge.dataset['kind'] = 'frag';
  const throwKey = el('span', 'of-throwable-key', 'T');
  const throwName = el('span', 'of-throwable-name', 'FRAG');
  const throwCount = el('span', 'of-throwable-count', '×2');
  throwBadge.append(throwKey, throwName, throwCount);
  const fireModePill = el('span', 'of-fire-mode-pill', '[~] AUTO');
  fireModePill.dataset['mode'] = 'auto';
  const makeBar = (label: string, fill: HTMLElement, val: HTMLElement): HTMLElement => {
    const row = el('div', 'of-bar-row');
    row.append(el('span', 'of-bar-lbl', label));
    const track = el('div', 'of-bar-track');
    track.append(fill);
    row.append(track, val);
    return row;
  };
  vitals.append(makeBar('HP', hpFill, hpVal), makeBar('SH', shFill, shVal), woodVal, statsVal, fireModePill, throwBadge, stanceTag, healNudge);

  const hotbar = el('div', 'of-hotbar');
  interface HotbarSlotCache {
    readonly box: HTMLElement;
    readonly name: HTMLElement;
    readonly count: HTMLElement;
    active: boolean;
    rarity: string;
    ammo: string;
    empty: boolean;
    suggest: string;
    nameText: string;
    countText: string;
  }
  const slots: HotbarSlotCache[] = [];
  for (let i = 1; i <= 8; i++) {
    const box = el('div', 'of-slot');
    box.append(el('span', 'of-slot-key', i === 8 ? 'Z' : String(i)));
    const initialName = i === 8 ? 'Hammer' : '';
    const name = el('span', 'of-slot-name', initialName);
    const count = el('span', 'of-slot-count', '');
    box.append(name, count);
    hotbar.append(box);
    slots.push({
      box, name, count,
      active: false, rarity: '', ammo: '', empty: false, suggest: '',
      nameText: initialName, countText: '',
    });
  }
  const buildBar = el('div', 'of-build-bar');
  const buildPills: Record<BuildKind, HTMLElement> = {
    wall: el('span', 'of-bpill', '[R] Wall'),
    ramp: el('span', 'of-bpill', '[Q] Stairs'),
    floor: el('span', 'of-bpill', '[E] Floor'),
  };
  buildBar.append(buildPills.wall, buildPills.ramp, buildPills.floor, el('span', 'of-bpill', '[T] Rotate · LMB Place · RMB Hammer'));

  bottom.append(prompt, vitals, hotbar, buildBar);
  wrap.append(crosshair, reloadRing, activeReloadBand, cookRing, hitmarker, lockHint, bottom);
  root.append(damageVignette, shieldFlash, deadBanner, netPill.element, objectivePill, empStallPill, feed, wrap);

  let hitTimer = 0;
  let dmgAlpha = 0;
  let shieldAlpha = 0;
  const reticle = createReticle();
  let heartbeatDue = 0;
  let wasUsingHeal: { heal: HealId; count: number } | null = null;
  let prevHp = 100;
  let prevShield = 50;
  let lastRecap: EliminationRecap | null = null;
  let lastOnFoot = false;
  let lastDmgOpacity = '0';
  let lastShieldOpacity = '0';
  let lastDeadShow = false;
  let lastDeadText = '';
  let lastObjShow = false;
  let lastObjKind = '';
  let lastObjText = '';
  let lastXhR = '';
  let lastXhWeapon = '';
  let lastXhAds = '';
  let lastXhAmmo = '';
  let lastXhShow = false;
  let lastRingShow = false;
  let lastRingAction = '';
  let lastRingPct = '';
  let lastLockHidden = false;
  let hintLeft: number = ONFOOT_HUD_TUNE.hintSeconds;
  let lastLowHp = '';
  let lastHpScale = '';
  let lastShScale = '';
  let lastHpText = '100';
  let lastShText = '50';
  let lastWoodText = 'WOOD 300';
  let lastStatsText = '$0 · 0K';
  let lastStanceShow = false;
  let lastStanceText = '';
  let lastStanceMode = '';
  let lastHealShow = false;
  let lastHealText = '';
  let lastHealStat = '';
  let lastBuildShow = false;
  let lastBuildKind: BuildKind | null = null;
  let lastPromptShow = false;
  let lastPromptText = '';
  let lastThrowKind: ThrowableKind = 'frag';
  let lastThrowCount = '';
  let lastThrowEmpty = false;
  let lastThrowCooking = false;
  let lastCookShow = false;
  let lastCookUrgent = false;
  let lastCookPct = '';
  let lastEmpShow = false;
  let lastEmpText = '';
  let lastFireModeShow = false;
  let lastFireMode: WeaponFireMode = 'auto';
  let lastBandShow = false;
  let lastBandInWin = false;
  let lastBandSpent = false;
  let lastReloadResult = 'none';

  return {
    flashHit(tier) {
      hitmarker.dataset['tier'] = tier === 'shield' || tier === 'shieldBreak' ? 'body' : tier;
      hitmarker.classList.toggle('shield', tier === 'shield');
      hitmarker.classList.toggle('shield-break', tier === 'shieldBreak');
      hitmarker.classList.add('show');
      window.clearTimeout(hitTimer);
      hitTimer = window.setTimeout(() => {
        hitmarker.classList.remove('show', 'shield', 'shield-break');
      }, tier === 'kill' || tier === 'shieldBreak' ? 240 : 150);
    },
    flashDamaged(shieldBroken) {
      dmgAlpha = Math.min(1, dmgAlpha + 0.72);
      if (shieldBroken) shieldAlpha = 1;
    },
    setEliminatedBy(recap) {
      lastRecap = recap;
    },
    kickCrosshair(px) {
      reticle.kick(px);
    },
    pushFeed(text, tone = 'kill') {
      const item = el('div', tone === 'feat' ? 'of-feed-item feat' : 'of-feed-item', text);
      feed.prepend(item);
      while (feed.children.length > 4) feed.lastElementChild?.remove();
      window.setTimeout(() => item.remove(), 5500);
    },
    setMultiplayerStatus: netPill.set,
    onToggleMultiplayer(handler) {
      mpHandlers.push(handler);
    },
    update(sim, buildKind, locked, ads, dt, objectiveOverride = null, holdBreath = false, throwableCook = null, suppressDeadBanner = false) {
      const h = sim.primaryHuman();
      const p = h.player;
      const onFoot = p.mode.kind !== 'driving';
      if (onFoot !== lastOnFoot) {
        lastOnFoot = onFoot;
        wrap.classList.toggle('active', onFoot);
      }

      dmgAlpha = Math.max(0, dmgAlpha - dt * 2.1);
      shieldAlpha = Math.max(0, shieldAlpha - dt * 2.6);
      const lowHpPulse = p.alive && p.hp < 35 ? (35 - p.hp) / 35 * 0.45 : 0;
      const nextDmgOpacity = formatOpacity(Math.min(0.92, Math.max(dmgAlpha, lowHpPulse)));
      if (nextDmgOpacity !== lastDmgOpacity) {
        lastDmgOpacity = nextDmgOpacity;
        damageVignette.style.opacity = nextDmgOpacity;
      }
      const nextShieldOpacity = formatOpacity(shieldAlpha);
      if (nextShieldOpacity !== lastShieldOpacity) {
        lastShieldOpacity = nextShieldOpacity;
        shieldFlash.style.opacity = nextShieldOpacity;
      }

      if (audioCues) {
        if (wasUsingHeal && !h.inv.using && p.alive && h.inv.heals[wasUsingHeal.heal] < wasUsingHeal.count && (p.hp > prevHp || p.shield > prevShield)) {
          audioCues.onHealComplete();
        }
        wasUsingHeal = h.inv.using ? { heal: h.inv.using.heal, count: h.inv.heals[h.inv.using.heal] } : null;
        prevHp = p.hp;
        prevShield = p.shield;
        if (p.alive && p.hp < ONFOOT_HUD_TUNE.lowHpThreshold) {
          heartbeatDue -= dt;
          if (heartbeatDue <= 0) {
            heartbeatDue = ONFOOT_HUD_TUNE.heartbeatIntervalSeconds;
            audioCues.onHeartbeat(1 - p.hp / ONFOOT_HUD_TUNE.lowHpThreshold);
          }
        } else {
          heartbeatDue = 0;
        }
      }

      const deadShow = !p.alive && !suppressDeadBanner;
      const drivenVeh = p.mode.kind === 'driving'
        ? sim.vehicles.find((v) => v.id === (p.mode.kind === 'driving' ? p.mode.vehicleId : -1)) ?? null
        : null;
      const empRemain = drivenVeh?.empStallTimer ?? 0;
      const empShow = empRemain > 0.05;
      if (empShow !== lastEmpShow) {
        lastEmpShow = empShow;
        empStallPill.classList.toggle('show', empShow);
      }
      if (empShow) {
        const nextEmp = `${empRemain.toFixed(1)}s`;
        if (nextEmp !== lastEmpText) { lastEmpText = nextEmp; empStallTimer.textContent = nextEmp; }
      }
      if (deadShow) {
        const left = sim.mode === 'freeroam' ? Math.max(0.1, SIM_RULES.freeroamRespawnSeconds - h.respawnTimer) : null;
        const deadText = formatEliminatedBanner(lastRecap, left);
        if (deadText !== lastDeadText) {
          lastDeadText = deadText;
          deadBanner.textContent = deadText;
        }
      } else {
        lastRecap = null;
      }
      if (deadShow !== lastDeadShow) {
        lastDeadShow = deadShow;
        deadBanner.classList.toggle('show', deadShow);
      }

      const drop = findActiveSupplyDropTarget(sim.supplyDrops, sim.loot.chests, p.x, p.z);
      const bountyBot = sim.bounty.targetBotId !== null ? sim.bots.find((b) => b.id === sim.bounty.targetBotId && b.player.alive) : null;
      let objShow = false;
      let objKind = '';
      let objText = '';
      sprintStrip.update(objectiveOverride?.kind === 'race' ? objectiveOverride.progress : null);
      if (objectiveOverride?.kind === 'race') {
        objShow = false;
      } else if (objectiveOverride) {
        objShow = true;
        objKind = objectiveOverride.kind;
        objText = objectiveOverride.text;
      } else if (drop) {
        objShow = true;
        objKind = 'drop';
        objText = formatSupplyDropObjective(drop, p.x, p.z);
      } else if (bountyBot) {
        objShow = true;
        objKind = 'bounty';
        objText = `BOUNTY · ${bountyBot.name} · ${formatObjectiveDistance(p.x, p.z, bountyBot.player.x, bountyBot.player.z)} · $${sim.bounty.reward}`;
      }
      if (objShow) {
        if (objText !== lastObjText) {
          lastObjText = objText;
          objectivePill.textContent = objText;
        }
        if (objKind !== lastObjKind) {
          lastObjKind = objKind;
          objectivePill.dataset['kind'] = objKind;
        }
      }
      if (objShow !== lastObjShow) {
        lastObjShow = objShow;
        objectivePill.classList.toggle('show', objShow);
      }

      const hintIdle = !onFoot || locked || !p.alive || p.mode.kind !== 'on-foot';
      hintLeft = keyHintTimeLeft(hintLeft, dt, hintIdle);

      if (!onFoot) {
        sniperScope.update(false, false, false, 0, camera?.fov ?? 64, sim, dt);
        if (lastCookShow) { lastCookShow = false; cookRing.classList.remove('show'); }
        if (lastCookUrgent) { lastCookUrgent = false; cookRing.classList.remove('urgent'); }
        if (lastThrowCooking) { lastThrowCooking = false; throwBadge.classList.remove('cooking'); }
        if (lastBandShow || lastBandInWin || lastBandSpent) {
          lastBandShow = false;
          lastBandInWin = false;
          lastBandSpent = false;
          activeReloadBand.classList.remove('show', 'in-window', 'spent');
        }
        if (lastReloadResult !== 'none') {
          lastReloadResult = 'none';
          reloadRing.classList.remove('perfect', 'jam');
        }
        return;
      }

      const activeOnFoot = p.mode.kind === 'on-foot';
      const speed = Math.hypot(p.vx, p.vz);
      const curWeapon = activeWeapon(h.inv);
      const scopedSniper = shouldShowSniperScope(p.mode.kind, curWeapon?.id ?? null, ads, buildKind, p.alive, p.ragdoll !== null);
      sniperScope.update(scopedSniper, holdBreath, p.crouched, speed, camera?.fov ?? 64, sim, dt);
      const targetR = curWeapon ? spreadRadius(curWeapon.id, h.bloom, speed, ads, p.crouched, p.sliding, p.grounded, camera?.fov ?? 64, window.innerHeight) : 5;
      const reloading = h.inv.reloading > 0 && h.inv.reloadTotal > 0;
      const xhRadius = reticle.update(dt, targetR);
      const nextXhR = `${xhRadius.toFixed(1)}px`;
      if (nextXhR !== lastXhR) {
        lastXhR = nextXhR;
        crosshair.style.setProperty('--r', nextXhR);
      }
      const nextXhWeapon = curWeapon ? curWeapon.id : 'none';
      if (nextXhWeapon !== lastXhWeapon) {
        lastXhWeapon = nextXhWeapon;
        crosshair.dataset['weapon'] = nextXhWeapon;
      }
      const nextXhAds = ads ? 'on' : 'off';
      if (nextXhAds !== lastXhAds) {
        lastXhAds = nextXhAds;
        crosshair.dataset['ads'] = nextXhAds;
      }
      const nextXhAmmo = curWeapon && curWeapon.mag <= 0 && !reloading ? 'empty' : 'ok';
      if (nextXhAmmo !== lastXhAmmo) {
        lastXhAmmo = nextXhAmmo;
        crosshair.dataset['ammo'] = nextXhAmmo;
      }
      const nextXhShow = activeOnFoot && !p.gesture && curWeapon !== null && buildKind === null && p.alive && !p.ragdoll && !scopedSniper;
      if (nextXhShow !== lastXhShow) {
        lastXhShow = nextXhShow;
        crosshair.classList.toggle('show', nextXhShow);
      }

      const ip = sim.interactPrompt(h.id);
      const openingChest = ip?.kind === 'chest' && ip.progress > 0;
      let ringPct: number | null = null;
      let ringAction = 'reload';
      if (reloading) {
        ringPct = (1 - h.inv.reloading / h.inv.reloadTotal) * 100;
        ringAction = 'reload';
      } else if (h.inv.using && h.inv.using.total > 0) {
        ringPct = (1 - h.inv.using.remaining / h.inv.using.total) * 100;
        ringAction = HEALS[h.inv.using.heal].stat === 'hp' ? 'heal-hp' : 'heal-shield';
      } else if (openingChest) {
        ringPct = ip.progress * 100;
        ringAction = 'chest';
      }
      const nextRingShow = ringPct !== null && p.alive;
      if (nextRingShow !== lastRingShow) {
        lastRingShow = nextRingShow;
        reloadRing.classList.toggle('show', nextRingShow);
      }
      if (ringPct !== null) {
        if (ringAction !== lastRingAction) {
          lastRingAction = ringAction;
          reloadRing.dataset['action'] = ringAction;
        }
        const nextPct = `${Math.max(0, Math.min(100, ringPct)).toFixed(1)}%`;
        if (nextPct !== lastRingPct) {
          lastRingPct = nextPct;
          reloadRing.style.setProperty('--p', nextPct);
        }
      }
      const magReloading = reloading && !h.inv.shellReloading && p.alive;
      if (magReloading !== lastBandShow) { lastBandShow = magReloading; activeReloadBand.classList.toggle('show', magReloading); }
      const relProg01 = magReloading ? 1 - h.inv.reloading / h.inv.reloadTotal : 0;
      const spent = Boolean(h.inv.activeReloadAttempted);
      const inWin = magReloading && !spent && relProg01 >= ACTIVE_RELOAD.windowStart && relProg01 <= ACTIVE_RELOAD.windowEnd;
      if (inWin !== lastBandInWin) { lastBandInWin = inWin; activeReloadBand.classList.toggle('in-window', inWin); }
      if (spent !== lastBandSpent) { lastBandSpent = spent; activeReloadBand.classList.toggle('spent', spent); }
      const relRes = magReloading ? (h.inv.activeReloadResult ?? 'none') : 'none';
      if (relRes !== lastReloadResult) {
        lastReloadResult = relRes;
        reloadRing.classList.toggle('perfect', relRes === 'perfect');
        reloadRing.classList.toggle('jam', relRes === 'jam');
      }
      const showMode = activeOnFoot && p.alive && curWeapon !== null && buildKind === null && availableFireModes(curWeapon.id).length > 1;
      if (showMode !== lastFireModeShow) { lastFireModeShow = showMode; fireModePill.classList.toggle('show', showMode); }
      if (showMode && h.gunplay.fireMode !== lastFireMode) {
        lastFireMode = h.gunplay.fireMode;
        fireModePill.dataset['mode'] = lastFireMode;
        fireModePill.textContent = `[~] ${fireModeLabel(lastFireMode)}`;
      }

      const nextLockHidden = hintIdle || hintLeft === 0;
      if (nextLockHidden !== lastLockHidden) {
        lastLockHidden = nextLockHidden;
        lockHint.hidden = nextLockHidden;
      }

      const nextLowHp = p.alive && p.hp < ONFOOT_HUD_TUNE.lowHpThreshold ? 'on' : 'off';
      if (nextLowHp !== lastLowHp) {
        lastLowHp = nextLowHp;
        vitals.dataset['lowHp'] = nextLowHp;
      }
      const nextHpScale = formatBarScale(p.hp, MOVE.maxHp);
      if (nextHpScale !== lastHpScale) {
        lastHpScale = nextHpScale;
        hpFill.style.transform = nextHpScale;
      }
      const nextShScale = formatBarScale(p.shield, MOVE.maxShield);
      if (nextShScale !== lastShScale) {
        lastShScale = nextShScale;
        shFill.style.transform = nextShScale;
      }
      const nextHpText = String(Math.ceil(p.hp));
      if (nextHpText !== lastHpText) {
        lastHpText = nextHpText;
        hpVal.textContent = nextHpText;
      }
      const nextShText = String(Math.ceil(p.shield));
      if (nextShText !== lastShText) {
        lastShText = nextShText;
        shVal.textContent = nextShText;
      }
      const nextWoodText = `WOOD ${h.materials}`;
      if (nextWoodText !== lastWoodText) {
        lastWoodText = nextWoodText;
        woodVal.textContent = nextWoodText;
      }
      const nextStatsText = `$${h.cash.toLocaleString('en-US')} · ${h.kills}K${h.streak > 1 ? ` · ${h.streak}×` : ''}`;
      if (nextStatsText !== lastStatsText) {
        lastStatsText = nextStatsText;
        statsVal.textContent = nextStatsText;
      }
      const stanceText = p.sliding ? 'SLIDE' : p.crouched ? 'CROUCH' : '';
      const stanceShow = stanceText.length > 0;
      if (stanceShow !== lastStanceShow) {
        lastStanceShow = stanceShow;
        stanceTag.classList.toggle('show', stanceShow);
      }
      if (stanceShow) {
        if (stanceText !== lastStanceText) {
          lastStanceText = stanceText;
          stanceTag.textContent = stanceText;
        }
        const nextMode = p.sliding ? 'slide' : 'crouch';
        if (nextMode !== lastStanceMode) {
          lastStanceMode = nextMode;
          stanceTag.dataset['mode'] = nextMode;
        }
      }
      const healSuggestion = selectQuickHealSuggestion(h.inv, p.hp, p.shield, p.alive && !p.ragdoll);
      const healShow = healSuggestion !== null;
      if (healShow !== lastHealShow) {
        lastHealShow = healShow;
        healNudge.classList.toggle('show', healShow);
      }
      if (healSuggestion) {
        if (healSuggestion.label !== lastHealText) {
          lastHealText = healSuggestion.label;
          healNudge.textContent = keyless(healSuggestion.label);
        }
        if (healSuggestion.stat !== lastHealStat) {
          lastHealStat = healSuggestion.stat;
          healNudge.dataset['stat'] = healSuggestion.stat;
        }
      }

      for (let i = 0; i < 7; i++) {
        const s = slots[i];
        if (!s) continue;
        const slotNum = i + 1;
        const nextActive = buildKind === null && h.inv.activeSlot === slotNum;
        if (nextActive !== s.active) {
          s.active = nextActive;
          s.box.classList.toggle('active', nextActive);
        }
        if (i < 2) {
          if (s.empty) {
            s.empty = false;
            delete s.box.dataset['empty'];
          }
          if (s.suggest !== '') {
            s.suggest = '';
            delete s.box.dataset['suggest'];
          }
          const w = h.inv.slots[i];
          const nextRarity = w ? w.rarity : '';
          const spec = w ? WEAPONS[w.id] : null;
          const nextAmmo = w && spec
            ? (w.mag === 0 ? 'empty' : w.mag <= Math.ceil(spec.mag * ONFOOT_HUD_TUNE.lowAmmoRatio) ? 'low' : '')
            : '';
          const nextName = spec ? spec.name : 'Empty';
          const nextCount = w && spec ? `${w.mag}/${h.inv.ammo[spec.ammo]}` : '';
          if (nextRarity !== s.rarity) {
            s.rarity = nextRarity;
            if (nextRarity) s.box.dataset['rarity'] = nextRarity;
            else delete s.box.dataset['rarity'];
          }
          if (nextAmmo !== s.ammo) {
            s.ammo = nextAmmo;
            if (nextAmmo) s.box.dataset['ammo'] = nextAmmo;
            else delete s.box.dataset['ammo'];
          }
          if (nextName !== s.nameText) {
            s.nameText = nextName;
            s.name.textContent = nextName;
          }
          if (nextCount !== s.countText) {
            s.countText = nextCount;
            s.count.textContent = nextCount;
          }
        } else {
          const healId = HEAL_BY_SLOT[slotNum];
          const qty = healId ? h.inv.heals[healId] : 0;
          const nextEmpty = qty <= 0;
          const nextSuggest = healSuggestion && healSuggestion.slot === slotNum ? healSuggestion.stat : '';
          const nextName = healId ? HEALS[healId].name : 'Empty';
          const nextCount = qty > 0 ? `×${qty}` : '';
          if (nextEmpty !== s.empty) {
            s.empty = nextEmpty;
            if (nextEmpty) s.box.dataset['empty'] = 'on';
            else delete s.box.dataset['empty'];
          }
          if (nextSuggest !== s.suggest) {
            s.suggest = nextSuggest;
            if (nextSuggest) s.box.dataset['suggest'] = nextSuggest;
            else delete s.box.dataset['suggest'];
          }
          if (nextName !== s.nameText) {
            s.nameText = nextName;
            s.name.textContent = nextName;
          }
          if (nextCount !== s.countText) {
            s.countText = nextCount;
            s.count.textContent = nextCount;
          }
        }
      }
      const hammerSlot = slots[7];
      if (hammerSlot) {
        const nextHammerActive = buildKind !== null;
        if (nextHammerActive !== hammerSlot.active) {
          hammerSlot.active = nextHammerActive;
          hammerSlot.box.classList.toggle('active', nextHammerActive);
        }
        const nextHammerCount = buildKind === 'ramp' ? 'STAIRS' : buildKind ? buildKind.toUpperCase() : 'Build';
        if (nextHammerCount !== hammerSlot.countText) {
          hammerSlot.countText = nextHammerCount;
          hammerSlot.count.textContent = nextHammerCount;
        }
      }
      const nextBuildShow = buildKind !== null;
      const activeT = throwableCook ? throwableCook.kind : h.inv.activeThrowable;
      const tCount = h.inv.throwables[activeT] ?? 0;
      const nextThrowEmpty = tCount <= 0;
      const nextThrowCooking = throwableCook !== null;
      if (activeT !== lastThrowKind) {
        lastThrowKind = activeT;
        throwBadge.dataset['kind'] = activeT;
        throwName.textContent = THROWABLE_DEFS[activeT].short;
        cookRing.dataset['kind'] = activeT;
      }
      const nextThrowText = `×${tCount}`;
      if (nextThrowText !== lastThrowCount) { lastThrowCount = nextThrowText; throwCount.textContent = nextThrowText; }
      if (nextThrowEmpty !== lastThrowEmpty) { lastThrowEmpty = nextThrowEmpty; throwBadge.classList.toggle('empty', nextThrowEmpty); }
      if (nextThrowCooking !== lastThrowCooking) { lastThrowCooking = nextThrowCooking; throwBadge.classList.toggle('cooking', nextThrowCooking); }
      const cookShow = nextThrowCooking && activeOnFoot && p.alive;
      if (cookShow !== lastCookShow) { lastCookShow = cookShow; cookRing.classList.toggle('show', cookShow); }
      if (cookShow && throwableCook) {
        const nextCookPct = `${Math.max(0, Math.min(100, throwableCook.progress * 100)).toFixed(1)}%`;
        if (nextCookPct !== lastCookPct) { lastCookPct = nextCookPct; cookRing.style.setProperty('--p', nextCookPct); }
        const urgent = throwableCook.remaining <= 0.7;
        if (urgent !== lastCookUrgent) { lastCookUrgent = urgent; cookRing.classList.toggle('urgent', urgent); }
      } else if (lastCookUrgent) {
        lastCookUrgent = false;
        cookRing.classList.remove('urgent');
      }
      if (nextBuildShow !== lastBuildShow) {
        lastBuildShow = nextBuildShow;
        buildBar.classList.toggle('show', nextBuildShow);
      }
      if (buildKind !== lastBuildKind) {
        lastBuildKind = buildKind;
        buildPills.wall.classList.toggle('active', buildKind === 'wall');
        buildPills.ramp.classList.toggle('active', buildKind === 'ramp');
        buildPills.floor.classList.toggle('active', buildKind === 'floor');
      }

      let nextPromptText = '';
      if (ip) {
        nextPromptText = ip.label;
      } else {
        const w = curWeapon;
        if (p.recovery > 0) {
          nextPromptText = (nearestHospital(sim.world.malibu.hospitals, p.x, p.z)?.name ?? 'Malibu') + ' Hospital  •  Recovery';
        } else if (p.gesture) {
          nextPromptText = p.gesture === 'dance' ? '[G] Stop dancing' : p.gesture === 'talk' ? '[K] Stop gesturing' : '[L] Unfold arms';
        } else if (reloading && w) {
          nextPromptText = `Reloading ${WEAPONS[w.id].name} (${h.inv.reloading.toFixed(1)}s)`;
        } else if (h.inv.using) {
          nextPromptText = `Using ${HEALS[h.inv.using.heal].name} (${h.inv.using.remaining.toFixed(1)}s)`;
        } else if (buildKind !== null && p.alive) {
          const cp = Math.cos(p.pitch);
          const aimed = findBuildPieceInFront(
            sim.builds,
            { x: p.x, y: p.y + BUILD_GRID.hammerEyeHeight, z: p.z },
            { x: Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: Math.cos(p.yaw) * cp },
            BUILD_GRID.hammerReach,
          );
          if (aimed) nextPromptText = formatBuildPiecePrompt(aimed);
        } else if (buildKind === null && p.alive && w && w.mag <= 0) {
          const spec = WEAPONS[w.id];
          nextPromptText = formatEmptyMagPrompt(spec.name, h.inv.ammo[spec.ammo]);
        }
      }
      const nextPromptShow = nextPromptText.length > 0;
      if (nextPromptShow && nextPromptText !== lastPromptText) {
        lastPromptText = nextPromptText;
        prompt.textContent = keyless(nextPromptText, TOUCH && !p.gesture && buildKind === null);
      }
      if (nextPromptShow !== lastPromptShow) {
        lastPromptShow = nextPromptShow;
        prompt.classList.toggle('show', nextPromptShow);
      }
    },
  };
}
