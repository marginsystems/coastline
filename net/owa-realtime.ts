export const OWA_RT = {
  version: 1,
  siteOrigin: 'https://openwebarcade.com',
  gameSlug: 'coastline',
  world: 'malibu',
  ticketTimeoutMs: 8000,
  sendEveryMs: 60,
  stateLen: 10,
} as const;

export interface OwaSession {
  readonly server: string;
  readonly ticket: string;
}

export interface OwaRemotePlayer {
  readonly id: string;
  readonly numericId: number;
  readonly name: string;
  paint: string;
  state: number[];
}

export interface OwaRealtimeClient {
  readonly connected: boolean;
  readonly selfId: string | null;
  readonly remotes: ReadonlyMap<string, OwaRemotePlayer>;
  sendState(state: readonly number[], paint: string): void;
  close(): void;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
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

export async function findOwaSession(): Promise<OwaSession | null> {
  const shim = readOwaShim();
  if (shim) {
    const reply = await shim().catch(() => null);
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
      body: JSON.stringify({ game: OWA_RT.gameSlug }),
      signal: AbortSignal.timeout(OWA_RT.ticketTimeoutMs),
    });
    if (!res.ok) return null;
    return isValidSession(await res.json());
  } catch {
    return null;
  }
}

function readPaint(profile: unknown): string {
  if (!isRecord(profile)) return 'cobalt';
  const p = profile['paint'];
  return typeof p === 'string' && p.length > 0 && p.length <= 24 ? p : 'cobalt';
}

function readNums(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out: number[] = [];
  for (const v of raw) {
    out.push(typeof v === 'number' && Number.isFinite(v) ? v : 0);
  }
  return out;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function connectOwaRealtime(
  session: OwaSession,
  initialPaint: string,
  hooks: {
    onState(state: 'connecting' | 'online' | 'offline'): void;
    onWelcome?(slotIndex: number): void;
    onCount?(totalHumans: number): void;
  },
): OwaRealtimeClient {
  let connected = false;
  let selfId: string | null = null;
  let nextSeq = 1;
  let lastSent = 0;
  let lastPaint = initialPaint;
  const remotes = new Map<string, OwaRemotePlayer>();

  const ws = new WebSocket(session.server);
  const send = (payload: Record<string, unknown>): void => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  };

  const addPlayer = (raw: unknown): void => {
    if (!isRecord(raw)) return;
    const id = raw['id'];
    const name = raw['name'];
    if (typeof id !== 'string' || typeof name !== 'string' || id === selfId) return;
    remotes.set(id, {
      id,
      numericId: 6000 + nextSeq++,
      name: name.slice(0, 24) || 'Driver',
      paint: readPaint(raw['profile']),
      state: readNums(raw['state']),
    });
  };

  ws.addEventListener('open', () => {
    send({ t: 'hello', v: OWA_RT.version, ticket: session.ticket, world: OWA_RT.world, profile: { paint: initialPaint } });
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
    const t = msg['t'];
    if (t === 'welcome') {
      selfId = typeof msg['id'] === 'string' ? msg['id'] : null;
      connected = true;
      remotes.clear();
      const list = msg['players'];
      if (Array.isArray(list)) {
        for (const p of list) addPlayer(p);
      }
      hooks.onState('online');
      hooks.onCount?.(remotes.size + 1);
      hooks.onWelcome?.(10 + remotes.size);
    } else if (t === 'join') {
      addPlayer(msg['player']);
      hooks.onCount?.(remotes.size + 1);
    } else if (t === 'leave' && typeof msg['id'] === 'string') {
      remotes.delete(msg['id']);
      hooks.onCount?.(remotes.size + 1);
    } else if (t === 'profile' && typeof msg['id'] === 'string') {
      const r = remotes.get(msg['id']);
      if (r) r.paint = readPaint(msg['profile']);
    } else if (t === 'snap' && Array.isArray(msg['players'])) {
      for (const row of msg['players']) {
        if (!Array.isArray(row) || typeof row[0] !== 'string') continue;
        const r = remotes.get(row[0]);
        if (!r) continue;
        r.state = readNums(row.slice(1));
      }
    }
  });

  ws.addEventListener('close', () => {
    connected = false;
    remotes.clear();
    hooks.onState('offline');
  });

  ws.addEventListener('error', () => {
    connected = false;
    remotes.clear();
    hooks.onState('offline');
  });

  return {
    get connected() { return connected; },
    get selfId() { return selfId; },
    remotes,
    sendState(state, paint) {
      if (!connected) return;
      const now = performance.now();
      if (paint !== lastPaint) {
        lastPaint = paint;
        send({ t: 'profile', profile: { paint } });
      }
      if (now - lastSent < OWA_RT.sendEveryMs) return;
      lastSent = now;
      send({ t: 'state', s: state.slice(0, OWA_RT.stateLen).map(round2) });
    },
    close() {
      connected = false;
      ws.close();
    },
  };
}
