import { BOT_ARCHETYPES } from '../sim/bot-tactics.ts';
import type { DamageSourceTag, DeathRecapSummary } from '../sim/death-recap.ts';
import type { CoastlineSim } from '../sim/game.ts';
import type { Vec3 } from '../sim/vec.ts';
import { formatCombatFeedBadge } from './hud/death-recap-format.ts';
import type { RemoteActorView } from './net-session.ts';

export const RECAP_LOGIC = {
  pvpRoleLabel: 'PVP RIVAL',
  policeRoleLabel: 'LAPD',
  copMatchRadius: 36,
  pvpKeyPrefix: 'pvp:',
  remoteKeyPrefix: 'remote:',
  botKeyPrefix: 'bot:',
  actorKeyPrefix: 'actor:',
  policeKey: 'police:unit',
  stormKey: 'storm:zone',
  vehicleKeyPrefix: 'vehicle:',
} as const;

export interface ResolvedAttackerIdentity {
  readonly attackerId: number;
  readonly attackerKey: string;
  readonly attackerName: string;
  readonly attackerRole?: string;
  readonly attackerRank?: number;
  readonly source: DamageSourceTag;
  readonly livePos: Vec3 | null;
}

export function resolveSimAttacker(
  sim: Pick<CoastlineSim, 'bots' | 'humans' | 'police' | 'world'>,
  attackerId: number,
  attackerName: string,
  weapon: string,
  remotes: readonly RemoteActorView[],
  fromX?: number,
  fromY?: number,
  fromZ?: number,
): ResolvedAttackerIdentity {
  const cleanName = attackerName.trim() || 'Unknown';
  const weaponLower = weapon.toLowerCase();
  const nameLower = cleanName.toLowerCase();

  const bot = attackerId > 0 ? sim.bots.find((b) => b.id === attackerId) : undefined;
  if (bot) {
    const role = BOT_ARCHETYPES[bot.tactics.archetype].label.toUpperCase();
    const isExplosion = weaponLower.includes('frag') || weaponLower.includes('explos');
    return {
      attackerId: bot.id,
      attackerKey: `${RECAP_LOGIC.botKeyPrefix}${bot.id}`,
      attackerName: bot.name,
      attackerRole: role,
      source: isExplosion ? 'explosion' : 'bot',
      livePos: { x: bot.player.x, y: bot.player.y, z: bot.player.z },
    };
  }

  const matchedRemote = attackerId > 0
    ? remotes.find((r) => r.id === attackerId)
    : remotes.find((r) => r.name === cleanName);
  if (matchedRemote) {
    const isExplosion = weaponLower.includes('explos') || weaponLower.includes('frag');
    const remoteKey = matchedRemote.owaId
      ? `${RECAP_LOGIC.pvpKeyPrefix}${matchedRemote.owaId}`
      : `${RECAP_LOGIC.remoteKeyPrefix}${matchedRemote.id}`;
    return {
      attackerId: matchedRemote.id,
      attackerKey: remoteKey,
      attackerName: matchedRemote.name,
      attackerRole: RECAP_LOGIC.pvpRoleLabel,
      attackerRank: matchedRemote.loadout?.careerRank,
      source: isExplosion ? 'explosion' : 'player',
      livePos: { x: matchedRemote.player.x, y: matchedRemote.player.y, z: matchedRemote.player.z },
    };
  }

  if (weaponLower.includes('storm') || nameLower.includes('storm')) {
    return { attackerId: 0, attackerKey: RECAP_LOGIC.stormKey, attackerName: cleanName, source: 'storm', livePos: null };
  }

  if (nameLower.includes('police') || nameLower.includes('officer') || nameLower.includes('cruiser') || nameLower.includes('lapd')) {
    let bestCop: Vec3 | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    const refX = fromX ?? sim.humans.get(1)?.player.x ?? 0;
    const refZ = fromZ ?? sim.humans.get(1)?.player.z ?? 0;
    for (const cop of sim.police.cops) {
      if (cop.mode === 'wrecked') continue;
      const d = Math.hypot(cop.x - refX, cop.z - refZ);
      if (d < bestDist) {
        bestDist = d;
        bestCop = { x: cop.x, y: sim.world.groundAt(cop.x, cop.z), z: cop.z };
      }
    }
    return {
      attackerId,
      attackerKey: RECAP_LOGIC.policeKey,
      attackerName: cleanName,
      attackerRole: RECAP_LOGIC.policeRoleLabel,
      source: 'police',
      livePos: bestCop ?? (fromX !== undefined && fromZ !== undefined
        ? { x: fromX, y: fromY ?? sim.world.groundAt(fromX, fromZ), z: fromZ }
        : null),
    };
  }

  if (weaponLower.includes('explos') || weaponLower.includes('frag')) {
    const pos = fromX !== undefined && fromZ !== undefined
      ? { x: fromX, y: fromY ?? sim.world.groundAt(fromX, fromZ), z: fromZ }
      : null;
    return {
      attackerId,
      attackerKey: attackerId > 0 ? `${RECAP_LOGIC.actorKeyPrefix}${attackerId}` : `explosion:${cleanName}`,
      attackerName: cleanName,
      source: 'explosion',
      livePos: pos,
    };
  }

  if (weaponLower.includes('traffic') || weaponLower.includes('coupe') || weaponLower.includes('vehicle') || nameLower.includes('traffic') || nameLower === 'vehicle crash') {
    const pos = fromX !== undefined && fromZ !== undefined
      ? { x: fromX, y: fromY ?? sim.world.groundAt(fromX, fromZ), z: fromZ }
      : null;
    return {
      attackerId,
      attackerKey: `${RECAP_LOGIC.vehicleKeyPrefix}${cleanName}`,
      attackerName: cleanName,
      source: 'vehicle',
      livePos: pos,
    };
  }

  const pos = fromX !== undefined && fromZ !== undefined
    ? { x: fromX, y: fromY ?? sim.world.groundAt(fromX, fromZ), z: fromZ }
    : null;
  return {
    attackerId,
    attackerKey: attackerId > 0 ? `${RECAP_LOGIC.actorKeyPrefix}${attackerId}` : `hazard:${cleanName}`,
    attackerName: cleanName,
    source: attackerId > 0 ? 'player' : 'hazard',
    livePos: pos,
  };
}

