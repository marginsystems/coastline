import { CAR } from '../../sim/car.ts';

export type DriftMilestoneTier = 1 | 2 | 3;

export interface DriftMilestone {
  readonly tier: DriftMilestoneTier;
  readonly points: number;
  readonly title: string;
  readonly sub: string;
}

export const DRIFT_MILESTONES: readonly DriftMilestone[] = [
  { tier: 1, points: 1500, title: 'SUPER DRIFT', sub: '1,500+ PT CHAIN' },
  { tier: 2, points: 4000, title: 'DRIFT KING', sub: '4,000+ PT CHAIN' },
  { tier: 3, points: 8500, title: 'MALIBU LEGEND', sub: '8,500+ PT CHAIN' },
] as const;

export const DRIVE_FEEDBACK_TUNE = {
  nitroMinReady: CAR.boostMinToFire,
  driftResetDropPoints: 1,
  chassisCriticalShare: 0.25,
  chassisRecoverShare: 0.4,
} as const;

export interface DriveFeedbackSnapshot {
  readonly driving: boolean;
  readonly alive: boolean;
  readonly inGarage: boolean;
  readonly boost: number;
  readonly boosting: boolean;
  readonly boostCooldown: number;
  readonly driftActive: boolean;
  readonly driftPoints: number;
  readonly chassisHealth?: number;
}

export interface DriveFeedbackHooks {
  onNitroReady(): void;
  onDriftMilestone(milestone: DriftMilestone): void;
  onChassisCritical?(): void;
}

export interface DriveFeedbackTracker {
  update(snap: DriveFeedbackSnapshot): void;
}

export function driftMilestoneFor(points: number): DriftMilestone | null {
  let best: DriftMilestone | null = null;
  for (const m of DRIFT_MILESTONES) {
    if (points >= m.points) best = m;
  }
  return best;
}

export function createDriveFeedbackTracker(hooks: DriveFeedbackHooks): DriveFeedbackTracker {
  let initialized = false;
  let wasActive = false;
  let nitroNeedsCue = false;
  let highestDriftTier = 0;
  let prevDriftPoints = 0;
  let chassisWarned = false;

  const reset = (health: number): void => {
    nitroNeedsCue = false;
    highestDriftTier = 0;
    prevDriftPoints = 0;
    chassisWarned = health <= DRIVE_FEEDBACK_TUNE.chassisCriticalShare;
  };

  return {
    update(snap) {
      const health = snap.chassisHealth ?? 1;
      const active = snap.driving && snap.alive && !snap.inGarage;
      if (!initialized) {
        initialized = true;
        wasActive = active;
        reset(health);
        return;
      }
      if (!active) {
        wasActive = false;
        reset(health);
        return;
      }
      if (!wasActive) {
        wasActive = true;
        reset(health);
        return;
      }

      if (health >= DRIVE_FEEDBACK_TUNE.chassisRecoverShare) {
        chassisWarned = false;
      } else if (health > 0 && health <= DRIVE_FEEDBACK_TUNE.chassisCriticalShare && !chassisWarned) {
        chassisWarned = true;
        hooks.onChassisCritical?.();
      }

      const nitroUnavailable = !snap.boosting && (snap.boostCooldown > 0 || snap.boost < DRIVE_FEEDBACK_TUNE.nitroMinReady);
      const nitroReady = !snap.boosting && snap.boostCooldown <= 0 && snap.boost >= DRIVE_FEEDBACK_TUNE.nitroMinReady;
      if (nitroUnavailable) {
        nitroNeedsCue = true;
      } else if (nitroReady && nitroNeedsCue) {
        nitroNeedsCue = false;
        hooks.onNitroReady();
      }

      if (!snap.driftActive) {
        highestDriftTier = 0;
        prevDriftPoints = 0;
        return;
      }
      if (snap.driftPoints + DRIVE_FEEDBACK_TUNE.driftResetDropPoints < prevDriftPoints) {
        highestDriftTier = 0;
      }
      prevDriftPoints = snap.driftPoints;
      const reached = driftMilestoneFor(snap.driftPoints);
      if (reached && reached.tier > highestDriftTier) {
        highestDriftTier = reached.tier;
        hooks.onDriftMilestone(reached);
      }
    },
  };
}
