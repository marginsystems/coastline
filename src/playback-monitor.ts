import type { WorldPlayback } from '../net/world-playback.ts';

const MONITOR = { refreshMs: 250 } as const;

export function playbackMonitor(city: WorldPlayback) {
  if (typeof location === 'undefined' || new URLSearchParams(location.search).get('motionDebug') !== '1') return;
  const panel = document.createElement('aside');
  panel.style.cssText = 'position:fixed;left:14px;top:20%;max-height:72vh;overflow:auto;max-width:calc(100vw - 52px);z-index:9999;background:#081724eb;color:#c7ffeb;border:1px solid #53988e;border-radius:8px;padding:12px;font:12px/1.55 monospace';
  const label = document.createElement('div');
  label.style.whiteSpace = 'pre';
  const save = document.createElement('button');
  save.textContent = 'Save motion replay';
  save.style.cssText = 'margin-top:7px;border:0;border-radius:4px;background:#a1fbd6;color:#081724;font:inherit;cursor:pointer';
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Inspect citizen');
  select.style.cssText = 'display:block;margin-top:8px;width:100%;background:#16332e;color:white;padding:5px';
  const detail = document.createElement('div');
  detail.style.cssText = 'white-space:pre;margin-top:6px';
  panel.append(label, select, detail, save);
  let ids = '';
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
    const report = city.inspect(now);
    const actors = report.actors.sort((a, b) => a.id - b.id);
    const key = actors.map(a => a.id + (a.driving ? 'd' : 'w')).join(',');
    if (key !== ids) {
      ids = key;
      const prior = select.value;
      select.replaceChildren(...actors.map(a => new Option('#' + a.id + (a.driving ? ' · Vehicle' : ' · Pedestrian'), String(a.id))));
      if (actors.some(a => String(a.id) === prior)) select.value = prior;
    }
    select.hidden = !actors.length;
    const actor = actors.find(a => String(a.id) === select.value);
    const point = (p?: { x: number; z: number }) => p ? p.x.toFixed(2) + ', ' + p.z.toFixed(2) : '—';
    const metres = (m?: number) => m === undefined ? '—' : m.toFixed(2) + ' m';
    detail.textContent = actor ? [
      actor.phase + ' · ' + actor.state,
      'Received  ' + Math.round(actor.age) + ' ms ago · tick time ' + actor.ms + ' ms',
      'Server    ' + point(actor.server),
      'Rendered  ' + point(actor.rendered),
      'Gap       ' + metres(actor.gap) + ' · ' + actor.server.speed.toFixed(1) + ' m/s',
      'Pred err  ' + metres(actor.error),
      '≥ 0.5 m   ' + actor.corrections + ' / ' + actor.predictions + ' predictions',
      'Last 1s   ' + actor.updates + ' rows · ' + actor.decodedBytes + ' B decoded',
    ].join('\n') : 'Waiting for nearby citizens';
    label.textContent = [
      'MOTION  /  ' + (city.active ? 'BUFFERED' : 'WAITING'),
      'RTT       ' + Math.round(rtt) + ' ms',
      'Jitter    ' + Math.round(s.jitter) + ' ms',
      'Target    ' + Math.round(s.delay) + ' ms',
      'Available ' + Math.round(Math.max(0, s.last - s.cursor)) + ' ms',
      'Citizens  ' + actors.length + ' · ' + actors.filter(a => a.state === 'stale').length + ' stale',
      'City data ' + (report.bytes / 1024).toFixed(1) + ' KiB/s',
      'Underruns ' + s.underruns + ' / ' + s.frames,
    ].join('\n');
    save.disabled = !city.active;
  };
}
