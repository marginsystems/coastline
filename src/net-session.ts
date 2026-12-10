import type { InputFrame } from '../sim/input.ts';
import { createPlayerState, type PlayerState } from '../sim/player.ts';
import { connectNetClient, type ConnectionState, type NetClient } from '../net/client.ts';
import { connectOwaRealtime, findOwaSession, isOwaHostedHost, type OwaRealtimeClient } from '../net/owa-realtime.ts';
import { NET, type ActorSnap, type PoseUpdate } from '../net/protocol.ts';

export interface RemoteActorView {
  readonly id: number;
  readonly name: string;
  readonly player: PlayerState;
  vehicleId: number | null;
  driving: boolean;
  speed: number;
  paint: string;
}

export interface NetSession {
  readonly state: ConnectionState;
  readonly onlineCount: number;
  readonly statusLabel: string;
  toggle(): void;
  connect(url?: string): void;
  disconnect(): void;
  sendInput(frame: InputFrame): void;
  sendPose(pose: PoseUpdate): void;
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
    dt: number,
    blend: number,
  ): void => {
    let view = remotes.get(key);
    if (!view) {
      const p = createPlayerState(x, y, z, yaw);
      view = { id: numericId, name, player: p, vehicleId: driving ? numericId : null, driving, speed, paint };
      remotes.set(key, view);
    }
    const p = view.player;
    const dx = x - p.x;
    const dz = z - p.z;
    p.vx = dt > 1e-4 ? (dx * blend) / dt : 0;
    p.vz = dt > 1e-4 ? (dz * blend) / dt : 0;
    p.x += dx * blend;
    p.y += (y - p.y) * blend;
    p.z += dz * blend;
    p.yaw = yaw;
    p.pitch = pitch;
    p.hp = hp;
    p.shield = shield;
    p.alive = alive;
    view.vehicleId = driving ? numericId : null;
    view.driving = driving;
    view.speed = speed;
    view.paint = paint;
    p.mode = driving ? { kind: 'driving', vehicleId: numericId } : { kind: 'on-foot' };
  };

  return {
    get state() { return state; },
    get onlineCount() { return onlineHumans; },
    get statusLabel() { return labelFor(); },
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
      if (owaClient) {
        owaClient.sendState([
          pose.x, pose.y, pose.z, pose.yaw, pose.pitch,
          pose.hp, pose.shield, pose.alive ? 1 : 0, pose.driving ? 1 : 0, pose.speed,
        ], pose.paint);
      }
    },
    remoteActors(dt) {
      if (state !== 'online') return [];
      const blend = 1 - Math.exp(-12 * dt);
      const seen = new Set<string>();
      if (owaClient && owaClient.connected) {
        for (const r of owaClient.remotes.values()) {
          if (r.state.length < 9) continue;
          const key = `owa:${r.id}`;
          seen.add(key);
          blendRemote(
            key, r.numericId, r.name,
            r.state[0] ?? 0, r.state[1] ?? 0, r.state[2] ?? 0,
            r.state[3] ?? 0, r.state[4] ?? 0,
            r.state[5] ?? 100, r.state[6] ?? 50,
            (r.state[7] ?? 1) > 0.5, (r.state[8] ?? 1) > 0.5,
            r.state[9] ?? 0, r.paint, dt, blend,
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
            key, 5000 + a.id, a.name,
            a.x, a.y, a.z, a.yaw, a.pitch,
            a.hp, a.shield, a.alive, a.vehicleId !== null,
            a.speed ?? 0, a.paint ?? 'cobalt', dt, blend,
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
