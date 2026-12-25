import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const QA = {
  port: 4198,
  defaultUrl: 'http://localhost:4198/',
  bootTimeoutMs: 30000,
  pollIntervalMs: 200,
  viewportWidth: 1280,
  viewportHeight: 720,
  brakeBeforeExitMs: 700,
  recallClearCarMs: 700,
  recallSidestepMs: 950,
  recallWalkAwayMs: 6500,
  recallToastTimeoutMs: 2500,
  quickHealTimeoutMs: 3500,
} as const;

interface PlaywrightLocator {
  count(): Promise<number>;
  nth(index: number): PlaywrightLocator;
  locator(selector: string): PlaywrightLocator;
  textContent(): Promise<string | null>;
}

interface PlaywrightPage {
  on(event: string, listener: (arg: unknown) => void): void;
  goto(url: string, opts: { waitUntil: string }): Promise<unknown>;
  waitForFunction(fn: () => boolean, arg?: unknown, opts?: { timeout: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(fn: () => T | Promise<T>): Promise<T>;
  evaluate<T, A>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>;
  locator(selector: string): PlaywrightLocator;
  screenshot(opts: { path: string }): Promise<unknown>;
  keyboard: {
    press(key: string): Promise<void>;
    down(key: string): Promise<void>;
    up(key: string): Promise<void>;
  };
  mouse: {
    click(x: number, y: number, opts?: { button?: 'left' | 'right' }): Promise<void>;
    down(opts?: { button?: 'left' | 'right' }): Promise<void>;
    up(opts?: { button?: 'left' | 'right' }): Promise<void>;
  };
}

interface PlaywrightBrowser {
  newBrowserCDPSession(): Promise<{ send(method: 'Browser.getBrowserCommandLine'): Promise<{ arguments: string[] }> }>;
  newContext(opts: { viewport: { width: number; height: number } }): Promise<{ newPage(): Promise<PlaywrightPage> }>;
  close(): Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    launch(opts: { headless: boolean; args: string[] }): Promise<PlaywrightBrowser>;
  };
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

const targetUrl = process.env['QA_URL'] || QA.defaultUrl;
const ownServer = !process.env['QA_URL'];
const outDir = process.env['QA_OUT_DIR'] || resolve(process.cwd(), '.qa-shots');
if (process.env['QA_SHOTS'] === '1') mkdirSync(outDir, { recursive: true });

let srv: ChildProcess | null = null;
let srvExited = false;
if (ownServer) {
  const portFree = await new Promise<boolean>((ok) => {
    const probe = createServer();
    probe.once('error', () => ok(false));
    probe.listen(QA.port, () => probe.close(() => ok(true)));
  });
  if (!portFree) {
    console.error(`Port ${QA.port} is already in use; stop the process bound to it and re-run.`);
    process.exit(1);
  }
  srv = spawn(process.execPath, [resolve(process.cwd(), 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(QA.port), '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
  srv.once('exit', () => {
    srvExited = true;
  });
}

const browser = await pw.chromium.launch({
  headless: true,
  args: ['--mute-audio', '--enable-automation', '--use-gl=angle', '--use-angle=metal', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

const failures: string[] = [];
const consoleErrors: string[] = [];
const httpErrors: string[] = [];

const check = (cond: boolean, msg: string): void => {
  if (!cond) failures.push(msg);
  else console.log(`  [PASS] ${msg}`);
};

try {
  const cdp = await browser.newBrowserCDPSession();
  const command = await cdp.send('Browser.getBrowserCommandLine');
  if (!command.arguments.includes('--mute-audio')) throw new Error('Playtest browser is not muted');
  const deadline = Date.now() + QA.bootTimeoutMs;
  for (;;) {
    try {
      await fetch(targetUrl);
      break;
    } catch (err) {
      if (srvExited) throw new Error('vite preview exited before serving; dist/ is likely missing, run `npm run build` first');
      if (Date.now() >= deadline) throw err;
      await new Promise((r) => setTimeout(r, QA.pollIntervalMs));
    }
  }

  const ctx = await browser.newContext({ viewport: { width: QA.viewportWidth, height: QA.viewportHeight } });
  const page = await ctx.newPage();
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

  console.log(`Running Coastline QA Gauntlet against ${targetUrl}`);
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.dataset['scene'] === 'shown', undefined, { timeout: QA.bootTimeoutMs });
  const shownAtMs = await page.evaluate(() => Number(document.body.dataset['shownAtMs'] ?? NaN));
  await page.waitForTimeout(1500);
  check(Number.isFinite(shownAtMs) && shownAtMs > 0 && shownAtMs < QA.bootTimeoutMs, `Scene booted and reached dataset.scene=shown (${shownAtMs}ms)`);

  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyV');
  const sawCameraToast = await page.waitForFunction(
    () => (document.querySelector('.toast')?.textContent ?? '').includes('Camera'),
    undefined,
    { timeout: 3000 },
  ).then(() => true).catch(() => false);
  check(sawCameraToast, 'KeyV while driving cycles drive camera');

  const objVisible = await page.waitForFunction(
    () => document.querySelector('.of-objective.show') !== null,
    undefined,
    { timeout: 4000 },
  ).then(() => true).catch(() => false);
  const objText = (await page.locator('.of-objective').textContent()) ?? '';
  check(objVisible && /\d+m(?:\s+[NSEW]{1,2})?\s+·\s+\$\d+/.test(objText), `Live Malibu objective pill active (${objText})`);

  const driveCash = (await page.locator('.score .cash').textContent().catch(() => '')) ?? '';
  check(/^\$\d/.test(driveCash.trim()), `Driving HUD displays live cash balance (${driveCash.trim()})`);

  await page.keyboard.down('ShiftLeft');
  await page.keyboard.press('KeyJ');
  await page.keyboard.up('ShiftLeft');
  const sawCourseToast = await page.waitForFunction(
    () => (document.querySelector('.toast')?.textContent ?? '').includes('COURSE  ·  '),
    undefined,
    { timeout: 2500 },
  ).then(() => true).catch(() => false);
  const courseToastText = (await page.locator('.toast').textContent().catch(() => '')) ?? '';
  check(sawCourseToast, `Shift+J cycles Malibu Street Sprint course (${courseToastText})`);

  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(350);
  const sprintObj = (await page.locator('.sprint-strip.show .sprint-counter').textContent()) ?? '';
  const sprintWp = (await page.locator('.of-waypoint.show').textContent()) ?? '';
  check(sprintObj.includes('SPRINT 1/') && sprintWp.includes('GATE 1/'), `KeyJ launches Malibu Street Sprint (${sprintObj})`);
  if (process.env['QA_SHOTS'] === '1') {
    await page.screenshot({ path: resolve(outDir, 'qa-sprint.png') });
  }
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(250);
  check((await page.locator('.sprint-strip.show').count()) === 0, 'KeyJ clears Street Sprint progress on cancel');
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(QA.brakeBeforeExitMs);
  await page.keyboard.up('KeyS');

  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1100);
  const onFootActive = await page.locator('.onfoot-hud.active').count();
  check(onFootActive === 1, 'KeyF exits Malibu coupe cleanly into on-foot HUD');
  const staleBuildOnExit = await page.locator('.of-build-bar.show').count();
  check(staleBuildOnExit === 0, 'KeyV while driving did not leave build mode open on foot');

  const slot1Before = await page.locator('.of-slot').nth(0).locator('.of-slot-count').textContent();
  await page.mouse.click(640, 360);
  await page.waitForTimeout(200);
  const slot1AfterLock = await page.locator('.of-slot').nth(0).locator('.of-slot-count').textContent();
  check(slot1Before === slot1AfterLock, `Pointer-lock click did not waste ammo (${slot1Before} -> ${slot1AfterLock})`);

  await page.mouse.down({ button: 'left' });
  await page.waitForTimeout(350);
  await page.mouse.up({ button: 'left' });
  await page.waitForTimeout(150);
  const slot1AfterFire = await page.locator('.of-slot').nth(0).locator('.of-slot-count').textContent();
  check(slot1AfterFire !== slot1AfterLock, `Firing after lock consumes ammo (${slot1AfterLock} -> ${slot1AfterFire})`);

  await page.keyboard.press('KeyR');
  await page.waitForTimeout(300);
  const reloadShown = await page.locator('.of-reload-ring.show').count();
  check(reloadShown === 1, 'KeyR shows reload progress ring');

  await page.keyboard.press('KeyB');
  await page.waitForTimeout(200);
  const buildBarShown = await page.locator('.of-build-bar.show').count();
  check(buildBarShown === 1, 'KeyB opens build hammer bar');

  await page.keyboard.press('KeyE');
  await page.waitForTimeout(150);
  const activeBuildPill = (await page.locator('.of-bpill.active').textContent()) ?? '';
  check(activeBuildPill.includes('Floor'), `KeyE in build mode selects Floor build piece (${activeBuildPill})`);

  await page.keyboard.press('KeyR');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(QA.recallClearCarMs);
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(QA.recallSidestepMs);
  await page.keyboard.up('KeyD');
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(QA.recallWalkAwayMs);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await page.waitForTimeout(150);
  const woodBefore = await page.locator('.of-wood').textContent();
  await page.mouse.click(640, 360, { button: 'left' });
  await page.waitForTimeout(250);
  const woodAfter = await page.locator('.of-wood').textContent();
  check(woodBefore !== woodAfter, `Placing build consumes wood (${woodBefore} -> ${woodAfter})`);

  await page.keyboard.press('Digit1');
  await page.waitForTimeout(150);
  const buildBarHidden = await page.locator('.of-build-bar.show').count();
  check(buildBarHidden === 0, 'Digit1 returns cleanly from build mode to combat weapon');

  const parseSlotQty = (raw: string): number => {
    const match = /(\d+)/.exec(raw);
    return match ? Number(match[1]) : 0;
  };
  const miniBefore = parseSlotQty((await page.locator('.of-slot').nth(5).locator('.of-slot-count').textContent()) ?? '');
  const shieldWatch = page.evaluate((timeoutMs: number) => new Promise<{ readonly maxGain: number; readonly finalShield: number }>((resolve) => {
    const read = (): number => Number(document.querySelectorAll('.of-val')[1]?.textContent ?? '0');
    let prev = read();
    let maxGain = 0;
    const endAt = performance.now() + timeoutMs;
    const tick = (): void => {
      const cur = read();
      if (cur > prev) maxGain = Math.max(maxGain, cur - prev);
      prev = cur;
      const activeName = document.querySelector('.of-slot.active .of-slot-name')?.textContent ?? '';
      if ((maxGain > 0 && activeName === 'Assault Rifle') || performance.now() >= endAt) {
        resolve({ maxGain, finalShield: cur });
      } else {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  }), QA.quickHealTimeoutMs);
  await page.keyboard.press('KeyU');
  const sawQuickHeal = await page.waitForFunction(
    () => (document.querySelector('.of-prompt.show')?.textContent ?? '').includes('Using Mini Shield')
      && document.querySelector('.of-reload-ring.show[data-action="heal-shield"]') !== null,
    undefined,
    { timeout: 1500 },
  ).then(() => true).catch(() => false);
  check(sawQuickHeal, 'KeyU starts smart quick-heal with live shield action ring on foot');
  const healObs = await shieldWatch;
  const miniAfter = parseSlotQty((await page.locator('.of-slot').nth(5).locator('.of-slot-count').textContent()) ?? '');
  const arRestored = await page.locator('.of-slot.active .of-slot-name').textContent();
  check(
    miniAfter < miniBefore && healObs.maxGain > 0 && arRestored === 'Assault Rifle',
    `Quick-heal consumed Mini Shield (${miniBefore} -> ${miniAfter}), gained +${healObs.maxGain} shield (now ${healObs.finalShield}), and restored ${arRestored}`,
  );

  const wpVisible = await page.locator('.of-waypoint.show').count();
  check(wpVisible === 1, '3D/screen-edge objective waypoint renders cleanly');

  await page.keyboard.press('KeyH');
  const sawRecallToast = await page.waitForFunction(
    () => (document.querySelector('.toast')?.textContent ?? '').includes('Coupe delivered to nearest road'),
    undefined,
    { timeout: QA.recallToastTimeoutMs },
  ).then(() => true).catch(() => false);
  const recallToastText = (await page.locator('.toast').textContent().catch(() => '')) ?? '';
  check(sawRecallToast, `KeyH recalls Malibu coupe cleanly on foot (${recallToastText})`);

  await page.keyboard.press('KeyP');
  await page.waitForTimeout(150);
  const lobbyShown = await page.locator('.of-lobby-board.show').count();
  check(lobbyShown === 1, 'KeyP opens Malibu live lobby scoreboard');
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(120);

  const perf = (await page.locator('.perf').textContent().catch(() => '')) || '';
  console.log(`  [INFO] PERF: ${perf}`);
  if (process.env['QA_SHOTS'] === '1') {
    await page.screenshot({ path: `${outDir}/qa-final.png` });
  }

  check(consoleErrors.length === 0, `Zero console/page errors (got ${consoleErrors.length})`);
  check(httpErrors.length === 0, `Zero HTTP >= 400 errors (got ${httpErrors.length})`);
} finally {
  await browser.close();
  if (srv) srv.kill();
}

if (consoleErrors.length > 0) console.error('Console errors:', consoleErrors);
if (httpErrors.length > 0) console.error('HTTP errors:', httpErrors);
if (failures.length > 0) {
  console.error('QA GAUNTLET FAILED:', failures);
  process.exit(1);
}
console.log('QA GAUNTLET PASSED!');
