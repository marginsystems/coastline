import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const GATE = {
  port: 4199,
  defaultUrl: 'http://localhost:4199/',
  bootTimeoutMs: 90000,
  canvasReadyTimeoutMs: 45000,
  pollIntervalMs: 200,
  viewportWidth: 1728,
  viewportHeight: 918,
  resizeWidth: 1280,
  resizeHeight: 720,
  deviceScaleFactor: 2,
  settleMs: 4200,
  minCanvasWidth: 2560,
  minCanvasHeight: 1350,
  minCanvasPixels: 2560 * 1350,
  minLumaMean: 0.08,
  maxLumaMean: 0.92,
  minLumaStd: 0.06,
  minLitShare: 0.85,
} as const;

interface PlaywrightPage {
  on(event: string, listener: (arg: unknown) => void): void;
  addInitScript(fn: () => void): Promise<void>;
  goto(url: string, opts: { waitUntil: string }): Promise<unknown>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  waitForFunction(fn: () => boolean, arg?: unknown, opts?: { timeout: number }): Promise<unknown>;
  waitForFunction<A>(fn: (arg: A) => boolean, arg: A, opts?: { timeout: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(fn: () => T | Promise<T>): Promise<T>;
  evaluate<T, A>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>;
  screenshot(opts?: { path?: string; clip?: { x: number; y: number; width: number; height: number } }): Promise<Buffer>;
}

interface PlaywrightBrowser {
  newBrowserCDPSession(): Promise<{ send(method: 'Browser.getBrowserCommandLine'): Promise<{ arguments: string[] }> }>;
  newContext(opts: { viewport: { width: number; height: number }; deviceScaleFactor: number }): Promise<{ newPage(): Promise<PlaywrightPage> }>;
  close(): Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    launch(opts: { headless: boolean; args: string[]; executablePath?: string }): Promise<PlaywrightBrowser>;
  };
}

interface CanvasMetrics {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly perfText: string;
}

interface FrameStats {
  readonly mean: number;
  readonly std: number;
  readonly litShare: number;
}

const candidates = [
  process.env['PLAYWRIGHT_PATH'] ?? '',
  resolve(process.cwd(), 'node_modules/playwright/index.mjs'),
].filter((p) => p.length > 0);

const pwPath = candidates.find((p) => existsSync(p));
if (!pwPath) {
  console.error('Playwright not found. Install it first: npm install --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

const pw = (await import(pathToFileURL(pwPath).href)) as PlaywrightModule;
const targetUrl = process.env['VISUAL_CI_URL'] || GATE.defaultUrl;
const ownServer = !process.env['VISUAL_CI_URL'];
const outDir = process.env['VISUAL_CI_OUT'] ?? '';
const useSwiftShader = process.env['VISUAL_CI_SWIFTSHADER'] === '1' || process.platform !== 'darwin';
const fullFrameMode = process.env['VISUAL_CI_FULL'] === '1' || !useSwiftShader;

if (outDir.length > 0) mkdirSync(outDir, { recursive: true });

let srv: ChildProcess | null = null;
let srvExited = false;
if (ownServer) {
  const portFree = await new Promise<boolean>((ok) => {
    const probe = createServer();
    probe.once('error', () => ok(false));
    probe.listen(GATE.port, () => probe.close(() => ok(true)));
  });
  if (!portFree) {
    console.error(`Port ${GATE.port} is already in use; stop the process bound to it and re-run.`);
    process.exit(1);
  }
  srv = spawn(process.execPath, [resolve(process.cwd(), 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(GATE.port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
  srv.once('exit', () => {
    srvExited = true;
  });
}

const launchArgs = [
  '--mute-audio',
  '--enable-automation',
  '--use-gl=angle',
  useSwiftShader ? '--use-angle=swiftshader' : '--use-angle=metal',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
];

const executablePath = process.env['CHROME_EXECUTABLE_PATH'];
let browser: PlaywrightBrowser | null = null;

const failures: string[] = [];
const consoleErrors: string[] = [];
const httpErrors: string[] = [];

const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
  else console.log(`  [PASS] ${msg}`);
};

const readCanvasMetrics = (page: PlaywrightPage): Promise<CanvasMetrics> => page.evaluate<CanvasMetrics>(() => {
  const canvas = document.querySelector('canvas');
  const perfText = (document.querySelector('.perf')?.textContent ?? '').trim();
  return {
    width: canvas ? canvas.width : 0,
    height: canvas ? canvas.height : 0,
    dpr: window.devicePixelRatio,
    perfText,
  };
});

try {
  browser = await pw.chromium.launch({
    headless: true,
    args: launchArgs,
    ...(executablePath ? { executablePath } : {}),
  });
  const cdp = await browser.newBrowserCDPSession();
  const command = await cdp.send('Browser.getBrowserCommandLine');
  if (!command.arguments.includes('--mute-audio')) throw new Error('Visual CI browser is not muted');

  const deadline = Date.now() + GATE.bootTimeoutMs;
  for (;;) {
    try {
      await fetch(targetUrl);
      break;
    } catch (err) {
      if (srvExited) throw new Error('vite preview exited before serving; dist/ is likely missing, run `npm run build` first');
      if (Date.now() >= deadline) throw err;
      await new Promise((r) => setTimeout(r, GATE.pollIntervalMs));
    }
  }

  const ctx = await browser.newContext({
    viewport: { width: GATE.viewportWidth, height: GATE.viewportHeight },
    deviceScaleFactor: GATE.deviceScaleFactor,
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('rainline.audio', '{"volume":0.8,"muted":true}');
  });
  page.on('pageerror', (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    consoleErrors.push(`PAGEERROR: ${msg}`);
  });
  page.on('console', (raw) => {
    const msg = raw as { type(): string; text(): string };
    if (msg.type() === 'error') consoleErrors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  page.on('response', (raw) => {
    const res = raw as { status(): number; url(): string };
    if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
  });

  console.log(`Running Coastline Visual Quality CI (${useSwiftShader ? 'swiftshader' : 'metal'}, mode=${fullFrameMode ? 'full' : 'boot-canvas'}) against ${targetUrl}`);
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

  if (fullFrameMode) {
    await page.waitForFunction(() => document.body.dataset['scene'] === 'shown', undefined, { timeout: GATE.bootTimeoutMs });
    const shownAtMs = await page.evaluate(() => Number(document.body.dataset['shownAtMs'] ?? NaN));
    check(Number.isFinite(shownAtMs) && shownAtMs > 0 && shownAtMs < GATE.bootTimeoutMs, `Scene booted to dataset.scene=shown (${shownAtMs}ms)`);

    await page.waitForTimeout(GATE.settleMs);

    const metrics = await readCanvasMetrics(page);
    check(metrics.dpr === GATE.deviceScaleFactor, `Retina devicePixelRatio active (${metrics.dpr}x)`);
    check(
      metrics.width >= GATE.minCanvasWidth && metrics.height >= GATE.minCanvasHeight && metrics.width * metrics.height >= GATE.minCanvasPixels,
      `Retina drawing buffer stayed crisp after warmup (${metrics.width}x${metrics.height}, floor ${GATE.minCanvasWidth}x${GATE.minCanvasHeight})`,
    );

    const perfMatch = /(\d+)[x×](\d+)/.exec(metrics.perfText);
    check(
      perfMatch !== null && Number(perfMatch[1]) >= GATE.minCanvasWidth && Number(perfMatch[2]) >= GATE.minCanvasHeight,
      `HUD perf resolution stayed crisp (${metrics.perfText || '(empty)'})`,
    );

    const shotBuffer = await page.screenshot();
    if (outDir.length > 0) {
      writeFileSync(resolve(outDir, 'retina-spawn.png'), shotBuffer);
      const cropBuffer = await page.screenshot({
        clip: { x: 480, y: 260, width: 760, height: 500 },
      });
      writeFileSync(resolve(outDir, 'retina-crop.png'), cropBuffer);
    }

    const stats = await page.evaluate<FrameStats, string>(async (base64Png) => {
      const bytes = Uint8Array.from(atob(base64Png), (ch) => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const w = 320;
      const h = 170;
      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const g = offscreen.getContext('2d');
      if (!g) return { mean: 0, std: 0, litShare: 0 };
      g.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      const x0 = Math.floor(w * 0.2);
      const x1 = Math.floor(w * 0.8);
      const y0 = Math.floor(h * 0.2);
      const y1 = Math.floor(h * 0.8);
      const img = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      const count = (x1 - x0) * (y1 - y0);
      let sum = 0;
      let sumSq = 0;
      let lit = 0;
      for (let i = 0; i < img.length; i += 4) {
        const r = (img[i] ?? 0) / 255;
        const gr = (img[i + 1] ?? 0) / 255;
        const b = (img[i + 2] ?? 0) / 255;
        const y = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
        sum += y;
        sumSq += y * y;
        if (y > 0.02) lit += 1;
      }
      const mean = sum / Math.max(1, count);
      const variance = Math.max(0, sumSq / Math.max(1, count) - mean * mean);
      return { mean, std: Math.sqrt(variance), litShare: lit / Math.max(1, count) };
    }, shotBuffer.toString('base64'));

    check(
      stats.mean >= GATE.minLumaMean && stats.mean <= GATE.maxLumaMean && stats.std >= GATE.minLumaStd && stats.litShare >= GATE.minLitShare,
      `Rendered frame has healthy exposure and contrast (mean=${stats.mean.toFixed(3)}, std=${stats.std.toFixed(3)}, lit=${(stats.litShare * 100).toFixed(1)}%)`,
    );
  } else {
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas');
      return c !== null && c.width >= 1000 && c.height >= 500;
    }, undefined, { timeout: GATE.canvasReadyTimeoutMs });

    const initial = await readCanvasMetrics(page);
    check(initial.dpr === GATE.deviceScaleFactor, `Retina devicePixelRatio active (${initial.dpr}x)`);
    check(
      initial.width === GATE.viewportWidth * GATE.deviceScaleFactor && initial.height === GATE.viewportHeight * GATE.deviceScaleFactor,
      `Production bundle initialized full native Retina canvas (${initial.width}x${initial.height})`,
    );

    await page.setViewportSize({ width: GATE.resizeWidth, height: GATE.resizeHeight });
    await page.waitForFunction((expected: { w: number; h: number }) => {
      const c = document.querySelector('canvas');
      return c !== null && c.width === expected.w && c.height === expected.h;
    }, { w: GATE.resizeWidth * GATE.deviceScaleFactor, h: GATE.resizeHeight * GATE.deviceScaleFactor }, { timeout: 10000 });
    const resized = await readCanvasMetrics(page);
    check(
      resized.width === GATE.resizeWidth * GATE.deviceScaleFactor && resized.height === GATE.resizeHeight * GATE.deviceScaleFactor,
      `Resize at 2x DPR kept native drawing buffer (${resized.width}x${resized.height})`,
    );

    await page.setViewportSize({ width: GATE.viewportWidth, height: GATE.viewportHeight });
    await page.waitForFunction((expected: { w: number; h: number }) => {
      const c = document.querySelector('canvas');
      return c !== null && c.width === expected.w && c.height === expected.h;
    }, { w: GATE.viewportWidth * GATE.deviceScaleFactor, h: GATE.viewportHeight * GATE.deviceScaleFactor }, { timeout: 10000 });
    const restored = await readCanvasMetrics(page);
    check(
      restored.width >= GATE.minCanvasWidth && restored.height >= GATE.minCanvasHeight,
      `Restored Retina viewport kept full drawing buffer (${restored.width}x${restored.height})`,
    );
  }

  check(consoleErrors.length === 0, `Zero console/page errors (got ${consoleErrors.length})`);
  check(httpErrors.length === 0, `Zero HTTP >= 400 errors (got ${httpErrors.length})`);
} finally {
  try {
    if (browser) await browser.close();
  } finally {
    if (srv) srv.kill();
  }
}

if (consoleErrors.length > 0) console.error('Console errors:', consoleErrors);
if (httpErrors.length > 0) console.error('HTTP errors:', httpErrors);
if (failures.length > 0) {
  console.error('VISUAL QUALITY CI FAILED:', failures);
  process.exit(1);
}
console.log('VISUAL QUALITY CI PASSED!');
