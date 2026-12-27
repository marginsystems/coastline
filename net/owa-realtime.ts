import { readResidentDecision, readRoomDeaths, type ResidentDecision } from './resident-wire.ts';
import type { BuildKind } from '../sim/building.ts';
import type { ThrowableKind } from '../sim/throwables.ts';
import { WEAPON_IDS, type WeaponId } from '../sim/weapons.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';
import type { WorldClockAnchor } from '../sim/world/world-clock.ts';
import {
  compactCitizenInterruptPayload,
  parseCitizenInterruptPayload,
  parseOwaCitizensPacket,
  parseOwaClockAnchor,
  type OwaCitizensPacket,
} from './citizen-wire.ts';
export type { OwaCitizensPacket };
import {
  compactRemoteDetonatePayload,
  compactRemoteThrowPayload,
  MP_SYNC,
  parseRemoteDetonatePayload,
  parseRemoteThrowPayload,
} from './mp-sync-codecs.ts';
import type { PoseUpdate } from './protocol.ts';
import { CLOSE } from './reconnect.ts';
import { quantizeOwaState, STATE_CADENCE, stateSendIntervalMs } from './state-cadence.ts';

export const OWA_RT = {
  version: 1,
  siteOrigin: 'https://openwebarcade.com',
  gameSlug: 'coastline',
  world: 'malibu',
  ticketTimeoutMs: 8000,
  shimTimeoutMs: 9000,
  welcomeTimeoutMs: 10_000,
  staleSocketMs: 4500,
  sendEveryMs: STATE_CADENCE.activeMs,
  defaultRttMs: 60,
  minRttMs: 10,
  maxRttMs: 600,
  profileMinIntervalMs: 1050,
  stateLen: 14,
  weaponIndexSlot: 10,
  flagsSlot: 11,
  auxSlot: 12,
  killsSlot: 13,
  missingWeaponIndex: -1,
  rateWindowMs: 1000,
  maxEventsPerSec: 18,
  maxCosmeticPerSec: 10,
  maxReliableQueue: 24,
  reliableDrainMs: 90,
  minHitDamage: 1,
  maxHitDamage: 250,
  minRamDamage: 5,
  maxRamDamage: 120,
  maxRamHorizSpeed: 16,
  maxRamUpSpeed: 12,
  maxIdLen: 48,
  maxShotCoord: 10000,
  maxNameLen: 24,
  maxWeaponLabelLen: 28,
  maxFeatLen: 64,
  featSendCooldownMs: 2500,
  maxPropNums: 12,
  maxWorldProps: 4096,
  maxLayoutLen: 512,
  maxProfileLayoutLen: 400,
  maxProfileLoadoutLen: MP_SYNC.maxCosmeticStrLen,
} as const;

export const POSE_FLAG = {
  crouched: 1,
  ads: 2,
  reloading: 4,
  ragdoll: 8,
  hammer: 16,
  sprint: 32,
  dance: 64,
  talk: 128,
  fold: 256, bench: 128 | 256,
  fallShift: 17, fallMask: 63, fallHz: 20, ejected: 1 << 23,
  recoveryShift: 9, recoveryHz: 60, recoveryMask: 255,
} as const;

