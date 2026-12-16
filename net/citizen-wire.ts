import { CITIZEN_SYNC } from '../sim/world/citizen-sync.ts';
import type { WorldClockAnchor } from '../sim/world/world-clock.ts';

export const CITIZEN_WIRE = {
  maxScale: 3600,
  maxDelayMinutes: 180,
  maxMoodHit: 100,
  maxDamage: 250,
  maxImpulseSpeed: 28,
  maxImpulseYawRate: 6,
  tupleLength: 12,
  extendedTupleLength: 16,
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
  readonly ivx?: number;
  readonly ivz?: number;
  readonly iyr?: number;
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

const clampSym = (v: number, limit: number): number => Math.max(-limit, Math.min(limit, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;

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
    if (!valid) continue;
    if (row.length >= CITIZEN_WIRE.extendedTupleLength) {
      const vx = row[12];
      const vz = row[13];
      const steer = row[14];
      const yawRate = row[15];
      if (isNum(vx) && isNum(vz) && isNum(steer) && isNum(yawRate)) {
        nums.push(vx, vz, steer, yawRate);
      }
    }
    list.push(nums);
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
  const base: OwaCitizenInterrupt = {
    id,
    d: Math.min(CITIZEN_WIRE.maxDelayMinutes, Math.max(0, d)),
    st: Math.min(CITIZEN_WIRE.maxMoodHit, Math.max(0, st)),
    ag: Math.min(CITIZEN_WIRE.maxMoodHit, Math.max(0, ag)),
    dmg: Math.min(CITIZEN_WIRE.maxDamage, Math.max(0, dmg)),
  };
  const rawIvx = raw['ivx'];
  const rawIvz = raw['ivz'];
  const rawIyr = raw['iyr'];
  const ivx = isNum(rawIvx) ? clampSym(rawIvx, CITIZEN_WIRE.maxImpulseSpeed) : 0;
  const ivz = isNum(rawIvz) ? clampSym(rawIvz, CITIZEN_WIRE.maxImpulseSpeed) : 0;
  const iyr = isNum(rawIyr) ? clampSym(rawIyr, CITIZEN_WIRE.maxImpulseYawRate) : 0;
  if (ivx !== 0 || ivz !== 0 || iyr !== 0) {
    return { ...base, ivx, ivz, iyr };
  }
  return base;
}

export function compactCitizenInterruptPayload(e: OwaCitizenInterrupt): Record<string, number> {
  const out: Record<string, number> = {
    id: Math.round(e.id),
    d: Math.round(e.d),
    st: Math.round(e.st),
    ag: Math.round(e.ag),
    dmg: Math.round(e.dmg),
  };
  if (e.ivx !== undefined && e.ivx !== 0) out['ivx'] = round2(clampSym(e.ivx, CITIZEN_WIRE.maxImpulseSpeed));
  if (e.ivz !== undefined && e.ivz !== 0) out['ivz'] = round2(clampSym(e.ivz, CITIZEN_WIRE.maxImpulseSpeed));
  if (e.iyr !== undefined && e.iyr !== 0) out['iyr'] = round2(clampSym(e.iyr, CITIZEN_WIRE.maxImpulseYawRate));
  return out;
}
