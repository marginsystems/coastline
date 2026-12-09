import { M } from './dmath.ts';
import { lerp } from './math.ts';
import type { Rng } from './rng.ts';

export interface ZonePhase {
  readonly waitSeconds: number;
  readonly shrinkSeconds: number;
  readonly radiusShare: number;
  readonly dps: number;
}

export const ZONE_PHASES: readonly ZonePhase[] = [
  { waitSeconds: 40, shrinkSeconds: 50, radiusShare: 0.56, dps: 2 },
  { waitSeconds: 24, shrinkSeconds: 34, radiusShare: 0.30, dps: 5 },
  { waitSeconds: 14, shrinkSeconds: 24, radiusShare: 0.14, dps: 9 },
  { waitSeconds: 8, shrinkSeconds: 18, radiusShare: 0.04, dps: 14 },
];

export interface ZoneState {
  phase: number;
  stage: 'wait' | 'shrink' | 'done';
  timer: number;
  cx: number;
  cz: number;
  r: number;
  fromCx: number;
  fromCz: number;
  fromR: number;
  nextCx: number;
  nextCz: number;
  nextR: number;
  dps: number;
}

export function createZone(radius: number, rng: Rng, centerX = 40, centerZ = 180): ZoneState {
  const initialR = radius * 0.96;
  const first = ZONE_PHASES[0] ?? { waitSeconds: 40, shrinkSeconds: 50, radiusShare: 0.56, dps: 2 };
  const nextR = radius * first.radiusShare;
  const angle = rng.range(0, M.PI * 2);
  const offset = rng.range(0, Math.max(0, initialR - nextR) * 0.42);
  return {
    phase: 0,
    stage: 'wait',
    timer: first.waitSeconds,
    cx: centerX,
    cz: centerZ,
    r: initialR,
    fromCx: centerX,
    fromCz: centerZ,
    fromR: initialR,
    nextCx: centerX + M.cos(angle) * offset,
    nextCz: centerZ + M.sin(angle) * offset,
    nextR,
    dps: first.dps,
  };
}

export function stepZone(zone: ZoneState, radius: number, rng: Rng, dt: number): boolean {
  if (zone.stage === 'done') return false;
  const spec = ZONE_PHASES[zone.phase];
  if (!spec) {
    zone.stage = 'done';
    return false;
  }
  zone.timer -= dt;
  if (zone.stage === 'wait') {
    if (zone.timer <= 0) {
      zone.stage = 'shrink';
      zone.timer = spec.shrinkSeconds;
      zone.fromCx = zone.cx;
      zone.fromCz = zone.cz;
      zone.fromR = zone.r;
      return true;
    }
    return false;
  }
  const progress = Math.min(1, 1 - Math.max(0, zone.timer) / Math.max(1e-4, spec.shrinkSeconds));
  zone.cx = lerp(zone.fromCx, zone.nextCx, progress);
  zone.cz = lerp(zone.fromCz, zone.nextCz, progress);
  zone.r = lerp(zone.fromR, zone.nextR, progress);
  if (zone.timer <= 0) {
    zone.phase++;
    const next = ZONE_PHASES[zone.phase];
    if (!next) {
      zone.stage = 'done';
      zone.timer = 0;
      return false;
    }
    zone.stage = 'wait';
    zone.timer = next.waitSeconds;
    zone.dps = next.dps;
    const targetR = radius * next.radiusShare;
    const angle = rng.range(0, M.PI * 2);
    const maxOffset = Math.max(0, zone.r - targetR) * 0.55;
    const dist = rng.range(0, maxOffset);
    zone.nextCx = zone.cx + M.cos(angle) * dist;
    zone.nextCz = zone.cz + M.sin(angle) * dist;
    zone.nextR = targetR;
  }
  return false;
}

export function outsideZone(zone: ZoneState, x: number, z: number): boolean {
  return M.hypot(x - zone.cx, z - zone.cz) > zone.r;
}
