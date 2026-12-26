export const SPEED_UNITS = ['km/h', 'mph'] as const;
export type SpeedUnit = (typeof SPEED_UNITS)[number];

const SPEED_DISPLAY = {
  kilometresPerMile: 1.609344,
  closeCallDecimals: 1,
} as const;

export function displaySpeed(kmh: number, unit: SpeedUnit): number {
  return Math.round(unit === 'mph' ? kmh / SPEED_DISPLAY.kilometresPerMile : kmh);
}

export function formatSpeed(kmh: number, unit: SpeedUnit): string {
  return `${displaySpeed(kmh, unit)} ${unit}`;
}

export function preciseMph(kmh: number): string {
  return (kmh / SPEED_DISPLAY.kilometresPerMile).toFixed(SPEED_DISPLAY.closeCallDecimals);
}
