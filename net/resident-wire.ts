import type { CitizenCarLocation } from '../sim/world/citizens.ts';

export const RESIDENT_WIRE = {
  maxResidents: 8192, maxImpulse: 38,
  statuses: ['alive', 'none', 'home', 'work-park', 'leisure-park', 'driver'],
} as const;

type Status = typeof RESIDENT_WIRE.statuses[number];
export type ResidentDecision = {
  readonly id: number;
  readonly status: Status;
  readonly vx: number;
  readonly vz: number;
};

const validId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < RESIDENT_WIRE.maxResidents;

export function residentStatus(car: CitizenCarLocation | undefined, driver = false): Status {
  return driver ? 'driver' : !car ? 'alive' : car === 'driving' ? 'none' : car;
}

export function readResidentDecision(value: unknown): ResidentDecision | undefined {
  if (!Array.isArray(value) || (value.length !== 2 && value.length !== 4)) return;
  const [id, code, vx = 0, vz = 0]: unknown[] = value;
  if (!validId(id) || !validId(code)) return;
  const status = RESIDENT_WIRE.statuses[code];
  if (!status || typeof vx !== 'number' || typeof vz !== 'number' ||
    !Number.isFinite(vx) || !Number.isFinite(vz) || Math.hypot(vx, vz) > RESIDENT_WIRE.maxImpulse) return;
  return { id, status, vx, vz };
}

export function readRoomDeaths(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > RESIDENT_WIRE.maxResidents) return;
  const deaths: ResidentDecision[] = [];
  for (const row of raw) {
    const decision = readResidentDecision(row);
    if (!decision) return;
    if (decision.status === 'alive') continue;
    deaths.push(decision);
  }
  return deaths;
}
