import type { VehicleKind } from '../../sim/world/vehicle-contact.ts';
import { WORLD_PHYS } from '../../sim/world.ts';

export type DriveHudMode = 'car' | 'jet' | 'ufo' | 'duck-water';

export interface DriveHudPresentation {
  readonly mode: DriveHudMode;
  readonly badgeCaption: string;
  readonly badgeValue: string;
  readonly rpmTitle: string;
  readonly rpmPercent: boolean;
  readonly nitroTitle: string;
  readonly nitroFiringLabel: string;
  readonly hints: readonly string[];
}

export const FLIGHT_HUD = {
  jetGroundThresholdMetres: 1.5,
  ufoHoverThresholdMetres: 3.5,
} as const;

export const DRIVE_HUD_HINTS: Record<DriveHudMode, readonly string[]> = {
  car: ['F · Exit', '↑ · Phone', 'J · Sprint', 'Shift+J · Course', 'H · Horn', 'V · Camera', 'Q/E · Radio', 'Esc · Settings'],
  jet: ['SPACE · Climb', 'C · Dive', 'SHIFT · Burner', 'A/D · Bank', 'F · Skydive', '↑ · Phone', 'V · Camera'],
  ufo: ['SPACE · Hover Up', 'C · Descend', 'SHIFT · Warp', 'F · Exit', '↑ · Phone', 'V · Camera'],
  'duck-water': ['W/S · Cruise', 'A/D · Steer', 'SHIFT · Boost', 'F · Swim', '↑ · Phone', 'H · Horn', 'V · Camera'],
};

export function vehicleAltitudeMetres(y: number, groundY: number): number {
  const floor = Math.max(groundY, WORLD_PHYS.seaLevel);
  return Number.isFinite(y) && Number.isFinite(floor) ? Math.max(0, y - floor) : 0;
}

export function driveHudPresentation(
  kind: VehicleKind | undefined,
  gear: number,
  reversing: boolean,
  altitudeMetres: number,
  onWater: boolean,
): DriveHudPresentation {
  const alt = Number.isFinite(altitudeMetres) ? Math.max(0, altitudeMetres) : 0;
  if (kind === 'jet') {
    return {
      mode: 'jet',
      badgeCaption: 'ALT',
      badgeValue: alt >= FLIGHT_HUD.jetGroundThresholdMetres ? `${Math.round(alt)}m` : 'GND',
      rpmTitle: 'Thrust',
      rpmPercent: true,
      nitroTitle: 'Burner',
      nitroFiringLabel: 'BURNER',
      hints: DRIVE_HUD_HINTS.jet,
    };
  }
  if (kind === 'ufo') {
    return {
      mode: 'ufo',
      badgeCaption: 'ALT',
      badgeValue: alt >= FLIGHT_HUD.ufoHoverThresholdMetres ? `${Math.round(alt)}m` : 'HOV',
      rpmTitle: 'Drive',
      rpmPercent: true,
      nitroTitle: 'Warp',
      nitroFiringLabel: 'WARP',
      hints: DRIVE_HUD_HINTS.ufo,
    };
  }
  if (kind === 'duck' && onWater) {
    return {
      mode: 'duck-water',
      badgeCaption: 'SEA',
      badgeValue: reversing ? 'REV' : 'FLO',
      rpmTitle: 'RPM',
      rpmPercent: false,
      nitroTitle: 'Nitro',
      nitroFiringLabel: 'BOOST',
      hints: DRIVE_HUD_HINTS['duck-water'],
    };
  }
  return {
    mode: 'car',
    badgeCaption: 'GEAR',
    badgeValue: reversing ? 'R' : String(gear + 1),
    rpmTitle: 'RPM',
    rpmPercent: false,
    nitroTitle: 'Nitro',
    nitroFiringLabel: 'BOOST',
    hints: DRIVE_HUD_HINTS.car,
  };
}