export type OwaGameEvent =
  | { readonly k: 'crime'; readonly crime: string }
  | { readonly k: 'shot'; readonly resident?: number; readonly w: WeaponId; readonly ox: number; readonly oy: number; readonly oz: number; readonly tx: number; readonly ty: number; readonly tz: number; readonly hs: 0 | 1; readonly imp: 'a' | 'v' | 'w' | 'r' }
  | { readonly k: 'hit'; readonly to: string; readonly d: number; readonly hs: 0 | 1; readonly w: WeaponId; readonly fx: number; readonly fz: number }
  | { readonly k: 'ram'; readonly to: string; readonly d: number; readonly vx: number; readonly vy: number; readonly vz: number; readonly fx: number; readonly fz: number }
  | { readonly k: 'kill'; readonly by: string; readonly byName: string; readonly w: string }
  | { readonly k: 'badd'; readonly bk: BuildKind; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
  | { readonly k: 'bbreak'; readonly bk: BuildKind; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number }
  | { readonly k: 'drop'; readonly x: number; readonly z: number; readonly yaw: number }
  | { readonly k: 'horn'; readonly x: number; readonly z: number }
  | { readonly k: 'feat'; readonly text: string }
  | { readonly k: 'boom'; readonly x: number; readonly y: number; readonly z: number }
  | { readonly k: 'throw'; readonly tk: ThrowableKind; readonly ox: number; readonly oy: number; readonly oz: number; readonly vx: number; readonly vy: number; readonly vz: number; readonly cook: number }
  | { readonly k: 'tdet'; readonly tk: ThrowableKind; readonly x: number; readonly y: number; readonly z: number; readonly r: number }
  | { readonly k: 'prop'; readonly p: readonly number[] }
  | { readonly hit?: number; readonly px?: number; readonly pz?: number; readonly k: 'cit'; readonly hijack?: 1; readonly fatal?: 1; readonly pedestrian?: 1; readonly id: number; readonly d: number; readonly st: number; readonly ag: number; readonly dmg: number; readonly ivx?: number; readonly ivz?: number; readonly iyr?: number };

export interface OwaWorldBaseline {
  readonly deaths?: readonly ResidentDecision[];
  readonly layout: string;
  readonly props: readonly (readonly number[])[];
  readonly clock?: WorldClockAnchor;
}

export interface DecodedOwaState {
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
  readonly weapon: WeaponId | null;
  readonly crouched: boolean;
  readonly ads: boolean;
  readonly reloading: boolean;
  readonly ragdoll: boolean;
  readonly fallRemaining?: number;
  readonly ejected: boolean;
  readonly hammerActive: boolean;
  readonly recovery: number;
  readonly bench?: number;
  readonly gesture: 'dance' | 'talk' | 'fold' | null;
  readonly sprinting: boolean;
  readonly steerOrReload: number;
  readonly kills: number;
}

export interface OwaSession {
  readonly server: string;
  readonly ticket: string;
}

export interface OwaRemotePlayer {
  readonly id: string;
  readonly numericId: number;
  readonly name: string;
  paint: string;
  vehicleKind: VehicleKind;
  loadout?: string;
  state: number[];
  snapSeq: number;
  lastSnapAtMs: number;
  lastServerTimeMs: number;
}

export interface OwaRealtimeClient {
  readonly connected: boolean;
  readonly selfId: string | null;
  readonly hostId: string | null;
  readonly isHost: boolean;
  readonly rttMs: number;
  readonly remotes: ReadonlyMap<string, OwaRemotePlayer>;
  sendState(state: readonly number[], paint: string, loadout?: string, vehicleKind?: VehicleKind): void;
  sendContacts?(packet: import('./contact-frame.ts').ContactFrame): boolean;
  sendCheckpoint?(packet: import('./city-owner.ts').Checkpoint): boolean;
  sendEvent(event: OwaGameEvent): boolean;
  close(): void;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isShotCoord = (v: unknown): v is number => isNum(v) && Math.abs(v) <= OWA_RT.maxShotCoord;
const isWeapon = (v: unknown): v is WeaponId => v === 'ar' || v === 'smg' || v === 'shotgun' || v === 'sniper';
const isBuildKind = (v: unknown): v is BuildKind => v === 'wall' || v === 'ramp' || v === 'floor';
const isLowPriorityEvent = (event: OwaGameEvent): boolean => event.k === 'prop' || event.k === 'feat';
const round2 = (n: number): number => Math.round(n * 100) / 100;
const clampRange = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function enqueueReliableEvent(queue: OwaGameEvent[], event: OwaGameEvent, maxLen: number): boolean {
  if (maxLen <= 0) return false;
  if (isLowPriorityEvent(event)) {
    if (queue.length >= maxLen) return false;
    queue.push(event);
    return true;
  }
  const firstLow = queue.findIndex(isLowPriorityEvent);
  if (queue.length >= maxLen) {
    if (firstLow < 0) return false;
    queue.splice(firstLow, 1);
  }
  const insertAt = queue.findIndex(isLowPriorityEvent);
  if (insertAt < 0) queue.push(event);
  else queue.splice(insertAt, 0, event);
  return true;
}

export function encodeOwaState(pose: PoseUpdate, velocity = false): number[] {
  const wIdx = pose.weapon ? WEAPON_IDS.indexOf(pose.weapon) : OWA_RT.missingWeaponIndex;
  let flags = Math.min(POSE_FLAG.recoveryMask, Math.max(0, Math.round((pose.recovery ?? 0) * POSE_FLAG.recoveryHz))) << POSE_FLAG.recoveryShift;
  if (pose.bench !== undefined) flags |= POSE_FLAG.bench;
  else if (pose.gesture) flags |= POSE_FLAG[pose.gesture];
  if (pose.sprinting) flags |= POSE_FLAG.sprint;
  if (pose.crouched) flags |= POSE_FLAG.crouched;
  if (pose.ads) flags |= POSE_FLAG.ads;
  if (pose.reloading) flags |= POSE_FLAG.reloading;
  if (pose.ragdoll) {
    flags |= POSE_FLAG.ragdoll;
    if (pose.ejected) flags |= POSE_FLAG.ejected;
    if (pose.fallRemaining !== undefined) {
      const ticks = 1 + Math.round(Math.max(0, pose.fallRemaining) * POSE_FLAG.fallHz);
      flags |= Math.min(POSE_FLAG.fallMask, ticks) << POSE_FLAG.fallShift;
    }
  }
  if (pose.hammerActive) flags |= POSE_FLAG.hammer;
  const aux = pose.driving ? (pose.steer ?? 0) : (pose.bench ?? pose.reloadProgress ?? 0);
  return [
    pose.x, pose.y, pose.z, pose.yaw, pose.pitch,
    pose.hp, pose.shield, pose.alive ? 1 : 0, pose.driving ? 1 : 0, pose.speed,
    wIdx, flags, aux, pose.kills ?? 0,
    ...(velocity && pose.driving && pose.vx !== undefined && pose.vz !== undefined ? [round2(pose.vx), round2(pose.vz)] : []),
  ];
}

export function decodeOwaState(s: readonly number[]): DecodedOwaState {
  const rawW = s[OWA_RT.weaponIndexSlot];
  const wIdx = rawW === undefined ? OWA_RT.missingWeaponIndex : Math.round(rawW);
  const weapon = wIdx >= 0 && wIdx < WEAPON_IDS.length ? (WEAPON_IDS[wIdx] ?? null) : null;
  const flags = Math.round(s[OWA_RT.flagsSlot] ?? 0);
  const bench = (flags & POSE_FLAG.bench) === POSE_FLAG.bench;
  const fallTicks = (flags >>> POSE_FLAG.fallShift) & POSE_FLAG.fallMask;
  return {
    x: s[0] ?? 0,
    y: s[1] ?? 0,
    z: s[2] ?? 0,
    yaw: s[3] ?? 0,
    pitch: s[4] ?? 0,
    hp: s[5] ?? 100,
    shield: s[6] ?? 50,
    alive: (s[7] ?? 1) > 0.5,
    driving: (s[8] ?? 1) > 0.5,
    speed: s[9] ?? 0,
    weapon,
    recovery: ((flags >>> POSE_FLAG.recoveryShift) & POSE_FLAG.recoveryMask) / POSE_FLAG.recoveryHz,
    ...(bench ? { bench: Math.min(1, Math.max(0, s[OWA_RT.auxSlot] ?? 0)) } : {}),
    gesture: bench ? null : flags & POSE_FLAG.dance ? 'dance' : flags & POSE_FLAG.talk ? 'talk' : flags & POSE_FLAG.fold ? 'fold' : null,
    sprinting: (flags & POSE_FLAG.sprint) !== 0,
    crouched: (flags & POSE_FLAG.crouched) !== 0,
    ads: (flags & POSE_FLAG.ads) !== 0,
    reloading: (flags & POSE_FLAG.reloading) !== 0,
    ragdoll: (flags & POSE_FLAG.ragdoll) !== 0,
    ejected: (flags & POSE_FLAG.ejected) !== 0,
    fallRemaining: fallTicks ? (fallTicks - 1) / POSE_FLAG.fallHz : undefined,
    hammerActive: (flags & POSE_FLAG.hammer) !== 0,
    steerOrReload: s[OWA_RT.auxSlot] ?? 0,
    kills: Math.max(0, Math.round(s[OWA_RT.killsSlot] ?? 0)),
  };
}

export function parseOwaGameEvent(raw: unknown): OwaGameEvent | null {
  if (!isRecord(raw)) return null;
  const k = raw['k'];
  if (k === 'shot') {
    const w = raw['w'];
    const imp = raw['imp'];
    if (!isWeapon(w) || (imp !== 'a' && imp !== 'v' && imp !== 'w' && imp !== 'r')) return null;
    const ox = raw['ox'], oy = raw['oy'], oz = raw['oz'], tx = raw['tx'], ty = raw['ty'], tz = raw['tz'];
    if (!isShotCoord(ox) || !isShotCoord(oy) || !isShotCoord(oz) || !isShotCoord(tx) || !isShotCoord(ty) || !isShotCoord(tz)) return null;
    return { k, w, ox, oy, oz, tx, ty, tz, hs: raw['hs'] === 1 ? 1 : 0, imp };
  }
  if (k === 'hit') {
    const to = raw['to'], d = raw['d'], w = raw['w'], fx = raw['fx'], fz = raw['fz'];
    if (typeof to !== 'string' || !isNum(d) || !isWeapon(w) || !isNum(fx) || !isNum(fz)) return null;
    return {
      k,
      to: to.slice(0, OWA_RT.maxIdLen),
      d: clampRange(Math.round(d), OWA_RT.minHitDamage, OWA_RT.maxHitDamage),
      hs: raw['hs'] === 1 ? 1 : 0,
      w,
      fx,
      fz,
    };
  }
  if (k === 'ram') {
    const to = raw['to'], d = raw['d'], vx = raw['vx'], vy = raw['vy'], vz = raw['vz'], fx = raw['fx'], fz = raw['fz'];
    if (typeof to !== 'string' || !isNum(d) || !isNum(vx) || !isNum(vy) || !isNum(vz) || !isNum(fx) || !isNum(fz)) return null;
    return {
      k,
      to: to.slice(0, OWA_RT.maxIdLen),
      d: clampRange(Math.round(d), OWA_RT.minRamDamage, OWA_RT.maxRamDamage),
      vx: clampRange(vx, -OWA_RT.maxRamHorizSpeed, OWA_RT.maxRamHorizSpeed),
      vy: clampRange(vy, 0, OWA_RT.maxRamUpSpeed),
      vz: clampRange(vz, -OWA_RT.maxRamHorizSpeed, OWA_RT.maxRamHorizSpeed),
      fx,
      fz,
    };
  }
  if (k === 'kill') {
    const by = raw['by'], byName = raw['byName'], w = raw['w'];
    if (typeof by !== 'string' || typeof byName !== 'string' || typeof w !== 'string') return null;
    return {
      k,
      by: by.slice(0, OWA_RT.maxIdLen),
      byName: byName.slice(0, OWA_RT.maxNameLen),
      w: w.slice(0, OWA_RT.maxWeaponLabelLen),
    };
  }
  if (k === 'badd') {
    const bk = raw['bk'], x = raw['x'], y = raw['y'], z = raw['z'], yaw = raw['yaw'];
    if (!isBuildKind(bk) || !isNum(x) || !isNum(y) || !isNum(z) || !isNum(yaw)) return null;
    return { k, bk, x, y, z, yaw };
  }
  if (k === 'bbreak') {
    const bk = raw['bk'], x = raw['x'], y = raw['y'], z = raw['z'], yaw = raw['yaw'];
    if (!isBuildKind(bk) || !isNum(x) || !isNum(y) || !isNum(z)) return null;
    return { k, bk, x, y, z, yaw: isNum(yaw) ? yaw : 0 };
  }
  if (k === 'drop') {
    const x = raw['x'], z = raw['z'], yaw = raw['yaw'];
    if (!isNum(x) || !isNum(z) || !isNum(yaw)) return null;
    return { k, x, z, yaw };
  }
  if (k === 'horn') {
    const x = raw['x'], z = raw['z'];
    if (!isNum(x) || !isNum(z)) return null;
    return { k, x, z };
  }
  if (k === 'boom') {
    const x = raw['x'], y = raw['y'], z = raw['z'];
    if (!isShotCoord(x) || !isShotCoord(y) || !isShotCoord(z)) return null;
    return { k, x, y, z };
  }
  if (k === 'throw') {
    const parsed = parseRemoteThrowPayload(raw);
    return parsed ? { k, ...parsed } : null;
  }
  if (k === 'tdet') {
    const parsed = parseRemoteDetonatePayload(raw);
    return parsed ? { k, ...parsed } : null;
  }
  if (k === 'prop') {
    const p = parsePropNums(raw['p']);
    return p ? { k, p } : null;
  }
  if (k === 'cit') {
    const parsed = parseCitizenInterruptPayload(raw);
    return parsed ? { k, ...parsed } : null;
  }
  if (k === 'feat') {
    const rawText = raw['text'];
    if (typeof rawText !== 'string') return null;
    const text = rawText.replace(/[^\x20-\x7e★·×]/g, '').trim().slice(0, OWA_RT.maxFeatLen);
    if (!text) return null;
    return { k, text };
  }
  return null;
}

function parsePropNums(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > OWA_RT.maxPropNums) return null;
  const out: number[] = [];
  for (const v of raw) {
    if (!isNum(v)) return null;
    out.push(v);
  }
  return out;
}

export function parseOwaWorld(raw: unknown): OwaWorldBaseline | null {
  if (!isRecord(raw) || typeof raw['layout'] !== 'string' || raw['layout'].length > OWA_RT.maxLayoutLen || !Array.isArray(raw['props'])) return null;
  const props: number[][] = [];
  for (const entry of raw['props'].slice(0, OWA_RT.maxWorldProps)) {
    const nums = parsePropNums(entry);
    if (nums) props.push(nums);
  }
  const clock = parseOwaClockAnchor(raw['clock']);
  const deaths = readRoomDeaths(raw['deaths']);
  return { layout: raw['layout'], props, ...(clock ? { clock } : {}), ...(deaths ? { deaths } : {}) };
}

function compactEvent(e: OwaGameEvent): Record<string, unknown> {
  if (e.k === 'crime') return { k: e.k, crime: e.crime };
  if (e.k === 'shot') return { k: e.k, ...(e.resident === undefined ? {} : { resident: e.resident }), w: e.w, ox: round2(e.ox), oy: round2(e.oy), oz: round2(e.oz), tx: round2(e.tx), ty: round2(e.ty), tz: round2(e.tz), hs: e.hs, imp: e.imp };
  if (e.k === 'hit') return { k: e.k, to: e.to, d: Math.round(e.d), hs: e.hs, w: e.w, fx: round2(e.fx), fz: round2(e.fz) };
  if (e.k === 'ram') return { k: e.k, to: e.to, d: Math.round(e.d), vx: round2(e.vx), vy: round2(e.vy), vz: round2(e.vz), fx: round2(e.fx), fz: round2(e.fz) };
  if (e.k === 'badd') return { k: e.k, bk: e.bk, x: round2(e.x), y: round2(e.y), z: round2(e.z), yaw: round2(e.yaw) };
  if (e.k === 'bbreak') return { k: e.k, bk: e.bk, x: round2(e.x), y: round2(e.y), z: round2(e.z), yaw: round2(e.yaw) };
  if (e.k === 'drop') return { k: e.k, x: round2(e.x), z: round2(e.z), yaw: round2(e.yaw) };
  if (e.k === 'horn') return { k: e.k, x: round2(e.x), z: round2(e.z) };
  if (e.k === 'boom') return { k: e.k, x: round2(e.x), y: round2(e.y), z: round2(e.z) };
  if (e.k === 'throw') return { k: e.k, ...compactRemoteThrowPayload(e) };
  if (e.k === 'tdet') return { k: e.k, ...compactRemoteDetonatePayload(e) };
  if (e.k === 'prop') return { k: e.k, p: e.p.slice(0, OWA_RT.maxPropNums) };
  if (e.k === 'cit') return { k: e.k, ...compactCitizenInterruptPayload(e) };
  if (e.k === 'feat') return { k: e.k, text: e.text.replace(/[^\x20-\x7e★·×]/g, '').trim().slice(0, OWA_RT.maxFeatLen) };
  return { k: e.k, by: e.by.slice(0, OWA_RT.maxIdLen), byName: e.byName.slice(0, OWA_RT.maxNameLen), w: e.w.slice(0, OWA_RT.maxWeaponLabelLen) };
}

function isValidSession(raw: unknown): OwaSession | null {
  if (!isRecord(raw)) return null;
  const server = raw['server'];
  const ticket = raw['ticket'];
  if (typeof server !== 'string' || typeof ticket !== 'string') return null;
  if (!/^wss:\/\//.test(server) || ticket.length === 0) return null;
  return { server, ticket };
}

function readOwaShim(): (() => Promise<unknown>) | null {
  const owa: unknown = Reflect.get(window, 'OWA');
  if (!isRecord(owa)) return null;
  const rt = owa['realtime'];
  if (!isRecord(rt)) return null;
  const fn = rt['session'];
  if (typeof fn !== 'function') return null;
  return async () => Reflect.apply(fn, rt, []);
}

function askParentForTicket(): Promise<OwaSession | null> {
  if (window.parent === window) return Promise.resolve(null);
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve) => {
    const finish = (session: OwaSession | null): void => {
      window.removeEventListener('message', onMsg);
      window.clearTimeout(timer);
      resolve(session);
    };
    const onMsg = (event: MessageEvent<unknown>): void => {
      if (event.source !== window.parent || !isRecord(event.data)) return;
      if (event.data['owa'] !== 'realtime-ticket' || event.data['id'] !== id) return;
      if (event.data['ok'] !== true) {
        finish(null);
        return;
      }
      finish(isValidSession(event.data));
    };
    const timer = window.setTimeout(() => finish(null), OWA_RT.ticketTimeoutMs);
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ owa: 'realtime-ticket', id }, '*');
  });
}

