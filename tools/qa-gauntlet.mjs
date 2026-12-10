import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PLAYWRIGHT_CANDIDATES = [
  resolve(process.cwd(), 'node_modules/playwright/index.mjs'),
];
const pwPath = PLAYWRIGHT_CANDIDATES.find((p) => existsSync(p));
if (!pwPath) {
  console.error('Playwright not found. Install playwright or set path.');
  process.exit(1);
}
const { chromium } = await import(pathToFileURL(pwPath).href);

const targetUrl = process.env.QA_URL || 'http://localhost:4198/';
const ownServer = !process.env.QA_URL;
const outDir = process.env.QA_OUT_DIR || resolve(process.cwd(), '.qa-shots');
if (process.env.QA_SHOTS === '1') mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=metal', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

let srv = null;
let srvExited = false;
if (ownServer) {
  const portFree = await new Promise((ok) => {
    const probe = createServer();
    probe.once('error', () => ok(false));
    probe.listen(4198, () => probe.close(() => ok(true)));
  });
  if (!portFree) {
    console.error('Port 4198 is already in use; stop the process bound to it and re-run.');
    process.exit(1);
  }
  srv = spawn(process.execPath, [resolve(process.cwd(), 'node_modules/vite/bin/vite.js'), 'preview', '--port', '4198', '--strictPort'], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
  srv.once('exit', () => {
    srvExited = true;
  });
}

const failures = [];
const consoleErrors = [];
const httpErrors = [];

const check = (cond, msg) => {
  if (!cond) failures.push(msg);
  else console.log(`  [PASS] ${msg}`);
};

try {
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      await fetch(targetUrl);
      break;
    } catch (err) {
      if (srvExited) throw new Error('vite preview exited before serving; dist/ is likely missing, run `npm run build` first');
      if (Date.now() >= deadline) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
  });

  console.log(`Running Coastline QA Gauntlet against ${targetUrl}`);
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.dataset.scene === 'shown', { timeout: 30000 });
  await page.waitForTimeout(1500);
  check(true, 'Scene booted and reached dataset.scene=shown');

  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(200);
  const buildShownWhileDriving = await page.locator('.of-build-bar.show').count();
  check(buildShownWhileDriving === 0, 'KeyV while driving cycles drive camera without opening build bar');

  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1100);
  const onFootActive = await page.locator('.onfoot-hud.active').count();
  check(onFootActive === 1, 'KeyF exits Malibu coupe cleanly into on-foot HUD');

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

  const woodBefore = await page.locator('.of-wood').textContent();
  await page.mouse.click(640, 360, { button: 'left' });
  await page.waitForTimeout(250);
  const woodAfter = await page.locator('.of-wood').textContent();
  check(woodBefore !== woodAfter, `Placing build consumes wood (${woodBefore} -> ${woodAfter})`);

  await page.keyboard.press('Digit1');
  await page.waitForTimeout(150);
  const buildBarHidden = await page.locator('.of-build-bar.show').count();
  check(buildBarHidden === 0, 'Digit1 returns cleanly from build mode to combat weapon');

  const perf = (await page.locator('.perf').textContent().catch(() => '')) || '';
  console.log(`  [INFO] PERF: ${perf}`);
  if (process.env.QA_SHOTS === '1') {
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
