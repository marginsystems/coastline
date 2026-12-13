import type { WorldEventMarker } from '../../sim/world-events.ts';
import { formatWorldEventHud, type WorldEventHudTone } from './world-events-format.ts';
import '../styles/world-events.css';

export interface WorldEventsHud {
  readonly element: HTMLElement;
  update(marker: WorldEventMarker | null, playerX: number, playerZ: number): void;
  reset(): void;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  return el;
}

export function createWorldEventsHud(root: HTMLElement): WorldEventsHud {
  const element = makeEl('div', 'world-event-hud');
  element.dataset['tone'] = 'active';
  element.dataset['visible'] = 'false';

  const head = makeEl('div', 'world-event-head');
  const lead = makeEl('span', 'world-event-lead');
  const dot = makeEl('span', 'world-event-dot');
  const kickerEl = makeEl('span', 'world-event-kicker');
  lead.append(dot, kickerEl);

  const meta = makeEl('span', 'world-event-meta');
  const distEl = makeEl('span', 'world-event-dist');
  const timerEl = makeEl('span', 'world-event-timer');
  meta.append(distEl, timerEl);
  head.append(lead, meta);

  const body = makeEl('div', 'world-event-body');
  const titleEl = makeEl('span', 'world-event-title');
  const statusEl = makeEl('span', 'world-event-status');
  body.append(titleEl, statusEl);

  const track = makeEl('div', 'world-event-track');
  const fill = makeEl('i', 'world-event-fill');
  track.append(fill);

  element.append(head, body, track);
  root.append(element);

  let lastVisible = false;
  let lastTone: WorldEventHudTone = 'active';
  let lastKicker = '';
  let lastTitle = '';
  let lastStatus = '';
  let lastDist = '';
  let lastTimer = '';
  let lastFillTransform = 'scaleX(0.000)';
  let lastShowTrack = false;

  const applyHidden = (): void => {
    if (lastVisible) {
      lastVisible = false;
      element.classList.remove('show');
      element.dataset['visible'] = 'false';
    }
    if (lastShowTrack) {
      lastShowTrack = false;
      track.classList.remove('active');
    }
    if (lastFillTransform !== 'scaleX(0.000)') {
      lastFillTransform = 'scaleX(0.000)';
      fill.style.transform = lastFillTransform;
    }
  };

  return {
    element,
    update(marker, playerX, playerZ) {
      const view = formatWorldEventHud(marker, playerX, playerZ);
      if (!view.visible) {
        applyHidden();
        return;
      }

      if (!lastVisible) {
        lastVisible = true;
        element.classList.add('show');
        element.dataset['visible'] = 'true';
      }

      if (view.tone !== lastTone) {
        lastTone = view.tone;
        element.dataset['tone'] = view.tone;
      }

      if (view.kicker !== lastKicker) {
        lastKicker = view.kicker;
        kickerEl.textContent = view.kicker;
      }

      if (view.title !== lastTitle) {
        lastTitle = view.title;
        titleEl.textContent = view.title;
      }

      if (view.statusText !== lastStatus) {
        lastStatus = view.statusText;
        statusEl.textContent = view.statusText;
      }

      if (view.distanceText !== lastDist) {
        lastDist = view.distanceText;
        distEl.textContent = view.distanceText;
      }

      if (view.timerText !== lastTimer) {
        lastTimer = view.timerText;
        timerEl.textContent = view.timerText;
      }

      const showTrack = view.tone !== 'announce';
      if (showTrack !== lastShowTrack) {
        lastShowTrack = showTrack;
        track.classList.toggle('active', showTrack);
      }

      const ratio = Math.min(1, Math.max(0, view.progressPct / 100));
      const nextTransform = `scaleX(${ratio.toFixed(3)})`;
      if (nextTransform !== lastFillTransform) {
        lastFillTransform = nextTransform;
        fill.style.transform = nextTransform;
      }
    },
    reset() {
      applyHidden();
      if (lastTone !== 'active') {
        lastTone = 'active';
        element.dataset['tone'] = 'active';
      }
      if (lastKicker !== '') {
        lastKicker = '';
        kickerEl.textContent = '';
      }
      if (lastTitle !== '') {
        lastTitle = '';
        titleEl.textContent = '';
      }
      if (lastStatus !== '') {
        lastStatus = '';
        statusEl.textContent = '';
      }
      if (lastDist !== '') {
        lastDist = '';
        distEl.textContent = '';
      }
      if (lastTimer !== '') {
        lastTimer = '';
        timerEl.textContent = '';
      }
    },
  };
}
