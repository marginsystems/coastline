import type { InputFrame, SimCommand } from '../sim/input.ts';
import type { GameMode } from '../sim/game.ts';
import type { WeaponId } from '../sim/weapons.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';

export const NET = {
  version: 1,
  snapshotHz: 20,
  maxNameLength: 24,
  maxChatLength: 160,
  defaultPort: 8790,
} as const;

export interface ActorSnap {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly hp: number;
  readonly shield: number;
  readonly alive: boolean;
  readonly bot: boolean;
  readonly vehicleId: number | null;
  readonly chute: 'none' | 'dive' | 'open';
  readonly speed?: number;
  readonly paint?: string;
  readonly vehicleKind?: VehicleKind;
  readonly weapon?: WeaponId | null;
  readonly kills?: number;
}

export interface PoseUpdate {
  readonly vx?: number;
  readonly vz?: number;
  readonly recovery?: number;
  readonly bench?: number;
  readonly gesture?: 'dance' | 'talk' | 'fold' | null;
  readonly sprinting?: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly hp: number;
  readonly shield: number;
  readonly alive: boolean;
  readonly driving: boolean;
  readonly speed: number;
  readonly paint: string;
  readonly vehicleKind?: VehicleKind;
  readonly weapon?: WeaponId | null;
  readonly crouched?: boolean;
  readonly ads?: boolean;
  readonly reloading?: boolean;
  readonly reloadProgress?: number;
  readonly ragdoll?: boolean;
  readonly fallRemaining?: number;
  readonly ejected?: boolean;
  readonly hammerActive?: boolean;
  readonly steer?: number;
  readonly kills?: number;
}

export interface VehicleSnap {
  readonly id: number;
  readonly kind: string;
  readonly paint: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  readonly wheelAngle: number;
  readonly speed: number;
  readonly driverId: number | null;
}

export interface ZoneSnap {
  readonly cx: number;
  readonly cz: number;
  readonly r: number;
  readonly nextCx: number;
  readonly nextCz: number;
  readonly nextR: number;
  readonly stage: 'wait' | 'shrink' | 'done';
  readonly timer: number;
}

export interface RoomSnapshot {
  readonly tick: number;
  readonly mode: GameMode;
  readonly aliveCount: number;
  readonly actors: readonly ActorSnap[];
  readonly vehicles: readonly VehicleSnap[];
  readonly zone: ZoneSnap | null;
  readonly props?: readonly (readonly number[])[];
  readonly booms?: readonly BoomSnap[];
}

export interface BoomSnap {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tick: number;
}

export type ClientMsg =
  | { readonly t: 'hello'; readonly version: number; readonly name: string; readonly mode: GameMode }
  | { readonly t: 'input'; readonly frame: InputFrame }
  | { readonly t: 'pose'; readonly pose: PoseUpdate }
  | { readonly t: 'switch'; readonly mode: GameMode }
  | { readonly t: 'chat'; readonly text: string };

