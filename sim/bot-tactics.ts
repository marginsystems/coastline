import { M } from './dmath.ts';
import { clamp, wrapAngle } from './math.ts';
import type { Rng } from './rng.ts';
import { THROWABLE_DEFS, THROWABLE_SIM, type ThrowableKind } from './throwables.ts';
import type { WeaponId } from './weapons.ts';

export const BOT_TACTICS = {
  throwCooldownSeconds: 13,
  globalThrowCooldownSeconds: 5.5,
  smokeHpThreshold: 54,
  smokeMinEnemyDist: 10,
  smokeMaxEnemyDist: 55,
  empMinDist: 9,
  empMaxDist: 28,
  fragMinDist: 12,
  fragMaxDist: 32,
  fragSelfSafeDist: 9.5,
  fragChance: 0.42,
  empChance: 0.65,
  smokeChance: 0.72,
  throwUpwardBias: 0.14,
  throwLeadScale: 0.45,
  healHpThreshold: 48,
  healSafeDist: 26,
  retreatDurationSeconds: 2.2,
  coverSearchRadius: 14,
  coverMinOffset: 3.5,
  coverExtraOffset: 1.4,
  retreatFallbackDist: 7,
  retreatLateralAngles: [0.55, -0.55, 1.05, -1.05, 0] as readonly number[],
  fragSlowTargetSpeed: 3.2,
  fragCookSeconds: 0.35,
  smokeCookSeconds: 0,
  empCookSeconds: 0,
  smokeScreenDistance: 5.5,
  smokeScreenMaxRatio: 0.42,
  smokeTargetHeightOffset: 0.2,
  empTargetHeightOffset: 0.8,
  fragTargetHeightOffset: 0.4,
  throwOriginHeight: 1.45,
  fragLeadMaxSeconds: 0.9,
  empLeadMaxSeconds: 1.1,
  throwPitchMin: -0.35,
  throwPitchMax: 0.72,
  throwSolverIterations: 16,
  throwSolverPeakLiftWeight: 0.65,
  throwZeroDistEps: 1e-4,
  maxThrowChance: 0.95,
  tacticianThrowChanceMult: 1.15,
  baseMaxHp: 100,
  minWeaponRange: 2,
  minWeaponRangeSpan: 2,
  initialDamagedAge: 999,
  recentDamageWindowSeconds: 3.5,
} as const;

export type BotArchetype = 'rusher' | 'marksman' | 'tactician' | 'enforcer';
export const BOT_ARCHETYPE_ORDER: readonly BotArchetype[] = ['rusher', 'marksman', 'tactician', 'enforcer'] as const;

export interface BotThrowableStock { readonly frag: number; readonly smoke: number; readonly emp: number; }
export interface BotTunedRange { readonly min: number; readonly max: number; }
export interface BotThrowAim { readonly yaw: number; readonly pitch: number; }
export interface BotRetreatPoint { readonly x: number; readonly z: number; }

export interface BotArchetypeSpec {
  readonly id: BotArchetype;
  readonly label: string;
  readonly primary: WeaponId;
  readonly secondary: WeaponId;
  readonly rangeScale: number;
  readonly strafeFlipScale: number;
  readonly burstScale: number;
  readonly preferCrouch: boolean;
  readonly throwables: BotThrowableStock;
}

export const BOT_ARCHETYPES: Readonly<Record<BotArchetype, BotArchetypeSpec>> = {
  rusher: {
    id: 'rusher', label: 'Rusher', primary: 'shotgun', secondary: 'smg',
    rangeScale: 0.72, strafeFlipScale: 0.78, burstScale: 1.05, preferCrouch: false,
    throwables: { frag: 1, smoke: 1, emp: 0 },
  },
  marksman: {
    id: 'marksman', label: 'Marksman', primary: 'sniper', secondary: 'ar',
    rangeScale: 1.28, strafeFlipScale: 1.3, burstScale: 0.9, preferCrouch: true,
    throwables: { frag: 0, smoke: 1, emp: 0 },
  },
  tactician: {
    id: 'tactician', label: 'Tactician', primary: 'ar', secondary: 'smg',
    rangeScale: 0.98, strafeFlipScale: 1.0, burstScale: 1.0, preferCrouch: false,
    throwables: { frag: 2, smoke: 2, emp: 2 },
  },
  enforcer: {
    id: 'enforcer', label: 'Enforcer', primary: 'ar', secondary: 'shotgun',
    rangeScale: 0.88, strafeFlipScale: 0.95, burstScale: 1.15, preferCrouch: false,
    throwables: { frag: 1, smoke: 1, emp: 1 },
  },
} as const;

export interface BotTacticalState {
  archetype: BotArchetype;
  throwCooldown: number;
  retreatTimer: number;
  lastDamagedAge: number;
  coverGoalX: number | null;
  coverGoalZ: number | null;
}

