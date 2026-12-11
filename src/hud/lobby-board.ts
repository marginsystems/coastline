import { PVP_RULES } from '../multiplayer-pvp.ts';
import type { RemoteActorView } from '../net-session.ts';

export const LOBBY_BOARD = {
  mostWantedKills: PVP_RULES.mostWantedKills,
  maxRows: 16,
} as const;

export interface LobbySelfView {
  readonly name: string;
  readonly kills: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly cash: number;
  readonly bounties: number;
  readonly driving: boolean;
  readonly paint: string;
  readonly bestSprintSeconds?: number | null;
  readonly bestJumpMetres?: number;
  readonly bestSpeedKmh?: number;
  readonly bestDriftZoneScore?: number;
}

export interface LobbyRow {
  readonly name: string;
  readonly kills: number;
  readonly driving: boolean;
  readonly distanceMetres: number;
  readonly isSelf: boolean;
  readonly mostWanted: boolean;
  readonly paint: string;
}

export interface LobbyBoard {
  readonly open: boolean;
  toggle(): boolean;
  close(): void;
  update(online: boolean, self: LobbySelfView, remotes: readonly RemoteActorView[], focusX: number, focusZ: number): void;
}

export function buildLobbyRows(
  self: LobbySelfView,
  remotes: readonly RemoteActorView[],
  focusX: number,
  focusZ: number,
): LobbyRow[] {
  const rows: LobbyRow[] = [
    {
      name: self.name,
      kills: self.kills,
      driving: self.driving,
      distanceMetres: 0,
      isSelf: true,
      mostWanted: self.kills >= LOBBY_BOARD.mostWantedKills,
      paint: self.paint,
    },
  ];
  for (const r of remotes) {
    rows.push({
      name: r.name,
      kills: r.kills,
      driving: r.driving,
      distanceMetres: Math.round(Math.hypot(r.player.x - focusX, r.player.z - focusZ)),
      isSelf: false,
      mostWanted: r.kills >= LOBBY_BOARD.mostWantedKills,
      paint: r.paint,
    });
  }
  rows.sort((a, b) => b.kills - a.kills || (a.isSelf ? -1 : b.isSelf ? 1 : a.distanceMetres - b.distanceMetres));
  const shownRemotes = new Set(rows.filter((r) => !r.isSelf).slice(0, LOBBY_BOARD.maxRows - 1));
  return rows.filter((r) => r.isSelf || shownRemotes.has(r));
}

export function formatLobbyFooter(self: LobbySelfView): string {
  const parts = [
    `$${self.cash.toLocaleString('en-US')}`,
    `STREAK ${self.streak}× (BEST ${self.bestStreak}×)`,
    `BOUNTIES ${self.bounties}`,
  ];
  if (self.bestSprintSeconds !== undefined && self.bestSprintSeconds !== null) {
    parts.push(`SPRINT PB ${self.bestSprintSeconds.toFixed(1)}s`);
  }
  if (self.bestJumpMetres && self.bestJumpMetres > 0) {
    parts.push(`JUMP ${self.bestJumpMetres}m`);
  }
  if (self.bestSpeedKmh && self.bestSpeedKmh > 0) {
    parts.push(`TRAP ${self.bestSpeedKmh} KM/H`);
  }
  if (self.bestDriftZoneScore && self.bestDriftZoneScore > 0) {
    parts.push(`DZ ${self.bestDriftZoneScore.toLocaleString('en-US')}`);
  }
  return parts.join('  ·  ');
}

export function createLobbyBoard(root: HTMLElement): LobbyBoard {
  const panel = document.createElement('section');
  panel.className = 'of-lobby-board';

  const head = document.createElement('div');
  head.className = 'of-lb-head';
  const title = document.createElement('span');
  title.className = 'of-lb-title';
  title.textContent = 'MALIBU LIVE';
  const badge = document.createElement('span');
  badge.className = 'of-lb-badge';
  head.append(title, badge);

  const list = document.createElement('div');
  list.className = 'of-lb-list';

  const foot = document.createElement('div');
  foot.className = 'of-lb-foot';

  panel.append(head, list, foot);
  root.append(panel);

  let isOpen = false;
  let lastKey = '';

  const setOpen = (next: boolean): void => {
    isOpen = next;
    panel.classList.toggle('show', isOpen);
  };

  return {
    get open() { return isOpen; },
    toggle() {
      setOpen(!isOpen);
      return isOpen;
    },
    close() {
      setOpen(false);
    },
    update(online, self, remotes, focusX, focusZ) {
      if (!isOpen) return;
      const rows = buildLobbyRows(self, remotes, focusX, focusZ);
      const footText = formatLobbyFooter(self);
      const nextKey = `${online ? 1 : 0}|${remotes.length}|${footText}|${rows.map((r) => `${r.name}:${r.kills}:${r.driving ? 1 : 0}:${r.distanceMetres}`).join(',')}`;
      if (nextKey === lastKey) return;
      lastKey = nextKey;

      badge.textContent = online ? `ONLINE · ${remotes.length + 1} IN MALIBU` : 'SOLO SESSION · [P] CLOSE';
      list.textContent = '';
      for (const row of rows) {
        const el = document.createElement('div');
        el.className = `of-lb-row${row.isSelf ? ' self' : ''}${row.mostWanted ? ' wanted' : ''}`;
        const nameEl = document.createElement('span');
        nameEl.className = 'of-lb-name';
        nameEl.textContent = row.mostWanted ? `${row.name} · MOST WANTED` : row.name;
        const modeEl = document.createElement('span');
        modeEl.className = 'of-lb-mode';
        modeEl.textContent = row.driving ? 'COUPE' : 'ON FOOT';
        const distEl = document.createElement('span');
        distEl.className = 'of-lb-dist';
        distEl.textContent = row.isSelf ? 'YOU' : `${row.distanceMetres}m`;
        const killsEl = document.createElement('span');
        killsEl.className = 'of-lb-kills';
        killsEl.textContent = `${row.kills}K`;
        el.append(nameEl, modeEl, distEl, killsEl);
        list.append(el);
      }
      foot.textContent = footText;
    },
  };
}
