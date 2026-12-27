import { unpackRows } from './city-codec.ts';
import { CITIZEN_SYNC } from '../sim/world/citizen-sync.ts';
import type { WorldClockAnchor } from '../sim/world/world-clock.ts';

export const CITIZEN_WIRE = {
  maxScale: 3600,
  maxDisplaced: 64,
  maxParkingId: 1000000,
  maxAmbulances: 8,
  ambulanceFields: 8,
  maxAmbulanceSpeed: 100,
  maxDelayMinutes: 180,
  maxMoodHit: 100,
  maxDamage: 250,
  maxImpulseSpeed: 34,
  maxSeparation: 0.75,
  maxReceipts: 64,
  maxImpulseYawRate: 6.5,
  tupleLength: 12,
  extendedTupleLength: 16,
  maxDoors: 32,
  maxHorns: 16,
  maxDoorRevision: 1_000_000,
  maxCoord: 5000,
} as const;

export interface OwaCitizenDoorUpdate {
  readonly id: number;
  readonly open: boolean;
  readonly revision: number;
}

export interface OwaCitizenHorn {
  readonly x: number;
  readonly z: number;
  readonly aggressive: boolean;
}

export type ParkingPose = [number, number, number, number, number, number];

export function parkingKey(id: number): number {
  return id < 0 ? id - CITIZEN_WIRE.maxAmbulances : -id - CITIZEN_WIRE.maxAmbulances - CITIZEN_WIRE.maxParkingId - 1;
}

export interface OwaCitizensPacket {
  readonly localContacts?: boolean;
  readonly seed?: number[][];
  readonly contactAck?: number;
  readonly lease?: number;
  readonly contactVersion?: number;
  readonly acceptedHits?: readonly (readonly [number, number])[];
  readonly tick?: number;
  readonly simMs?: number;
  readonly keyframe?: boolean;
  readonly removals?: readonly number[];
  readonly intent?: readonly (readonly number[])[];
  readonly displaced?: readonly ParkingPose[];
  readonly ambulances?: readonly (readonly number[])[];
  readonly police?: unknown;
  readonly minute: number;
  readonly list: readonly (readonly number[])[];
  readonly doors?: readonly OwaCitizenDoorUpdate[];
  readonly horns?: readonly OwaCitizenHorn[];
}

export interface HitReceipt {
  readonly px?: number;
  readonly pz?: number;
  readonly hit?: number;
}