export function isOwaHostedHost(): boolean {
  try {
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.openwebarcade.com') || host === 'openwebarcade.com') return true;
    return window.parent !== window;
  } catch {
    return false;
  }
}

function giveUpAfter(ms: number): Promise<null> {
  return new Promise((resolve) => { window.setTimeout(() => resolve(null), ms); });
}

let guestToken: string | null = null;

export async function findOwaSession(): Promise<OwaSession | null> {
  const shim = readOwaShim();
  if (shim) {
    const reply = await Promise.race([shim().catch(() => null), giveUpAfter(OWA_RT.shimTimeoutMs)]);
    return isValidSession(reply);
  }
  const fromParent = await askParentForTicket();
  if (fromParent) return fromParent;
  const host = window.location.hostname.toLowerCase();
  if (!host.endsWith('.openwebarcade.com') || host === 'play.openwebarcade.com') return null;
  try {
    const res = await fetch(`${OWA_RT.siteOrigin}/api/realtime/ticket`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(guestToken ? { game: OWA_RT.gameSlug, guest_token: guestToken } : { game: OWA_RT.gameSlug }),
      signal: AbortSignal.timeout(OWA_RT.ticketTimeoutMs),
    });
    if (!res.ok) return null;
    const reply: unknown = await res.json();
    if (isRecord(reply) && typeof reply['guest_token'] === 'string') guestToken = reply['guest_token'];
    return isValidSession(reply);
  } catch {
    return null;
  }
}

