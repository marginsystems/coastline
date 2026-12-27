import { SPEECH } from './resident-speech.ts';

const ARCADE = { site: 'https://openwebarcade.com', timeout: 55000 } as const;

export function arcadeSpeech(receive: (result: string, text: string) => void) {
  let ready = false;
  let active: MessagePort | null = null;
  let counter = 0, timer = 0;
  const close = (cancel = true): void => {
    if (cancel) active?.postMessage({ status: 'cancel' });
    active?.close();
    active = null;
    window.clearTimeout(timer);
  };
  const announce = (): void => {
    if (window.parent !== window && location.hostname === 'play.openwebarcade.com') window.parent.postMessage({ owa: 'coastline-speech-available' }, ARCADE.site);
  };
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window.parent || event.origin !== ARCADE.site || !event.data || typeof event.data !== 'object') return;
    if ('owa' in event.data && event.data.owa === 'coastline-speech-ready') ready = true;
  });
  announce();
  const start = (): void => {
    if (!ready || active) return;
    const { port1, port2 } = new MessageChannel();
    active = port1;
    timer = window.setTimeout(() => {
      if (active !== port1) return;
      close();
      receive('error', '');
    }, ARCADE.timeout);
    port1.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (active !== port1 || !data || typeof data !== 'object' || !('status' in data) || typeof data.status !== 'string') return;
      close(false);
      receive(data.status, 'text' in data && typeof data.text === 'string' ? data.text.trim().slice(0, SPEECH.maxChars) : '');
    };
    if (document.pointerLockElement) document.exitPointerLock();
    window.parent.postMessage({ owa: 'coastline-speech', id: 'line-' + (++counter) }, ARCADE.site, [port2]);
  };
  return { start, close, get supported() { return ready; }, get pending() { return active !== null; } };
}
