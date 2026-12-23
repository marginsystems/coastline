import { clamp } from '../../sim/math.ts';
import type { WorldEventMarker } from '../../sim/world-events.ts';
import { compassBearing } from '../sim-events.ts';

export type WorldEventHudTone = 'announce' | 'active' | 'capturing' | 'contested' | 'stalled';

export interface WorldEventHudView {
  readonly visible: boolean;
  readonly tone: WorldEventHudTone;
  readonly kicker: string;
  readonly title: string;
  readonly statusText: string;
  readonly distanceText: string;
  readonly timerText: string;
  readonly progressPct: number;
}

const HIDDEN_VIEW: WorldEventHudView = {
  visible: false,
  tone: 'active',
  kicker: '',
  title: '',
  statusText: '',
  distanceText: '',
  timerText: '',
  progressPct: 0,
};

export function formatWorldEventDistance(metres: number): string {
  const safe = Number.isFinite(metres) && metres > 0 ? metres : 0;
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(1)}km`;
  }
  return `${Math.round(safe)}m`;
}

export function formatWorldEventTimer(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatWorldEventHud(
  marker: WorldEventMarker | null,
  playerX: number,
  playerZ: number,
): WorldEventHudView {
  if (!marker || marker.phase === 'cooldown' || marker.phase === 'resolved') {
    return HIDDEN_VIEW;
  }

  const dx = Number.isFinite(marker.x - playerX) ? marker.x - playerX : 0;
  const dz = Number.isFinite(marker.z - playerZ) ? marker.z - playerZ : 0;
  const dist = Math.hypot(dx, dz);
  const distanceText = dist >= 1 ? `${formatWorldEventDistance(dist)} ${compassBearing(dx, dz)}` : formatWorldEventDistance(dist);
  const timerText = formatWorldEventTimer(marker.timeRemaining);
  const title = marker.title.trim().toUpperCase();

  if (marker.phase === 'announce') {
    const cleanSub = (marker.subtitle ?? '').trim().toUpperCase();
    const statusText = cleanSub.length > 0
      ? `INCOMING · ${cleanSub}`
      : 'INCOMING · HEAD TO MARKER';
    return {
      visible: true,
      tone: 'announce',
      kicker: 'WORLD EVENT INCOMING',
      title,
      statusText,
      distanceText,
      timerText,
      progressPct: 0,
    };
  }

  if (marker.kind === 'armored-convoy') {
    const hpPct = Math.round(clamp(Number.isFinite(marker.convoyHpRatio) ? marker.convoyHpRatio : 0, 0, 1) * 100);
    if (marker.convoyStalled) {
      return {
        visible: true,
        tone: 'stalled',
        kicker: 'CONVOY EMP STALLED',
        title,
        statusText: `ARMOR ${hpPct}% · STRIKE TARGET`,
        distanceText,
        timerText,
        progressPct: hpPct,
      };
    }
    const inRange = dist <= marker.radius;
    return {
      visible: true,
      tone: 'active',
      kicker: 'ARMORED TARGET',
      title,
      statusText: inRange ? `ARMOR ${hpPct}% · IN INTERCEPT RANGE` : `ARMOR ${hpPct}% · INTERCEPT ON PCH`,
      distanceText,
      timerText,
      progressPct: hpPct,
    };
  }

  const pct = Math.round(clamp(Number.isFinite(marker.progress) ? marker.progress : 0, 0, 1) * 100);
  const inside = dist <= marker.radius;

  if (marker.kind === 'king-of-the-pier') {
    if (marker.contested) {
      return {
        visible: true,
        tone: 'contested',
        kicker: 'ZONE CONTESTED',
        title,
        statusText: `CLEAR RIVALS · ${pct}%`,
        distanceText,
        timerText,
        progressPct: pct,
      };
    }
    if (inside) {
      return {
        visible: true,
        tone: 'capturing',
        kicker: 'CAPTURING PIER',
        title,
        statusText: `HOLDING ZONE · ${pct}%`,
        distanceText,
        timerText,
        progressPct: pct,
      };
    }
    return {
      visible: true,
      tone: 'active',
      kicker: 'WORLD EVENT',
      title,
      statusText: pct > 0 ? `RETURN TO PIER · ${pct}%` : 'CLAIM MALIBU PIER',
      distanceText,
      timerText,
      progressPct: pct,
    };
  }

  if (marker.contested) {
    return {
      visible: true,
      tone: 'contested',
      kicker: 'VAULT CONTESTED',
      title,
      statusText: `CLEAR AMBUSH · ${pct}%`,
      distanceText,
      timerText,
      progressPct: pct,
    };
  }
  if (inside) {
    return {
      visible: true,
      tone: 'capturing',
      kicker: 'CRACKING VAULT',
      title,
      statusText: `BREACHING SAFE · ${pct}%`,
      distanceText,
      timerText,
      progressPct: pct,
    };
  }
  return {
    visible: true,
    tone: 'active',
    kicker: 'WORLD EVENT',
    title,
    statusText: pct > 0 ? `RETURN TO VAULT · ${pct}%` : 'REACH VAULT & CRACK SAFE',
    distanceText,
    timerText,
    progressPct: pct,
  };
}
