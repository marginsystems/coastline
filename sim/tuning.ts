export type CarTuneId = 'street' | 'drift' | 'grip';

export interface CarTune {
  readonly id: CarTuneId;
  readonly name: string;
  readonly accelScale: number;
  readonly gripScale: number;
  readonly slideGripScale: number;
  readonly lateralLimitScale: number;
  readonly driftYawScale: number;
  readonly roadTyres?: boolean;
  readonly brakeScale?: number;
  readonly boostScale?: number;
  readonly boostDrainScale?: number;
  readonly boostRechargeScale?: number;
  readonly armorScale?: number;
}

export const TUNE_STORAGE_KEY = 'rainline.tune';
export const DEFAULT_TUNE_ID: CarTuneId = 'street';
export const CAR_TUNE_IDS: readonly CarTuneId[] = ['street', 'drift', 'grip'];

export const CAR_TUNES: Record<CarTuneId, CarTune> = {
  street: { id: 'street', name: 'Street', accelScale: 1, gripScale: 1, slideGripScale: 1, lateralLimitScale: 1, driftYawScale: 1 },
  drift: { id: 'drift', name: 'Drift', accelScale: 1.03, gripScale: 0.86, slideGripScale: 0.78, lateralLimitScale: 1.04, driftYawScale: 1.18 },
  grip: { id: 'grip', name: 'Grip', accelScale: 1.02, gripScale: 1.24, slideGripScale: 1.25, lateralLimitScale: 1.18, driftYawScale: 0.92 },
};

export function parseTuneId(stored: string | null): CarTuneId {
  return CAR_TUNE_IDS.find((id) => id === stored) ?? DEFAULT_TUNE_ID;
}

export const carTuneFor = (id: CarTuneId): CarTune => CAR_TUNES[id];
