import {
  CAREER_ACCOLADES,
  listCareerAccolades,
  rankInfoForRep,
  type AccoladeId,
  type AccoladeTier,
  type AccoladeUnlock,
  type CareerAccoladeView,
  type CareerAwardResult,
  type CareerRankInfo,
  type CareerState,
  type CareerTier,
} from '../../sim/career-rep.ts';

export const CAREER_HUD = {
  toastHoldSeconds: 4.2,
  milestoneCutoffSeconds: 0.75,
  maxQueueSize: 6,
  scalePrecision: 3,
} as const;

export interface CareerOverlay {
  readonly element: HTMLElement;
  showAward(result: CareerAwardResult): void;
  update(dt: number): void;
  clear(): void;
}

export interface CareerBoardSection {
  readonly element: HTMLElement;
  update(state: CareerState): void;
}

function formatWholeNumber(value: number): string {
  const clean = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
  return clean.toLocaleString('en-US');
}

function barScale(progress: number): string {
  const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  return `scaleX(${clamped.toFixed(CAREER_HUD.scalePrecision)})`;
}

function medalTagFor(tier: AccoladeTier): string {
  if (tier === 'gold') return 'GOLD';
  if (tier === 'silver') return 'SILVER';
  if (tier === 'bronze') return 'BRONZE';
  return '';
}

function compactMedalBadge(tier: AccoladeTier): string {
  if (tier === 'gold') return 'GLD';
  if (tier === 'silver') return 'SLV';
  if (tier === 'bronze') return 'BRZ';
  return '';
}

export function formatRankBadge(info: CareerRankInfo): string {
  return `RANK ${info.rank} · ${info.title.toUpperCase()}`;
}

export function formatRepGainLine(repGained: number, reason: string): string {
  const amount = formatWholeNumber(repGained);
  const cleanReason = reason.trim().toUpperCase();
  if (cleanReason.length === 0) return `+${amount} REP`;
  return `+${amount} REP · ${cleanReason}`;
}

export function formatRankProgress(info: CareerRankInfo): string {
  if (info.rank >= info.maxRank) {
    return `${formatWholeNumber(info.rep)} REP · MAX RANK`;
  }
  const intoRank = Math.max(0, info.rep - info.currentRankRep);
  const rankSpan = Math.max(1, info.nextRankRep - info.currentRankRep);
  return `${formatWholeNumber(intoRank)} / ${formatWholeNumber(rankSpan)} REP`;
}

export function formatAccoladeProgress(entry: CareerAccoladeView): string {
  const label = entry.metricLabel.trim();
  const valueText = formatWholeNumber(entry.value);
  if (label === '$') {
    if (entry.nextTarget === null) return `GOLD · $${valueText}`;
    return `$${valueText} / $${formatWholeNumber(entry.nextTarget)}`;
  }
  if (label.toLowerCase() === 'm') {
    if (entry.nextTarget === null) return `GOLD · ${valueText}m`;
    return `${valueText}m / ${formatWholeNumber(entry.nextTarget)}m`;
  }
  const upperLabel = label.toUpperCase();
  if (entry.nextTarget === null) {
    return upperLabel.length > 0 ? `GOLD · ${valueText} ${upperLabel}` : `GOLD · ${valueText}`;
  }
  const targetText = formatWholeNumber(entry.nextTarget);
  return upperLabel.length > 0 ? `${valueText} / ${targetText} ${upperLabel}` : `${valueText} / ${targetText}`;
}

export function formatAccoladeUnlockLine(unlocked: readonly AccoladeUnlock[]): string {
  const first = unlocked[0];
  if (!first) return '';
  const lead = `${first.name.toUpperCase()} · ${medalTagFor(first.tier)} (+${formatWholeNumber(first.bonusRep)})`;
  if (unlocked.length === 1) return lead;
  return `${lead}  +${unlocked.length - 1} MORE`;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function isMilestoneAward(result: CareerAwardResult): boolean {
  return result.rankedUp || result.unlockedAccolades.length > 0;
}

function awardPriority(result: CareerAwardResult): number {
  if (result.rankedUp) return 2;
  if (result.unlockedAccolades.length > 0) return 1;
  return 0;
}

export function enqueueCareerAward(
  queue: CareerAwardResult[],
  incoming: CareerAwardResult,
  maxSize: number = CAREER_HUD.maxQueueSize,
): boolean {
  if (maxSize <= 0) return false;
  if (queue.length < maxSize) {
    queue.push(incoming);
    return true;
  }
  const incomingPrio = awardPriority(incoming);
  let lowestIdx = 0;
  let lowestPrio = Number.POSITIVE_INFINITY;
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!item) continue;
    const prio = awardPriority(item);
    if (prio < lowestPrio) {
      lowestPrio = prio;
      lowestIdx = i;
    }
  }
  if (incomingPrio < lowestPrio) return false;
  queue.splice(lowestIdx, 1);
  queue.push(incoming);
  return true;
}

