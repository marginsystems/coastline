import type { WorldPlayback } from '../net/world-playback.ts';

const MONITOR = { refreshMs: 250 } as const;

export function playbackMonitor(city: WorldPlayback) {
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('motionDebug') !== '1') return;
  const panel = document.createElement('aside');
  panel.style.cssText = 'position:fixed;left:14px;top:32%;z-index:9999;background:#081724eb;color:#c7ffeb;border:1px solid #53988e;border-radius:8px;padding:12px;font:12px/1.55 monospace';
  const label = document.createElement('div');
  label.style.whiteSpace = 'pre';
  const save = document.createElement('button');
  save.textContent = 'Save motion replay';
  save.style.cssText = 'margin-top:7px;border:0;border-radius:4px;background:#a1fbd6;color:#081724;font:inherit;cursor:pointer';
  panel.append(label, save);
  document.body.append(panel);
  city.record(true);
  save.onclick = () => {
    const link = document.createElement('a');
    link.download = 'coastline-motion.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(city.capture())], { type: 'application/json' }));
    link.click();
    const url = link.href;
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  let next = 0;
  return (now: number, rtt: number) => {
    if (now < next) return;
    next = now + MONITOR.refreshMs;
    const s = city.stats;
    label.textContent = [
      'MOTION  /  ' + (city.active ? 'BUFFERED' : 'WAITING'),
      'RTT       ' + Math.round(rtt) + ' ms',
      'Jitter    ' + Math.round(s.jitter) + ' ms',
      'Target    ' + Math.round(s.delay) + ' ms',
      'Available ' + Math.round(Math.max(0, s.last - s.cursor)) + ' ms',
      'Actors    ' + s.entities,
      'Underruns ' + s.underruns + ' / ' + s.frames,
    ].join('\n');
    save.disabled = !city.active;
  };
}
