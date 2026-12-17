import { M } from '../dmath.ts';
import { clamp, lerp, wrapAngle } from '../math.ts';
import { CITIZEN_DRIVE, type CitizenDriveCommand } from './citizen-drive.ts';
import { CITIZENS, type CitizenPhaseKind, type CitizenProfile } from './citizens.ts';

export const CITIZEN_MANEUVER = {
  curbMergeAhead: 9.5,
  curbMidAhead: 4.5,
  curbMidLaneShare: 0.45,
  curbParkLeadBack: 4.2,
  lotReverseDist: 4.8,
  drivewayReverseThreshold: -0.15,
  arriveDist: 1.05,
  curbExitArriveDist: 1.65,
  arriveYawTol: 0.34,
  reverseClearDist: 2.8,
  minLookahead: 2.6,
  maxLookahead: 6.2,
  maxSteerManeuver: CITIZEN_DRIVE.maxSteer,
  timeoutSeconds: 11.0,
} as const;

export interface ManeuverBodyView {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly transitionProgress: number;
}

export interface ManeuverPlanStep {
  readonly cmd: CitizenDriveCommand;
  readonly progress: number;
  readonly done: boolean;
  readonly checkYaw: number;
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
      const midX = lerp(stall.x, stall.roadX, CITIZEN_MANEUVER.curbMidLaneShare) + rfx * CITIZEN_MANEUVER.curbMidAhead;
      const midZ = lerp(stall.z, stall.roadZ, CITIZEN_MANEUVER.curbMidLaneShare) + rfz * CITIZEN_MANEUVER.curbMidAhead;
      const along = (body.x - stall.x) * rfx + (body.z - stall.z) * rfz;
      const aimX = along < CITIZEN_MANEUVER.curbMidAhead * 0.75 ? midX : mergeX + rfx * 3.0;
      const aimZ = along < CITIZEN_MANEUVER.curbMidAhead * 0.75 ? midZ : mergeZ + rfz * 3.0;
      const distToMerge = M.hypot(mergeX - body.x, mergeZ - body.z);
      const yawErr = Math.abs(wrapAngle(stall.roadYaw - body.yaw));
      const progress = clamp(
        Math.max(body.transitionProgress + progressStep * 0.35, along / CITIZEN_MANEUVER.curbMergeAhead),
        0,
        1,
      );
      const done =
        (along >= CITIZEN_MANEUVER.curbMergeAhead - 1.2 && yawErr < 0.38)
        || distToMerge < CITIZEN_MANEUVER.curbExitArriveDist
        || progress >= 1;
      const steer = purePursuitSteer(body.x, body.z, body.yaw, aimX, aimZ, 1);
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
  const span = Math.max(3.5, M.hypot(endX - startX, endZ - startZ));
  const dx = endX - body.x;
  const dz = endZ - body.z;
  const dist = M.hypot(dx, dz);
  const bfx = M.sin(body.yaw);
  const bfz = M.cos(body.yaw);
  const localZ = dx * bfx + dz * bfz;
  const gear: 1 | -1 = localZ < -0.65 && dist < 11.0 ? -1 : 1;

  let aimX = endX;
  let aimZ = endZ;
  if (!isHome && stall.kind === 'curb' && dist > 3.0) {
    const sfx = M.sin(stall.yaw);
    const sfz = M.cos(stall.yaw);
    const leadSign = gear === 1 ? -1 : 1;
    aimX = lerp(endX + sfx * leadSign * CITIZEN_MANEUVER.curbParkLeadBack, endX, clamp(1 - dist / 8, 0, 1));
    aimZ = lerp(endZ + sfz * leadSign * CITIZEN_MANEUVER.curbParkLeadBack, endZ, clamp(1 - dist / 8, 0, 1));
  } else if (dist > 0.6) {
    const ffx = M.sin(finalYaw);
    const ffz = M.cos(finalYaw);
    const alignBlend = clamp(1 - dist / 6.0, 0, 0.5);
    const leadSign = gear === 1 ? 1 : -1;
    aimX = endX + ffx * leadSign * alignBlend * 1.4;
    aimZ = endZ + ffz * leadSign * alignBlend * 1.4;
  }

  const steer = purePursuitSteer(body.x, body.z, body.yaw, aimX, aimZ, gear);
  const taper = dist < 3.6 ? clamp(dist / 3.6, 0.25, 1) : 1;
  const desired = Math.min(targetSpeed, maxSpeed * taper);
  const yawErr = Math.abs(wrapAngle(finalYaw - body.yaw));
  const aligned = yawErr <= CITIZEN_MANEUVER.arriveYawTol;
  const progress = clamp(
    Math.max(body.transitionProgress + progressStep * 0.5, 1 - dist / Math.max(4.5, span)),
    0,
    1,
  );
  const done =
    (dist <= CITIZEN_MANEUVER.arriveDist && aligned)
    || (dist <= CITIZEN_MANEUVER.arriveDist * 0.55 && body.transitionProgress >= 0.72)
    || progress >= 1;
  return {
    cmd: speedToCommand(body.speed, done ? 0 : desired, maxSpeed, steer, gear),
    progress: done ? 1 : progress,
    done,
    checkYaw: gear === 1 ? body.yaw : wrapAngle(body.yaw + M.PI),
  };
}
