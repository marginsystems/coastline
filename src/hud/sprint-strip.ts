import { formatSprintClock } from '../../sim/sprint-ghost.ts';
import type { SprintProgress } from './sprint-progress.ts';
import { createSwapText } from './swap-text.ts';

function span(className: string): HTMLSpanElement {
  const node = document.createElement('span');
  node.className = className;
  return node;
}

export function createSprintStrip(root: HTMLElement) {
  const strip = document.createElement('div');
  strip.className = 'sprint-strip';
  const counter = createSwapText('sprint-counter');
  const track = span('sprint-track');
  const name = createSwapText('sprint-name');
  const approach = span('sprint-approach');
  const distance = span('sprint-distance');
  const hint = createSwapText('sprint-hint');
  const clock = span('sprint-clock');
  const target = createSwapText('sprint-target');
  approach.append(distance, hint.element);
  strip.append(counter.element, track, name.element, approach, clock, target.element);
  root.append(strip);

  let previous: SprintProgress | null = null;
  return {
    update(view: SprintProgress | null) {
      if (!view) {
        if (previous) strip.classList.remove('show');
        previous = null;
        return;
      }
      if (previous?.total !== view.total || previous.gate !== view.gate) {
        if (track.childElementCount !== view.total) {
          track.replaceChildren(...Array.from({ length: view.total }, () => document.createElement('i')));
        }
        for (let i = 0; i < view.total; i++) {
          const segment = track.children[i];
          segment?.classList.toggle('passed', i + 1 < view.gate);
          segment?.classList.toggle('current', i + 1 === view.gate);
        }
        counter.set(`SPRINT ${view.gate}/${view.total}`);
      }
      name.set(view.name);
      hint.set(view.hint);
      if (previous?.metres !== view.metres) distance.textContent = `${view.metres} m`;
      if (previous?.target !== view.target || previous.reference !== view.reference) {
        target.set(`${view.reference} ${formatSprintClock(view.target)}`);
      }
      const time = formatSprintClock(view.elapsed).slice(0, -1);
      if (clock.textContent !== time) clock.textContent = time;
      if (!previous) strip.classList.add('show');
      previous = view;
    },
  };
}
