import { M } from './dmath.ts';
import { clamp, wrapAngle } from './math.ts';
import { BTN, type InputFrame } from './input.ts';
import { activeWeapon, createInventory, giveFreeroamLoadout, type Inventory } from './inventory.ts';
import { createPlayerState, placePlayerOnFoot, type PlayerState } from './player.ts';
import type { Rng } from './rng.ts';
import type { LootState } from './loot.ts';
import { outsideZone, type ZoneState } from './zone.ts';
import { WEAPONS } from './weapons.ts';
import type { World } from './world.ts';

export const BOT_NAMES: readonly string[] = [
  'Surfer99', 'PCH_Drift', 'LatigoKid', 'PierSniper', 'MalibuGhost', 'SunsetAce',
  'HarborWolf', 'TopangaFox', 'CanyonRun', 'CoastViper', 'WaveRider', 'CivicHero',
];

export const BOT_TUNE = {
  sightRange: 85,
  engageRange: 64,
  thinkInterval: 0.3,
  strafeFlipSeconds: 1.4,
  aimJitter: 0.085,
} as const;

export interface BotActor {
  readonly id: number;
  readonly name: string;
  readonly player: PlayerState;
  readonly inv: Inventory;
  kills: number;
  thinkTimer: number;
  strafeDir: 1 | -1;
  strafeTimer: number;
  goalX: number;
  goalZ: number;
  aimErrorYaw: number;
  aimErrorPitch: number;
  readonly skill: number;
}

export interface TargetView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly alive: boolean;
  readonly chute: string;
}

export function spawnBots(count: number, world: World, rng: Rng, dropIn = false): BotActor[] {
  const bots: BotActor[] = [];
  const spawns = world.map.playerSpawns;
  for (let i = 0; i < count; i++) {
    const spot = spawns[(i + 1) % spawns.length] ?? { x: 0, y: 0, z: 0, yaw: 0 };
    const ox = rng.range(-18, 18);
    const oz = rng.range(-18, 18);
    const x = clamp(spot.x + ox, -world.map.playableHalf + 30, world.map.playableHalf - 30);
    const z = clamp(spot.z + oz, -world.map.playableHalf + 30, world.map.playableHalf - 30);
    const groundY = world.groundAt(x, z);
    const player = createPlayerState(x, groundY, z, rng.range(-M.PI, M.PI));
    placePlayerOnFoot(player, x, groundY, z, player.yaw, dropIn);
    const inv = createInventory();
    if (!dropIn) giveFreeroamLoadout(inv);
    bots.push({
      id: 100 + i,
      name: BOT_NAMES[i % BOT_NAMES.length] ?? `Bot${i + 1}`,
      player,
      inv,
      kills: 0,
      thinkTimer: rng.range(0, BOT_TUNE.thinkInterval),
      strafeDir: i % 2 === 0 ? 1 : -1,
      strafeTimer: rng.range(0.6, BOT_TUNE.strafeFlipSeconds),
      goalX: x,
      goalZ: z,
      aimErrorYaw: 0,
      aimErrorPitch: 0,
      skill: rng.range(0.45, 0.82),
    });
  }
  return bots;
}

