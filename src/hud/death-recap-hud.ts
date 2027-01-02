import type { KillCamPhase, KillCamState } from '../../sim/death-recap.ts';
import {
  DEATH_RECAP_UI,
  formatDeathRecapView,
  type DeathRecapAccentTone,
  type DeathRecapAttackerRowView,
  type DeathRecapMode,
} from './death-recap-format.ts';
import { keyless } from './touch-text.ts';
import '../styles/death-recap.css';

export interface DeathRecapHud {
  readonly element: HTMLElement;
  update(state: KillCamState, mode: DeathRecapMode): void;
  onRespawn(fn: () => void): void;
  reset(): void;
}

interface AttackerRowNodes {
  readonly root: HTMLDivElement;
  readonly nameEl: HTMLSpanElement;
  readonly tagEl: HTMLSpanElement;
  readonly damageEl: HTMLSpanElement;
  readonly shareEl: HTMLSpanElement;
  readonly weaponEl: HTMLSpanElement;
  readonly detailEl: HTMLSpanElement;
  readonly shieldSeg: HTMLElement;
  readonly hpSeg: HTMLElement;
  visible: boolean;
  lethal: boolean;
  name: string;
  tag: string;
  damage: string;
  share: string;
  weapon: string;
  detail: string;
  shieldWidth: string;
  hpWidth: string;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text.length > 0) el.textContent = text;
  return el;
}

function createAttackerRow(): AttackerRowNodes {
  const root = makeEl('div', 'death-recap-row');
  root.hidden = true;

  const head = makeEl('div', 'death-recap-row-head');
  const left = makeEl('div', 'death-recap-row-left');
  const nameEl = makeEl('span', 'death-recap-row-name');
  const tagEl = makeEl('span', 'death-recap-row-tag');
  left.append(nameEl, tagEl);

  const right = makeEl('div', 'death-recap-row-right');
  const damageEl = makeEl('span', 'death-recap-row-dmg');
  const shareEl = makeEl('span', 'death-recap-row-share');
  right.append(damageEl, shareEl);
  head.append(left, right);

  const sub = makeEl('div', 'death-recap-row-sub');
  const weaponEl = makeEl('span', 'death-recap-row-weapon');
  const detailEl = makeEl('span', 'death-recap-row-detail');
  sub.append(weaponEl, detailEl);

  const track = makeEl('div', 'death-recap-row-track');
  const shieldSeg = makeEl('i', 'death-recap-row-seg-sh');
  const hpSeg = makeEl('i', 'death-recap-row-seg-hp');
  track.append(shieldSeg, hpSeg);

  root.append(head, sub, track);

  return {
    root,
    nameEl,
    tagEl,
    damageEl,
    shareEl,
    weaponEl,
    detailEl,
    shieldSeg,
    hpSeg,
    visible: false,
    lethal: false,
    name: '',
    tag: '',
    damage: '',
    share: '',
    weapon: '',
    detail: '',
    shieldWidth: '',
    hpWidth: '',
  };
}

function syncAttackerRow(slot: AttackerRowNodes, data: DeathRecapAttackerRowView | undefined): void {
  if (!data) {
    if (slot.visible) {
      slot.visible = false;
      slot.root.hidden = true;
    }
    return;
  }

  if (!slot.visible) {
    slot.visible = true;
    slot.root.hidden = false;
  }
  if (slot.lethal !== data.lethal) {
    slot.lethal = data.lethal;
    slot.root.classList.toggle('lethal', data.lethal);
  }
  if (slot.name !== data.name) {
    slot.name = data.name;
    slot.nameEl.textContent = data.name;
  }
  if (slot.tag !== data.tag) {
    slot.tag = data.tag;
    slot.tagEl.textContent = data.tag;
  }
  if (slot.damage !== data.damageLabel) {
    slot.damage = data.damageLabel;
    slot.damageEl.textContent = data.damageLabel;
  }
  if (slot.share !== data.shareLabel) {
    slot.share = data.shareLabel;
    slot.shareEl.textContent = data.shareLabel;
  }
  if (slot.weapon !== data.weapon) {
    slot.weapon = data.weapon;
    slot.weaponEl.textContent = data.weapon;
  }
  if (slot.detail !== data.detailLabel) {
    slot.detail = data.detailLabel;
    slot.detailEl.textContent = data.detailLabel;
  }
  if (slot.shieldWidth !== data.shieldWidthPct) {
    slot.shieldWidth = data.shieldWidthPct;
    slot.shieldSeg.style.width = data.shieldWidthPct;
  }
  if (slot.hpWidth !== data.hpWidthPct) {
    slot.hpWidth = data.hpWidthPct;
    slot.hpSeg.style.width = data.hpWidthPct;
  }
}

