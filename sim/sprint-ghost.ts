import { clamp, lerp, wrapAngle } from './math.ts';

export const SPRINT_GHOST = {
  storageKey: 'coastline:sprint-ghost:v1',
  sampleIntervalSeconds: 0.1,
  maxSamples: 3600,
  posScale: 20,
  yawScale: 100,
  timeScale: 100,
  minReasonableSeconds: 15,
  maxReasonableSeconds: 600,
} as const;

const GHOST_CODEC = {
  stride: 5,
  minSamples: 2,
  cadenceEpsilon: 1e-9,
  timeEpsilon: 1e-6,
  timeTolerance: 0.25,
  formatDecimals: 2,
  formatScale: 100,
  secondsPerMinute: 60,
  maxCoordAbs: 50000,
  maxYawAbs: 100,
} as const;

const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface GhostPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface SprintGhostSample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

export interface SprintGhostRecording {
  readonly courseId: string;
  readonly totalSeconds: number;
  readonly samples: readonly SprintGhostSample[];
}

export interface SprintGhostRecorder {
  readonly courseId: string;
  lastRecordedTime: number;
  readonly samples: SprintGhostSample[];
}

export interface LiveSplitDelta {
  readonly deltaSeconds: number;
  readonly ahead: boolean;
  readonly reference: 'pb' | 'par';
}

export interface SprintFinishSplit {
  readonly gateIndex: number;
  readonly elapsed: number;
  readonly delta: number | null;
}

export interface SprintFinishSummary {
  readonly courseName: string;
  readonly elapsed: number;
  readonly parSeconds: number;
  readonly bestBefore: number | null;
  readonly beatPar: boolean;
  readonly newBest: boolean;
  readonly reward: number;
  readonly splits: readonly SprintFinishSplit[];
}

interface EncodedGhostEntry {
  readonly t: number;
  readonly d: number[];
}

function isReasonableDuration(seconds: number): boolean {
  return Number.isFinite(seconds) && seconds >= SPRINT_GHOST.minReasonableSeconds && seconds <= SPRINT_GHOST.maxReasonableSeconds;
}

function isFinitePose(x: number, y: number, z: number, yaw: number): boolean {
  return (
    Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(yaw) &&
    Math.abs(x) <= GHOST_CODEC.maxCoordAbs && Math.abs(y) <= GHOST_CODEC.maxCoordAbs &&
    Math.abs(z) <= GHOST_CODEC.maxCoordAbs && Math.abs(yaw) <= GHOST_CODEC.maxYawAbs
  );
}

export function createGhostRecorder(courseId: string): SprintGhostRecorder {
  return { courseId, lastRecordedTime: Number.NEGATIVE_INFINITY, samples: [] };
}

export function recordGhostSample(
  recorder: SprintGhostRecorder,
  elapsed: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
): void {
  if (recorder.samples.length >= SPRINT_GHOST.maxSamples) return;
  if (!Number.isFinite(elapsed) || elapsed < 0 || !isFinitePose(x, y, z, yaw)) return;
  if (recorder.samples.length > 0 && elapsed - recorder.lastRecordedTime < SPRINT_GHOST.sampleIntervalSeconds - GHOST_CODEC.cadenceEpsilon) {
    return;
  }
  recorder.samples.push({ t: elapsed, x, y, z, yaw: wrapAngle(yaw) });
  recorder.lastRecordedTime = elapsed;
}

export function finalizeGhostRecording(
  recorder: SprintGhostRecorder,
  totalSeconds: number,
): SprintGhostRecording | null {
  if (recorder.courseId.length === 0 || BANNED_KEYS.has(recorder.courseId)) return null;
  if (!isReasonableDuration(totalSeconds) || recorder.samples.length < GHOST_CODEC.minSamples) return null;

  const trimmed: SprintGhostSample[] = [];
  let prevT = -1;
  for (const sample of recorder.samples) {
    if (trimmed.length >= SPRINT_GHOST.maxSamples) break;
    if (!Number.isFinite(sample.t) || sample.t < 0 || sample.t < prevT || sample.t > totalSeconds + GHOST_CODEC.timeTolerance) {
      continue;
    }
    if (!isFinitePose(sample.x, sample.y, sample.z, sample.yaw)) continue;
    trimmed.push({ t: sample.t, x: sample.x, y: sample.y, z: sample.z, yaw: wrapAngle(sample.yaw) });
    prevT = sample.t;
  }

  if (trimmed.length < GHOST_CODEC.minSamples) return null;
  return { courseId: recorder.courseId, totalSeconds, samples: trimmed };
}