export function botThink(
  bot: BotActor,
  targets: readonly TargetView[],
  loot: LootState,
  zone: ZoneState,
  world: World,
  rng: Rng,
  dt: number,
): InputFrame {
  const p = bot.player;
  if (!p.alive) return { b: 0, yaw: p.yaw, pitch: p.pitch };

  bot.thinkTimer -= dt;
  bot.strafeTimer -= dt;
  if (bot.strafeTimer <= 0) {
    bot.strafeDir = bot.strafeDir === 1 ? -1 : 1;
    bot.strafeTimer = rng.range(0.8, BOT_TUNE.strafeFlipSeconds * 1.4);
  }

  if (p.chute !== 'none') {
    const yaw = M.atan2(zone.nextCx - p.x, zone.nextCz - p.z);
    return { b: BTN.ACTIVE | BTN.FWD, yaw, pitch: -0.4 };
  }

  let b: number = BTN.ACTIVE;
  let yaw = p.yaw;
  let pitch = 0;

  if (bot.thinkTimer <= 0) {
    bot.thinkTimer = BOT_TUNE.thinkInterval;
    bot.aimErrorYaw = rng.range(-BOT_TUNE.aimJitter, BOT_TUNE.aimJitter) * (1.25 - bot.skill);
    bot.aimErrorPitch = rng.range(-BOT_TUNE.aimJitter * 0.7, BOT_TUNE.aimJitter * 0.7) * (1.25 - bot.skill);

    const hasWeapon = activeWeapon(bot.inv) !== null;
    if (!hasWeapon) {
      let bestDist = Infinity;
      for (const item of loot.items) {
        if (item.payload.kind !== 'weapon') continue;
        const d = M.hypot(item.x - p.x, item.z - p.z);
        if (d < bestDist) {
          bestDist = d;
          bot.goalX = item.x;
          bot.goalZ = item.z;
        }
      }
    } else if (outsideZone(zone, p.x, p.z) || M.hypot(p.x - zone.nextCx, p.z - zone.nextCz) > zone.nextR * 0.85) {
      bot.goalX = zone.nextCx + rng.range(-zone.nextR * 0.3, zone.nextR * 0.3);
      bot.goalZ = zone.nextCz + rng.range(-zone.nextR * 0.3, zone.nextR * 0.3);
    } else if (M.hypot(bot.goalX - p.x, bot.goalZ - p.z) < 8) {
      const ang = rng.range(0, M.PI * 2);
      const rad = rng.range(0, Math.max(12, zone.r * 0.65));
      bot.goalX = zone.cx + M.cos(ang) * rad;
      bot.goalZ = zone.cz + M.sin(ang) * rad;
    }
  }

  const weapon = activeWeapon(bot.inv);
  if (weapon && weapon.mag === 0 && bot.inv.ammo[WEAPONS[weapon.id].ammo] > 0) {
    b |= BTN.RELOAD_P;
  }

  let nearestEnemy: TargetView | null = null;
  let nearestDist: number = BOT_TUNE.sightRange;
  for (const t of targets) {
    if (!t.alive || t.id === bot.id || t.chute !== 'none') continue;
    const d = M.hypot(t.x - p.x, t.z - p.z);
    if (d < nearestDist) {
      const dx = t.x - p.x;
      const dy = t.y + 1.2 - (p.y + 1.45);
      const dz = t.z - p.z;
      const len = M.hypot(dx, dy, dz) || 1;
      const hit = world.shotRayDist({ x: p.x, y: p.y + 1.45, z: p.z }, { x: dx / len, y: dy / len, z: dz / len }, len);
      if (hit >= len - 0.8) {
        nearestDist = d;
        nearestEnemy = t;
      }
    }
  }

  if (nearestEnemy && weapon && weapon.mag > 0) {
    const dx = nearestEnemy.x - p.x;
    const dy = nearestEnemy.y + 1.2 - (p.y + 1.45);
    const dz = nearestEnemy.z - p.z;
    const horiz = M.hypot(dx, dz) || 1;
    yaw = wrapAngle(M.atan2(dx, dz) + bot.aimErrorYaw);
    pitch = clamp(M.atan2(dy, horiz) + bot.aimErrorPitch, -1.1, 1.1);
    if (nearestDist < BOT_TUNE.engageRange) {
      b |= BTN.FIRE | BTN.FIRE_P;
      b |= bot.strafeDir === 1 ? BTN.RIGHT : BTN.LEFT;
      if (nearestDist > 26) b |= BTN.FWD;
      else if (nearestDist < 10) b |= BTN.BACK;
    } else {
      b |= BTN.FWD | BTN.SPRINT;
    }
  } else {
    const gx = bot.goalX - p.x;
    const gz = bot.goalZ - p.z;
    if (M.hypot(gx, gz) > 2.5) {
      yaw = M.atan2(gx, gz);
      b |= BTN.FWD | BTN.SPRINT;
      if (world.blockedAt(p.x + M.sin(yaw) * 1.1, p.y + 0.3, p.z + M.cos(yaw) * 1.1, p.height)) {
        b |= BTN.JUMP_P;
      }
    }
    if (!weapon) b |= BTN.INTERACT_P;
  }

  return { b, yaw, pitch };
}