export function createDeathRecapHud(root: HTMLElement): DeathRecapHud {
  const container = makeEl('div', 'death-recap-root');
  container.dataset['visible'] = 'false';
  container.dataset['phase'] = 'inactive';
  container.dataset['tone'] = 'crimson';
  container.dataset['letterbox'] = 'false';

  const vignette = makeEl('div', 'death-recap-vignette');
  const barTop = makeEl('div', 'death-recap-bar death-recap-bar-top');
  const barBottom = makeEl('div', 'death-recap-bar death-recap-bar-bottom');

  const card = makeEl('section', 'death-recap-card');

  const header = makeEl('div', 'death-recap-head');
  const statusPill = makeEl('div', 'death-recap-status');
  const statusDot = makeEl('i', 'death-recap-status-dot');
  const statusText = makeEl('span', 'death-recap-status-text');
  statusPill.append(statusDot, statusText);
  const totalDmgEl = makeEl('span', 'death-recap-total');
  header.append(statusPill, totalDmgEl);

  const hero = makeEl('div', 'death-recap-hero');
  const headlineEl = makeEl('div', 'death-recap-headline');
  const chips = makeEl('div', 'death-recap-chips');
  const badgeEl = makeEl('span', 'death-recap-chip death-recap-badge');
  const weaponEl = makeEl('span', 'death-recap-chip death-recap-weapon');
  const headshotEl = makeEl('span', 'death-recap-chip death-recap-headshot');
  const distanceEl = makeEl('span', 'death-recap-chip death-recap-distance');
  chips.append(badgeEl, weaponEl, headshotEl, distanceEl);
  hero.append(headlineEl, chips);

  const hitSplitEl = makeEl('div', 'death-recap-hitsplit');

  const breakdown = makeEl('div', 'death-recap-breakdown');
  const breakdownHead = makeEl('div', 'death-recap-breakdown-head');
  const breakdownTitle = makeEl('span', 'death-recap-breakdown-title', 'INCOMING DAMAGE');
  const overflowEl = makeEl('span', 'death-recap-overflow');
  breakdownHead.append(breakdownTitle, overflowEl);

  const list = makeEl('div', 'death-recap-rows');
  const rowSlots: AttackerRowNodes[] = [];
  for (let i = 0; i < DEATH_RECAP_UI.maxVisibleAttackers; i++) {
    const slot = createAttackerRow();
    rowSlots.push(slot);
    list.append(slot.root);
  }
  breakdown.append(breakdownHead, list);

  const footer = makeEl('div', 'death-recap-footer');
  const ctaBtn = makeEl('button', 'death-recap-cta');
  ctaBtn.type = 'button';
  ctaBtn.disabled = true;
  footer.append(ctaBtn);

  card.append(header, hero, hitSplitEl, breakdown, footer);
  container.append(vignette, barTop, barBottom, card);
  root.append(container);

  let respawnHandler: (() => void) | null = null;
  let lastVisible = false;
  let lastPhase: KillCamPhase = 'inactive';
  let lastTone: DeathRecapAccentTone = 'crimson';
  let lastLetterbox = false;
  let lastMode: DeathRecapMode = 'freeroam';
  let lastQuantizedRespawn = -1;
  let lastCanRespawn = false;
  let lastCapturedAt = Number.NaN;
  let lastKillerKey = '';
  let lastTotalDamage = -1;
  let lastTotalHits = -1;
  let lastHasKillerPos = false;

  let lastStatusText = '';
  let lastTotalDmgText = '';
  let lastHeadline = '';
  let lastBadge = '';
  let lastWeapon = '';
  let lastHeadshot = '';
  let lastDistance = '';
  let lastHitSplit = '';
  let lastOverflow = '';
  let lastCtaText = '';
  let lastCtaReady = false;

  ctaBtn.addEventListener('click', () => {
    if (!lastVisible) return;
    if (lastMode === 'freeroam' && !lastCanRespawn) return;
    if (respawnHandler) respawnHandler();
  });

  const hideAll = (): void => {
    if (lastVisible) {
      lastVisible = false;
      container.dataset['visible'] = 'false';
      container.classList.remove('show');
    }
    if (lastPhase !== 'inactive') {
      lastPhase = 'inactive';
      container.dataset['phase'] = 'inactive';
    }
    if (lastLetterbox) {
      lastLetterbox = false;
      container.dataset['letterbox'] = 'false';
    }
    if (lastCtaReady) {
      lastCtaReady = false;
      ctaBtn.classList.remove('ready');
      ctaBtn.disabled = true;
    }
    lastCanRespawn = false;
    lastQuantizedRespawn = -1;
    lastCapturedAt = Number.NaN;
    lastKillerKey = '';
    lastTotalDamage = -1;
    lastTotalHits = -1;
    lastHasKillerPos = false;
    for (let i = 0; i < rowSlots.length; i++) {
      const slot = rowSlots[i];
      if (slot) syncAttackerRow(slot, undefined);
    }
  };

  return {
    element: container,
    onRespawn(fn) {
      respawnHandler = fn;
    },
    reset() {
      hideAll();
    },
    update(state, mode) {
      const summary = state.summary;
      const isVisible = state.phase !== 'inactive' && summary !== null;
      if (!isVisible) {
        if (lastVisible) hideAll();
        return;
      }

      const cleanRemaining = Number.isFinite(state.respawnRemaining) && state.respawnRemaining > 0
        ? state.respawnRemaining
        : 0;
      const quantizedRespawn = mode === 'br'
        ? 0
        : cleanRemaining <= 0
          ? -1
          : Math.round(Math.max(DEATH_RECAP_UI.minDisplaySeconds, cleanRemaining) * 10);
      const hasKillerPos = summary.killerPos !== null;

      if (
        lastVisible
        && state.phase === lastPhase
        && mode === lastMode
        && quantizedRespawn === lastQuantizedRespawn
        && state.canManualRespawn === lastCanRespawn
        && summary.capturedAt === lastCapturedAt
        && summary.killerKey === lastKillerKey
        && summary.totalDamageTaken === lastTotalDamage
        && summary.totalHits === lastTotalHits
        && hasKillerPos === lastHasKillerPos
      ) {
        return;
      }

      lastMode = mode;
      lastQuantizedRespawn = quantizedRespawn;
      lastCanRespawn = state.canManualRespawn;
      lastCapturedAt = summary.capturedAt;
      lastKillerKey = summary.killerKey;
      lastTotalDamage = summary.totalDamageTaken;
      lastTotalHits = summary.totalHits;
      lastHasKillerPos = hasKillerPos;

      const view = formatDeathRecapView(state, mode);

      if (!lastVisible) {
        lastVisible = true;
        container.dataset['visible'] = 'true';
        container.classList.add('show');
      }
      if (view.phase !== lastPhase) {
        lastPhase = view.phase;
        container.dataset['phase'] = view.phase;
      }
      if (view.accentTone !== lastTone) {
        lastTone = view.accentTone;
        container.dataset['tone'] = view.accentTone;
      }
      if (view.letterboxActive !== lastLetterbox) {
        lastLetterbox = view.letterboxActive;
        container.dataset['letterbox'] = view.letterboxActive ? 'true' : 'false';
      }

      if (view.killCamStatus !== lastStatusText) {
        lastStatusText = view.killCamStatus;
        statusText.textContent = view.killCamStatus;
      }
      if (view.totalDamageLabel !== lastTotalDmgText) {
        lastTotalDmgText = view.totalDamageLabel;
        totalDmgEl.textContent = view.totalDamageLabel;
      }
      if (view.headline !== lastHeadline) {
        lastHeadline = view.headline;
        headlineEl.textContent = view.headline;
      }
      if (view.killerBadge !== lastBadge) {
        lastBadge = view.killerBadge;
        badgeEl.textContent = view.killerBadge;
      }
      if (view.weaponTag !== lastWeapon) {
        lastWeapon = view.weaponTag;
        weaponEl.textContent = view.weaponTag;
      }
      if (view.headshotPill !== lastHeadshot) {
        lastHeadshot = view.headshotPill;
        headshotEl.textContent = view.headshotPill;
      }
      if (view.distanceTag !== lastDistance) {
        lastDistance = view.distanceTag;
        distanceEl.textContent = view.distanceTag;
      }
      if (view.hitSplitLabel !== lastHitSplit) {
        lastHitSplit = view.hitSplitLabel;
        hitSplitEl.textContent = view.hitSplitLabel;
      }
      if (view.overflowLabel !== lastOverflow) {
        lastOverflow = view.overflowLabel;
        overflowEl.textContent = view.overflowLabel;
      }

      for (let i = 0; i < rowSlots.length; i++) {
        const slot = rowSlots[i];
        if (slot) syncAttackerRow(slot, view.attackers[i]);
      }

      if (view.respawnCta !== lastCtaText) {
        lastCtaText = view.respawnCta;
        ctaBtn.textContent = keyless(view.respawnCta);
      }

      const ctaReady = mode === 'br' || view.canManualRespawn;
      if (ctaReady !== lastCtaReady) {
        lastCtaReady = ctaReady;
        ctaBtn.classList.toggle('ready', ctaReady);
        ctaBtn.disabled = !ctaReady;
      }
    },
  };
}
