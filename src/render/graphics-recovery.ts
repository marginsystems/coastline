import { readStorage, writeStorage } from '../page.ts';

export const RECOVERY = {
  key: 'coastline.graphics-restart',
  apart: 120_000,
  patienceMs: 5000,
  rememberedMs: 900_000,
  askMs: 4000,
} as const;

export class NoGraphicsError extends Error {}

export function openGraphics<T>(open: () => T): T {
  try {
    return open();
  } catch (cause) {
    throw new NoGraphicsError('The browser gives this page no 3D graphics.', { cause });
  }
}

export interface RecoveryPage {
  readonly now: () => number;
  readonly age: () => number;
  readonly read: (key: string) => string | null;
  readonly write: (key: string, value: string) => boolean;
  readonly reload: () => void;
  readonly later: (run: () => void, ms: number) => void;
}

const ownPage: RecoveryPage = {
  now: () => Date.now(),
  age: () => performance.now(),
  read: readStorage,
  write: writeStorage,
  reload: () => window.location.reload(),
  later: (run, ms) => void setTimeout(run, ms),
};

const lastRestart = (page: Pick<RecoveryPage, 'read'>): number => Number(page.read(RECOVERY.key));

export function crashedLately(page: Pick<RecoveryPage, 'now' | 'read'> = ownPage): boolean {
  const before = lastRestart(page);
  return before > 0 && page.now() - before < RECOVERY.rememberedMs;
}

export function recoverGraphics(canvas: EventTarget, stuck: () => void = () => undefined, page: RecoveryPage = ownPage): void {
  let gone = false;
  const restart = (): void => {
    if (!gone) return;
    gone = false;
    const now = page.now(), before = lastRestart(page), again = before > 0 && now - before < RECOVERY.apart;
    if (!again && (page.write(RECOVERY.key, String(now)) || page.age() >= RECOVERY.apart)) page.reload();
    else stuck();
  };
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    gone = true;
    page.later(restart, RECOVERY.patienceMs);
  });
  canvas.addEventListener('webglcontextrestored', restart);
}

function graphicsReturned(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

export function whenGraphicsReturn(run: () => void, returned: () => boolean = graphicsReturned, later: RecoveryPage['later'] = ownPage.later): void {
  later(() => {
    if (returned()) run();
    else whenGraphicsReturn(run, returned, later);
  }, RECOVERY.askMs);
}

const NOTICE_ID = 'coastline-graphics-recovery';

export function showGraphicsRecoveryNotice(
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
  reload: () => void = () => window.location.reload(),
): HTMLElement | null {
  if (!doc || !doc.body) return null;
  const existing = doc.getElementById(NOTICE_ID);
  if (existing) return existing;
  const box = doc.createElement('div');
  box.id = NOTICE_ID;
  box.setAttribute('role', 'alert');
  Object.assign(box.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '99999',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'rgba(8, 12, 18, 0.86)',
    color: '#f4f7fb',
    fontFamily: 'system-ui, sans-serif',
    padding: '24px',
  });
  const card = doc.createElement('div');
  Object.assign(card.style, {
    maxWidth: '360px',
    padding: '20px 24px',
    borderRadius: '10px',
    background: '#141c28',
    border: '1px solid rgba(255, 255, 255, 0.16)',
    textAlign: 'center',
  });
  const message = doc.createElement('p');
  message.textContent = '3D graphics reset after repeated WebGL context loss. Reload to restore textures.';
  Object.assign(message.style, { margin: '0 0 14px 0', fontSize: '14px', lineHeight: '1.45' });
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload Coastline';
  Object.assign(button.style, {
    padding: '8px 16px',
    borderRadius: '8px',
    border: 'none',
    background: '#38bdf8',
    color: '#081018',
    fontWeight: '700',
    cursor: 'pointer',
  });
  button.addEventListener('click', reload);
  card.append(message, button);
  box.append(card);
  doc.body.append(box);
  return box;
}
