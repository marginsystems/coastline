import type { QualityTier } from './quality.ts';

export interface DynamicLevel {
  readonly scale: number;
  readonly msaaSamples: number;
  readonly shadowStride: number;
  readonly grassDensity: number;
  readonly treeDetailMetres: number;
  readonly hillOakMetres: number;
  readonly townDetailMetres: number;
  readonly coastalAirSteps: number;
  readonly ambientOcclusion: boolean;
  readonly trafficExhaustMetres: number;
}

export const DYNAMIC_LEVELS: readonly DynamicLevel[] = [
  { scale: 1.0, msaaSamples: 2, shadowStride: 1, grassDensity: 1.0, treeDetailMetres: 112, hillOakMetres: 1600, townDetailMetres: 190, coastalAirSteps: 8, ambientOcclusion: true, trafficExhaustMetres: 34 },
  { scale: 1.0, msaaSamples: 2, shadowStride: 2, grassDensity: 0.72, treeDetailMetres: 88, hillOakMetres: 900, townDetailMetres: 145, coastalAirSteps: 4, ambientOcclusion: true, trafficExhaustMetres: 26 },
  { scale: 0.88, msaaSamples: 2, shadowStride: 2, grassDensity: 0.56, treeDetailMetres: 72, hillOakMetres: 520, townDetailMetres: 120, coastalAirSteps: 2, ambientOcclusion: true, trafficExhaustMetres: 20 },
  { scale: 0.80, msaaSamples: 2, shadowStride: 3, grassDensity: 0.42, treeDetailMetres: 60, hillOakMetres: 340, townDetailMetres: 96, coastalAirSteps: 0, ambientOcclusion: false, trafficExhaustMetres: 14 },
  { scale: 0.72, msaaSamples: 0, shadowStride: 3, grassDensity: 0.30, treeDetailMetres: 50, hillOakMetres: 220, townDetailMetres: 80, coastalAirSteps: 0, ambientOcclusion: false, trafficExhaustMetres: 10 },
  { scale: 0.62, msaaSamples: 0, shadowStride: 4, grassDensity: 0.22, treeDetailMetres: 44, hillOakMetres: 160, townDetailMetres: 70, coastalAirSteps: 0, ambientOcclusion: false, trafficExhaustMetres: 8 },
] as const;

export const DYNAMIC_GOVERNOR = {
  warmupSeconds: 1.2,
  downThresholdMs: 21.5,
  upThresholdMs: 15.0,
  downHoldSeconds: 0.7,
  upHoldSeconds: 4.5,
  cooldownSeconds: 0.7,
  maxSampleMs: 500,
  minSampleMs: 4,
  emaAlpha: 0.26,
  minPixels: 1_280 * 720,
} as const;

export interface DynamicDecision extends DynamicLevel {
  readonly changed: boolean;
  readonly level: number;
}

const DEFAULT_LEVEL = DYNAMIC_LEVELS[0] ?? {
  scale: 1, msaaSamples: 2, shadowStride: 1, grassDensity: 1, treeDetailMetres: 112, hillOakMetres: 1600,
  townDetailMetres: 190, coastalAirSteps: 8, ambientOcclusion: true, trafficExhaustMetres: 34,
};

export function applyDynamicToTier(base: QualityTier, level: DynamicLevel): QualityTier {
  return {
    ...base,
    ambientOcclusion: base.ambientOcclusion && level.ambientOcclusion,
    grassDensity: Math.min(base.grassDensity, level.grassDensity),
    treeDetailMetres: Math.min(base.treeDetailMetres, level.treeDetailMetres),
    hillOakMetres: Math.min(base.hillOakMetres, level.hillOakMetres),
    townDetailMetres: Math.min(base.townDetailMetres, level.townDetailMetres),
    coastalAirSteps: Math.min(base.coastalAirSteps, level.coastalAirSteps),
    trafficExhaustMetres: Math.min(base.trafficExhaustMetres, level.trafficExhaustMetres),
  };
}

export class DynamicScaleGovernor {
  private level = 0;
  private emaMs = 16.67;
  private warmup = 0;
  private downHold = 0;
  private upHold = 0;
  private cooldown = 0;
  private enabled = true;

  get activeLevel(): number {
    return this.level;
  }

  effectiveFor(nativePixels: number): DynamicLevel {
    if (!this.enabled) return DEFAULT_LEVEL;
    const entry = DYNAMIC_LEVELS[this.level] ?? DEFAULT_LEVEL;
    const floorScale = nativePixels > DYNAMIC_GOVERNOR.minPixels
      ? Math.sqrt(DYNAMIC_GOVERNOR.minPixels / nativePixels)
      : 1;
    const scale = Math.min(1, Math.max(entry.scale, floorScale));
    return { ...entry, scale };
  }

  setEnabled(enabled: boolean): boolean {
    if (this.enabled === enabled) return false;
    this.enabled = enabled;
    const changed = this.level !== 0;
    this.reset();
    return changed;
  }

  reset(): void {
    this.level = 0;
    this.emaMs = 16.67;
    this.warmup = 0;
    this.downHold = 0;
    this.upHold = 0;
    this.cooldown = 0;
  }

  observe(frameMs: number, nativePixels: number): DynamicDecision {
    const current = this.effectiveFor(nativePixels);
    if (!this.enabled) return { changed: false, level: this.level, ...current };
    if (!Number.isFinite(frameMs) || frameMs < DYNAMIC_GOVERNOR.minSampleMs || frameMs > DYNAMIC_GOVERNOR.maxSampleMs) {
      return { changed: false, level: this.level, ...current };
    }
    const dt = frameMs / 1000;
    if (this.warmup < DYNAMIC_GOVERNOR.warmupSeconds) {
      this.warmup += dt;
      return { changed: false, level: this.level, ...current };
    }
    this.emaMs += (frameMs - this.emaMs) * DYNAMIC_GOVERNOR.emaAlpha;
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      return { changed: false, level: this.level, ...current };
    }
    const maxLevel = DYNAMIC_LEVELS.length - 1;
    if (this.emaMs > DYNAMIC_GOVERNOR.downThresholdMs && this.level < maxLevel) {
      this.downHold += dt;
      this.upHold = 0;
      if (this.downHold >= DYNAMIC_GOVERNOR.downHoldSeconds) {
        this.level += 1;
        this.downHold = 0;
        this.cooldown = DYNAMIC_GOVERNOR.cooldownSeconds;
        return { changed: true, level: this.level, ...this.effectiveFor(nativePixels) };
      }
    } else if (this.emaMs < DYNAMIC_GOVERNOR.upThresholdMs && this.level > 0) {
      this.upHold += dt;
      this.downHold = 0;
      if (this.upHold >= DYNAMIC_GOVERNOR.upHoldSeconds) {
        this.level -= 1;
        this.upHold = 0;
        this.cooldown = DYNAMIC_GOVERNOR.cooldownSeconds * 2;
        return { changed: true, level: this.level, ...this.effectiveFor(nativePixels) };
      }
    } else {
      this.downHold = Math.max(0, this.downHold - dt * 0.5);
      this.upHold = Math.max(0, this.upHold - dt * 0.5);
    }
    return { changed: false, level: this.level, ...current };
  }
}
