import type * as THREE from 'three';
import { medalLabel, type MedalTier } from '../../sim/activity-medals.ts';
import {
  buildSprintFinishSummary,
  computeGateSplitDelta,
  createGhostRecorder,
  finalizeGhostRecording,
  formatSplitDelta,
  formatSprintClock,
  parseSprintGhosts,
  recordGhostSample,
  sampleGhostPose,
  serializeSprintGhosts,
  SPRINT_GHOST,
  type SprintGhostRecorder,
  type SprintGhostRecording,
} from '../../sim/sprint-ghost.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { createSprintGhostFx } from '../fx/sprint-ghost-fx.ts';
import { readStorage, writeStorage } from '../page.ts';

const SPRINT_HUD_TUNE = {
  splitHoldSeconds: 3.2,
  finishHoldSeconds: 5.8,
  maxDisplaySplits: 6,
} as const;

export interface SprintFinishOverlayInput {
  readonly courseId: string;
  readonly courseName: string;
  readonly elapsed: number;
  readonly parSeconds: number;
  readonly beatPar: boolean;
  readonly newBest: boolean;
  readonly totalReward: number;
  readonly repEarned: number;
  readonly medalTier: MedalTier;
  readonly splits: readonly number[];
  readonly finalPose?: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null;
}

export interface SprintGhostSession {
  readonly group: THREE.Group;
  onStart(courseId: string, bestBefore: number | null, bestSplits: readonly number[] | undefined): void;
  onGate(elapsed: number, crossedIndex: number, totalGates: number, parSeconds: number): void;
  onFinish(input: SprintFinishOverlayInput): void;
  onCancel(): void;
  step(
    activeCourseId: string | null,
    sprintElapsed: number,
    vehicle: Vehicle | null,
    driving: boolean,
    elapsedSeconds: number,
    dt: number,
  ): void;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function createSprintGhostSession(hudRoot: HTMLElement): SprintGhostSession {
  const ghostFx = createSprintGhostFx();
  const ghosts: Record<string, SprintGhostRecording> = parseSprintGhosts(readStorage(SPRINT_GHOST.storageKey));

  const splitChip = makeEl('div', 'sprint-split-delta');
  const splitValue = makeEl('span', 'split-value');
  const splitRef = makeEl('span', 'split-ref');
  const splitGate = makeEl('span', 'split-gate');
  splitChip.append(splitValue, splitRef, splitGate);

  const finishCard = makeEl('section', 'sprint-finish-card');
  const finishHead = makeEl('div', 'finish-head');
  const finishTitleGroup = makeEl('div', 'finish-title-group');
  const finishKicker = makeEl('span', 'finish-kicker', 'MALIBU STREET SPRINT');
  const finishCourse = makeEl('h3', 'finish-course');
  finishTitleGroup.append(finishKicker, finishCourse);
  const finishBadges = makeEl('div', 'finish-badges');
  finishHead.append(finishTitleGroup, finishBadges);

  const finishTimeRow = makeEl('div', 'finish-time-row');
  const finishTime = makeEl('span', 'finish-time');
  const finishMeta = makeEl('div', 'finish-meta');
  const finishParTarget = makeEl('span', 'finish-par-target');
  const finishBestDelta = makeEl('span', 'finish-best-delta');
  finishMeta.append(finishParTarget, finishBestDelta);
  finishTimeRow.append(finishTime, finishMeta);

  const finishSplits = makeEl('div', 'finish-splits');

  const finishFooter = makeEl('div', 'finish-footer');
  const finishPayout = makeEl('div', 'finish-payout');
  const finishCash = makeEl('span', 'finish-cash');
  const finishRep = makeEl('span', 'finish-rep');
  finishPayout.append(finishCash, finishRep);
  const finishHint = makeEl('span', 'finish-hint', '[J] RUN AGAIN');
  finishFooter.append(finishPayout, finishHint);

  finishCard.append(finishHead, finishTimeRow, finishSplits, finishFooter);
  hudRoot.append(splitChip, finishCard);

  let recorder: SprintGhostRecorder | null = null;
  let runBestBefore: number | null = null;
  let runBestSplits: readonly number[] | undefined;
  let splitRemaining = 0;
  let splitVisible = false;
  let finishRemaining = 0;
  let finishVisible = false;

  const setSplitVisible = (next: boolean): void => {
    if (next === splitVisible) return;
    splitVisible = next;
    splitChip.classList.toggle('show', next);
    splitChip.dataset['visible'] = next ? 'true' : 'false';
  };

  const setFinishVisible = (next: boolean): void => {
    if (next === finishVisible) return;
    finishVisible = next;
    finishCard.classList.toggle('show', next);
    finishCard.dataset['visible'] = next ? 'true' : 'false';
  };

  return {
    group: ghostFx.group,
    onStart(courseId, bestBefore, bestSplits) {
      recorder = createGhostRecorder(courseId);
      runBestBefore = bestBefore;
      runBestSplits = bestSplits ? [...bestSplits] : undefined;
      splitRemaining = 0;
      finishRemaining = 0;
      setSplitVisible(false);
      setFinishVisible(false);
    },
    onGate(elapsed, crossedIndex, totalGates, parSeconds) {
      const delta = computeGateSplitDelta(elapsed, crossedIndex, totalGates, runBestSplits, parSeconds);
      splitValue.textContent = formatSplitDelta(delta.deltaSeconds);
      splitRef.textContent = delta.reference === 'pb' ? 'VS PB' : 'VS PAR';
      splitGate.textContent = `GATE ${crossedIndex + 1}/${totalGates}`;
      splitChip.dataset['ahead'] = delta.ahead ? 'true' : 'false';
      splitChip.dataset['reference'] = delta.reference;
      splitRemaining = SPRINT_HUD_TUNE.splitHoldSeconds;
      setSplitVisible(true);
    },
    onFinish(input) {
      if (recorder && recorder.courseId === input.courseId && (input.newBest || !ghosts[input.courseId])) {
        if (input.finalPose && recorder.samples.length < SPRINT_GHOST.maxSamples && input.elapsed > recorder.lastRecordedTime) {
          recorder.samples.push({
            t: input.elapsed,
            x: input.finalPose.x,
            y: input.finalPose.y,
            z: input.finalPose.z,
            yaw: input.finalPose.yaw,
          });
          recorder.lastRecordedTime = input.elapsed;
        }
        const finalized = finalizeGhostRecording(recorder, input.elapsed);
        if (finalized) {
          ghosts[input.courseId] = finalized;
          writeStorage(SPRINT_GHOST.storageKey, serializeSprintGhosts(ghosts));
        }
      }
      recorder = null;
      splitRemaining = 0;
      setSplitVisible(false);

      const summary = buildSprintFinishSummary(
        input.courseName,
        input.elapsed,
        input.parSeconds,
        runBestBefore,
        input.beatPar,
        input.newBest,
        input.totalReward,
        input.splits,
        runBestSplits,
      );

      finishCard.dataset['newBest'] = summary.newBest ? 'true' : 'false';
      finishCard.dataset['beatPar'] = summary.beatPar ? 'true' : 'false';
      finishCourse.textContent = summary.courseName;
      finishTime.textContent = formatSprintClock(summary.elapsed);
      finishParTarget.textContent = `PAR ${formatSprintClock(summary.parSeconds)}`;

      const refDelta = summary.bestBefore !== null ? summary.elapsed - summary.bestBefore : summary.elapsed - summary.parSeconds;
      const refLabel = summary.bestBefore !== null ? 'PB' : 'PAR';
      finishBestDelta.textContent = `${formatSplitDelta(refDelta)} ${refLabel}`;
      finishBestDelta.dataset['ahead'] = refDelta <= 0 ? 'true' : 'false';

      finishBadges.textContent = '';
      if (summary.newBest) {
        const pbBadge = makeEl('span', 'finish-badge', 'NEW PB');
        pbBadge.dataset['kind'] = 'pb';
        finishBadges.append(pbBadge);
      }
      if (summary.beatPar) {
        const parBadge = makeEl('span', 'finish-badge', 'PAR BEATEN');
        parBadge.dataset['kind'] = 'par';
        finishBadges.append(parBadge);
      }
      if (input.medalTier !== 'none') {
        const medalBadge = makeEl('span', 'finish-badge', medalLabel(input.medalTier));
        medalBadge.dataset['kind'] = 'medal';
        medalBadge.dataset['tier'] = input.medalTier;
        finishBadges.append(medalBadge);
      }

      finishSplits.textContent = '';
      const stride = summary.splits.length > SPRINT_HUD_TUNE.maxDisplaySplits
        ? Math.ceil(summary.splits.length / SPRINT_HUD_TUNE.maxDisplaySplits)
        : 1;
      const appendSplitPill = (sp: (typeof summary.splits)[number]): void => {
        const pill = makeEl('div', 'finish-split-pill');
        const sector = makeEl('span', 'split-sector', `G${sp.gateIndex + 1}`);
        const mark = makeEl('span', 'split-mark', sp.delta !== null ? formatSplitDelta(sp.delta) : `${sp.elapsed.toFixed(1)}s`);
        if (sp.delta !== null) pill.dataset['ahead'] = sp.delta <= 0 ? 'true' : 'false';
        pill.append(sector, mark);
        finishSplits.append(pill);
      };
      let lastShownIdx = -1;
      for (let i = 0; i < summary.splits.length; i += stride) {
        const sp = summary.splits[i];
        if (!sp) continue;
        appendSplitPill(sp);
        lastShownIdx = i;
      }
      const finalSplit = summary.splits[summary.splits.length - 1];
      if (finalSplit && lastShownIdx < summary.splits.length - 1) appendSplitPill(finalSplit);

      finishCash.textContent = `+$${summary.reward.toLocaleString('en-US')}`;
      finishRep.textContent = `+${input.repEarned} REP`;
      finishRemaining = SPRINT_HUD_TUNE.finishHoldSeconds;
      setFinishVisible(true);
    },
    onCancel() {
      recorder = null;
      splitRemaining = 0;
      setSplitVisible(false);
    },
    step(activeCourseId, sprintElapsed, vehicle, driving, elapsedSeconds, dt) {
      if (splitRemaining > 0) {
        splitRemaining = Math.max(0, splitRemaining - dt);
        if (splitRemaining === 0) setSplitVisible(false);
      }
      if (finishRemaining > 0) {
        finishRemaining = Math.max(0, finishRemaining - dt);
        if (finishRemaining === 0) setFinishVisible(false);
      }
      if (activeCourseId && recorder && recorder.courseId === activeCourseId && vehicle && driving) {
        recordGhostSample(recorder, sprintElapsed, vehicle.car.x, vehicle.air.y, vehicle.car.z, vehicle.car.yaw);
      }
      const playback = activeCourseId ? ghosts[activeCourseId] : undefined;
      const pose = playback ? sampleGhostPose(playback, sprintElapsed) : null;
      ghostFx.sync(pose, elapsedSeconds);
    },
  };
}