export function createCareerOverlay(root: HTMLElement): CareerOverlay {
  const toast = makeEl('div', 'career-rep-toast');
  toast.dataset['tier'] = 'rookie';

  const head = makeEl('div', 'career-rep-head');
  const badgeEl = makeEl('span', 'career-rep-badge');
  const tagEl = makeEl('span', 'career-rep-tag');
  head.append(badgeEl, tagEl);

  const gainEl = makeEl('div', 'career-rep-gain');

  const bar = makeEl('div', 'career-rep-bar');
  const barFill = makeEl('i', 'career-rep-bar-fill');
  bar.append(barFill);

  const meta = makeEl('div', 'career-rep-meta');
  const xpEl = makeEl('span', 'career-rep-xp');
  const accoladeEl = makeEl('span', 'career-rep-accolade');
  meta.append(xpEl, accoladeEl);

  toast.append(head, gainEl, bar, meta);
  root.append(toast);

  const queue: CareerAwardResult[] = [];
  let visible = false;
  let remaining = 0;
  let activeMilestone = false;

  let lastTier: CareerTier = 'rookie';
  let lastBadge = '';
  let lastTag = '';
  let lastGain = '';
  let lastXp = '';
  let lastAccolade = '';
  let lastBarScale = '';
  let lastRankUp = false;
  let lastAccoladeHighlight = false;

  const present = (result: CareerAwardResult): void => {
    const nextTier = result.rankInfo.tier;
    if (nextTier !== lastTier) {
      lastTier = nextTier;
      toast.dataset['tier'] = nextTier;
    }

    const nextBadge = formatRankBadge(result.rankInfo);
    if (nextBadge !== lastBadge) {
      lastBadge = nextBadge;
      badgeEl.textContent = nextBadge;
    }

    const nextTag = result.rankedUp ? `RANK UP · ${result.prevRank} → ${result.rankInfo.rank}` : '';
    if (nextTag !== lastTag) {
      lastTag = nextTag;
      tagEl.textContent = nextTag;
    }

    const nextGain = formatRepGainLine(result.repGained, result.reason);
    if (nextGain !== lastGain) {
      lastGain = nextGain;
      gainEl.textContent = nextGain;
    }

    const nextXp = formatRankProgress(result.rankInfo);
    if (nextXp !== lastXp) {
      lastXp = nextXp;
      xpEl.textContent = nextXp;
    }

    const nextAccolade = formatAccoladeUnlockLine(result.unlockedAccolades);
    if (nextAccolade !== lastAccolade) {
      lastAccolade = nextAccolade;
      accoladeEl.textContent = nextAccolade;
    }

    const nextScale = barScale(result.rankInfo.progress);
    if (nextScale !== lastBarScale) {
      lastBarScale = nextScale;
      barFill.style.transform = nextScale;
    }

    if (result.rankedUp !== lastRankUp) {
      lastRankUp = result.rankedUp;
      toast.classList.toggle('rank-up', result.rankedUp);
    }

    const hasAccolade = result.unlockedAccolades.length > 0;
    if (hasAccolade !== lastAccoladeHighlight) {
      lastAccoladeHighlight = hasAccolade;
      toast.classList.toggle('accolade-unlock', hasAccolade);
    }

    if (!visible) {
      visible = true;
      toast.classList.add('show');
    }
    activeMilestone = isMilestoneAward(result);
    remaining = CAREER_HUD.toastHoldSeconds;
  };

  const hide = (): void => {
    if (!visible) return;
    visible = false;
    activeMilestone = false;
    remaining = 0;
    toast.classList.remove('show');
    if (lastRankUp) {
      lastRankUp = false;
      toast.classList.remove('rank-up');
    }
    if (lastAccoladeHighlight) {
      lastAccoladeHighlight = false;
      toast.classList.remove('accolade-unlock');
    }
  };

  return {
    element: toast,
    showAward(result) {
      if (result.repGained <= 0 && !isMilestoneAward(result)) return;
      if (!visible) {
        present(result);
        return;
      }
      const incomingMilestone = isMilestoneAward(result);
      if (!activeMilestone && !incomingMilestone && queue.length === 0) {
        present(result);
        return;
      }
      if (!activeMilestone && incomingMilestone && remaining > CAREER_HUD.milestoneCutoffSeconds) {
        remaining = CAREER_HUD.milestoneCutoffSeconds;
      }
      enqueueCareerAward(queue, result, CAREER_HUD.maxQueueSize);
    },
    update(dt) {
      if (!visible || !Number.isFinite(dt) || dt <= 0) return;
      remaining -= dt;
      if (remaining > 0) return;
      const next = queue.shift();
      if (next) {
        present(next);
      } else {
        hide();
      }
    },
    clear() {
      queue.length = 0;
      hide();
    },
  };
}

