export const BOOT_PROGRESS = {
  initialFraction: 0.08,
  smoothRate: 9.5,
  creepRate: 0.035,
  creepCapLead: 0.08,
  maxBeforeDone: 0.985,
  fallbackFrameMs: 16,
} as const;

export interface BootProgress {
  setTarget(fraction: number, label: string, detail?: string): void;
  finish(): void;
  yieldFrame(): Promise<void>;
}

export function advanceProgress(current: number, target: number, dtSeconds: number, done: boolean): number {
  const clampedTarget = done ? 1 : Math.min(BOOT_PROGRESS.maxBeforeDone, Math.max(current, target));
  const softCeiling = done ? 1 : Math.min(BOOT_PROGRESS.maxBeforeDone, clampedTarget + BOOT_PROGRESS.creepCapLead);
  const blend = 1 - Math.exp(-BOOT_PROGRESS.smoothRate * Math.max(0, dtSeconds));
  const stepped = current + (clampedTarget - current) * blend;
  if (done) return Math.min(1, stepped + dtSeconds * 0.4);
  if (clampedTarget - stepped < 0.008 && stepped < softCeiling) {
    return Math.min(softCeiling, stepped + BOOT_PROGRESS.creepRate * Math.max(0, dtSeconds));
  }
  return Math.min(BOOT_PROGRESS.maxBeforeDone, stepped);
}

export function yieldFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(() => setTimeout(done, 0));
      setTimeout(done, BOOT_PROGRESS.fallbackFrameMs * 2);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function createBootProgress(): BootProgress {
  let target: number = BOOT_PROGRESS.initialFraction;
  let current: number = BOOT_PROGRESS.initialFraction;
  let done = false;
  let stopped = false;
  let lastMs = typeof performance !== 'undefined' ? performance.now() : 0;

  const fillEl = typeof document !== 'undefined' ? document.getElementById('boot-fill') : null;
  const labelEl = typeof document !== 'undefined' ? document.getElementById('boot-label') : null;
  const detailEl = typeof document !== 'undefined' ? document.getElementById('boot-detail') : null;
  const pctEl = typeof document !== 'undefined' ? document.getElementById('boot-pct') : null;

  const paint = (): void => {
    if (fillEl) fillEl.style.transform = `scaleX(${Math.max(0.02, Math.min(1, current)).toFixed(4)})`;
    if (pctEl) pctEl.textContent = `${Math.round(current * 100)}%`;
  };

  const loop = (now: number): void => {
    if (stopped) return;
    const dt = Math.min(0.08, Math.max(0.004, (now - lastMs) / 1000));
    lastMs = now;
    current = advanceProgress(current, target, dt, done);
    paint();
    if (done && current >= 0.999) {
      stopped = true;
      return;
    }
    requestAnimationFrame(loop);
  };

  paint();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(loop);

  return {
    setTarget(fraction: number, label: string, detail?: string): void {
      target = Math.max(target, Math.min(1, fraction));
      if (labelEl) labelEl.textContent = label;
      if (detailEl && detail !== undefined) detailEl.textContent = detail;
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
        });
      }
    },
    yieldFrame,
  };
}