export function isVehicleKind(v: unknown): v is VehicleKind {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(VEHICLES, v);
}

export function owaProfile(paint: string, layout: string, loadout?: string, vehicleKind?: VehicleKind): Record<string, string> {
  const profile: Record<string, string> = { paint };
  if (layout && layout.length <= OWA_RT.maxProfileLayoutLen) profile['layout'] = layout;
  if (loadout && loadout.length <= OWA_RT.maxProfileLoadoutLen) profile['l'] = loadout;
  if (vehicleKind && vehicleKind !== 'coupe' && isVehicleKind(vehicleKind)) profile['v'] = vehicleKind;
  return profile;
}

function readPaint(profile: unknown): string {
  if (!isRecord(profile)) return 'cobalt';
  const p = profile['paint'];
  return typeof p === 'string' && p.length > 0 && p.length <= OWA_RT.maxNameLen ? p : 'cobalt';
}

function readVehicleKind(profile: unknown): VehicleKind {
  if (!isRecord(profile)) return 'coupe';
  const v = profile['v'];
  return isVehicleKind(v) ? v : 'coupe';
}

function readLoadout(profile: unknown): string | undefined {
  if (!isRecord(profile)) return undefined;
  const l = profile['l'];
  return typeof l === 'string' && l.length > 0 && l.length <= OWA_RT.maxProfileLoadoutLen ? l : undefined;
}

