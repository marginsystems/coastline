export interface QualityTier {
  readonly name: string;
  readonly pixelBudget: number;
  readonly maxPixelRatio: number;
  readonly msaaSamples: number;
  readonly morphologicalAA: boolean;
  readonly tarSeal: boolean;
  readonly ambientOcclusion: boolean;
  readonly bloom: boolean;
  readonly reflectionScale: number;
  readonly shadowMapSize: number;
  readonly vehicleReflectionInterval: number;
  readonly treeDetailMetres: number;
  readonly hillOakMetres: number;
  readonly townDetailMetres: number;
  readonly grassDensity: number;
  readonly speedLines: number;
  readonly coastalAirSteps: number;
  readonly exhaustHeat: number;
  readonly shutter: boolean;
  readonly trafficExhaustMetres: number;
}

export const NATIVE_PIXEL_BUDGET = 2_600_000;

export const FULL_QUALITY: QualityTier = { name: 'Full', pixelBudget: NATIVE_PIXEL_BUDGET, maxPixelRatio: 2, msaaSamples: 2, morphologicalAA: true, tarSeal: true, ambientOcclusion: true, bloom: true, reflectionScale: 0.38, shadowMapSize: 2048, vehicleReflectionInterval: 0.46, treeDetailMetres: 112, hillOakMetres: 1600, townDetailMetres: 190, grassDensity: 1, speedLines: 1, coastalAirSteps: 8, exhaustHeat: 1, shutter: true, trafficExhaustMetres: 34 };

export const MIN_PIXEL_RATIO = 0.5;
export const PIXEL_RATIO_QUANTUM = 1 / 16;

export function budgetedPixelRatio(tier: QualityTier, devicePixelRatio: number, cssWidth: number, cssHeight: number): number {
  const fromBudget = Math.sqrt(tier.pixelBudget / Math.max(1, cssWidth * cssHeight));
  const ratio = Math.min(devicePixelRatio, tier.maxPixelRatio, fromBudget);
  return Math.max(MIN_PIXEL_RATIO, Math.floor(ratio / PIXEL_RATIO_QUANTUM) * PIXEL_RATIO_QUANTUM);
}
