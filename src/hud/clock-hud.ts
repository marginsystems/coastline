import { formatWorldClock, type DayPhase, type WorldTime } from '../../sim/world/world-clock.ts';

export const CLOCK_HUD = {
  inspectDistanceMetres: 22,
} as const;

export interface NearbyCitizenHudInfo {
  readonly name: string;
  readonly activity: string;
  readonly moodTag: 'calm' | 'tired' | 'stressed' | 'aggressive';
  readonly energy: number;
  readonly stress: number;
  readonly aggression: number;
  readonly delayMinutes: number;
}

export interface ClockHud {
  readonly element: HTMLDivElement;
  update(time: WorldTime, activeCount: number, nearby: NearbyCitizenHudInfo | null): void;
  dispose(): void;
}

const PHASE_LABELS: Record<DayPhase, string> = {
  dawn: 'DAWN',
  day: 'DAY',
  dusk: 'DUSK',
  night: 'NIGHT',
};

export function formatCitizenDelay(delayMinutes: number): string {
  const rounded = Math.round(delayMinutes);
  if (rounded < 2) return 'ON TIME';
  if (rounded < 60) return `+${rounded}m LATE`;
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  return mins > 0 ? `+${hours}h ${mins}m LATE` : `+${hours}h LATE`;
}

export function formatPhaseLabel(phase: DayPhase): string {
  return PHASE_LABELS[phase];
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function makeMoodBar(label: string, kind: string): { readonly row: HTMLDivElement; readonly fill: HTMLSpanElement } {
  const row = make('div', `citizen-mood-row citizen-mood-${kind}`);
  const title = make('span', 'citizen-mood-label', label);
  const track = make('span', 'citizen-mood-track');
  const fill = make('span', 'citizen-mood-fill');
  track.append(fill);
  row.append(title, track);
  return { row, fill };
}

export function createClockHud(root: HTMLElement): ClockHud {
  const element = make('div', 'world-clock-wrap');
  const pill = make('div', 'world-clock-pill');
  const dot = make('span', 'world-clock-dot');
  const timeText = make('span', 'world-clock-time', 'Mon 07:50');
  const phaseText = make('span', 'world-clock-phase', 'DAY');
  const activeText = make('span', 'world-clock-active', '0 NEAR');
  pill.append(dot, timeText, phaseText, activeText);

  const card = make('div', 'citizen-mood-card hidden');
  const cardHead = make('div', 'citizen-mood-head');
  const cardName = make('span', 'citizen-mood-name');
  const cardTag = make('span', 'citizen-mood-tag');
  cardHead.append(cardName, cardTag);
  const cardSub = make('div', 'citizen-mood-sub');
  const bars = make('div', 'citizen-mood-bars');
  const energyBar = makeMoodBar('ENG', 'energy');
  const stressBar = makeMoodBar('STR', 'stress');
  const aggroBar = makeMoodBar('AGG', 'aggression');
  bars.append(energyBar.row, stressBar.row, aggroBar.row);
  card.append(cardHead, cardSub, bars);

  element.append(pill, card);
  root.append(element);

  let lastClock = '';
  let lastPhase: DayPhase | '' = '';
  let lastActive = -1;
  let lastCardKey = '';

  const pct = (value: number): string => `${Math.round(Math.max(0, Math.min(100, value)))}%`;

  return {
    element,
    update(time, activeCount, nearby) {
      const formatted = formatWorldClock(time);
      if (formatted !== lastClock) {
        lastClock = formatted;
        timeText.textContent = formatted;
      }
      if (time.phase !== lastPhase) {
        lastPhase = time.phase;
        pill.dataset['phase'] = time.phase;
        phaseText.textContent = formatPhaseLabel(time.phase);
      }
      const clampedActive = Math.max(0, Math.round(activeCount));
      if (clampedActive !== lastActive) {
        lastActive = clampedActive;
        activeText.textContent = `${clampedActive} LIVE`;
      }
      if (!nearby) {
        if (lastCardKey !== '') {
          lastCardKey = '';
          card.classList.add('hidden');
        }
        return;
      }
      const nextKey = `${nearby.name}|${nearby.activity}|${nearby.moodTag}|${Math.round(nearby.energy)}|${Math.round(nearby.stress)}|${Math.round(nearby.aggression)}|${Math.round(nearby.delayMinutes)}`;
      if (nextKey === lastCardKey) return;
      lastCardKey = nextKey;
      card.classList.remove('hidden');
      card.dataset['mood'] = nearby.moodTag;
      cardName.textContent = nearby.name;
      cardTag.textContent = nearby.moodTag.toUpperCase();
      const delayLabel = formatCitizenDelay(nearby.delayMinutes);
      cardSub.textContent = delayLabel === 'ON TIME' ? nearby.activity : `${nearby.activity} · ${delayLabel}`;
      energyBar.fill.style.width = pct(nearby.energy);
      stressBar.fill.style.width = pct(nearby.stress);
      aggroBar.fill.style.width = pct(nearby.aggression);
    },
    dispose() {
      element.remove();
    },
  };
}
