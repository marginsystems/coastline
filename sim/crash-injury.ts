import type { RagdollState } from './player.ts';

export const CRASH = {
  rest: 2.1, rise: 1.55, still: 0.7,
  minLanding: 4.8, minCollision: 6, maxSecondary: 24,
  glassBase: 10, glassEnergy: 0.022, landingRate: 1.8, collisionRate: 1.05,
  ribFracture: 27, multipleFractures: 48, collarboneFracture: 14, wristFracture: 16,
} as const;

type CrashContact = 'windshield' | 'collision' | 'landing';

export interface CrashInjuries {
  windshield: number;
  collision: number;
  landing: number;
  pending: number;
  lastContact: CrashContact;
}

export function recordCrashHit(rd: RagdollState, kind: CrashContact, speed: number): void {
  if (!rd.ejected) return;
  const damage = Math.round(kind === 'windshield'
    ? CRASH.glassBase + CRASH.glassEnergy * speed * speed
    : Math.min(CRASH.maxSecondary, kind === 'landing'
      ? (speed - CRASH.minLanding) * CRASH.landingRate
      : (speed - CRASH.minCollision) * CRASH.collisionRate));
  if (damage <= 0) return;
  const injuries = rd.injuries ??= { windshield: 0, collision: 0, landing: 0, pending: 0, lastContact: kind };
  if (damage <= injuries[kind]) return;
  injuries.pending += damage - injuries[kind];
  injuries.lastContact = kind;
  injuries[kind] = damage;
}

export function injuryName(injuries: CrashInjuries, contact = injuries.lastContact): string {
  const damage = injuries[contact];
  if (contact === 'windshield') return damage >= CRASH.multipleFractures ? 'Broken ribs'
    : damage >= CRASH.ribFracture ? 'Fractured rib' : 'Bruised ribs';
  if (contact === 'collision') return damage >= CRASH.collarboneFracture ? 'Broken collarbone' : 'Bruised shoulder';
  return damage >= CRASH.wristFracture ? 'Fractured wrist' : 'Scraped forearm';
}
