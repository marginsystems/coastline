import { createWorldPlayback, type WorldPlayback } from '../net/world-playback.ts';
import { playbackMonitor } from './playback-monitor.ts';
import type { InputFrame } from '../sim/input.ts';
import { wrapAngle } from '../sim/math.ts';
import { createPlayerState, type PlayerState } from '../sim/player.ts';
import type { WeaponId } from '../sim/weapons.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';
import { connectNetClient, type ConnectionState, type NetClient } from '../net/client.ts';
import { decodeRemoteLoadout, defaultRemoteLoadout, type RemoteLoadoutProfile } from '../net/mp-sync-codecs.ts';
import {
  connectOwaRealtime,
  decodeOwaState,
  encodeOwaState,
  findOwaSession,
  isOwaHostedHost,
  OWA_RT,
  type OwaCitizensPacket,
  type OwaGameEvent,
  type OwaRealtimeClient,
  type OwaSession,
  type OwaWorldBaseline,
} from '../net/owa-realtime.ts';
import { CLOSE, createTicketCache, judgeDrop, RECONNECT, reconnectDelayMs, type DropVerdict } from '../net/reconnect.ts';
import { createRemoteInterpTrack, stepRemoteInterp, type RemoteInterpTrack } from '../net/remote-interp.ts';
import type { ResidentDecision } from '../net/resident-wire.ts';
import { NET, type ActorSnap, type PoseUpdate } from '../net/protocol.ts';

export const NET_RAGDOLL = {
  defaultFallSeconds: 1.65,
  initPitch: -1.25,
  restPitch: 1.42,
  initSpin: 2.4,
  spinDecay: 2.2,
  pitchRate: 3.4,
} as const;

export const NET_BLEND = {
  rate: 14,
  snapDistSq: 225,
  snapDy: 4,
  minDt: 1e-4,
  crouchHeight: 1.12,
  standHeight: 1.78,
  wsActorIdBase: 5000,
} as const;

export const NET_STATUS = {
  solo: 'SOLO · CONNECT MULTIPLAYER',
  connecting: 'CONNECTING TO SERVER…',
  reconnecting: 'RECONNECTING… · CLICK TO PLAY SOLO',
  replaced: 'PLAYING IN ANOTHER TAB · CLICK TO PLAY HERE',
  propHoldMs: 300,
  reconnectGraceMs: 2500,
  graceCoastDecay: 3.0,
} as const;

export function blendAngle(current: number, target: number, factor: number): number {
  return wrapAngle(current + wrapAngle(target - current) * factor);
}

export function formatPeerChangeFeed(name: string, joined: boolean): string {
  const clean = name.trim() || 'Driver';
  return `${clean} ${joined ? 'joined' : 'left'} Malibu`;
}

export interface RemotePoseSample {
  readonly recovery?: number;
  readonly bench?: number;
  readonly gesture?: PlayerState['gesture'];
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
  readonly weapon: WeaponId | null;
  readonly crouched: boolean;
  readonly ads: boolean;
  readonly reloading: boolean;
  readonly reloadProgress: number;
  readonly ragdoll: boolean;
  readonly fallRemaining?: number;
  readonly ejected?: boolean;
  readonly hammerActive: boolean;
  readonly steer: number;
  readonly kills: number;
  readonly loadout?: RemoteLoadoutProfile;
}

