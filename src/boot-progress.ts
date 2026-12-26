export const BOOT_PROGRESS = {
  initialFraction: 0.08,
  smoothRate: 9.5,
  maxBeforeDone: 0.99,
  settleThreshold: 0.0001,
  fallbackFrameMs: 16,
  hiddenFallbackMs: 250,
  hideDelayMs: 520,
  maxFrameDtSeconds: 0.05,
  defaultSliceMs: 8,
} as const;

export interface BootProgress {
  setTarget(fraction: number, label: string, detail?: string): void;
  finish(): void;
  yieldFrame(): Promise<void>;
}

export function advanceProgress(current: number, target: number, dtSeconds: number, done: boolean): number {
  const clampedTarget = done ? 1 : Math.min(BOOT_PROGRESS.maxBeforeDone, Math.max(current, target));
  const blend = 1 - Math.exp(-BOOT_PROGRESS.smoothRate * Math.max(0, dtSeconds));
  const stepped = current + (clampedTarget - current) * blend;
  if (done) return Math.min(1, stepped + dtSeconds * 0.4);
  return clampedTarget - stepped < BOOT_PROGRESS.settleThreshold ? clampedTarget : stepped;
}

export function yieldFrame(): Promise<void> {
  if (typeof document !== 'undefined' && document.hidden) {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = (): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve();
      };
      requestAnimationFrame(() => setTimeout(done, 0));
      timer = setTimeout(done, BOOT_PROGRESS.hiddenFallbackMs);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function yieldBootTask(): Promise<void> {
  const scheduler: unknown = Reflect.get(globalThis, 'scheduler');
  if (scheduler && typeof scheduler === 'object' && 'yield' in scheduler && typeof scheduler.yield === 'function') {
    await scheduler.yield();
    return;
  }
  await new Promise<void>((resume) => setTimeout(resume, 0));
}

export function createSliceYielder(
  budgetMs: number = BOOT_PROGRESS.defaultSliceMs,
  yieldStep: () => Promise<void> = yieldFrame,
): () => Promise<void> {
  const now = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);
  let sliceStart = now();
  return async (): Promise<void> => {
    if (now() - sliceStart < budgetMs) return;
    await yieldStep();
    sliceStart = now();
  };
}

export function createBootProgress(): BootProgress {
  let target: number = BOOT_PROGRESS.initialFraction;
  let current: number = BOOT_PROGRESS.initialFraction;
  let done = false;
  let stopped = false;
  let lastMs = typeof performance !== 'undefined' ? performance.now() : 0;
  let lastPct = -1;
  let lastLabel = '';
  let lastDetail = '';

  const screenEl = typeof document !== 'undefined' ? document.getElementById('boot-screen') : null;
  const fillEl = typeof document !== 'undefined' ? document.getElementById('boot-fill') : null;
  const barEl = typeof document !== 'undefined' ? document.getElementById('boot-bar') : null;
  const labelEl = typeof document !== 'undefined' ? document.getElementById('boot-label') : null;
  const detailEl = typeof document !== 'undefined' ? document.getElementById('boot-detail') : null;
  const pctEl = typeof document !== 'undefined' ? document.getElementById('boot-pct') : null;

  const paint = (): void => {
    if (fillEl) fillEl.style.transform = `scaleX(${Math.max(0.02, Math.min(1, current)).toFixed(4)})`;
    const pct = Math.round(current * 100);
    if (pct !== lastPct) {
      lastPct = pct;
      if (pctEl) pctEl.textContent = `${pct}%`;
      barEl?.setAttribute('aria-valuenow', String(pct));
    }
  };

  const loop = (now: number): void => {
    if (stopped) return;
    const dt = Math.min(BOOT_PROGRESS.maxFrameDtSeconds, Math.max(0.004, (now - lastMs) / 1000));
    lastMs = now;
    const next = advanceProgress(current, target, dt, done);
    if (next !== current) {
      current = next;
      paint();
    }
    requestAnimationFrame(loop);
  };

  paint();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(loop);

  return {
    setTarget(fraction: number, label: string, detail?: string): void {
      if (stopped || !Number.isFinite(fraction)) return;
      target = Math.max(target, Math.min(BOOT_PROGRESS.maxBeforeDone, fraction));
      if (labelEl && label !== lastLabel) {
        lastLabel = label;
        labelEl.textContent = label;
      }
      if (detailEl && detail !== undefined && detail !== lastDetail) {
        lastDetail = detail;
        detailEl.textContent = detail;
      }
    },
    finish(): void {
      done = true;
      target = 1;
      current = 1;
      paint();
      stopped = true;
      if (typeof document !== 'undefined' && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          document.body.dataset['shownAtMs'] = String(Math.round(typeof performance !== 'undefined' ? performance.now() : 0));
          document.body.dataset['scene'] = 'shown';
          if (screenEl) {
            screenEl.inert = true;
            const hide = (): void => { screenEl.hidden = true; };
            screenEl.addEventListener('transitionend', (event) => {
              if (event.target === screenEl && event.propertyName === 'opacity') hide();
            });
            setTimeout(hide, BOOT_PROGRESS.hideDelayMs);
          }
        });
      }
    },
    yieldFrame,
  };
}