function readNums(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const v of raw) {
    out.push(typeof v === 'number' && Number.isFinite(v) ? v : 0);
  }
  return out;
}

export function connectOwaRealtime(
  session: OwaSession,
  initialPaint: string,
  hooks: {
    onOnline(): void;
    onDrop(code: number): void;
    onWelcome?(slotIndex: number): void;
    onCount?(totalHumans: number): void;
    onPeerChange?(name: string, joined: boolean): void;
    onEvent?(fromId: string, fromName: string, event: OwaGameEvent): void;
    onWorld?(world: OwaWorldBaseline): void;
    onResident?(decision: ResidentDecision): void;
    onCitizens?(packet: OwaCitizensPacket, raw: string): void;
  },
  layout = '',
  initialLoadout = '',
  initialVehicle: VehicleKind = 'coupe',
): OwaRealtimeClient {
  let connected = false;
  let selfId: string | null = null;
  let nextSeq = 1;
  let lastSent = -Infinity;
  let lastSentState: number[] | null = null;
  let helloSentAt = 0;
  let rttMs: number = OWA_RT.defaultRttMs;
  let unackedSince: number | null = null;
  let lastProfileSent = -Infinity;
  let lastFeatSent = -Infinity;
  let lastPaint = initialPaint;
  let lastLoadout = initialLoadout.length <= OWA_RT.maxProfileLoadoutLen ? initialLoadout : '';
  let lastVehicle: VehicleKind = isVehicleKind(initialVehicle) ? initialVehicle : 'coupe';
  const eventStamps: number[] = [];
  const cosmeticStamps: number[] = [];
  const reliableQueue: OwaGameEvent[] = [];
  const remotes = new Map<string, OwaRemotePlayer>();

  const ws = new WebSocket(session.server);
  const send = (payload: Record<string, unknown>): boolean => {
    if (ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  };

  const pruneStamps = (now: number): void => {
    while (eventStamps.length > 0 && now - (eventStamps[0] ?? 0) > OWA_RT.rateWindowMs) eventStamps.shift();
    while (cosmeticStamps.length > 0 && now - (cosmeticStamps[0] ?? 0) > OWA_RT.rateWindowMs) cosmeticStamps.shift();
  };

  const trySendNow = (event: OwaGameEvent, now: number): boolean => {
    if (!connected || ws.readyState !== WebSocket.OPEN) return false;
    pruneStamps(now);
    const cosmetic = (event.k === 'shot' && event.resident === undefined) || event.k === 'horn';
    if (cosmetic && cosmeticStamps.length >= OWA_RT.maxCosmeticPerSec) return false;
    if (eventStamps.length >= OWA_RT.maxEventsPerSec) return false;
    if (!send({ t: 'event', e: compactEvent(event) })) return false;
    if (unackedSince === null) unackedSince = now;
    eventStamps.push(now);
    if (cosmetic) cosmeticStamps.push(now);
    return true;
  };

  const drainReliable = (): void => {
    if (!connected) return;
    const now = performance.now();
    if (unackedSince !== null && now - unackedSince >= OWA_RT.staleSocketMs) {
      ws.close();
      handleDrop(CLOSE.unknown);
      return;
    }
    if (reliableQueue.length === 0) return;
    while (reliableQueue.length > 0) {
      const head = reliableQueue[0];
      if (!head || !trySendNow(head, now)) break;
      reliableQueue.shift();
    }
  };

  const drainTimer = window.setInterval(drainReliable, OWA_RT.reliableDrainMs);

  const addPlayer = (raw: unknown): OwaRemotePlayer | null => {
    if (!isRecord(raw)) return null;
    const id = raw['id'];
    const name = raw['name'];
    if (typeof id !== 'string' || typeof name !== 'string' || id === selfId) return null;
    const prev = remotes.get(id);
    const loadout = readLoadout(raw['profile']);
    const now = performance.now();
    const state = readNums(raw['state']);
    const entry: OwaRemotePlayer = {
      id,
      numericId: prev?.numericId ?? 6000 + nextSeq++,
      name: name.trim().slice(0, OWA_RT.maxNameLen) || 'Driver',
      paint: readPaint(raw['profile']),
      vehicleKind: readVehicleKind(raw['profile']),
      ...(loadout !== undefined ? { loadout } : {}),
      state,
      snapSeq: state.length >= OWA_RT.stateLen ? 1 : 0,
      lastSnapAtMs: now,
      lastServerTimeMs: 0,
    };
    remotes.set(id, entry);
    return prev ? null : entry;
  };

  const electHostId = (): string | null => {
    if (!connected || !selfId) return null;
    let best = selfId;
    for (const otherId of remotes.keys()) {
      if (otherId < best) best = otherId;
    }
    return best;
  };

  ws.addEventListener('open', () => {
    helloSentAt = performance.now();
    send({
      t: 'hello',
      v: OWA_RT.version,
      ticket: session.ticket,
      world: OWA_RT.world,
      profile: { ...owaProfile(lastPaint, layout, lastLoadout || undefined, lastVehicle), pursuit: '1', motion: '1', cityOwner: '1', contacts: '1' },
    });
  });

  ws.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'string') return;
    let msg: unknown;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!isRecord(msg) || typeof msg['t'] !== 'string') return;
    const recvNow = performance.now();
    unackedSince = null;
    const t = msg['t'];
    if (t === 'welcome') {
      selfId = typeof msg['id'] === 'string' ? msg['id'] : null;
      if (helloSentAt > 0) rttMs = clampRange(recvNow - helloSentAt, OWA_RT.minRttMs, OWA_RT.maxRttMs);
      connected = true;
      remotes.clear();
      const list = msg['players'];
      if (Array.isArray(list)) {
        for (const p of list) addPlayer(p);
      }
      window.clearTimeout(welcomeTimer);
      hooks.onCount?.(remotes.size + 1);
      hooks.onOnline();
      hooks.onWelcome?.(10 + remotes.size);
    } else if (t === 'join') {
      const added = addPlayer(msg['player']);
      hooks.onCount?.(remotes.size + 1);
      if (added) hooks.onPeerChange?.(added.name, true);
    } else if (t === 'leave' && typeof msg['id'] === 'string') {
      const leaving = remotes.get(msg['id']);
      remotes.delete(msg['id']);
      hooks.onCount?.(remotes.size + 1);
      if (leaving) hooks.onPeerChange?.(leaving.name, false);
    } else if (t === 'profile' && typeof msg['id'] === 'string') {
      const r = remotes.get(msg['id']);
      if (r) {
        r.paint = readPaint(msg['profile']);
        r.vehicleKind = readVehicleKind(msg['profile']);
        const nextLoadout = readLoadout(msg['profile']);
        if (nextLoadout !== undefined) r.loadout = nextLoadout;
        else delete r.loadout;
      }
    } else if (t === 'event' && typeof msg['from'] === 'string') {
      const parsed = parseOwaGameEvent(msg['e']);
      if (parsed && msg['from'] !== selfId) {
        const sender = remotes.get(msg['from']);
        hooks.onEvent?.(msg['from'], sender?.name ?? 'Rival', parsed);
      }
    } else if (t === 'resident' && layout && msg['layout'] === layout) {
      const decision = readResidentDecision(msg['result']);
      if (decision) hooks.onResident?.(decision);
    } else if (t === 'world') {
      const world = parseOwaWorld(msg);
      if (world) hooks.onWorld?.(world);
    } else if (t === 'citizens') {
      const packet = parseOwaCitizensPacket(msg);
      if (packet) hooks.onCitizens?.(packet, event.data);
    } else if (t === 'snap' && Array.isArray(msg['players'])) {
      const serverTime = isNum(msg['time']) ? msg['time'] : 0;
      for (const row of msg['players']) {
        if (!Array.isArray(row) || typeof row[0] !== 'string') continue;
        const r = remotes.get(row[0]);
        if (!r) continue;
        r.state = readNums(row.slice(1));
        r.snapSeq += 1;
        r.lastSnapAtMs = recvNow;
        r.lastServerTimeMs = serverTime;
      }
    }
  });

  let closed = false;
  const release = (): void => {
    closed = true;
    connected = false;
    reliableQueue.length = 0;
    window.clearInterval(drainTimer);
    window.clearTimeout(welcomeTimer);
  };
  const handleDrop = (code: number): void => {
    if (closed) return;
    release();
    remotes.clear();
    hooks.onDrop(code);
  };
  const welcomeTimer = window.setTimeout(() => {
    ws.close();
    handleDrop(CLOSE.unknown);
  }, OWA_RT.welcomeTimeoutMs);

  ws.addEventListener('close', (event: CloseEvent) => handleDrop(event.code));

  return {
    get connected() { return connected; },
    get selfId() { return selfId; },
    get hostId() { return electHostId(); },
    get isHost() { return selfId !== null && electHostId() === selfId; },
    get rttMs() { return rttMs; },
    remotes,
    sendState(state, paint, loadout, vehicleKind) {
      if (!connected) return;
      drainReliable();
      if (!connected) return;
      const now = performance.now();
      const nextLoadout = loadout !== undefined
        ? (loadout.length <= OWA_RT.maxProfileLoadoutLen ? loadout : '')
        : lastLoadout;
      const nextVehicle: VehicleKind = vehicleKind !== undefined && isVehicleKind(vehicleKind)
        ? vehicleKind
        : lastVehicle;
      if (paint !== lastPaint || nextLoadout !== lastLoadout || nextVehicle !== lastVehicle) {
        if (now - lastProfileSent >= OWA_RT.profileMinIntervalMs && send({ t: 'profile', profile: owaProfile(paint, layout, nextLoadout || undefined, nextVehicle) })) {
          lastPaint = paint;
          lastLoadout = nextLoadout;
          lastVehicle = nextVehicle;
          lastProfileSent = now;
        }
      }
      const quantized = quantizeOwaState(state);
      const minInterval = stateSendIntervalMs(lastSentState, quantized);
      if (minInterval === null || now - lastSent < minInterval) return;
      if (send({ t: 'state', s: quantized })) {
        lastSent = now;
        lastSentState = quantized;
        if (unackedSince === null) unackedSince = now;
      }
    },
    sendContacts(packet) { return connected && ws.bufferedAmount < 65536 && send(packet); },
    sendCheckpoint(packet) { return connected && ws.bufferedAmount < 65536 && send(packet); },
    sendEvent(event) {
      if (!connected) return false;
      const now = performance.now();
      if ((event.k === 'shot' && event.resident === undefined) || event.k === 'horn') return trySendNow(event, now);
      if (event.k === 'feat' && now - lastFeatSent < OWA_RT.featSendCooldownMs) return false;
      if (reliableQueue.length === 0 && trySendNow(event, now)) {
        if (event.k === 'feat') lastFeatSent = now;
        return true;
      }
      const queued = enqueueReliableEvent(reliableQueue, event, OWA_RT.maxReliableQueue);
      if (queued && event.k === 'feat') lastFeatSent = now;
      return queued;
    },
    close() {
      release();
      ws.close();
    },
  };
}
