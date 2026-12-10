import type { InputFrame } from '../sim/input.ts';
import { createPlayerState, type PlayerState } from '../sim/player.ts';
import type { WeaponId } from '../sim/weapons.ts';
import { connectNetClient, type ConnectionState, type NetClient } from '../net/client.ts';
import {
  connectOwaRealtime,
  decodeOwaState,
  encodeOwaState,
  findOwaSession,
  isOwaHostedHost,
  OWA_RT,
  type OwaGameEvent,
  type OwaRealtimeClient,
} from '../net/owa-realtime.ts';
import { NET, type ActorSnap, type PoseUpdate } from '../net/protocol.ts';

export const NET_RAGDOLL = {
  initPitch: -1.25,
  restPitch: 1.42,
  initSpin: 2.4,
  spinDecay: 2.2,
  pitchRate: 3.4,
} as const;

export interface RemoteActorView {
  readonly id: number;
  readonly owaId: string | null;
  readonly name: string;
  readonly player: PlayerState;
  vehicleId: number | null;
  driving: boolean;
  speed: number;
  paint: string;
  weapon: WeaponId | null;
  crouched: boolean;
  ads: boolean;
  reloading: boolean;
  reloadProgress: number;
  ragdoll: boolean;
  hammerActive: boolean;
  steer: number;
  kills: number;
}

export type RemoteEventHandler = (fromId: string, fromName: string, event: OwaGameEvent) => void;

export interface NetSession {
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
  sendPose(pose: PoseUpdate): void;
  sendEvent(event: OwaGameEvent): boolean;
  onEvent(handler: RemoteEventHandler): void;
  remoteActors(dt: number): readonly RemoteActorView[];
}