interface AccoladePillDom {
  readonly id: AccoladeId;
  readonly root: HTMLDivElement;
  readonly medalEl: HTMLSpanElement;
  readonly progEl: HTMLSpanElement;
  readonly fillEl: HTMLElement;
  lastTier: AccoladeTier;
  lastProg: string;
  lastScale: string;
}

export function createCareerBoardSection(): CareerBoardSection {
  const section = makeEl('div', 'career-board-section');
  section.dataset['tier'] = 'rookie';

  const head = makeEl('div', 'career-board-head');
  const rankEl = makeEl('span', 'career-board-rank');
  const xpEl = makeEl('span', 'career-board-xp');
  head.append(rankEl, xpEl);

  const bar = makeEl('div', 'career-board-bar');
  const barFill = makeEl('i', 'career-board-bar-fill');
  bar.append(barFill);

  const grid = makeEl('div', 'career-accolade-grid');
  const pills: AccoladePillDom[] = [];
  for (const def of CAREER_ACCOLADES) {
    const pill = makeEl('div', 'career-accolade-pill');
    pill.dataset['accolade'] = def.id;
    pill.dataset['tier'] = 'none';

    const top = makeEl('div', 'career-accolade-top');
    const nameEl = makeEl('span', 'career-accolade-name', def.name.toUpperCase());
    const medalEl = makeEl('span', 'career-accolade-medal');
    top.append(nameEl, medalEl);

    const progEl = makeEl('span', 'career-accolade-prog');
    const track = makeEl('div', 'career-accolade-track');
    const fillEl = makeEl('i', 'career-accolade-fill');
    track.append(fillEl);

    pill.append(top, progEl, track);
    grid.append(pill);
    pills.push({
      id: def.id,
      root: pill,
      medalEl,
      progEl,
      fillEl,
      lastTier: 'none',
      lastProg: '',
      lastScale: '',
    });
  }

  section.append(head, bar, grid);

  let lastKey = '';
  let lastTier: CareerTier = 'rookie';
  let lastRankText = '';
  let lastXpText = '';
  let lastBarScale = '';

  return {
    element: section,
    update(state) {
      const info = rankInfoForRep(state.rep);
      const accolades = listCareerAccolades(state);
      const nextKey = `${info.rep}|${accolades.map((a) => `${a.tier}:${a.value}`).join(',')}`;
      if (nextKey === lastKey) return;
      lastKey = nextKey;

      if (info.tier !== lastTier) {
        lastTier = info.tier;
        section.dataset['tier'] = info.tier;
      }

      const nextRankText = formatRankBadge(info);
      if (nextRankText !== lastRankText) {
        lastRankText = nextRankText;
        rankEl.textContent = nextRankText;
      }

      const nextXpText = formatRankProgress(info);
      if (nextXpText !== lastXpText) {
        lastXpText = nextXpText;
        xpEl.textContent = nextXpText;
      }

      const nextBarScale = barScale(info.progress);
      if (nextBarScale !== lastBarScale) {
        lastBarScale = nextBarScale;
        barFill.style.transform = nextBarScale;
      }

      for (let i = 0; i < pills.length; i++) {
        const dom = pills[i];
        const entry = accolades[i];
        if (!dom || !entry) continue;
        if (entry.tier !== dom.lastTier) {
          dom.lastTier = entry.tier;
          dom.root.dataset['tier'] = entry.tier;
          dom.medalEl.textContent = compactMedalBadge(entry.tier);
        }
        const nextProg = formatAccoladeProgress(entry);
        if (nextProg !== dom.lastProg) {
          dom.lastProg = nextProg;
          dom.progEl.textContent = nextProg;
        }
        const nextScale = barScale(entry.progress);
        if (nextScale !== dom.lastScale) {
          dom.lastScale = nextScale;
          dom.fillEl.style.transform = nextScale;
        }
      }
    },
  };
}