export interface BotArchetypeLoadout {
  readonly primary: WeaponId;
  readonly secondary: WeaponId;
  readonly throwables: BotThrowableStock;
}

export interface BotArchetypeCombatTiming {
  readonly burstMin: number;
  readonly burstMax: number;
  readonly strafeFlipSeconds: number;
  readonly preferCrouch: boolean;
}

export interface BotThrowableDecisionInput {
  readonly archetype: BotArchetype;
  readonly botX: number;
  readonly botY: number;
  readonly botZ: number;
  readonly botHp: number;
  readonly botMaxHp: number;
  readonly stock: BotThrowableStock;
  readonly throwCooldown: number;
  readonly globalCooldown: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly targetVx: number;
  readonly targetVz: number;
  readonly targetInVehicle: boolean;
  readonly targetMovingSpeed: number;
  readonly hasLineOfSight: boolean;
  readonly targetHasBuildCover: boolean;
  readonly rng: Rng;
}

export interface BotThrowableDecision {
  readonly kind: ThrowableKind;
  readonly aimYaw: number;
  readonly aimPitch: number;
  readonly cookSeconds: number;
}

export function archetypeForBot(botId: number): BotArchetype {
  const safeId = Number.isFinite(botId) ? Math.trunc(botId) : 0;
  const count = BOT_ARCHETYPE_ORDER.length;
  const index = ((safeId % count) + count) % count;
  return BOT_ARCHETYPE_ORDER[index] ?? 'rusher';
}

export function createBotTacticalState(botId: number): BotTacticalState {
  return {
    archetype: archetypeForBot(botId),
    throwCooldown: 0,
    retreatTimer: 0,
    lastDamagedAge: BOT_TACTICS.initialDamagedAge,
    coverGoalX: null,
    coverGoalZ: null,
  };
}

export function archetypeLoadoutFor(archetype: BotArchetype): BotArchetypeLoadout {
  const spec = BOT_ARCHETYPES[archetype];
  return {
    primary: spec.primary,
    secondary: spec.secondary,
    throwables: { frag: spec.throwables.frag, smoke: spec.throwables.smoke, emp: spec.throwables.emp },
  };
}

export function tuneWeaponRangeForArchetype(archetype: BotArchetype, preferredMin: number, preferredMax: number): BotTunedRange {
  const scale = BOT_ARCHETYPES[archetype].rangeScale;
  const min = Math.max(BOT_TACTICS.minWeaponRange, preferredMin * scale);
  const max = Math.max(min + BOT_TACTICS.minWeaponRangeSpan, preferredMax * scale);
  return { min, max };
}

export function archetypeBurstTiming(
  archetype: BotArchetype,
  burstMin: number,
  burstMax: number,
  strafeFlipSeconds: number,
): BotArchetypeCombatTiming {
  const spec = BOT_ARCHETYPES[archetype];
  return {
    burstMin: burstMin * spec.burstScale,
    burstMax: burstMax * spec.burstScale,
    strafeFlipSeconds: strafeFlipSeconds * spec.strafeFlipScale,
    preferCrouch: spec.preferCrouch,
  };
}

export function tickBotTacticalState(state: BotTacticalState, dt: number): void {
  if (dt <= 0) return;
  state.throwCooldown = Math.max(0, state.throwCooldown - dt);
  state.retreatTimer = Math.max(0, state.retreatTimer - dt);
  state.lastDamagedAge = Math.min(BOT_TACTICS.initialDamagedAge, state.lastDamagedAge + dt);
  if (state.retreatTimer <= 0) {
    state.coverGoalX = null;
    state.coverGoalZ = null;
  }
}

export function noteBotDamaged(state: BotTacticalState): void {
  state.lastDamagedAge = 0;
}

export function recordBotThrow(state: BotTacticalState): void {
  state.throwCooldown = BOT_TACTICS.throwCooldownSeconds;
}

export function beginBotRetreat(state: BotTacticalState, spot: BotRetreatPoint): void {
  state.retreatTimer = BOT_TACTICS.retreatDurationSeconds;
  state.coverGoalX = spot.x;
  state.coverGoalZ = spot.z;
}

export function clearBotRetreat(state: BotTacticalState): void {
  state.retreatTimer = 0;
  state.coverGoalX = null;
  state.coverGoalZ = null;
}

function scaledHpThreshold(baseThreshold: number, botMaxHp: number): number {
  if (botMaxHp <= 0) return baseThreshold;
  return (baseThreshold / BOT_TACTICS.baseMaxHp) * botMaxHp;
}

