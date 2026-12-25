import { M } from '../dmath.ts';
import { clamp, wrapAngle } from '../math.ts';
import { CITIZEN_DRIVE, type CitizenDriveCommand } from './citizen-drive.ts';
import { CITIZENS, type CitizenPhaseKind, type CitizenProfile } from './citizens.ts';

export const CITIZEN_MANEUVER = {
  curbMergeAhead: 8.5,
  curbExitOffset: 0.2,
  mergeYaw: 0.16,
  curbSetup: 10.5,
  curbApproach: 0.22,
  curbSpeed: 2.15,
  curbReplan: 0.06,
  curbFinalLook: 0.85,
  lotReverseDist: 4.8,
  drivewayReverseThreshold: -0.15,
  arriveDist: 0.09,
  drivewayTolerance: 0.28,
  drivewayAngle: 0.14,
  settleSpeed: 0.28,
  retryDistance: 5,
  retrySeconds: 4,
  curbExitArriveDist: 1.65,
  arriveYawTol: 0.065,
  reverseClearDist: 2.8,
  minLookahead: 2.6,
  maxLookahead: 6.2,
  maxSteerManeuver: CITIZEN_DRIVE.maxSteer,
  timeoutSeconds: 11.0,
  leavingGap: 18,
  leavingSeconds: 4,
  leavingLaneSide: 6,
  straightFrom: 0.2,
} as const;

const LEAVING: readonly CitizenPhaseKind[] = ['backing-out', 'leaving-work-parking', 'leaving-leisure-parking'];

export interface ManeuverBodyView {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly transitionProgress: number;
}

export interface LeavingCarView {
  readonly id: number;
  readonly profile: CitizenProfile;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly inVehicle: boolean;
  readonly wrecked: boolean;
  readonly transitionProgress: number;
}

export function isStillInSpace({ phase, inVehicle, transitionProgress }: Pick<LeavingCarView, 'phase' | 'inVehicle' | 'transitionProgress'>): boolean {
  return inVehicle && transitionProgress === 0 && LEAVING.includes(phase);
}

export function waitsToLeave(car: LeavingCarView, others: Iterable<LeavingCarView>): boolean {
  if (!isStillInSpace(car)) return false;
  const { homeRoadYaw, workPark, leisurePark } = car.profile;
  const laneYaw = car.phase === 'backing-out' ? homeRoadYaw : car.phase === 'leaving-work-parking' ? workPark.roadYaw : leisurePark.roadYaw;
  const fx = M.sin(laneYaw), fz = M.cos(laneYaw);
  for (const other of others) {
    if (other.id === car.id || !other.inVehicle || other.wrecked || isStillInSpace(other)) continue;
    const dx = car.x - other.x, dz = car.z - other.z;
    const ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
    const comes = M.cos(other.yaw - laneYaw) > 0 && ahead > 0 && side < CITIZEN_MANEUVER.leavingLaneSide;
    if (M.hypot(dx, dz) < Math.max(CITIZEN_MANEUVER.leavingGap, comes ? other.speed * CITIZEN_MANEUVER.leavingSeconds : 0)) return true;
  }
  return false;
}

export interface ManeuverPlanStep {
  readonly cmd: CitizenDriveCommand;
  readonly progress: number;
  readonly done: boolean;
  readonly checkYaw: number;
}

export function waysOut(plan: ManeuverPlanStep, { phase, transitionProgress }: Pick<LeavingCarView, 'phase' | 'transitionProgress'>): readonly ManeuverPlanStep[] {
  if (!LEAVING.includes(phase) || transitionProgress < CITIZEN_MANEUVER.straightFrom) return [plan];
  return [plan, { ...plan, cmd: { ...plan.cmd, steer: 0 } }];
}

function purePursuitSteer(
  x: number,
  z: number,
  yaw: number,
  tx: number,
  tz: number,
  gear: 1 | -1,
): number {
  const fx = M.sin(yaw);
  const fz = M.cos(yaw);
  const lx = M.cos(yaw);
  const lz = -M.sin(yaw);
  const dx = tx - x;
  const dz = tz - z;
  const localX = dx * lx + dz * lz;
  const localZ = dx * fx + dz * fz;
  const signedZ = gear === 1 ? localZ : -localZ;
  const distSq = Math.max(2.2, localX * localX + localZ * localZ);
  if (signedZ < -0.35) {
    return (localX >= 0 ? 1 : -1) * CITIZEN_MANEUVER.maxSteerManeuver;
  }
  const curvature = (2 * localX) / distSq;
  return clamp(
    M.atan(curvature * CITIZEN_DRIVE.wheelbase),
    -CITIZEN_MANEUVER.maxSteerManeuver,
    CITIZEN_MANEUVER.maxSteerManeuver,
  );
}

