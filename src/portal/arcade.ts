import { OWA_RT } from '../../net/owa-realtime.ts';
import { readStorage, writeStorage } from '../page.ts';
import { createGuest, type GuestTag } from './guest.ts';

export const ARCADE = {
  global: 'OWA',
  driftBoard: 'drift',
  ownHost: 'coastline.openwebarcade.com',
  msPerSecond: 1000,
} as const;

export type ArcadeUnit = 'pts' | 'ms';

export type SendScore = (value: number, unit: ArcadeUnit, board: string) => Promise<boolean> | void;

export interface ArcadeScores {
  drift(points: number): void;
  sprint(courseId: string, seconds: number): void;
}

function onOwnPage(root: object): boolean {
  const location: unknown = Reflect.get(root, 'location');
  if (Reflect.get(root, 'parent') !== root || typeof location !== 'object' || location === null) return false;
  const host: unknown = Reflect.get(location, 'hostname');
  return typeof host === 'string' && host.toLowerCase() === ARCADE.ownHost;
}

export function createDirectSender(guest: () => GuestTag, fetcher: typeof fetch = fetch): SendScore {
  return (value, unit, board) => {
    const { name, token } = guest();
    return fetcher(`${OWA_RT.siteOrigin}/api/scores`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: OWA_RT.gameSlug, score: value, unit, board, source: 'sdk', player_name: name, guest_token: token }),
    }).then(({ ok }) => ok, () => false);
  };
}

export function findScoreSender(root: object): SendScore | null {
  const owa: unknown = Reflect.get(root, ARCADE.global);
  if (typeof owa === 'object' && owa !== null) {
    const score: unknown = Reflect.get(owa, 'score');
    if (typeof score === 'function') return (value, unit, board) => void Reflect.apply(score, owa, [value, { unit, board }]);
  }
  return onOwnPage(root) ? createDirectSender(createGuest({ read: readStorage, write: writeStorage })) : null;
}

export function createArcadeScores(send: SendScore | null): ArcadeScores {
  const bests = new Map<string, number>();
  const beats = (value: number, unit: ArcadeUnit, board: string): boolean => {
    const best = bests.get(board);
    return best === undefined || (unit === 'ms' ? value < best : value > best);
  };
  const report = (raw: number, unit: ArcadeUnit, board: string): void => {
    const value = Math.round(raw);
    if (send === null || !(value > 0) || !beats(value, unit, board)) return;
    const keep = (): void => {
      if (beats(value, unit, board)) bests.set(board, value);
    };
    const reply = send(value, unit, board);
    if (reply instanceof Promise) void reply.then((saved) => { if (saved) keep(); });
    else keep();
  };
  return {
    drift: (points) => report(points, 'pts', ARCADE.driftBoard),
    sprint: (courseId, seconds) => report(seconds * ARCADE.msPerSecond, 'ms', courseId),
  };
}
