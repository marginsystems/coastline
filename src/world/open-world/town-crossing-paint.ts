import { TOWN, type SignalState } from '../../../sim/world/town.ts';

export const CROSSWALK_PAINT = {
  shoulder: 0.34,
  stripeWidth: 0.42,
  gap: 0.44,
  border: 0.16,
  flashHz: 1.5,
} as const;

export interface CrossingBand {
  readonly lateral: number; readonly along: number; readonly width: number; readonly length: number;
}

export function crossingBands(halfWidth: number, ladder: boolean): CrossingBand[] {
  const { shoulder, stripeWidth, gap, border } = CROSSWALK_PAINT;
  const span = halfWidth - shoulder;
  const count = Math.max(1, Math.floor((span * 2 + gap) / (stripeWidth + gap)));
  const band = (index: number): CrossingBand => ({
    lateral: (index - (count - 1) / 2) * (stripeWidth + gap),
    along: 0, width: stripeWidth, length: TOWN.crossWidth - (ladder ? 2 * border : 0),
  });
  const stripes = Array.from({ length: count }, (_, index) => band(index));
  if (ladder) for (const side of [-1, 1]) {
    stripes.push({ lateral: 0, along: side * (TOWN.crossWidth - border) / 2, width: span * 2, length: border });
  }
  return stripes;
}

export function pedestrianIndicator(signal: SignalState): { walk: boolean; stop: boolean; countdown: number } {
  if (signal.phase === 'walk') return { walk: true, stop: false, countdown: 0 };
  if (signal.phase !== 'clear') return { walk: false, stop: true, countdown: 0 };
  const blink = Math.floor((TOWN.clearSeconds - signal.remaining) * CROSSWALK_PAINT.flashHz * 2) % 2 === 0;
  return { walk: false, stop: blink, countdown: Math.max(1, Math.ceil(signal.remaining)) };
}