export function stepRemotePose(view: RemoteActorView, sample: RemotePoseSample, dt: number, blend: number): void {
  const p = view.player;
  const dx = sample.x - p.x;
  const dy = sample.y - p.y;
  const dz = sample.z - p.z;
  const respawned = !p.alive && sample.alive;
  const snap = respawned || dx * dx + dz * dz > NET_BLEND.snapDistSq || Math.abs(dy) > NET_BLEND.snapDy;
  const f = snap ? 1 : blend;
  const modeChanged = view.driving !== sample.driving;
  p.vx = dt > NET_BLEND.minDt && !snap ? (dx * f) / dt : 0;
  p.vz = dt > NET_BLEND.minDt && !snap ? (dz * f) / dt : 0;
  p.x += dx * f;
  p.y += dy * f;
  p.z += dz * f;
  p.yaw = blendAngle(p.yaw, sample.yaw, f);
  p.pitch += (sample.pitch - p.pitch) * f;
  p.hp = sample.hp;
  p.shield = sample.shield;
  p.alive = sample.alive;
  p.recovery = sample.recovery ?? 0;
  p.gesture = sample.gesture ?? null;
  p.sprinting = sample.sprinting ?? false;
  p.crouched = sample.crouched;
  p.height = sample.crouched ? NET_BLEND.crouchHeight : NET_BLEND.standHeight;
  p.ragdoll = sample.ragdoll
    ? (p.ragdoll ?? { timer: NET_RAGDOLL.defaultFallSeconds, elapsed: 0, roll: 0, pitch: sample.ejected ? 0.35 : NET_RAGDOLL.initPitch, spin: NET_RAGDOLL.initSpin })
    : null;
  if (p.ragdoll) {
    p.ragdoll.timer = sample.fallRemaining ?? Math.max(0, p.ragdoll.timer - dt);
    p.ragdoll.elapsed += dt;
    p.ragdoll.ejected = sample.ejected ?? false;
    p.ragdoll.spin *= Math.exp(-NET_RAGDOLL.spinDecay * dt);
    p.ragdoll.roll += p.ragdoll.spin * dt;
    p.ragdoll.pitch += (NET_RAGDOLL.restPitch - p.ragdoll.pitch) * Math.min(1, dt * NET_RAGDOLL.pitchRate);
  }
  view.vehicleId = sample.driving ? view.id : null;
  view.driving = sample.driving;
  view.speed = sample.speed;
  view.paint = sample.paint;
  view.vehicleKind = sample.vehicleKind ?? 'coupe';
  view.weapon = sample.weapon;
  view.crouched = sample.crouched;
  view.ads = sample.ads;
  view.reloading = sample.reloading;
  view.reloadProgress = sample.reloadProgress;
  view.ragdoll = sample.ragdoll;
  view.hammerActive = sample.hammerActive;
  view.steer = snap || modeChanged ? sample.steer : view.steer + (sample.steer - view.steer) * f;
  view.kills = sample.kills;
  if (sample.loadout) view.loadout = sample.loadout;
  p.mode = sample.driving ? { kind: 'driving', vehicleId: view.id } : sample.bench !== undefined ? {
    kind: 'bench', phase: 'rest', index: -1, path: [], held: 0, progress: sample.bench, look: p.yaw, pause: 0, grade: 0,
  } : { kind: 'on-foot' };
}

export interface RemoteActorView {
  readonly id: number;
  readonly owaId: string | null;
  readonly name: string;
  readonly player: PlayerState;
  vehicleId: number | null;
  driving: boolean;
  speed: number;
  braking?: boolean;
  paint: string;
  vehicleKind?: VehicleKind;
  weapon: WeaponId | null;
  crouched: boolean;
  ads: boolean;
  reloading: boolean;
  reloadProgress: number;
  ragdoll: boolean;
  hammerActive: boolean;
  steer: number;
  kills: number;
  loadout?: RemoteLoadoutProfile;
}

export type RemoteEventHandler = (fromId: string, fromName: string, event: OwaGameEvent) => void;

export interface NetSession {
  readonly lease?: number;
  sendContacts?(packet: import('../net/contact-frame.ts').ContactFrame): boolean;
  sendCheckpoint?(packet: import('../net/city-owner.ts').Checkpoint): boolean;
  readonly city?: WorldPlayback;
  advanceCity?(now: number): void;
  readonly state: ConnectionState;
  readonly onlineCount: number;
  readonly statusLabel: string;
  readonly selfId: string | null;
  readonly hostId: string | null;
  readonly isRoomHost: boolean;
  toggle(): void;
  connect(url?: string): void;
  disconnect(): void;
  sendInput(frame: InputFrame): void;
  sendPose(pose: PoseUpdate, loadout?: string): void;
  sendEvent(event: OwaGameEvent): boolean;
  onEvent(handler: RemoteEventHandler): void;
  onWorld(handler: (world: OwaWorldBaseline) => void): void;
  onResident?(handler: (decision: ResidentDecision) => void): void;
  onCitizens(handler: (packet: OwaCitizensPacket) => void): void;
  lastReported(fromId: string): { readonly x: number; readonly z: number } | null;
  remoteActors(dt: number): readonly RemoteActorView[];
}