export type ServerMsg =
  | { readonly t: 'welcome'; readonly version: number; readonly playerId: number; readonly mode: GameMode; readonly seed: number }
  | { readonly t: 'snap'; readonly snap: RoomSnapshot }
  | { readonly t: 'chat'; readonly from: string; readonly text: string }
  | { readonly t: 'error'; readonly reason: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function parseSimCommand(value: unknown): SimCommand | undefined {
  if (!isRecord(value)) return undefined;
  const kind = value['kind'];
  if (kind === 'join-br' || kind === 'leave-br' || kind === 'respawn' || kind === 'reset-car' || kind === 'recall-car' || kind === 'quick-heal' || kind === 'repair' || kind === 'hammer-swing') return { kind };
  if (kind === 'tune') {
    const tuneId = value['tuneId'];
    return tuneId === 'street' || tuneId === 'drift' || tuneId === 'grip' ? { kind, tuneId } : undefined;
  }
  if (kind === 'place-build') {
    const buildKind = value['buildKind'];
    const rotSteps = value['rotSteps'];
    if ((buildKind === 'wall' || buildKind === 'ramp' || buildKind === 'floor') && typeof rotSteps === 'number') return { kind, buildKind, rotSteps };
  }
  return undefined;
}

function isWeaponId(v: unknown): v is WeaponId {
  return v === 'ar' || v === 'smg' || v === 'shotgun' || v === 'sniper';
}

function isVehicleKind(v: unknown): v is VehicleKind {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(VEHICLES, v);
}

export function parseClientMsg(raw: string): ClientMsg | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || typeof data['t'] !== 'string') return null;
  const t = data['t'];
  if (t === 'hello') {
    const version = data['version'];
    const name = data['name'];
    const mode = data['mode'];
    if (typeof version !== 'number' || typeof name !== 'string' || (mode !== 'freeroam' && mode !== 'br')) return null;
    return { t: 'hello', version, name: name.trim().slice(0, NET.maxNameLength) || 'Driver', mode };
  }
  if (t === 'input') {
    const frame = data['frame'];
    if (!isRecord(frame)) return null;
    const b = frame['b'];
    const yaw = frame['yaw'];
    const pitch = frame['pitch'];
    if (typeof b !== 'number' || typeof yaw !== 'number' || typeof pitch !== 'number') return null;
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return null;
    const cmd = parseSimCommand(frame['cmd']);
    return { t: 'input', frame: cmd ? { b: b | 0, yaw, pitch, cmd } : { b: b | 0, yaw, pitch } };
  }
  if (t === 'pose') {
    const p = data['pose'];
    if (!isRecord(p)) return null;
    const x = p['x'];
    const y = p['y'];
    const z = p['z'];
    const yaw = p['yaw'];
    const pitch = p['pitch'];
    const hp = p['hp'];
    const shield = p['shield'];
    const alive = p['alive'];
    const driving = p['driving'];
    const speed = p['speed'];
    const paint = p['paint'];
    if (
      typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number'
      || typeof yaw !== 'number' || typeof pitch !== 'number' || typeof hp !== 'number'
      || typeof shield !== 'number' || typeof alive !== 'boolean' || typeof driving !== 'boolean'
      || typeof speed !== 'number' || typeof paint !== 'string'
    ) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(yaw) || !Number.isFinite(pitch) || !Number.isFinite(speed)) return null;
    const pose: PoseUpdate = {
      x, y, z, yaw, pitch, hp, shield, alive, driving, speed, paint: paint.slice(0, 24),
      ...(isVehicleKind(p['vehicleKind']) ? { vehicleKind: p['vehicleKind'] } : {}),
      ...(p['weapon'] === null || isWeaponId(p['weapon']) ? { weapon: p['weapon'] } : {}),
      ...(typeof p['crouched'] === 'boolean' ? { crouched: p['crouched'] } : {}),
      ...(typeof p['ads'] === 'boolean' ? { ads: p['ads'] } : {}),
      ...(typeof p['reloading'] === 'boolean' ? { reloading: p['reloading'] } : {}),
      ...(typeof p['reloadProgress'] === 'number' && Number.isFinite(p['reloadProgress']) ? { reloadProgress: p['reloadProgress'] } : {}),
      ...(typeof p['ragdoll'] === 'boolean' ? { ragdoll: p['ragdoll'] } : {}),
      ...(typeof p['fallRemaining'] === 'number' && Number.isFinite(p['fallRemaining']) ? { fallRemaining: Math.max(0, Math.min(4, p['fallRemaining'])) } : {}),
      ...(typeof p['ejected'] === 'boolean' ? { ejected: p['ejected'] } : {}),
      ...(typeof p['hammerActive'] === 'boolean' ? { hammerActive: p['hammerActive'] } : {}),
      ...(typeof p['steer'] === 'number' && Number.isFinite(p['steer']) ? { steer: p['steer'] } : {}),
      ...(typeof p['kills'] === 'number' && Number.isFinite(p['kills']) ? { kills: Math.max(0, Math.floor(p['kills'])) } : {}),
    };
    return { t: 'pose', pose };
  }
  if (t === 'switch') {
    const mode = data['mode'];
    if (mode !== 'freeroam' && mode !== 'br') return null;
    return { t: 'switch', mode };
  }
  if (t === 'chat') {
    const text = data['text'];
    if (typeof text !== 'string') return null;
    const trimmed = text.trim().slice(0, NET.maxChatLength);
    return trimmed ? { t: 'chat', text: trimmed } : null;
  }
  return null;
}

export function parseServerMsg(raw: string): ServerMsg | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || typeof data['t'] !== 'string') return null;
  const t = data['t'];
  if (t === 'welcome') {
    const version = data['version'];
    const playerId = data['playerId'];
    const mode = data['mode'];
    const seed = data['seed'];
    if (typeof version !== 'number' || typeof playerId !== 'number' || typeof seed !== 'number' || (mode !== 'freeroam' && mode !== 'br')) return null;
    return { t: 'welcome', version, playerId, mode, seed };
  }
  if (t === 'snap' && isRecord(data['snap'])) {
    const snap = data['snap'];
    const actors = snap['actors'];
    const vehicles = snap['vehicles'];
    if (!Array.isArray(actors) || !Array.isArray(vehicles) || !actors.every(isRecord) || !vehicles.every(isRecord)) return null;
    return { t: 'snap', snap: snap as unknown as RoomSnapshot };
  }
  if (t === 'chat' && typeof data['from'] === 'string' && typeof data['text'] === 'string') {
    return { t: 'chat', from: data['from'], text: data['text'] };
  }
  if (t === 'error' && typeof data['reason'] === 'string') {
    return { t: 'error', reason: data['reason'] };
  }
  return null;
}
