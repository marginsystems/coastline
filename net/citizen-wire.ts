import { CITIZEN_SYNC } from '../sim/world/citizen-sync.ts';
import type { WorldClockAnchor } from '../sim/world/world-clock.ts';

export const CITIZEN_WIRE = {
  maxScale: 3600,
  maxDelayMinutes: 180,
  maxMoodHit: 100,
  maxDamage: 250,
  tupleLength: 12,
} as const;

export interface OwaCitizensPacket {
  readonly minute: number;
  readonly list: readonly (readonly number[])[];
}

export interface OwaCitizenInterrupt {
  readonly id: number;
  readonly d: number;
  readonly st: number;
  readonly ag: number;
  readonly dmg: number;
}

function isRec(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseOwaClockAnchor(raw: unknown): WorldClockAnchor | null {
  if (!isRec(raw)) return null;
  const epochMs = raw['epochMs'];
  const timeScale = raw['timeScale'];
  const offsetMinutes = raw['offsetMinutes'];
  if (!isNum(epochMs) || !isNum(timeScale) || !isNum(offsetMinutes)) return null;
  if (timeScale < 0 || timeScale > CITIZEN_WIRE.maxScale) return null;
  return { epochMs, timeScale, offsetMinutes };
}

export function parseOwaCitizensPacket(raw: unknown): OwaCitizensPacket | null {
  if (!isRec(raw) || !isNum(raw['minute']) || !Array.isArray(raw['list'])) return null;
  const list: number[][] = [];
  const scanLimit = Math.min(raw['list'].length, CITIZEN_SYNC.maxSnapCount * 4);
  for (let rowIdx = 0; rowIdx < scanLimit && list.length < CITIZEN_SYNC.maxSnapCount; rowIdx++) {
    const row = raw['list'][rowIdx];
    if (!Array.isArray(row) || row.length < CITIZEN_WIRE.tupleLength) continue;
    const nums: number[] = [];
    let valid = true;
    for (let i = 0; i < CITIZEN_WIRE.tupleLength; i++) {
      const val = row[i];
      if (!isNum(val)) {
        valid = false;
        break;
      }
      nums.push(val);
    }
    if (valid) list.push(nums);
  }
  return { minute: raw['minute'], list };
}

export function parseCitizenInterruptPayload(raw: Record<string, unknown>): OwaCitizenInterrupt | null {
  const id = raw['id'];
  const d = raw['d'];
  const st = raw['st'];
  const ag = raw['ag'];
  const dmg = raw['dmg'];
  if (!isNum(id) || !isNum(d) || !isNum(st) || !isNum(ag) || !isNum(dmg)) return null;
  if (id < 0 || !Number.isInteger(id)) return null;
  return {
    id,
    d: Math.min(CITIZEN_WIRE.maxDelayMinutes, Math.max(0, d)),
    st: Math.min(CITIZEN_WIRE.maxMoodHit, Math.max(0, st)),
    ag: Math.min(CITIZEN_WIRE.maxMoodHit, Math.max(0, ag)),
    dmg: Math.min(CITIZEN_WIRE.maxDamage, Math.max(0, dmg)),
  };
}

export function compactCitizenInterruptPayload(e: OwaCitizenInterrupt): Record<string, number> {
  return {
    id: Math.round(e.id),
    d: Math.round(e.d),
    st: Math.round(e.st),
    ag: Math.round(e.ag),
    dmg: Math.round(e.dmg),
  };
}
