import type { CitizenMoodTag } from './citizen-mood.ts';
import type { CitizenPhaseKind } from './citizens.ts';

export const CITIZEN_SYNC = {
  maxSnapCount: 160,
  footWeight: 1.7,
} as const;

export const PHASE_CODES: readonly CitizenPhaseKind[] = [
  'sleeping',
  'at-home',
  'walking-to-car',
  'backing-out',
  'driving-to-work',
  'at-work',
  'driving-home',
  'pulling-in',
  'walking-home',
  'driving-leisure',
  'at-leisure',
  'driving-from-leisure',
  'walking-to-lunch',
  'at-lunch',
  'walking-from-lunch',
  'parking-at-work',
  'walking-to-work',
  'walking-from-work',
  'leaving-work-parking',
  'parking-at-leisure',
  'walking-to-leisure',
  'walking-from-leisure',
  'leaving-leisure-parking',
] as const;

export const MOOD_CODES: readonly CitizenMoodTag[] = ['calm', 'tired', 'stressed', 'aggressive'] as const;

export type EncodedCitizenTuple = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface CitizenSnapInput {
  readonly id: number;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly paint: number;
  readonly moodTag: CitizenMoodTag;
  readonly energy: number;
  readonly stress: number;
  readonly aggression: number;
  readonly inVehicle: boolean;
  readonly braking: boolean;
  readonly wrecked: boolean;
  readonly walking: boolean;
  readonly delayMinutes: number;
  readonly vx?: number;
  readonly vz?: number;
  readonly steer?: number;
  readonly yawRate?: number;
}

export interface DecodedCitizenSnap extends CitizenSnapInput {
  readonly vx: number;
  readonly vz: number;
  readonly steer: number;
  readonly yawRate: number;
}

export function phaseActivityLabel(phase: CitizenPhaseKind): string {
  switch (phase) {
    case 'sleeping': return 'Sleeping at home';
    case 'at-home': return 'At home';
    case 'walking-to-car': return 'Heading to car';
    case 'backing-out': return 'Leaving driveway';
    case 'driving-to-work': return 'Driving to work';
    case 'at-work': return 'At work';
    case 'driving-home': return 'Driving home from work';
    case 'pulling-in': return 'Pulling into driveway';
    case 'walking-home': return 'Walking inside home';
    case 'driving-leisure': return 'Day-off outing';
    case 'at-leisure': return 'Strolling around town';
    case 'driving-from-leisure': return 'Heading home';
    case 'walking-to-lunch': return 'Heading out for lunch';
    case 'at-lunch': return 'On lunch break';
    case 'walking-from-lunch': return 'Heading back to work';
    case 'parking-at-work': return 'Parking near work';
    case 'walking-to-work': return 'Walking into work';
    case 'walking-from-work': return 'Walking to parked car';
    case 'leaving-work-parking': return 'Pulling out of parking';
    case 'parking-at-leisure': return 'Parking for outing';
    case 'walking-to-leisure': return 'Heading out on foot';
    case 'walking-from-leisure': return 'Returning to parked car';
    case 'leaving-leisure-parking': return 'Pulling out of parking';
  }
}

export function encodeCitizenTuple(agent: CitizenSnapInput): EncodedCitizenTuple {
  const round2 = (n: number): number => Math.round(n * 100) / 100;
  const phaseCode = Math.max(0, PHASE_CODES.indexOf(agent.phase));
  const moodCode = Math.max(0, MOOD_CODES.indexOf(agent.moodTag));
  const flags = (agent.inVehicle ? 1 : 0) | (agent.braking ? 2 : 0) | (agent.wrecked ? 4 : 0) | (agent.walking ? 8 : 0);
  const vx = agent.vx ?? Math.sin(agent.yaw) * agent.speed;
  const vz = agent.vz ?? Math.cos(agent.yaw) * agent.speed;
  const steer = agent.steer ?? 0;
  const yawRate = agent.yawRate ?? 0;
  return [
    agent.id,
    phaseCode,
    round2(agent.x),
    round2(agent.z),
    round2(agent.yaw),
    round2(agent.speed),
    agent.paint,
    moodCode,
    Math.round(agent.energy),
    Math.round(agent.stress),
    Math.round(agent.aggression),
    flags | (Math.min(1023, Math.round(agent.delayMinutes)) << 4),
    round2(vx),
    round2(vz),
    round2(steer),
    round2(yawRate),
  ];
}

export function decodeCitizenSnapshot(tuple: readonly number[]): DecodedCitizenSnap | null {
  if (tuple.length < 12) return null;
  const id = tuple[0];
  const phaseCode = tuple[1];
  const x = tuple[2];
  const z = tuple[3];
  const yaw = tuple[4];
  const speed = tuple[5];
  const paint = tuple[6];
  const moodCode = tuple[7];
  const energy = tuple[8];
  const stress = tuple[9];
  const aggression = tuple[10];
  const packed = tuple[11];
  if (
    id === undefined || phaseCode === undefined || x === undefined || z === undefined ||
    yaw === undefined || speed === undefined || paint === undefined || moodCode === undefined ||
    energy === undefined || stress === undefined || aggression === undefined || packed === undefined
  ) return null;
  const phase = PHASE_CODES[phaseCode];
  const moodTag = MOOD_CODES[moodCode];
  if (!phase || !moodTag) return null;
  const rawVx = tuple[12];
  const rawVz = tuple[13];
  const rawSteer = tuple[14];
  const rawYawRate = tuple[15];
  const hasKinematics =
    typeof rawVx === 'number' && Number.isFinite(rawVx) &&
    typeof rawVz === 'number' && Number.isFinite(rawVz) &&
    typeof rawSteer === 'number' && Number.isFinite(rawSteer) &&
    typeof rawYawRate === 'number' && Number.isFinite(rawYawRate);
  return {
    id,
    phase,
    x,
    z,
    yaw,
    speed,
    paint,
    moodTag,
    energy,
    stress,
    aggression,
    inVehicle: (packed & 1) !== 0,
    braking: (packed & 2) !== 0,
    wrecked: (packed & 4) !== 0,
    walking: (packed & 8) !== 0,
    delayMinutes: packed >> 4,
    vx: hasKinematics ? rawVx : Math.sin(yaw) * speed,
    vz: hasKinematics ? rawVz : Math.cos(yaw) * speed,
    steer: hasKinematics ? rawSteer : 0,
    yawRate: hasKinematics ? rawYawRate : 0,
  };
}