export function shouldBotRetreatToHeal(
  botHp: number,
  botMaxHp: number,
  enemyDist: number,
  hasLineOfSight: boolean,
  state: BotTacticalState,
): boolean {
  const threshold = scaledHpThreshold(BOT_TACTICS.healHpThreshold, botMaxHp);
  if (botHp <= 0 || botHp > threshold) return false;
  if (state.retreatTimer > 0) return true;
  if (enemyDist >= BOT_TACTICS.healSafeDist) return false;
  return hasLineOfSight || state.lastDamagedAge <= BOT_TACTICS.recentDamageWindowSeconds;
}

export function computeBotThrowAim(
  ox: number, oy: number, oz: number, tx: number, ty: number, tz: number, kind: ThrowableKind,
): BotThrowAim {
  const dx = tx - ox;
  const dy = ty - oy;
  const dz = tz - oz;
  const horiz = M.hypot(dx, dz);
  if (horiz <= BOT_TACTICS.throwZeroDistEps) {
    return { yaw: 0, pitch: dy >= 0 ? BOT_TACTICS.throwPitchMax : BOT_TACTICS.throwPitchMin };
  }

  const yaw = wrapAngle(M.atan2(dx, dz));
  const def = THROWABLE_DEFS[kind];
  const speed = def.throwSpeed;
  const lift = def.upwardLift;
  const gravity = THROWABLE_SIM.gravity;

  const heightErrorAt = (pitch: number): number => {
    const flightTime = horiz / (speed * M.cos(pitch));
    const vy = M.sin(pitch) * speed + lift;
    return vy * flightTime - 0.5 * gravity * flightTime * flightTime - dy;
  };

  let lo: number = BOT_TACTICS.throwPitchMin;
  let hi: number = BOT_TACTICS.throwPitchMax;
  if (heightErrorAt(lo) >= 0) return { yaw, pitch: lo };

  const peakPitch = clamp(
    M.atan((speed * speed + speed * lift * BOT_TACTICS.throwSolverPeakLiftWeight) / (gravity * horiz)),
    lo,
    hi,
  );
  if (heightErrorAt(hi) <= 0) {
    if (heightErrorAt(peakPitch) <= 0) return { yaw, pitch: hi };
    hi = peakPitch;
  }

  for (let i = 0; i < BOT_TACTICS.throwSolverIterations; i++) {
    const mid = (lo + hi) * 0.5;
    if (heightErrorAt(mid) < 0) lo = mid;
    else hi = mid;
  }

  return { yaw, pitch: clamp((lo + hi) * 0.5, BOT_TACTICS.throwPitchMin, BOT_TACTICS.throwPitchMax) };
}

