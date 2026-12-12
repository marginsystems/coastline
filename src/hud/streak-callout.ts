export const STREAK_CALLOUT = {
  minStreak: 2,
  tripleStreak: 3,
  rampageStreak: 4,
  unstoppableStreak: 5,
  longshotMetres: 45,
  showSeconds: 2.15,
} as const;

export type StreakTier = 'double' | 'triple' | 'rampage' | 'unstoppable' | 'drift' | 'elim';

export interface StreakBadge {
  readonly title: string;
  readonly sub: string;
  readonly tier: StreakTier;
}

export function streakCalloutFor(streak: number): StreakBadge | null {
  if (streak < STREAK_CALLOUT.minStreak) return null;
  if (streak >= STREAK_CALLOUT.unstoppableStreak) {
    return { title: 'UNSTOPPABLE', sub: `${streak}× ELIMINATION STREAK`, tier: 'unstoppable' };
  }
  if (streak >= STREAK_CALLOUT.rampageStreak) {
    return { title: 'RAMPAGE', sub: `${streak}× ELIMINATION STREAK`, tier: 'rampage' };
  }
  if (streak >= STREAK_CALLOUT.tripleStreak) {
    return { title: 'TRIPLE ELIMINATION', sub: `${streak}× STREAK`, tier: 'triple' };
  }
  return { title: 'DOUBLE ELIMINATION', sub: `${streak}× STREAK`, tier: 'double' };
}

export function killConfirmBadge(victimName: string, weapon: string, distanceMetres?: number): StreakBadge {
  const cleanDist = distanceMetres !== undefined && Number.isFinite(distanceMetres) && distanceMetres > 0
    ? Math.round(distanceMetres)
    : null;
  if (cleanDist !== null && cleanDist >= STREAK_CALLOUT.longshotMetres) {
    return {
      title: `LONGSHOT · ${cleanDist}M`,
      sub: `${victimName.toUpperCase()}  ·  ${weapon.toUpperCase()}`,
      tier: 'elim',
    };
  }
  const distTag = cleanDist !== null && cleanDist >= 15 ? `  ·  ${cleanDist}M` : '';
  return {
    title: weapon.toLowerCase().includes('sniper') ? 'MARKSMAN TAKEDOWN' : 'ELIMINATED',
    sub: `${victimName.toUpperCase()}  ·  ${weapon.toUpperCase()}${distTag}`,
    tier: 'elim',
  };
}

export interface StreakCallout {
  trigger(streak: number): StreakBadge | null;
  show(badge: StreakBadge): void;
  update(dt: number): void;
}

export function createStreakCallout(root: HTMLElement): StreakCallout {
  const banner = document.createElement('div');
  banner.className = 'of-streak-banner';
  const titleEl = document.createElement('span');
  titleEl.className = 'of-streak-title';
  const subEl = document.createElement('span');
  subEl.className = 'of-streak-sub';
  banner.append(titleEl, subEl);
  root.append(banner);

  let remaining = 0;

  const showBadge = (badge: StreakBadge): void => {
    titleEl.textContent = badge.title;
    subEl.textContent = badge.sub;
    banner.dataset['tier'] = badge.tier;
    banner.classList.add('show');
    remaining = STREAK_CALLOUT.showSeconds;
  };

  return {
    trigger(streak) {
      const badge = streakCalloutFor(streak);
      if (!badge) return null;
      showBadge(badge);
      return badge;
    },
    show: showBadge,
    update(dt) {
      if (remaining <= 0) return;
      remaining -= dt;
      if (remaining <= 0) banner.classList.remove('show');
    },
  };
}
