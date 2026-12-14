export const RECONNECT = {
  firstDelayMs: 350,
  growth: 2,
  maxDelayMs: 30_000,
  busyDelayMs: 10_000,
  jitter: 0.5,
  stableMs: 15_000,
  ticketReuseMs: 240_000,
} as const;

export const CLOSE = {
  protocol: 4400,
  badTicket: 4401,
  expired: 4403,
  replaced: 4409,
  version: 4426,
  rate: 4429,
  full: 4503,
  unknown: 1006,
} as const;

export type DropVerdict = 'stop' | 'retry' | 'renew' | 'wait';

export function judgeDrop(code: number): DropVerdict {
  if (code === CLOSE.replaced || code === CLOSE.version || code === CLOSE.protocol) return 'stop';
  if (code === CLOSE.badTicket || code === CLOSE.expired) return 'renew';
  return code === CLOSE.rate || code === CLOSE.full ? 'wait' : 'retry';
}

export function reconnectDelayMs(attempt: number, verdict: DropVerdict, random: number): number {
  const floor = verdict === 'wait' ? RECONNECT.busyDelayMs : RECONNECT.firstDelayMs;
  const full = Math.min(RECONNECT.maxDelayMs, floor * RECONNECT.growth ** attempt);
  return Math.round(full * (1 - RECONNECT.jitter * random));
}

export interface TicketCache<T> {
  get(): Promise<T | null>;
  forget(): void;
}

export function createTicketCache<T>(issue: () => Promise<T | null>, now: () => number): TicketCache<T> {
  let held: { readonly ticket: T; readonly at: number } | null = null;
  let pending: Promise<T | null> | null = null;
  const request = async (): Promise<T | null> => {
    const at = now();
    try {
      const ticket = await issue();
      held = ticket ? { ticket, at } : null;
      return ticket;
    } finally {
      pending = null;
    }
  };
  return {
    async get() {
      if (pending) return pending;
      if (held && now() - held.at < RECONNECT.ticketReuseMs) return held.ticket;
      pending = request();
      return pending;
    },
    forget() {
      held = null;
    },
  };
}