export function sampleGhostPose(
  recording: SprintGhostRecording | null | undefined,
  elapsed: number,
): GhostPose | null {
  if (!recording || recording.samples.length < GHOST_CODEC.minSamples) return null;
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > recording.totalSeconds) return null;

  const samples = recording.samples;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return null;

  if (elapsed <= first.t) {
    return { x: first.x, y: first.y, z: first.z, yaw: wrapAngle(first.yaw) };
  }
  if (elapsed >= last.t) {
    return { x: last.x, y: last.y, z: last.z, yaw: wrapAngle(last.yaw) };
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    const midSample = samples[mid];
    if (!midSample) break;
    if (midSample.t <= elapsed) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = samples[lo];
  const b = samples[hi];
  if (!a || !b) return null;

  const span = b.t - a.t;
  const alpha = span > GHOST_CODEC.timeEpsilon ? clamp((elapsed - a.t) / span, 0, 1) : 0;
  const yawDelta = wrapAngle(b.yaw - a.yaw);

  return {
    x: lerp(a.x, b.x, alpha),
    y: lerp(a.y, b.y, alpha),
    z: lerp(a.z, b.z, alpha),
    yaw: wrapAngle(a.yaw + yawDelta * alpha),
  };
}

export function computeGateSplitDelta(
  elapsed: number,
  gateIndex: number,
  totalGates: number,
  bestSplits: readonly number[] | undefined,
  parSeconds: number,
): LiveSplitDelta {
  const pbSplit = gateIndex >= 0 && bestSplits !== undefined ? bestSplits[gateIndex] : undefined;
  if (pbSplit !== undefined && Number.isFinite(pbSplit) && pbSplit > 0) {
    const deltaSeconds = elapsed - pbSplit;
    return {
      deltaSeconds,
      ahead: deltaSeconds <= 0,
      reference: 'pb',
    };
  }

  const safeTotal = Math.max(1, totalGates);
  const ratio = clamp((gateIndex + 1) / safeTotal, 0, 1);
  const parSplit = parSeconds * ratio;
  const deltaSeconds = elapsed - parSplit;
  return {
    deltaSeconds,
    ahead: deltaSeconds <= 0,
    reference: 'par',
  };
}

export function formatSplitDelta(deltaSeconds: number): string {
  if (!Number.isFinite(deltaSeconds)) return '+0.00s';
  const rounded = Math.round(deltaSeconds * GHOST_CODEC.formatScale) / GHOST_CODEC.formatScale;
  const sign = rounded < 0 ? '-' : '+';
  return `${sign}${Math.abs(rounded).toFixed(GHOST_CODEC.formatDecimals)}s`;
}

export function formatSprintClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00.00';
  const totalHundredths = Math.round(seconds * GHOST_CODEC.formatScale);
  const hundredthsPerMinute = GHOST_CODEC.secondsPerMinute * GHOST_CODEC.formatScale;
  const minutes = Math.floor(totalHundredths / hundredthsPerMinute);
  const remainder = (totalHundredths - minutes * hundredthsPerMinute) / GHOST_CODEC.formatScale;
  const secStr = remainder.toFixed(GHOST_CODEC.formatDecimals).padStart(5, '0');
  return `${minutes}:${secStr}`;
}

export function buildSprintFinishSummary(
  courseName: string,
  elapsed: number,
  parSeconds: number,
  bestBefore: number | null,
  beatPar: boolean,
  newBest: boolean,
  reward: number,
  currentSplits: readonly number[],
  previousBestSplits: readonly number[] | undefined,
): SprintFinishSummary {
  const splits: SprintFinishSplit[] = currentSplits.map((splitElapsed, gateIndex) => {
    const prev = previousBestSplits?.[gateIndex];
    const delta = prev !== undefined && Number.isFinite(prev) ? splitElapsed - prev : null;
    return {
      gateIndex,
      elapsed: splitElapsed,
      delta,
    };
  });

  return {
    courseName,
    elapsed,
    parSeconds,
    bestBefore,
    beatPar,
    newBest,
    reward,
    splits,
  };
}

