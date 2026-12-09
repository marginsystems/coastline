import type { InputFrame } from '../sim/input.ts';
import { createPlayerState, type PlayerState } from '../sim/player.ts';
import { connectNetClient, type ConnectionState, type NetClient } from '../net/client.ts';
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
  const defaultUrl = initialUrl ?? `ws://${window.location.hostname || 'localhost'}:${NET.defaultPort}/play`;
  let client: NetClient | null = null;
  let state: ConnectionState = 'offline';
  const remotes = new Map<number, RemoteActorView>();
  let lastCount = 0;

  const labelFor = (): string => {
    if (state === 'connecting') return 'CONNECTING TO SERVER…';
    if (state === 'online') {
      const humans = client?.latest ? client.latest.actors.filter((a) => !a.bot).length : 1;
      return `ONLINE · ${humans} PLAYER${humans === 1 ? '' : 'S'} · CLICK TO LEAVE`;
    }
    return 'SOLO · CONNECT MULTIPLAYER';
  };

  const notify = (): void => {
    onStatus(labelFor(), state === 'online');
  };

  const disconnect = (): void => {
    client?.close();
    client = null;
    state = 'offline';
    remotes.clear();
    lastCount = 0;
    notify();
  };

  const connect = (url = defaultUrl): void => {
    disconnect();
    state = 'connecting';
    notify();
    try {
      const created = connectNetClient(url, playerName, 'freeroam', {
        onState(next) {
          if (client !== created) return;
          state = next;
          if (next === 'offline') remotes.clear();
          notify();
        },
        onWelcome(id) {
          onWelcome?.(id);
        },
      });
      client = created;
    } catch {
      state = 'offline';
      notify();
    }
  };

  if (initialUrl) connect(initialUrl);
  else notify();

  return {
    get state() { return state; },
    get onlineCount() { return remotes.size + (state === 'online' ? 1 : 0); },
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
      if (client && state === 'online') client.sendPose(pose);
    },
    remoteActors(dt) {
      if (!client || state !== 'online' || !client.latest) return [];
      const myId = client.playerId;
      const snap = client.latest;
      const seen = new Set<number>();
      const humans = snap.actors.filter((a): a is ActorSnap => !a.bot);
      if (humans.length !== lastCount) {
        lastCount = humans.length;
        notify();
      }
      const blend = 1 - Math.exp(-12 * dt);
      for (const a of humans) {
        if (a.id === myId) continue;
        seen.add(a.id);
        let view = remotes.get(a.id);
        if (!view) {
          const p = createPlayerState(a.x, a.y, a.z, a.yaw);
          view = { id: 5000 + a.id, name: a.name, player: p, vehicleId: a.vehicleId, driving: a.vehicleId !== null, speed: a.speed ?? 0, paint: a.paint ?? 'cobalt' };
          remotes.set(a.id, view);
        }
        const p = view.player;
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        p.vx = dt > 1e-4 ? (dx * blend) / dt : 0;
        p.vz = dt > 1e-4 ? (dz * blend) / dt : 0;
        p.x += dx * blend;
        p.y += (a.y - p.y) * blend;
        p.z += dz * blend;
        p.yaw = a.yaw;
        p.pitch = a.pitch;
        p.hp = a.hp;
        p.shield = a.shield;
        p.alive = a.alive;
        view.vehicleId = a.vehicleId;
        view.driving = a.vehicleId !== null;
        view.speed = a.speed ?? Math.hypot(p.vx, p.vz);
        view.paint = a.paint ?? view.paint;
        p.mode = a.vehicleId !== null ? { kind: 'driving', vehicleId: a.vehicleId } : { kind: 'on-foot' };
      }
      for (const id of remotes.keys()) {
        if (!seen.has(id)) remotes.delete(id);
      }
      return Array.from(remotes.values());
    },
  };
}
