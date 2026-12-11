import { BUILD_GRID, findBuildPieceInFront, formatBuildPiecePrompt, type BuildKind } from '../../sim/building.ts';
import { SIM_RULES, type CoastlineSim } from '../../sim/game.ts';
import { activeWeapon, HEAL_BY_SLOT, HEALS, pickQuickHeal, type HealId, type Inventory } from '../../sim/inventory.ts';
import { MOVE, type PlayerMode } from '../../sim/player.ts';
import { findActiveSupplyDropTarget, type ActiveSupplyDropTarget } from '../../sim/supply-drops.ts';
import { WEAPONS, type WeaponId } from '../../sim/weapons.ts';
import { compassBearing } from '../sim-events.ts';

export const ONFOOT_HUD_TUNE = {
  lowHpThreshold: 30,
  lowAmmoRatio: 0.25,
  heartbeatIntervalSeconds: 1.05,
  quickHealHpThreshold: 70,
  quickHealShieldThreshold: 25,
} as const;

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

export interface OnFootHud {
  update(
    sim: CoastlineSim,
    buildKind: BuildKind | null,
    locked: boolean,
    ads: boolean,
    dt: number,
    objectiveOverride?: { readonly text: string; readonly kind: 'sprint' | 'drift' } | null,
  ): void;
  flashHit(tier: 'body' | 'head' | 'kill'): void;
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

export function createOnFootHud(root: HTMLElement, audioCues?: OnFootHudAudioCues): OnFootHud {
  const wrap = el('div', 'onfoot-hud');

  const damageVignette = el('div', 'of-dmg-vignette');
  const shieldFlash = el('div', 'of-shield-flash');
  const deadBanner = el('div', 'of-dead-banner');
  const mpBtn = el('button', 'mp-pill', 'SOLO · CONNECT MULTIPLAYER');
  mpBtn.type = 'button';
  const objectivePill = el('div', 'of-objective');

  const crosshair = el('div', 'of-crosshair');
  for (let i = 0; i < 4; i++) crosshair.append(document.createElement('i'));
  const sniperScope = el('div', 'of-sniper-scope');
  const reloadRing = el('div', 'of-reload-ring');
  const hitmarker = el('div', 'of-hitmarker');
  const prompt = el('div', 'of-prompt');
  const lockHint = el('div', 'of-lock-hint', 'Click Aim · WASD · R Reload · U Heal · F Car · H Coupe · B Build · Y Shoulder · P Lobby');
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
  const makeBar = (label: string, fill: HTMLElement, val: HTMLElement): HTMLElement => {
    const row = el('div', 'of-bar-row');
    row.append(el('span', 'of-bar-lbl', label));
    const track = el('div', 'of-bar-track');
    track.append(fill);
    row.append(track, val);
    return row;
  };
  vitals.append(makeBar('HP', hpFill, hpVal), makeBar('SH', shFill, shVal), woodVal, statsVal, stanceTag, healNudge);

  const hotbar = el('div', 'of-hotbar');
  const slots: { box: HTMLElement; name: HTMLElement; count: HTMLElement }[] = [];
  for (let i = 1; i <= 8; i++) {
    const box = el('div', 'of-slot');
    box.append(el('span', 'of-slot-key', i === 8 ? 'B' : String(i)));
    const name = el('span', 'of-slot-name', i === 8 ? 'Hammer' : '');
    const count = el('span', 'of-slot-count', '');
    box.append(name, count);
    hotbar.append(box);
    slots.push({ box, name, count });
  }
  const buildBar = el('div', 'of-build-bar');
  const buildPills: Record<BuildKind, HTMLElement> = {
    wall: el('span', 'of-bpill', '[Z] Wall'),
    ramp: el('span', 'of-bpill', '[X] Ramp'),
    floor: el('span', 'of-bpill', '[V] Floor'),
  };
  buildBar.append(buildPills.wall, buildPills.ramp, buildPills.floor, el('span', 'of-bpill', '[R] Rotate · LMB Place · RMB Hammer'));

  bottom.append(prompt, vitals, hotbar, buildBar);
  wrap.append(sniperScope, crosshair, reloadRing, hitmarker, lockHint, bottom);
  root.append(damageVignette, shieldFlash, deadBanner, mpBtn, objectivePill, feed, wrap);

  let hitTimer = 0;
  let dmgAlpha = 0;
  let shieldAlpha = 0;
  let xhRadius = 9;
  let xhKick = 0;
  let heartbeatDue = 0;
  let wasUsingHeal: { heal: HealId; count: number } | null = null;
  let prevHp = 100;
  let prevShield = 50;
  let lastRecap: EliminationRecap | null = null;
  const mpHandlers: (() => void)[] = [];
  mpBtn.addEventListener('click', () => {
    mpBtn.blur();
    for (const h of mpHandlers) h();
  });

  return {
    flashHit(tier) {
      hitmarker.dataset['tier'] = tier;
      hitmarker.classList.add('show');
      window.clearTimeout(hitTimer);
      hitTimer = window.setTimeout(() => hitmarker.classList.remove('show'), tier === 'kill' ? 240 : 150);
    },
    flashDamaged(shieldBroken) {
      dmgAlpha = Math.min(1, dmgAlpha + 0.72);
      if (shieldBroken) shieldAlpha = 1;
    },
    setEliminatedBy(recap) {
      lastRecap = recap;
    },
    kickCrosshair(px) {
      xhKick = Math.min(28, xhKick + px);
    },
    pushFeed(text, tone = 'kill') {
      const item = el('div', tone === 'feat' ? 'of-feed-item feat' : 'of-feed-item', text);
      feed.prepend(item);
      while (feed.children.length > 4) feed.lastElementChild?.remove();
      window.setTimeout(() => item.remove(), 5500);
    },
    setMultiplayerStatus(text, online) {
      mpBtn.textContent = text;
      mpBtn.classList.toggle('online', online);
    },
    onToggleMultiplayer(handler) {
      mpHandlers.push(handler);
    },
    update(sim, buildKind, locked, ads, dt, objectiveOverride = null) {
      const h = sim.primaryHuman();
      const p = h.player;
      const onFoot = p.mode.kind !== 'driving';
      wrap.classList.toggle('active', onFoot);

      dmgAlpha = Math.max(0, dmgAlpha - dt * 2.1);
      shieldAlpha = Math.max(0, shieldAlpha - dt * 2.6);
      const lowHpPulse = p.alive && p.hp < 35 ? (35 - p.hp) / 35 * 0.45 : 0;
      damageVignette.style.opacity = String(Math.min(0.92, Math.max(dmgAlpha, lowHpPulse)));
      shieldFlash.style.opacity = String(shieldAlpha);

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

      if (!p.alive) {
        const left = sim.mode === 'freeroam' ? Math.max(0.1, SIM_RULES.freeroamRespawnSeconds - h.respawnTimer) : null;
        deadBanner.textContent = formatEliminatedBanner(lastRecap, left);
        deadBanner.classList.add('show');
      } else {
        lastRecap = null;
        deadBanner.classList.remove('show');
      }

      const drop = findActiveSupplyDropTarget(sim.supplyDrops, sim.loot.chests, p.x, p.z);
      const bountyBot = sim.bounty.targetBotId !== null ? sim.bots.find((b) => b.id === sim.bounty.targetBotId && b.player.alive) : null;
      if (objectiveOverride) {
        objectivePill.textContent = objectiveOverride.text;
        objectivePill.dataset['kind'] = objectiveOverride.kind;
        objectivePill.classList.add('show');
      } else if (drop) {
        objectivePill.textContent = formatSupplyDropObjective(drop, p.x, p.z);
        objectivePill.dataset['kind'] = 'drop';
        objectivePill.classList.add('show');
      } else if (bountyBot) {
        objectivePill.textContent = `BOUNTY · ${bountyBot.name} · ${formatObjectiveDistance(p.x, p.z, bountyBot.player.x, bountyBot.player.z)} · $${sim.bounty.reward}`;
        objectivePill.dataset['kind'] = 'bounty';
        objectivePill.classList.add('show');
      } else {
        objectivePill.classList.remove('show');
      }

      if (!onFoot) {
        sniperScope.classList.remove('show');
        return;
      }

      const activeOnFoot = p.mode.kind === 'on-foot';
      const speed = Math.hypot(p.vx, p.vz);
      const curWeapon = activeWeapon(h.inv);
      const scopedSniper = shouldShowSniperScope(p.mode.kind, curWeapon?.id ?? null, ads, buildKind, p.alive, p.ragdoll !== null);
      sniperScope.classList.toggle('show', scopedSniper);
      xhKick *= Math.exp(-14 * dt);
      const baseR = curWeapon?.id === 'shotgun' ? 20 : ads ? 4 : 7;
      const crouchTighten = p.crouched && !p.sliding && curWeapon?.id !== 'shotgun' ? -2 : 0;
      const targetR = Math.max(3, baseR + crouchTighten + h.bloom * 480 + (speed > 1 ? 5 : 0) + (!p.grounded ? 7 : 0) + xhKick);
      const reloading = h.inv.reloading > 0 && h.inv.reloadTotal > 0;
      xhRadius += (targetR - xhRadius) * Math.min(1, dt * 18);
      crosshair.style.setProperty('--r', `${xhRadius.toFixed(1)}px`);
      crosshair.dataset['weapon'] = curWeapon ? curWeapon.id : 'none';
      crosshair.dataset['ads'] = ads ? 'on' : 'off';
      crosshair.dataset['ammo'] = curWeapon && curWeapon.mag <= 0 && !reloading ? 'empty' : 'ok';
      crosshair.classList.toggle('show', activeOnFoot && buildKind === null && p.alive && !p.ragdoll && !scopedSniper);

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
      reloadRing.classList.toggle('show', ringPct !== null && p.alive);
      if (ringPct !== null) {
        reloadRing.dataset['action'] = ringAction;
        reloadRing.style.setProperty('--p', `${Math.max(0, Math.min(100, ringPct)).toFixed(1)}%`);
      }

      lockHint.hidden = locked || !p.alive || !activeOnFoot;

      vitals.dataset['lowHp'] = p.alive && p.hp < ONFOOT_HUD_TUNE.lowHpThreshold ? 'on' : 'off';
      hpFill.style.width = `${Math.max(0, Math.min(100, p.hp))}%`;
      shFill.style.width = `${Math.max(0, Math.min(100, p.shield))}%`;
      hpVal.textContent = String(Math.ceil(p.hp));
      shVal.textContent = String(Math.ceil(p.shield));
      woodVal.textContent = `WOOD ${h.materials}`;
      statsVal.textContent = `$${h.cash.toLocaleString('en-US')} · ${h.kills}K${h.streak > 1 ? ` · ${h.streak}×` : ''}`;
      const stanceText = p.sliding ? 'SLIDE' : p.crouched ? 'CROUCH' : '';
      stanceTag.classList.toggle('show', stanceText.length > 0);
      if (stanceText) {
        stanceTag.textContent = stanceText;
        stanceTag.dataset['mode'] = p.sliding ? 'slide' : 'crouch';
      }
      const healSuggestion = selectQuickHealSuggestion(h.inv, p.hp, p.shield, p.alive && !p.ragdoll);
      healNudge.classList.toggle('show', healSuggestion !== null);
      if (healSuggestion) {
        healNudge.textContent = healSuggestion.label;
        healNudge.dataset['stat'] = healSuggestion.stat;
      }

      for (let i = 0; i < 7; i++) {
        const s = slots[i];
        if (!s) continue;
        const slotNum = i + 1;
        s.box.classList.toggle('active', buildKind === null && h.inv.activeSlot === slotNum);
        if (i < 2) {
          delete s.box.dataset['empty'];
          delete s.box.dataset['suggest'];
          const w = h.inv.slots[i];
          if (w) {
            const spec = WEAPONS[w.id];
            s.box.dataset['rarity'] = w.rarity;
            if (w.mag === 0) s.box.dataset['ammo'] = 'empty';
            else if (w.mag <= Math.ceil(spec.mag * ONFOOT_HUD_TUNE.lowAmmoRatio)) s.box.dataset['ammo'] = 'low';
            else delete s.box.dataset['ammo'];
            s.name.textContent = spec.name;
            s.count.textContent = `${w.mag}/${h.inv.ammo[spec.ammo]}`;
          } else {
            delete s.box.dataset['rarity'];
            delete s.box.dataset['ammo'];
            s.name.textContent = 'Empty';
            s.count.textContent = '';
          }
        } else {
          const healId = HEAL_BY_SLOT[slotNum];
          const qty = healId ? h.inv.heals[healId] : 0;
          if (qty <= 0) s.box.dataset['empty'] = 'on';
          else delete s.box.dataset['empty'];
          if (healSuggestion && healSuggestion.slot === slotNum) s.box.dataset['suggest'] = healSuggestion.stat;
          else delete s.box.dataset['suggest'];
          s.name.textContent = healId ? HEALS[healId].name : 'Empty';
          s.count.textContent = qty > 0 ? `×${qty}` : '';
        }
      }
      const hammerSlot = slots[7];
      if (hammerSlot) {
        hammerSlot.box.classList.toggle('active', buildKind !== null);
        hammerSlot.name.textContent = 'Hammer';
        hammerSlot.count.textContent = buildKind ? buildKind.toUpperCase() : 'Build';
      }
      buildBar.classList.toggle('show', buildKind !== null);
      buildPills.wall.classList.toggle('active', buildKind === 'wall');
      buildPills.ramp.classList.toggle('active', buildKind === 'ramp');
      buildPills.floor.classList.toggle('active', buildKind === 'floor');

      if (ip) {
        prompt.textContent = ip.label;
        prompt.classList.add('show');
      } else {
        const w = activeWeapon(h.inv);
        if (reloading && w) {
          prompt.textContent = `Reloading ${WEAPONS[w.id].name} (${h.inv.reloading.toFixed(1)}s)`;
          prompt.classList.add('show');
        } else if (h.inv.using) {
          prompt.textContent = `Using ${HEALS[h.inv.using.heal].name} (${h.inv.using.remaining.toFixed(1)}s)`;
          prompt.classList.add('show');
        } else if (buildKind !== null && p.alive) {
          const cp = Math.cos(p.pitch);
          const aimed = findBuildPieceInFront(
            sim.builds,
            { x: p.x, y: p.y + BUILD_GRID.hammerEyeHeight, z: p.z },
            { x: Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: Math.cos(p.yaw) * cp },
            BUILD_GRID.hammerReach,
          );
          if (aimed) {
            prompt.textContent = formatBuildPiecePrompt(aimed);
            prompt.classList.add('show');
          } else {
            prompt.classList.remove('show');
          }
        } else if (buildKind === null && p.alive && w && w.mag <= 0) {
          const spec = WEAPONS[w.id];
          prompt.textContent = formatEmptyMagPrompt(spec.name, h.inv.ammo[spec.ammo]);
          prompt.classList.add('show');
        } else {
          prompt.classList.remove('show');
        }
      }
    },
  };
}