function decodeFlatSamples(
  dataRaw: readonly unknown[],
  totalSeconds: number | null,
): { readonly totalSeconds: number; readonly samples: SprintGhostSample[] } | null {
  const stride = GHOST_CODEC.stride;
  const minLen = GHOST_CODEC.minSamples * stride;
  const maxLen = SPRINT_GHOST.maxSamples * stride;
  if (dataRaw.length < minLen || dataRaw.length > maxLen || dataRaw.length % stride !== 0) return null;

  const samples: SprintGhostSample[] = [];
  let prevT = -1;
  for (let i = 0; i < dataRaw.length; i += stride) {
    const qt = dataRaw[i];
    const qx = dataRaw[i + 1];
    const qy = dataRaw[i + 2];
    const qz = dataRaw[i + 3];
    const qyaw = dataRaw[i + 4];
    if (
      typeof qt !== 'number' || typeof qx !== 'number' || typeof qy !== 'number' ||
      typeof qz !== 'number' || typeof qyaw !== 'number' ||
      !Number.isFinite(qt) || !Number.isFinite(qx) || !Number.isFinite(qy) ||
      !Number.isFinite(qz) || !Number.isFinite(qyaw)
    ) {
      return null;
    }

    const t = qt / SPRINT_GHOST.timeScale;
    const x = qx / SPRINT_GHOST.posScale;
    const y = qy / SPRINT_GHOST.posScale;
    const z = qz / SPRINT_GHOST.posScale;
    const yaw = wrapAngle(qyaw / SPRINT_GHOST.yawScale);
    if (t < 0 || t < prevT || !isFinitePose(x, y, z, yaw)) return null;
    samples.push({ t, x, y, z, yaw });
    prevT = t;
  }

  const resolvedTotal = totalSeconds ?? prevT;
  if (!isReasonableDuration(resolvedTotal) || prevT > resolvedTotal + GHOST_CODEC.timeTolerance) return null;
  if (samples.length < GHOST_CODEC.minSamples) return null;
  return { totalSeconds: resolvedTotal, samples };
}

function decodeGhostEntry(courseId: string, rawEntry: unknown): SprintGhostRecording | null {
  if (Array.isArray(rawEntry)) {
    const decoded = decodeFlatSamples(rawEntry, null);
    return decoded ? { courseId, totalSeconds: decoded.totalSeconds, samples: decoded.samples } : null;
  }
  if (typeof rawEntry !== 'object' || rawEntry === null) return null;
  const entry = rawEntry as Record<string, unknown>;
  const totalRaw = entry['t'];
  const dataRaw = entry['d'];
  if (typeof totalRaw !== 'number' || !Number.isFinite(totalRaw) || !Array.isArray(dataRaw)) return null;

  const totalSeconds = totalRaw / SPRINT_GHOST.timeScale;
  if (!isReasonableDuration(totalSeconds)) return null;
  const decoded = decodeFlatSamples(dataRaw, totalSeconds);
  return decoded ? { courseId, totalSeconds: decoded.totalSeconds, samples: decoded.samples } : null;
}

export function parseSprintGhosts(raw: string | null): Record<string, SprintGhostRecording> {
  const out: Record<string, SprintGhostRecording> = {};
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return out;
    for (const [courseId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (courseId.length === 0 || BANNED_KEYS.has(courseId)) continue;
      const decoded = decodeGhostEntry(courseId, value);
      if (decoded) out[courseId] = decoded;
    }
  } catch {
    return out;
  }
  return out;
}

export function serializeSprintGhosts(
  ghosts: Readonly<Record<string, SprintGhostRecording>>,
): string {
  const payload: Record<string, EncodedGhostEntry> = {};
  for (const [courseId, recording] of Object.entries(ghosts)) {
    if (courseId.length === 0 || BANNED_KEYS.has(courseId)) continue;
    if (!recording || !isReasonableDuration(recording.totalSeconds)) continue;
    if (recording.samples.length < GHOST_CODEC.minSamples) continue;

    const count = Math.min(recording.samples.length, SPRINT_GHOST.maxSamples);
    const flat: number[] = [];
    let valid = true;
    let prevT = -1;

    for (let i = 0; i < count; i++) {
      const sample = recording.samples[i];
      if (
        !sample || !Number.isFinite(sample.t) || sample.t < 0 || sample.t < prevT ||
        sample.t > recording.totalSeconds + GHOST_CODEC.timeTolerance ||
        !isFinitePose(sample.x, sample.y, sample.z, sample.yaw)
      ) {
        valid = false;
        break;
      }
      flat.push(
        Math.round(sample.t * SPRINT_GHOST.timeScale),
        Math.round(sample.x * SPRINT_GHOST.posScale),
        Math.round(sample.y * SPRINT_GHOST.posScale),
        Math.round(sample.z * SPRINT_GHOST.posScale),
        Math.round(wrapAngle(sample.yaw) * SPRINT_GHOST.yawScale),
      );
      prevT = sample.t;
    }

    if (!valid || flat.length < GHOST_CODEC.minSamples * GHOST_CODEC.stride) continue;
    payload[courseId] = { t: Math.round(recording.totalSeconds * SPRINT_GHOST.timeScale), d: flat };
  }
  return JSON.stringify(payload);
}
