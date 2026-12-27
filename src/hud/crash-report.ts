import { CRASH, injuryName } from '../../sim/crash-injury.ts';
import type { PlayerState } from '../../sim/player.ts';
import '../styles/crash-report.css';

export function createCrashReport(root: HTMLElement) {
  const report = document.createElement('section');
  const stage = document.createElement('strong');
  const loss = document.createElement('b');
  const injuries = document.createElement('div');
  const line = document.createElement('i');
  report.className = 'crash-report';
  report.setAttribute('role', 'status');
  report.setAttribute('aria-hidden', 'true');
  report.append(stage, loss, injuries, line);
  root.append(report);
  let lastDamage = 0;
  let lastStage = '';
  return (p: PlayerState) => {
    const fall = p.ragdoll;
    const injury = fall?.injuries;
    if (!p.alive || !fall?.ejected || !injury) {
      if (lastDamage) {
        report.setAttribute('aria-hidden', 'true');
        lastDamage = 0;
      }
      return;
    }
    const damage = injury.windshield + injury.landing + injury.collision;
    if (damage !== lastDamage) {
      lastDamage = damage;
      loss.textContent = '−' + damage + ' HP';
      injuries.textContent = (['windshield', 'collision', 'landing'] as const)
        .filter(kind => injury[kind] > 0).map(kind => injuryName(injury, kind)).join('\n');
      report.setAttribute('aria-hidden', 'false');
    }
    const remaining = fall.timer / (CRASH.rest + CRASH.rise);
    const phase = remaining >= 1 ? 'Impact' : fall.timer > CRASH.rise ? 'Stunned' : 'Getting up';
    if (phase !== lastStage) {
      lastStage = phase;
      stage.textContent = phase;
    }
    line.style.transform = 'scaleX(' + Math.max(0, 1 - remaining) + ')';
  };
}