export function decideBotThrowable(input: BotThrowableDecisionInput): BotThrowableDecision | null {
  if (input.throwCooldown > 0 || input.globalCooldown > 0 || input.botHp <= 0) return null;

  const dx = input.targetX - input.botX;
  const dz = input.targetZ - input.botZ;
  const dist = M.hypot(dx, dz);
  const originY = input.botY + BOT_TACTICS.throwOriginHeight;
  const archetypeMult = input.archetype === 'tactician' ? BOT_TACTICS.tacticianThrowChanceMult : 1;

  if (input.targetInVehicle && input.stock.emp > 0 && dist >= BOT_TACTICS.empMinDist && dist <= BOT_TACTICS.empMaxDist) {
    const chance = clamp(BOT_TACTICS.empChance * archetypeMult, 0, BOT_TACTICS.maxThrowChance);
    if (input.rng.next() < chance) {
      const leadSeconds = clamp(dist / THROWABLE_DEFS.emp.throwSpeed, 0, BOT_TACTICS.empLeadMaxSeconds) * BOT_TACTICS.throwLeadScale;
      const predX = input.targetX + input.targetVx * leadSeconds;
      const predZ = input.targetZ + input.targetVz * leadSeconds;
      const aim = computeBotThrowAim(input.botX, originY, input.botZ, predX, input.targetY + BOT_TACTICS.empTargetHeightOffset, predZ, 'emp');
      return { kind: 'emp', aimYaw: aim.yaw, aimPitch: aim.pitch, cookSeconds: BOT_TACTICS.empCookSeconds };
    }
  }

  const smokeHpLimit = scaledHpThreshold(BOT_TACTICS.smokeHpThreshold, input.botMaxHp);
  if (
    input.botHp <= smokeHpLimit
    && input.stock.smoke > 0
    && input.hasLineOfSight
    && dist >= BOT_TACTICS.smokeMinEnemyDist
    && dist <= BOT_TACTICS.smokeMaxEnemyDist
  ) {
    const chance = clamp(BOT_TACTICS.smokeChance * archetypeMult, 0, BOT_TACTICS.maxThrowChance);
    if (input.rng.next() < chance) {
      const screenDist = Math.min(BOT_TACTICS.smokeScreenDistance, dist * BOT_TACTICS.smokeScreenMaxRatio);
      const dirX = dist > BOT_TACTICS.throwZeroDistEps ? dx / dist : 0;
      const dirZ = dist > BOT_TACTICS.throwZeroDistEps ? dz / dist : 1;
      const aim = computeBotThrowAim(
        input.botX,
        originY,
        input.botZ,
        input.botX + dirX * screenDist,
        input.botY + BOT_TACTICS.smokeTargetHeightOffset,
        input.botZ + dirZ * screenDist,
        'smoke',
      );
      return { kind: 'smoke', aimYaw: aim.yaw, aimPitch: aim.pitch, cookSeconds: BOT_TACTICS.smokeCookSeconds };
    }
  }

  if (
    input.stock.frag > 0
    && dist >= BOT_TACTICS.fragMinDist
    && dist <= BOT_TACTICS.fragMaxDist
    && dist >= BOT_TACTICS.fragSelfSafeDist
    && (input.targetHasBuildCover || input.targetMovingSpeed < BOT_TACTICS.fragSlowTargetSpeed)
  ) {
    const leadSeconds = clamp(dist / THROWABLE_DEFS.frag.throwSpeed, 0, BOT_TACTICS.fragLeadMaxSeconds) * BOT_TACTICS.throwLeadScale;
    const predX = input.targetX + input.targetVx * leadSeconds;
    const predZ = input.targetZ + input.targetVz * leadSeconds;
    if (M.hypot(predX - input.botX, predZ - input.botZ) >= BOT_TACTICS.fragSelfSafeDist) {
      const chance = clamp(BOT_TACTICS.fragChance * archetypeMult, 0, BOT_TACTICS.maxThrowChance);
      if (input.rng.next() < chance) {
        const baseAim = computeBotThrowAim(input.botX, originY, input.botZ, predX, input.targetY + BOT_TACTICS.fragTargetHeightOffset, predZ, 'frag');
        const coverBias = input.targetHasBuildCover ? BOT_TACTICS.throwUpwardBias : 0;
        const aimPitch = clamp(baseAim.pitch + coverBias, BOT_TACTICS.throwPitchMin, BOT_TACTICS.throwPitchMax);
        return { kind: 'frag', aimYaw: baseAim.yaw, aimPitch, cookSeconds: BOT_TACTICS.fragCookSeconds };
      }
    }
  }

  return null;
}

export function pickTacticalRetreatSpot(
  botX: number, botZ: number, threatX: number, threatZ: number,
  vehicles: readonly BotRetreatPoint[], isClear: (x: number, z: number) => boolean,
): BotRetreatPoint | null {
  let bestSpot: BotRetreatPoint | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  const coverOffsets = [BOT_TACTICS.coverMinOffset, BOT_TACTICS.coverMinOffset + BOT_TACTICS.coverExtraOffset] as const;

  for (const vehicle of vehicles) {
    if (M.hypot(vehicle.x - botX, vehicle.z - botZ) > BOT_TACTICS.coverSearchRadius) continue;
    const awayFromThreatX = vehicle.x - threatX;
    const awayFromThreatZ = vehicle.z - threatZ;
    const threatToVehicle = M.hypot(awayFromThreatX, awayFromThreatZ);
    if (threatToVehicle <= BOT_TACTICS.throwZeroDistEps) continue;

    const dirX = awayFromThreatX / threatToVehicle;
    const dirZ = awayFromThreatZ / threatToVehicle;
    for (const offset of coverOffsets) {
      const cx = vehicle.x + dirX * offset;
      const cz = vehicle.z + dirZ * offset;
      if (!isClear(cx, cz)) continue;
      const distFromBot = M.hypot(cx - botX, cz - botZ);
      if (distFromBot < bestDist) {
        bestDist = distFromBot;
        bestSpot = { x: cx, z: cz };
      }
      break;
    }
  }
  if (bestSpot) return bestSpot;

  const awayX = botX - threatX;
  const awayZ = botZ - threatZ;
  const awayLen = M.hypot(awayX, awayZ);
  const unitX = awayLen > BOT_TACTICS.throwZeroDistEps ? awayX / awayLen : 0;
  const unitZ = awayLen > BOT_TACTICS.throwZeroDistEps ? awayZ / awayLen : -1;

  for (const angle of BOT_TACTICS.retreatLateralAngles) {
    const cosA = M.cos(angle);
    const sinA = M.sin(angle);
    const fx = botX + (unitX * cosA - unitZ * sinA) * BOT_TACTICS.retreatFallbackDist;
    const fz = botZ + (unitZ * cosA + unitX * sinA) * BOT_TACTICS.retreatFallbackDist;
    if (isClear(fx, fz)) return { x: fx, z: fz };
  }

  return null;
}