export function lookupLiveKillerPosition(
  sim: Pick<CoastlineSim, 'bots' | 'police' | 'world'>,
  summary: DeathRecapSummary | null,
  remotes: readonly RemoteActorView[],
): Vec3 | null {
  if (!summary) return null;
  const key = summary.killerKey;
  if (key.startsWith(RECAP_LOGIC.botKeyPrefix)) {
    const botId = Number(key.slice(RECAP_LOGIC.botKeyPrefix.length));
    const bot = sim.bots.find((b) => b.id === botId);
    if (bot && bot.player.alive) {
      return { x: bot.player.x, y: bot.player.y, z: bot.player.z };
    }
    return summary.killerPos;
  }
  if (key.startsWith(RECAP_LOGIC.pvpKeyPrefix)) {
    const owaId = key.slice(RECAP_LOGIC.pvpKeyPrefix.length);
    const remote = remotes.find((r) => r.owaId === owaId);
    if (remote && remote.player.alive) {
      return { x: remote.player.x, y: remote.player.y, z: remote.player.z };
    }
    return summary.killerPos;
  }
  if (key.startsWith(RECAP_LOGIC.remoteKeyPrefix)) {
    const remoteId = Number(key.slice(RECAP_LOGIC.remoteKeyPrefix.length));
    const remote = remotes.find((r) => r.id === remoteId);
    if (remote && remote.player.alive) {
      return { x: remote.player.x, y: remote.player.y, z: remote.player.z };
    }
    return summary.killerPos;
  }
  if (key === RECAP_LOGIC.policeKey && summary.killerPos) {
    let best: Vec3 | null = null;
    let bestDist: number = RECAP_LOGIC.copMatchRadius;
    for (const cop of sim.police.cops) {
      if (cop.mode === 'wrecked') continue;
      const d = Math.hypot(cop.x - summary.killerPos.x, cop.z - summary.killerPos.z);
      if (d < bestDist) {
        bestDist = d;
        best = { x: cop.x, y: sim.world.groundAt(cop.x, cop.z), z: cop.z };
      }
    }
    if (best) return best;
  }
  return summary.killerPos;
}

export function formatEnrichedKillFeedLine(
  killerName: string,
  victimName: string,
  weapon: string,
  headshot: boolean,
  distanceMetres?: number,
  role?: string,
): string {
  const badge = formatCombatFeedBadge(weapon, headshot, distanceMetres, role);
  return `${killerName} eliminated ${victimName} (${badge})`;
}
