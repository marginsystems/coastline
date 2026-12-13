import { EDGE_BITS, type InputFrame } from '../sim/input.ts';
import type { GameMode } from '../sim/game.ts';
import { NET, parseServerMsg, type ClientMsg, type PoseUpdate, type RoomSnapshot } from './protocol.ts';
import { CLOSE } from './reconnect.ts';

export type ConnectionState = 'offline' | 'connecting' | 'online';

export interface NetClient {
  readonly state: ConnectionState;
  readonly playerId: number | null;
  readonly latest: RoomSnapshot | null;
  sendInput(frame: InputFrame): void;
  sendPose(pose: PoseUpdate): void;
  switchMode(mode: GameMode): void;
  sendChat(text: string): void;
  close(): void;
}

export function connectNetClient(
  url: string,
  name: string,
  initialMode: GameMode,
  hooks: { onState(state: ConnectionState, code?: number): void; onWelcome?(playerId: number): void; onChat?(from: string, text: string): void },
): NetClient {
  let state: ConnectionState = 'connecting';
  let playerId: number | null = null;
  let latest: RoomSnapshot | null = null;
  let lastSend = 0;
  let lastPose = 0;
  let pendingInput: InputFrame | null = null;
  let mismatched = false;

  const setState = (next: ConnectionState, code?: number): void => {
    if (state === next) return;
    state = next;
    hooks.onState(next, code);
  };

  const ws = new WebSocket(url);
  const send = (msg: ClientMsg): void => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };

  ws.addEventListener('open', () => {
    send({ t: 'hello', version: NET.version, name, mode: initialMode });
  });

  ws.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'string') return;
    const msg = parseServerMsg(event.data);
    if (!msg) return;
    if (msg.t === 'welcome') {
      if (msg.version !== NET.version) {
        mismatched = true;
        ws.close();
        return;
      }
      playerId = msg.playerId;
      setState('online');
      hooks.onWelcome?.(msg.playerId);
    } else if (msg.t === 'snap') {
      latest = msg.snap;
    } else if (msg.t === 'chat') {
      hooks.onChat?.(msg.from, msg.text);
    }
  });

  ws.addEventListener('close', (event: CloseEvent) => {
    setState('offline', mismatched ? CLOSE.version : event.code);
  });

  return {
    get state() { return state; },
    get playerId() { return playerId; },
    get latest() { return latest; },
    sendInput(frame) {
      if (pendingInput?.cmd && frame.cmd) {
        send({ t: 'input', frame: pendingInput });
        lastSend = performance.now();
        pendingInput = null;
      }
      pendingInput = pendingInput
        ? { ...frame, b: frame.b | (pendingInput.b & EDGE_BITS), cmd: frame.cmd ?? pendingInput.cmd }
        : frame;
      const now = performance.now();
      if (now - lastSend < 33) return;
      lastSend = now;
      send({ t: 'input', frame: pendingInput });
      pendingInput = null;
    },
    sendPose(pose) {
      const now = performance.now();
      if (now - lastPose < 50) return;
      lastPose = now;
      send({ t: 'pose', pose });
    },
    switchMode(mode) {
      send({ t: 'switch', mode });
    },
    sendChat(text) {
      send({ t: 'chat', text });
    },
    close() {
      ws.close();
    },
  };
}
