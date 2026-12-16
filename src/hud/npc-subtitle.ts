import { clamp } from '../../sim/math.ts';
import type { SpeechCue } from '../audio/npc-voices.ts';

export const SUBTITLE = {
  minDuration: 2.2,
  extraHold: 0.65,
  maxChars: 96,
} as const;

export function formatSubtitleText(text: string): string {
  const clean = text.trim();
  if (clean.length <= SUBTITLE.maxChars) return clean;
  return clean.slice(0, SUBTITLE.maxChars - 1).trimEnd() + '…';
}

export interface NpcSubtitleHud {
  show(cue: SpeechCue): void;
  step(dt: number): void;
  dispose(): void;
}

export function createNpcSubtitleHud(parent: HTMLElement): NpcSubtitleHud {
  const el = document.createElement('div');
  el.className = 'npc-subtitle';
  el.setAttribute('aria-live', 'polite');

  const badge = document.createElement('span');
  badge.className = 'npc-subtitle-speaker';

  const line = document.createElement('span');
  line.className = 'npc-subtitle-line';

  el.append(badge, line);
  parent.appendChild(el);

  let remaining = 0;

  return {
    show(cue) {
      badge.textContent = cue.speaker;
      line.textContent = formatSubtitleText(cue.text);
      el.classList.toggle('is-dog', cue.isDog);
      el.classList.add('visible');
      remaining = Math.max(SUBTITLE.minDuration, cue.duration + SUBTITLE.extraHold);
    },
    step(dt) {
      if (remaining <= 0) return;
      remaining = Math.max(0, remaining - clamp(dt, 0, 0.25));
      if (remaining <= 0) el.classList.remove('visible');
    },
    dispose() {
      el.remove();
    },
  };
}