export interface OwaCitizenInterrupt extends HitReceipt {
  readonly hijack?: 1;
  readonly fatal?: 1;
  readonly pedestrian?: 1;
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
  const source = raw['packed'] === undefined ? raw['list'] :
    raw['list'].length === 0 && raw['tick'] !== undefined ? unpackRows(raw['packed']) : null;
  if (!source) return null;
  const list: number[][] = [];
  const scanLimit = Math.min(source.length, CITIZEN_SYNC.maxSnapCount * 4);
  for (let rowIdx = 0; rowIdx < scanLimit && list.length < CITIZEN_SYNC.maxSnapCount; rowIdx++) {
    const row = source[rowIdx];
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
  const doors: OwaCitizenDoorUpdate[] = [];
  if (Array.isArray(raw['doors'])) {
    const doorLimit = Math.min(raw['doors'].length, CITIZEN_WIRE.maxDoors * 4);
    for (let idx = 0; idx < doorLimit && doors.length < CITIZEN_WIRE.maxDoors; idx++) {
      const row = raw['doors'][idx];
      if (!Array.isArray(row) || row.length < 3) continue;
      const id = row[0];
      const openFlag = row[1];
      const revision = row[2];
      if (
        !isNum(id) || !Number.isInteger(id) || id < 0
        || (openFlag !== 0 && openFlag !== 1)
        || !isNum(revision) || !Number.isInteger(revision) || revision < 1 || revision > CITIZEN_WIRE.maxDoorRevision
      ) continue;
      doors.push({ id, open: openFlag === 1, revision });
    }
  }
  const horns: OwaCitizenHorn[] = [];
  if (Array.isArray(raw['horns'])) {
    const hornLimit = Math.min(raw['horns'].length, CITIZEN_WIRE.maxHorns * 4);
    for (let idx = 0; idx < hornLimit && horns.length < CITIZEN_WIRE.maxHorns; idx++) {
      const row = raw['horns'][idx];
      if (!Array.isArray(row) || row.length < 3) continue;
      const x = row[0];
      const z = row[1];
      const aggressiveFlag = row[2];
      if (
        !isNum(x) || !isNum(z)
        || Math.abs(x) > CITIZEN_WIRE.maxCoord || Math.abs(z) > CITIZEN_WIRE.maxCoord
        || (aggressiveFlag !== 0 && aggressiveFlag !== 1)
      ) continue;
      horns.push({ x, z, aggressive: aggressiveFlag === 1 });
    }
  }
  const displaced: ParkingPose[] = [];
  const parking = raw['displaced'];
  if (Array.isArray(parking)) {
    for (const row of parking.slice(0, CITIZEN_WIRE.maxDisplaced)) {
      if (!Array.isArray(row) || row.length !== 6 || !row.every(isNum)) continue;
      const [id, x, z, yaw, vx, vz] = row;
      if (id === undefined || x === undefined || z === undefined || yaw === undefined || vx === undefined || vz === undefined ||
        !Number.isSafeInteger(id) || Math.abs(id) > CITIZEN_WIRE.maxParkingId || Math.abs(x) > CITIZEN_WIRE.maxCoord || Math.abs(z) > CITIZEN_WIRE.maxCoord ||
        Math.hypot(vx, vz) > CITIZEN_WIRE.maxAmbulanceSpeed) continue;
      displaced.push([id, x, z, yaw, vx, vz]);
    }
  }
  const ambulances: number[][] = [];
  if (Array.isArray(raw['ambulances'])) {
    for (const row of raw['ambulances'].slice(0, CITIZEN_WIRE.maxAmbulances)) {
      if (!Array.isArray(row) || row.length !== CITIZEN_WIRE.ambulanceFields || !row.every(isNum)) continue;
      const [id, x, z, yaw, speed, braking, distance, direction] = row;
      if (id === undefined || x === undefined || z === undefined || yaw === undefined || speed === undefined || distance === undefined ||
        !Number.isInteger(id) || id < 0 || id >= CITIZEN_WIRE.maxAmbulances || Math.abs(x) > CITIZEN_WIRE.maxCoord || Math.abs(z) > CITIZEN_WIRE.maxCoord ||
        Math.abs(speed) > CITIZEN_WIRE.maxAmbulanceSpeed || (braking !== 0 && braking !== 1) || distance < 0 || (direction !== 1 && direction !== -1)) continue;
      const speeds = raw['ambulanceVelocity'];
      const velocity = Array.isArray(speeds) ? speeds[id] : undefined;
      const [vx, vz] = Array.isArray(velocity) ? velocity : [];
      ambulances.push(isNum(vx) && isNum(vz) && Math.hypot(vx, vz) <= CITIZEN_WIRE.maxAmbulanceSpeed ? [...row, vx, vz] : row);
    }
  }
  const { tick, simMs, keyframe, removals, intent } = raw;
  const validId = (id: unknown): id is number => isNum(id) && Number.isSafeInteger(id) && id >= 0;
  if (tick !== undefined || simMs !== undefined || keyframe !== undefined || removals !== undefined || intent !== undefined) {
    if (!validId(tick) || !validId(simMs) || typeof keyframe !== 'boolean' || list.length !== source.length ||
      list.some(r => !validId(r[0])) || new Set(list.map(r => r[0])).size !== list.length) return null;
    if (removals !== undefined && (!Array.isArray(removals) || removals.length > CITIZEN_SYNC.maxSnapCount || !removals.every(validId))) return null;
    if (intent !== undefined && (!Array.isArray(intent) || intent.length > CITIZEN_SYNC.maxSnapCount ||
      !intent.every(r => Array.isArray(r) && r.length === 4 && validId(r[0]) && r.every(isNum) &&
        Math.abs(r[1] ?? Infinity) <= CITIZEN_WIRE.maxCoord && Math.abs(r[2] ?? Infinity) <= CITIZEN_WIRE.maxCoord))) return null;
  }
  const acceptedHits: [number, number][] = [];
  const hits = raw['acceptedHits'];
  if (Array.isArray(hits)) for (const entry of hits.slice(0, CITIZEN_WIRE.maxReceipts)) {
    if (Array.isArray(entry) && validId(entry[0]) && validId(entry[1])) acceptedHits.push([entry[0], entry[1]]);
  }
  return {
    ...(raw['localContacts'] === true ? { localContacts: true } : {}),
    ...(validId(raw['contactAck']) ? { contactAck: raw['contactAck'] } : {}),
    ...(Array.isArray(raw['seed']) && raw['seed'].every(row => Array.isArray(row) && row.every(Number.isFinite)) ? { seed: raw['seed'] } : {}),
    ...(validId(raw['lease']) && raw['lease'] > 0 ? { lease: raw['lease'] } : {}),
    ...(raw['contactVersion'] === 1 ? { contactVersion: 1 } : {}),
    ...(acceptedHits.length ? { acceptedHits } : {}),
    ...(validId(tick) && validId(simMs) && typeof keyframe === 'boolean' ? { tick, simMs, keyframe,
      ...(Array.isArray(removals) ? { removals } : {}), ...(Array.isArray(intent) ? { intent } : {}) } : {}),
    minute: raw['minute'],
    ...(Array.isArray(parking) ? { displaced } : {}),
    ...(ambulances.length ? { ambulances } : {}),
    ...(raw['police'] ? { police: raw['police'] } : {}),
    list,
    ...(doors.length > 0 ? { doors } : {}),
    ...(horns.length > 0 ? { horns } : {}),
  };
}

export function encodeCitizenDoorUpdate(id: number, open: boolean, revision: number): [number, number, number] {
  return [Math.round(id), open ? 1 : 0, Math.round(revision)];
}

export function encodeCitizenHorn(x: number, z: number, aggressive: boolean): [number, number, number] {
  return [Math.round(x * 100) / 100, Math.round(z * 100) / 100, aggressive ? 1 : 0];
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
    ...(raw['hijack'] === 1 ? { hijack: 1 } : {}),
    ...(raw['fatal'] === 1 ? { fatal: 1 } : {}),
    ...(raw['pedestrian'] === 1 ? { pedestrian: 1 } : {}),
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
    const hit = raw['hit'], px = raw['px'], pz = raw['pz'];
    if (isNum(hit) && Number.isSafeInteger(hit) && hit > 0) {
      return { ...base, ivx, ivz, iyr, hit,
        px: isNum(px) ? clampSym(px, CITIZEN_WIRE.maxSeparation) : 0,
        pz: isNum(pz) ? clampSym(pz, CITIZEN_WIRE.maxSeparation) : 0 };
    }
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
  if (e.hijack === 1) out['hijack'] = 1;
  if (e.fatal === 1) out['fatal'] = 1;
  if (e.pedestrian === 1) out['pedestrian'] = 1;
  if (e.hit !== undefined) {
    out['hit'] = e.hit;
    out['px'] = round2(clampSym(e.px ?? 0, CITIZEN_WIRE.maxSeparation));
    out['pz'] = round2(clampSym(e.pz ?? 0, CITIZEN_WIRE.maxSeparation));
  }
  if (e.ivx !== undefined && e.ivx !== 0) out['ivx'] = round2(clampSym(e.ivx, CITIZEN_WIRE.maxImpulseSpeed));
  if (e.ivz !== undefined && e.ivz !== 0) out['ivz'] = round2(clampSym(e.ivz, CITIZEN_WIRE.maxImpulseSpeed));
  if (e.iyr !== undefined && e.iyr !== 0) out['iyr'] = round2(clampSym(e.iyr, CITIZEN_WIRE.maxImpulseYawRate));
  return out;
}