export function createNetSession(
  initialUrl: string | null,
  playerName: string,
  onStatus: (label: string, online: boolean) => void,
  onWelcome?: (playerId: number) => void,
  onPeerChange?: (name: string, joined: boolean) => void,
  layout = '',
  localOnly = false,
): NetSession {
  const defaultLocalUrl = initialUrl ?? `ws://${window.location.hostname || 'localhost'}:${NET.defaultPort}/play`;
  let client: NetClient | null = null;
  let owaClient: OwaRealtimeClient | null = null;
  let lease = 0;
  let contactVelocity = false;
  let state: ConnectionState = 'offline';
  let onlineHumans = 1;
  let connectSeq = 0;
  let wsBaselineSet = false;
  let target: string | null = null;
  let resuming = false;
  let replaced = false;
  let attempts = 0;
  let onlineAt = 0;
  let droppedAt = 0;
  let retryTimer = 0;
  let lastPaint = 'cobalt';
  let lastLoadout = '';
  let lastVehicleKind: VehicleKind = 'coupe';
  let lastPose: PoseUpdate | null = null;
  const tickets = createTicketCache(findOwaSession, Date.now);
  const remotes = new Map<string, RemoteActorView>();
  const tracks = new Map<string, RemoteInterpTrack>();
  const eventHandlers: RemoteEventHandler[] = [];
  const residentHandlers: ((decision: ResidentDecision) => void)[] = [];
  const worldHandlers: ((world: OwaWorldBaseline) => void)[] = [];
  const city = createWorldPlayback();
  const monitor = playbackMonitor(city);
  const citizenHandlers: ((packet: OwaCitizensPacket) => void)[] = [];

  const deliverCity = (packet: OwaCitizensPacket) => { for (const h of citizenHandlers) h(packet); };
  const labelFor = (): string => {
    if (state === 'connecting') return resuming ? NET_STATUS.reconnecting : NET_STATUS.connecting;
    if (state === 'online') {
      return `ONLINE · ${onlineHumans} PLAYER${onlineHumans === 1 ? '' : 'S'} · CLICK TO LEAVE`;
    }
    return replaced ? NET_STATUS.replaced : NET_STATUS.solo;
  };

  const notify = (): void => {
    onStatus(labelFor(), state === 'online');
  };

  const dropLink = (preserveRemotes = false): void => {
    city.clear();
    lease = 0;
    contactVelocity = false;
    connectSeq++;
    window.clearTimeout(retryTimer);
    client?.close();
    client = null;
    owaClient?.close();
    owaClient = null;
    onlineHumans = 1;
    wsBaselineSet = false;
    if (!preserveRemotes) {
      remotes.clear();
      tracks.clear();
    }
  };

  const onNetworkOnline = (): void => {
    if (state !== 'connecting' || !resuming) return;
    window.clearTimeout(retryTimer);
    attempts = 0;
    openLink(connectSeq);
  };
  let onlineListenerBound = false;
  const bindOnlineListener = (): void => {
    if (onlineListenerBound || typeof window.addEventListener !== 'function') return;
    window.addEventListener('online', onNetworkOnline);
    onlineListenerBound = true;
  };
  const unbindOnlineListener = (): void => {
    if (!onlineListenerBound || typeof window.removeEventListener !== 'function') return;
    window.removeEventListener('online', onNetworkOnline);
    onlineListenerBound = false;
  };

  const goOffline = (): void => {
    dropLink(false);
    unbindOnlineListener();
    resuming = false;
    droppedAt = 0;
    state = 'offline';
    notify();
  };

  const disconnect = (): void => {
    replaced = false;
    goOffline();
  };

  const retryLater = (verdict: DropVerdict): void => {
    dropLink(true);
    resuming = true;
    if (droppedAt === 0) droppedAt = Date.now();
    state = 'connecting';
    bindOnlineListener();
    notify();
    const seq = connectSeq;
    retryTimer = window.setTimeout(() => {
      if (seq === connectSeq) openLink(seq);
    }, reconnectDelayMs(attempts, verdict, Math.random()));
    attempts++;
  };

  const handleDrop = (code: number): void => {
    const verdict = judgeDrop(code);
    if (state === 'online') {
      if (Date.now() - onlineAt >= RECONNECT.stableMs) attempts = 0;
    } else if (!resuming) {
      goOffline();
      return;
    }
    if (verdict === 'stop') {
      replaced = code === CLOSE.replaced;
      goOffline();
      return;
    }
    if (verdict === 'renew') tickets.forget();
    retryLater(verdict);
  };

  const handleOnline = (): void => {
    state = 'online';
    onlineAt = Date.now();
    droppedAt = 0;
    if (owaClient && lastPose) {
      owaClient.sendState(encodeOwaState(lastPose), lastPose.paint, lastLoadout || undefined, lastPose.vehicleKind);
    }
    notify();
  };

  const handleWelcome = (slot: number): void => {
    if (!resuming) onWelcome?.(slot);
    resuming = true;
  };

  const connectDirect = (url: string, seq: number): void => {
    try {
      const created = connectNetClient(url, playerName, 'freeroam', {
        onState(next, code) {
          if (seq !== connectSeq || client !== created) return;
          if (next === 'online') handleOnline();
          else if (next === 'offline') handleDrop(code ?? CLOSE.unknown);
        },
        onWelcome(id) {
          if (seq !== connectSeq || client !== created) return;
          handleWelcome(id);
        },
      });
      client = created;
    } catch {
      goOffline();
    }
  };

  const connectOwa = (session: OwaSession, seq: number): void => {
    const created = connectOwaRealtime(session, lastPaint, {
      onOnline() {
        if (seq !== connectSeq || owaClient !== created) return;
        handleOnline();
      },
      onDrop(code) {
        if (seq !== connectSeq || owaClient !== created) return;
        handleDrop(code);
      },
      onWelcome(slot) {
        if (seq !== connectSeq || owaClient !== created) return;
        handleWelcome(slot);
      },
      onCount(total) {
        if (seq !== connectSeq || owaClient !== created) return;
        onlineHumans = total;
        notify();
      },
      onPeerChange(name, joined) {
        if (seq !== connectSeq || owaClient !== created) return;
        onPeerChange?.(name, joined);
      },
      onEvent(fromId, fromName, event) {
        if (seq !== connectSeq || owaClient !== created) return;
        for (const h of eventHandlers) h(fromId, fromName, event);
      },
      onResident(decision) {
        if (seq !== connectSeq || owaClient !== created) return;
        for (const h of residentHandlers) h(decision);
      },
      onWorld(world) {
        if (seq !== connectSeq || owaClient !== created) return;
        for (const h of worldHandlers) h(world);
      },
      onCitizens(packet, raw) {
        if (seq !== connectSeq || owaClient !== created) return;
        contactVelocity = packet.contactVersion === 1;
        if (packet.lease) {
          if (lease !== packet.lease) city.clear();
          lease = packet.lease;
          deliverCity(packet);
          return;
        }
        lease = 0;
        if (!city.push(packet, performance.now(), deliverCity, raw)) deliverCity(packet);
      },
    }, layout, lastLoadout, lastVehicleKind);
    owaClient = created;
  };

  const openLink = (seq: number): void => {
    if (target) {
      connectDirect(target, seq);
      return;
    }
    void tickets.get().then((session) => {
      if (seq !== connectSeq) return;
      if (session) {
        connectOwa(session, seq);
        return;
      }
      const host = window.location.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') {
        target = defaultLocalUrl;
        connectDirect(target, seq);
      } else {
        handleDrop(CLOSE.unknown);
      }
    });
  };

  const connect = (url?: string): void => {
    if (localOnly) return;
    dropLink();
    tickets.forget();
    target = url ?? initialUrl;
    resuming = false;
    replaced = false;
    attempts = 0;
    state = 'connecting';
    notify();
    openLink(connectSeq);
  };

  if (!localOnly && (initialUrl || isOwaHostedHost())) connect(initialUrl ?? undefined);
  else notify();

  const blendRemote = (
    key: string,
    owaId: string | null,
    numericId: number,
    name: string,
    sample: RemotePoseSample,
    dt: number,
    blend: number,
    notifyJoin: boolean,
    interp?: { readonly seq: number; readonly serverTimeMs: number; readonly recvTimeMs: number; readonly nowMs: number; readonly rttMs: number },
  ): void => {
    let view = remotes.get(key);
    if (!view) {
      const p = createPlayerState(sample.x, sample.y, sample.z, sample.yaw);
      p.pitch = sample.pitch;
      view = {
        id: numericId,
        owaId,
        name,
        player: p,
        vehicleId: sample.driving ? numericId : null,
        driving: sample.driving,
        speed: sample.speed,
        paint: sample.paint,
        vehicleKind: sample.vehicleKind ?? 'coupe',
        weapon: sample.weapon,
        crouched: sample.crouched,
        ads: sample.ads,
        reloading: sample.reloading,
        reloadProgress: sample.reloadProgress,
        ragdoll: sample.ragdoll,
        hammerActive: sample.hammerActive,
        steer: sample.steer,
        kills: sample.kills,
        loadout: sample.loadout ?? defaultRemoteLoadout(sample.paint),
      };
      remotes.set(key, view);
      if (notifyJoin) onPeerChange?.(name, true);
    }
    if (interp) {
      const interpSample = {
        x: sample.x,
        y: sample.y,
        z: sample.z,
        yaw: sample.yaw,
        steer: sample.steer,
        wheelbase: VEHICLES[sample.vehicleKind ?? 'coupe'].wheelbase,
        speed: sample.speed,
        driving: sample.driving,
        alive: sample.alive,
        seq: interp.seq,
        serverTimeMs: interp.serverTimeMs,
        recvTimeMs: interp.recvTimeMs,
      };
      let track = tracks.get(key);
      if (!track) {
        track = createRemoteInterpTrack(interpSample);
        tracks.set(key, track);
      }
      const tracked = stepRemoteInterp(track, interpSample, interp.nowMs, dt, interp.rttMs);
      const prevPitch = view.player.pitch;
      const prevSteer = view.steer;
      stepRemotePose(view, { ...sample, x: tracked.x, y: tracked.y, z: tracked.z, yaw: tracked.yaw }, dt, 1);
      if (!tracked.snapped) {
        view.player.pitch = prevPitch + (sample.pitch - prevPitch) * blend;
        view.steer = prevSteer + (sample.steer - prevSteer) * blend;
      }
      view.player.vx = tracked.vx;
      view.player.vz = tracked.vz;
      view.braking = tracked.braking;
      return;
    }
    stepRemotePose(view, sample, dt, blend);
  };

  return {
    city,
    advanceCity(now) {
      monitor?.(now, owaClient?.rttMs ?? 0);
      city.advance(now, deliverCity);
    },
    get lease() { return state === 'online' ? lease : 0; },
    sendContacts(packet) { return !lease && !!owaClient?.sendContacts?.(packet); },
    sendCheckpoint(packet) { return lease === packet.lease && !!owaClient?.sendCheckpoint?.(packet); },
    get state() { return state; },
    get onlineCount() { return onlineHumans; },
    get statusLabel() { return labelFor(); },
    get selfId() { return owaClient?.selfId ?? null; },
    get hostId() { return owaClient?.hostId ?? null; },
    get isRoomHost() { return owaClient?.isHost ?? false; },
    toggle() {
      if (state === 'offline') connect();
      else disconnect();
    },
    connect,
    disconnect,
    sendInput(frame) {
      if (client && state === 'online') client.sendInput(frame);
    },
    sendPose(pose, loadout) {
      lastPose = pose;
      lastPaint = pose.paint;
      if (loadout !== undefined) lastLoadout = loadout;
      if (pose.vehicleKind !== undefined) lastVehicleKind = pose.vehicleKind;
      if (state !== 'online') return;
      if (client) client.sendPose(pose);
      if (owaClient) owaClient.sendState(encodeOwaState(pose, contactVelocity), pose.paint, loadout, pose.vehicleKind);
    },
    sendEvent(event) {
      if (state !== 'online' || !owaClient) return false;
      if (event.k === 'prop' && Date.now() - onlineAt < NET_STATUS.propHoldMs) return false;
      return owaClient.sendEvent(event);
    },
    onEvent(handler) {
      eventHandlers.push(handler);
    },
    onResident(handler) { residentHandlers.push(handler); },
    onWorld(handler) {
      worldHandlers.push(handler);
    },
    onCitizens(handler) {
      citizenHandlers.push(handler);
    },
    lastReported(fromId) {
      const state = owaClient?.remotes.get(fromId)?.state;
      return state && state.length >= OWA_RT.stateLen ? decodeOwaState(state) : null;
    },
    remoteActors(dt) {
      if (state !== 'online') {
        if (state === 'connecting' && resuming && droppedAt > 0 && Date.now() - droppedAt < NET_STATUS.reconnectGraceMs && remotes.size > 0) {
          const decay = Math.exp(-NET_STATUS.graceCoastDecay * dt);
          for (const view of remotes.values()) {
            view.player.x += view.player.vx * dt;
            view.player.z += view.player.vz * dt;
            view.player.vx *= decay;
            view.player.vz *= decay;
          }
          return Array.from(remotes.values());
        }
        if (remotes.size > 0) {
          remotes.clear();
          tracks.clear();
        }
        return [];
      }
      const nowMs = performance.now();
      const blend = 1 - Math.exp(-NET_BLEND.rate * dt);
      const seen = new Set<string>();
      const hasFeed = owaClient ? owaClient.connected : Boolean(client && client.latest);
      if (owaClient && owaClient.connected) {
        const rttMs = owaClient.rttMs;
        for (const r of owaClient.remotes.values()) {
          if (r.state.length < OWA_RT.stateLen) continue;
          const key = `owa:${r.id}`;
          seen.add(key);
          const d = decodeOwaState(r.state);
          blendRemote(
            key, r.id, r.numericId, r.name,
            {
              x: d.x, y: d.y, z: d.z, yaw: d.yaw, pitch: d.pitch, hp: d.hp, shield: d.shield,
              alive: d.alive, driving: d.driving, speed: d.speed, paint: r.paint, vehicleKind: r.vehicleKind, weapon: d.weapon,
              bench: d.bench, recovery: d.recovery, gesture: d.gesture, sprinting: d.sprinting, crouched: d.crouched, ads: d.ads, reloading: d.reloading,
              reloadProgress: d.driving || d.bench !== undefined ? 0 : d.steerOrReload,
              ragdoll: d.ragdoll, fallRemaining: d.fallRemaining, ejected: d.ejected, hammerActive: d.hammerActive,
              steer: d.driving ? d.steerOrReload : 0, kills: d.kills,
              loadout: decodeRemoteLoadout(r.loadout, r.paint),
            },
            dt, blend, false,
            { seq: r.snapSeq, serverTimeMs: r.lastServerTimeMs, recvTimeMs: r.lastSnapAtMs, nowMs, rttMs },
          );
        }
        const total = owaClient.remotes.size + 1;
        if (total !== onlineHumans) {
          onlineHumans = total;
          notify();
        }
      } else if (client && client.latest) {
        const myId = client.playerId;
        const humans = client.latest.actors.filter((a): a is ActorSnap => !a.bot);
        if (humans.length !== onlineHumans) {
          onlineHumans = humans.length;
          notify();
        }
        for (const a of humans) {
          if (a.id === myId) continue;
          const key = `ws:${a.id}`;
          seen.add(key);
          blendRemote(
            key, null, NET_BLEND.wsActorIdBase + a.id, a.name,
            {
              x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch, hp: a.hp, shield: a.shield,
              alive: a.alive, driving: a.vehicleId !== null, speed: a.speed ?? 0,
              paint: a.paint ?? 'cobalt', vehicleKind: a.vehicleKind ?? 'coupe', weapon: a.weapon === undefined ? 'ar' : a.weapon,
              crouched: false, ads: false, reloading: false, reloadProgress: 0,
              ragdoll: false, hammerActive: false, steer: 0, kills: a.kills ?? 0,
            },
            dt, blend, wsBaselineSet,
          );
        }
      }
      if (hasFeed) {
        for (const [key, view] of remotes) {
          if (!seen.has(key)) {
            remotes.delete(key);
            tracks.delete(key);
            if (!owaClient && wsBaselineSet) onPeerChange?.(view.name, false);
          }
        }
        if (!owaClient && client && client.latest) wsBaselineSet = true;
      }
      return Array.from(remotes.values());
    },
  };
}