export function createNetSession(
  initialUrl: string | null,
  playerName: string,
  onStatus: (label: string, online: boolean) => void,
  onWelcome?: (playerId: number) => void,
): NetSession {
  const defaultLocalUrl = initialUrl ?? `ws://${window.location.hostname || 'localhost'}:${NET.defaultPort}/play`;
  let client: NetClient | null = null;
  let owaClient: OwaRealtimeClient | null = null;
  let state: ConnectionState = 'offline';
  let onlineHumans = 1;
  let connectSeq = 0;
  const remotes = new Map<string, RemoteActorView>();
  const eventHandlers: RemoteEventHandler[] = [];

  const labelFor = (): string => {
    if (state === 'connecting') return 'CONNECTING TO SERVER…';
    if (state === 'online') {
      return `ONLINE · ${onlineHumans} PLAYER${onlineHumans === 1 ? '' : 'S'} · CLICK TO LEAVE`;
    }
    return 'SOLO · CONNECT MULTIPLAYER';
  };

  const notify = (): void => {
    onStatus(labelFor(), state === 'online');
  };

  const disconnect = (): void => {
    connectSeq++;
    client?.close();
    client = null;
    owaClient?.close();
    owaClient = null;
    state = 'offline';
    onlineHumans = 1;
    remotes.clear();
    notify();
  };

  const connectDirect = (url: string, seq: number): void => {
    try {
      const created = connectNetClient(url, playerName, 'freeroam', {
        onState(next) {
          if (seq !== connectSeq || client !== created) return;
          state = next;
          if (next === 'offline') {
            onlineHumans = 1;
            remotes.clear();
          }
          notify();
        },
        onWelcome(id) {
          if (seq !== connectSeq || client !== created) return;
          onWelcome?.(id);
        },
      });
      client = created;
    } catch {
      state = 'offline';
      notify();
    }
  };

  const connect = (url?: string): void => {
    disconnect();
    const seq = ++connectSeq;
    state = 'connecting';
    notify();
    if (url || initialUrl) {
      connectDirect(url ?? defaultLocalUrl, seq);
      return;
    }
    void findOwaSession().then((session) => {
      if (seq !== connectSeq) return;
      if (session) {
        const created = connectOwaRealtime(session, 'cobalt', {
          onState(next) {
            if (seq !== connectSeq || owaClient !== created) return;
            state = next;
            if (next === 'offline') {
              onlineHumans = 1;
              remotes.clear();
            }
            notify();
          },
          onWelcome(slot) {
            if (seq !== connectSeq || owaClient !== created) return;
            onWelcome?.(slot);
          },
          onCount(total) {
            if (seq !== connectSeq || owaClient !== created) return;
            onlineHumans = total;
            notify();
          },
          onEvent(fromId, fromName, event) {
            if (seq !== connectSeq || owaClient !== created) return;
            for (const h of eventHandlers) h(fromId, fromName, event);
          },
        });
        owaClient = created;
        return;
      }
      const host = window.location.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') {
        connectDirect(defaultLocalUrl, seq);
      } else {
        state = 'offline';
        notify();
      }
    });
  };

  if (initialUrl || isOwaHostedHost()) connect(initialUrl ?? undefined);
  else notify();

  const blendRemote = (
    key: string,
    owaId: string | null,
    numericId: number,
    name: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    hp: number,
    shield: number,
    alive: boolean,
    driving: boolean,
    speed: number,
    paint: string,
    weapon: WeaponId | null,
    crouched: boolean,
    ads: boolean,
    reloading: boolean,
    reloadProgress: number,
    ragdoll: boolean,
    hammerActive: boolean,
    steer: number,
    kills: number,
    dt: number,
    blend: number,
  ): void => {
    let view = remotes.get(key);
    if (!view) {
      const p = createPlayerState(x, y, z, yaw);
      view = {
        id: numericId, owaId, name, player: p, vehicleId: driving ? numericId : null,
        driving, speed, paint, weapon, crouched, ads, reloading, reloadProgress, ragdoll, hammerActive, steer, kills,
      };
      remotes.set(key, view);
    }
    const p = view.player;
    const dx = x - p.x;
    const dz = z - p.z;
    const snap = dx * dx + dz * dz > 225;
    const f = snap ? 1 : blend;
    p.vx = dt > 1e-4 && !snap ? (dx * f) / dt : 0;
    p.vz = dt > 1e-4 && !snap ? (dz * f) / dt : 0;
    p.x += dx * f;
    p.y += (y - p.y) * f;
    p.z += dz * f;
    p.yaw = yaw;
    p.pitch = pitch;
    p.hp = hp;
    p.shield = shield;
    p.alive = alive;
    p.crouched = crouched;
    p.height = crouched ? 1.12 : 1.78;
    p.ragdoll = ragdoll
      ? (p.ragdoll ?? { timer: 0, roll: 0, pitch: NET_RAGDOLL.initPitch, spin: NET_RAGDOLL.initSpin })
      : null;
    if (p.ragdoll) {
      p.ragdoll.timer += dt;
      p.ragdoll.spin *= Math.exp(-NET_RAGDOLL.spinDecay * dt);
      p.ragdoll.roll += p.ragdoll.spin * dt;
      p.ragdoll.pitch += (NET_RAGDOLL.restPitch - p.ragdoll.pitch) * Math.min(1, dt * NET_RAGDOLL.pitchRate);
    }
    view.vehicleId = driving ? numericId : null;
    view.driving = driving;
    view.speed = speed;
    view.paint = paint;
    view.weapon = weapon;
    view.crouched = crouched;
    view.ads = ads;
    view.reloading = reloading;
    view.reloadProgress = reloadProgress;
    view.ragdoll = ragdoll;
    view.hammerActive = hammerActive;
    view.steer = steer;
    view.kills = kills;
    p.mode = driving ? { kind: 'driving', vehicleId: numericId } : { kind: 'on-foot' };
  };

  return {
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
    sendPose(pose) {
      if (state !== 'online') return;
      if (client) client.sendPose(pose);
      if (owaClient) owaClient.sendState(encodeOwaState(pose), pose.paint);
    },
    sendEvent(event) {
      if (state !== 'online' || !owaClient) return false;
      return owaClient.sendEvent(event);
    },
    onEvent(handler) {
      eventHandlers.push(handler);
    },
    remoteActors(dt) {
      if (state !== 'online') return [];
      const blend = 1 - Math.exp(-14 * dt);
      const seen = new Set<string>();
      if (owaClient && owaClient.connected) {
        for (const r of owaClient.remotes.values()) {
          if (r.state.length < OWA_RT.stateLen) continue;
          const key = `owa:${r.id}`;
          seen.add(key);
          const d = decodeOwaState(r.state);
          blendRemote(
            key, r.id, r.numericId, r.name,
            d.x, d.y, d.z, d.yaw, d.pitch, d.hp, d.shield, d.alive, d.driving, d.speed, r.paint,
            d.weapon, d.crouched, d.ads, d.reloading, d.driving ? 0 : d.steerOrReload,
            d.ragdoll, d.hammerActive, d.driving ? d.steerOrReload : 0, d.kills, dt, blend,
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
            key, null, 5000 + a.id, a.name,
            a.x, a.y, a.z, a.yaw, a.pitch, a.hp, a.shield, a.alive, a.vehicleId !== null,
            a.speed ?? 0, a.paint ?? 'cobalt', a.weapon === undefined ? 'ar' : a.weapon, false, false, false, 0, false, false, 0, a.kills ?? 0, dt, blend,
          );
        }
      }
      for (const key of remotes.keys()) {
        if (!seen.has(key)) remotes.delete(key);
      }
      return Array.from(remotes.values());
    },
  };
}