function speedToCommand(
  currentSpeed: number,
  targetSpeed: number,
  maxSpeed: number,
  steer: number,
  gear: 1 | -1,
): CitizenDriveCommand {
  const safeMax = Math.max(0.5, maxSpeed);
  if (targetSpeed <= 0.08) {
    return { throttle: 0, brake: 1, steer, gear };
  }
  if (currentSpeed > targetSpeed + 0.35) {
    return {
      throttle: 0,
      brake: clamp((currentSpeed - targetSpeed) / 3.0, 0.2, 1),
      steer,
      gear,
    };
  }
  return {
    throttle: clamp(targetSpeed / safeMax, 0, 1),
    brake: 0,
    steer,
    gear,
  };
}

export function computeParkingManeuverCommand(
  profile: CitizenProfile,
  phase: CitizenPhaseKind,
  body: ManeuverBodyView,
  targetSpeed: number,
  dt: number,
): ManeuverPlanStep {
  const maxSpeed = CITIZENS.drivewaySpeedMs;
  const progressStep = dt / CITIZEN_MANEUVER.timeoutSeconds;

  if (phase === 'leaving-work-parking' || phase === 'leaving-leisure-parking') {
    const stall = phase === 'leaving-work-parking' ? profile.workPark : profile.leisurePark;
    if (stall.kind === 'curb') {
      const rfx = M.sin(stall.roadYaw);
      const rfz = M.cos(stall.roadYaw);
      const mergeX = stall.roadX + rfx * CITIZEN_MANEUVER.curbMergeAhead;
      const mergeZ = stall.roadZ + rfz * CITIZEN_MANEUVER.curbMergeAhead;
      const along = (body.x - stall.x) * rfx + (body.z - stall.z) * rfz;
      const look = Math.max(CITIZEN_MANEUVER.minLookahead, CITIZEN_MANEUVER.curbMergeAhead - along);
      const lateral = (mergeX - body.x) * rfz - (mergeZ - body.z) * rfx - CITIZEN_MANEUVER.curbExitOffset;
      const heading = wrapAngle(body.yaw - stall.roadYaw);
      const curvature = 6 * lateral / (look * look) - 4 * heading / look;
      const distToMerge = M.hypot(mergeX - body.x, mergeZ - body.z);
      const yawErr = Math.abs(wrapAngle(stall.roadYaw - body.yaw));
      const progress = clamp(
        Math.max(body.transitionProgress + progressStep * 0.35, along / CITIZEN_MANEUVER.curbMergeAhead),
        0,
        1,
      );
      const done =
        (along > 0 && Math.abs(lateral) < CITIZEN_MANEUVER.drivewayTolerance && yawErr < CITIZEN_MANEUVER.mergeYaw)
        || distToMerge < CITIZEN_MANEUVER.curbExitArriveDist
        || progress >= 1;
      const steer = clamp(M.atan(curvature * CITIZEN_DRIVE.wheelbase), -CITIZEN_MANEUVER.maxSteerManeuver, CITIZEN_MANEUVER.maxSteerManeuver);
      return {
        cmd: speedToCommand(body.speed, targetSpeed, maxSpeed, steer, 1),
        progress: done ? 1 : progress,
        done,
        checkYaw: body.yaw,
      };
    }

    const rfx = M.sin(stall.roadYaw);
    const rfz = M.cos(stall.roadYaw);
    const toRoadX = stall.roadX - body.x;
    const toRoadZ = stall.roadZ - body.z;
    const distToRoad = M.hypot(toRoadX, toRoadZ);
    const sfx = M.sin(body.yaw);
    const sfz = M.cos(body.yaw);
    const behindRoad = toRoadX * sfx + toRoadZ * sfz < -0.25;
    const clearedStall = M.hypot(body.x - stall.x, body.z - stall.z) >= CITIZEN_MANEUVER.lotReverseDist * 0.78;
    const gear: 1 | -1 = !clearedStall && behindRoad ? -1 : 1;
    const aimX = gear === -1
      ? stall.roadX - rfx * 2.4
      : stall.roadX + rfx * 5.0;
    const aimZ = gear === -1
      ? stall.roadZ - rfz * 2.4
      : stall.roadZ + rfz * 5.0;
    const steer = purePursuitSteer(body.x, body.z, body.yaw, aimX, aimZ, gear);
    const yawErr = Math.abs(wrapAngle(stall.roadYaw - body.yaw));
    const progress = clamp(
      Math.max(body.transitionProgress + progressStep * 0.45, clearedStall ? 0.65 + (1 - Math.min(1, yawErr / 1.5)) * 0.35 : 0.4),
      0,
      1,
    );
    const done = (clearedStall && (distToRoad < 2.4 || yawErr < 0.45)) || progress >= 1;
    return {
      cmd: speedToCommand(body.speed, targetSpeed, maxSpeed, steer, gear),
      progress: done ? 1 : progress,
      done,
      checkYaw: gear === 1 ? body.yaw : wrapAngle(body.yaw + M.PI),
    };
  }

  if (phase === 'backing-out') {
    const startX = profile.homeDrive.x;
    const startZ = profile.homeDrive.z;
    const endX = profile.homeRoadX;
    const endZ = profile.homeRoadZ;
    const finalYaw = profile.homeRoadYaw;
    const rfx = M.sin(finalYaw);
    const rfz = M.cos(finalYaw);
    const toEndX = endX - body.x;
    const toEndZ = endZ - body.z;
    const distEnd = M.hypot(toEndX, toEndZ);
    const span = Math.max(3.5, M.hypot(endX - startX, endZ - startZ));
    const fwdDot = (endX - startX) * M.sin(profile.homeDrive.yaw) + (endZ - startZ) * M.cos(profile.homeDrive.yaw);
    const needsReverse = fwdDot < CITIZEN_MANEUVER.drivewayReverseThreshold * span;
    const currentDot = toEndX * M.sin(body.yaw) + toEndZ * M.cos(body.yaw);
    const gear: 1 | -1 = needsReverse && distEnd > CITIZEN_MANEUVER.reverseClearDist && currentDot < 0 ? -1 : 1;
    const aimX = gear === -1
      ? endX - rfx * 2.6
      : endX + rfx * (distEnd < 3.2 ? 5.5 : 1.8);
    const aimZ = gear === -1
      ? endZ - rfz * 2.6
      : endZ + rfz * (distEnd < 3.2 ? 5.5 : 1.8);
    const steer = purePursuitSteer(body.x, body.z, body.yaw, aimX, aimZ, gear);
    const yawErr = Math.abs(wrapAngle(finalYaw - body.yaw));
    const distFrac = clamp(1 - distEnd / span, 0, 0.95);
    const progress = clamp(Math.max(body.transitionProgress + progressStep * 0.45, distFrac), 0, 1);
    const done = (distEnd < CITIZEN_MANEUVER.curbExitArriveDist && yawErr < 0.65) || progress >= 1;
    return {
      cmd: speedToCommand(body.speed, targetSpeed, maxSpeed, steer, gear),
      progress: done ? 1 : progress,
      done,
      checkYaw: gear === 1 ? body.yaw : wrapAngle(body.yaw + M.PI),
    };
  }

  const isHome = phase === 'pulling-in';
  const stall = phase === 'parking-at-work' ? profile.workPark : profile.leisurePark;
  const endX = isHome ? profile.homeDrive.x : stall.x;
  const endZ = isHome ? profile.homeDrive.z : stall.z;
  const finalYaw = isHome ? profile.homeDrive.yaw : stall.yaw;
  const startX = isHome ? profile.homeRoadX : stall.roadX;
  const startZ = isHome ? profile.homeRoadZ : stall.roadZ;
  const dx = endX - body.x;
  const dz = endZ - body.z;
  const dist = M.hypot(dx, dz);
  if (!isHome && stall.kind === 'curb') {
    const fx = M.sin(finalYaw), fz = M.cos(finalYaw);
    const along = -dx * fx - dz * fz;
    const lateral = dx * fz - dz * fx;
    const heading = wrapAngle(body.yaw - finalYaw);
    const arrived = dist <= CITIZEN_MANEUVER.arriveDist && Math.abs(heading) <= CITIZEN_MANEUVER.arriveYawTol;
    const done = arrived && body.speed <= CITIZEN_MANEUVER.settleSpeed;
    const timedOut = body.transitionProgress >= 1;
    const retrySetup = timedOut && along < CITIZEN_MANEUVER.curbSetup;
    const backing = !retrySetup && (along >= CITIZEN_MANEUVER.curbSetup ||
      (body.transitionProgress >= 0.5 && along > CITIZEN_MANEUVER.curbReplan) ||
      (along > 0 && Math.abs(lateral) < CITIZEN_MANEUVER.arriveDist && Math.abs(heading) < CITIZEN_MANEUVER.arriveYawTol));
    const stage = backing ? 0.5 : 0;
    const elapsed = timedOut || (body.transitionProgress >= 0.5) !== backing ? 0 : body.transitionProgress - stage;
    const next = stage + elapsed + progressStep * 0.5;
    const gear = backing ? -1 : 1;
    const look = Math.max(CITIZEN_MANEUVER.curbFinalLook, along);
    const curvature = 6 * lateral / (look * look) + 4 * heading / look;
    const steer = backing
      ? clamp(M.atan(curvature * CITIZEN_DRIVE.wheelbase), -CITIZEN_MANEUVER.maxSteerManeuver, CITIZEN_MANEUVER.maxSteerManeuver)
      : purePursuitSteer(body.x, body.z, body.yaw, startX - fz * CITIZEN_MANEUVER.curbApproach + fx * (along + 6), startZ + fx * CITIZEN_MANEUVER.curbApproach + fz * (along + 6), 1);
    const pace = backing ? Math.min(CITIZEN_MANEUVER.curbSpeed, Math.max(0.4, along)) : Math.min(maxSpeed, Math.max(0.6, CITIZEN_MANEUVER.curbSetup - along));
    return {
      cmd: speedToCommand(body.speed, arrived ? 0 : Math.min(targetSpeed, pace), maxSpeed, steer, gear),
      progress: done ? 1 : backing ? Math.min(1, next) : next >= 0.5 ? 0.5 : next,
      done,
      checkYaw: backing ? wrapAngle(body.yaw + M.PI) : body.yaw,
    };
  }
  const bfx = M.sin(body.yaw);
  const bfz = M.cos(body.yaw);
  const localZ = dx * bfx + dz * bfz;
  const retry = body.transitionProgress >= 1;
  const gear: 1 | -1 = retry ? (localZ > 0 ? -1 : 1) : localZ < -0.05 && dist < 11.0 ? -1 : 1;

  let aimX = endX;
  let aimZ = endZ;
  {
    const ffx = M.sin(finalYaw);
    const ffz = M.cos(finalYaw);
    const alignBlend = clamp(1 - dist / 6.0, 0, 0.5);
    const leadSign = gear === 1 ? 1 : -1;
    aimX = endX + ffx * leadSign * alignBlend * 1.4;
    aimZ = endZ + ffz * leadSign * alignBlend * 1.4;
  }

  if (retry) {
    aimX = endX + M.sin(finalYaw) * gear * CITIZEN_MANEUVER.retryDistance;
    aimZ = endZ + M.cos(finalYaw) * gear * CITIZEN_MANEUVER.retryDistance;
  }
  const steer = purePursuitSteer(body.x, body.z, body.yaw, aimX, aimZ, gear);
  const taper = dist < 3.6 ? clamp(dist / 3.6, 0.25, 1) : 1;
  const desired = Math.min(targetSpeed, maxSpeed * taper);
  const yawErr = Math.abs(wrapAngle(finalYaw - body.yaw));
  const aligned = yawErr <= CITIZEN_MANEUVER.drivewayAngle;
  const arrived = dist <= CITIZEN_MANEUVER.drivewayTolerance && aligned;
  const done = arrived && Math.abs(body.speed) <= CITIZEN_MANEUVER.settleSpeed;
  const retryFinished = dist >= CITIZEN_MANEUVER.retryDistance || body.transitionProgress >= 2;
  const progress = retry
    ? retryFinished ? 0 : body.transitionProgress + dt / CITIZEN_MANEUVER.retrySeconds
    : Math.min(1, body.transitionProgress + progressStep);

  return {
    cmd: speedToCommand(body.speed, arrived ? 0 : desired, maxSpeed, steer, gear),
    progress: done ? 1 : progress,
    done,
    checkYaw: gear === 1 ? body.yaw : wrapAngle(body.yaw + M.PI),
  };
}
