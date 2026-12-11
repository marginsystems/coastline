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
}

export interface DriveFeedbackHooks {
  onNitroReady(): void;
  onDriftMilestone(milestone: DriftMilestone): void;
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

  const reset = (): void => {
    nitroNeedsCue = false;
    highestDriftTier = 0;
    prevDriftPoints = 0;
  };

  return {
    update(snap) {
      const active = snap.driving && snap.alive && !snap.inGarage;
      if (!initialized) {
        initialized = true;
        wasActive = active;
        reset();
        return;
      }
      if (!active) {
        wasActive = false;
        reset();
        return;
      }
      if (!wasActive) {
        wasActive = true;
        reset();
        return;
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
