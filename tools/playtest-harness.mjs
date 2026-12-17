import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';

const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function parseArgs(argv) {
  const out = {
    outDir: '/tmp/coastline-playtest',
    scenarios: 'all',
    url: null,
    strict: false,
    chrome: process.env.CHROME_BIN || DEFAULT_CHROME,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) out.outDir = argv[++i];
    else if (a === '--scenarios' && argv[i + 1]) out.scenarios = argv[++i];
    else if (a === '--url' && argv[i + 1]) out.url = argv[++i];
    else if (a === '--chrome' && argv[i + 1]) out.chrome = argv[++i];
    else if (a === '--strict') out.strict = true;
  }
  return out;
}

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => res(port));
    });
    s.on('error', rej);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closedError = null;
    const failAll = (err) => {
      if (!this.closedError) this.closedError = err;
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        entry.reject(this.closedError);
      }
    };
    this.failAll = failAll;
    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch (err) {
        failAll(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject: fail, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) fail(new Error(msg.error.message || JSON.stringify(msg.error)));
        else ok(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
    ws.addEventListener('close', (ev) => {
      failAll(new Error(`CDP WebSocket closed (code ${ev.code ?? 'unknown'})`));
    });
    ws.addEventListener('error', (ev) => {
      const msg = ev?.message || ev?.error?.message || 'CDP WebSocket error';
      failAll(new Error(msg));
    });
  }
  on(method, fn) {
    const list = this.listeners.get(method) ?? [];
    list.push(fn);
    this.listeners.set(method, list);
  }
  send(method, params = {}, timeoutMs = 30000) {
    if (this.closedError) return Promise.reject(this.closedError);
    if (this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP WebSocket not open (state ${this.ws.readyState})`));
    }
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
  async eval(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res.result?.value;
  }
  async shot(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(filePath, Buffer.from(res.data, 'base64'));
  }
  async key(code, type) {
    await this.eval(`window.dispatchEvent(new KeyboardEvent(${JSON.stringify(type)}, { code: ${JSON.stringify(code)}, key: ${JSON.stringify(code)}, bubbles: true }))`, false);
  }
  async tap(code, holdMs = 120) {
    await this.key(code, 'keydown');
    await sleep(holdMs);
    await this.key(code, 'keyup');
  }
  close() {
    this.failAll(new Error('CDP client closed'));
    try { this.ws.close(); } catch {}
  }
}

async function launchChrome(chromeBin, cdpPort, userDataDir, onProc) {
  let spawnErr = null;
  const proc = spawn(chromeBin, [
    '--headless=new',
    '--mute-audio',
    '--use-gl=angle',
    '--use-angle=metal',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: 'ignore' });
  onProc(proc);
  proc.on('error', (err) => { spawnErr = err; });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (spawnErr) throw new Error(`Failed to launch Chrome (${chromeBin}): ${spawnErr.message}`);
    try {
      const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (r.ok) break;
    } catch {}
    await sleep(200);
  }
  if (spawnErr) throw new Error(`Failed to launch Chrome (${chromeBin}): ${spawnErr.message}`);
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  if (!page?.webSocketDebuggerUrl) throw new Error('No Chrome page target found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  return { proc, cdp: new CdpClient(ws) };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = resolve(args.outDir);
  mkdirSync(outDir, { recursive: true });
  const profileDir = resolve(outDir, '.chrome-profile');
  mkdirSync(profileDir, { recursive: true });
  const wantAll = args.scenarios === 'all';
  const wanted = new Set(args.scenarios.split(',').map((s) => s.trim()).filter(Boolean));
  const runScenario = (name) => wantAll || wanted.has(name);

  let serverProc = null;
  let chromeProc = null;
  let cdp = null;
  let targetUrl = args.url;
  const consoleErrors = [];
  const report = { url: targetUrl, scenarios: {}, checks: [], errors: consoleErrors };
  const recordCheck = (name, ok, detail) => {
    report.checks.push({ name, ok, detail });
    console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}: ${detail}`);
  };

  try {
    if (!targetUrl) {
      const port = await freePort();
      const localVite = resolve('node_modules/.bin/vite');
      const useLocal = existsSync(localVite);
      const bin = useLocal ? localVite : (process.platform === 'win32' ? 'npx.cmd' : 'npx');
      const cmdArgs = useLocal
        ? ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1']
        : ['vite', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'];
      serverProc = spawn(bin, cmdArgs, { stdio: 'ignore', detached: process.platform !== 'win32' });
      serverProc.on('error', (err) => { consoleErrors.push(`vite preview spawn error: ${err.message}`); });
      targetUrl = `http://127.0.0.1:${port}/?qa=1`;
      report.url = targetUrl;
      await waitForHttp(`http://127.0.0.1:${port}/`, 20000);
    } else if (!targetUrl.includes('qa=1')) {
      targetUrl += (targetUrl.includes('?') ? '&' : '?') + 'qa=1';
      report.url = targetUrl;
    }

    const cdpPort = await freePort();
    const launched = await launchChrome(args.chrome, cdpPort, profileDir, (p) => { chromeProc = p; });
    cdp = launched.cdp;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('rainline.audio', '{"volume":0.8,"muted":true}');`,
    });
    cdp.on('Runtime.exceptionThrown', (ev) => {
      consoleErrors.push(ev.exceptionDetails?.exception?.description || ev.exceptionDetails?.text || 'exception');
    });
    cdp.on('Runtime.consoleAPICalled', (ev) => {
      if (ev.type === 'error') consoleErrors.push(ev.args.map((a) => a.value || a.description || '').join(' '));
    });

    console.log(`Booting Coastline QA Harness at ${targetUrl}`);
    await cdp.send('Page.navigate', { url: targetUrl });
    const bootDeadline = Date.now() + 90000;
    let booted = false;
    while (Date.now() < bootDeadline) {
      const ready = await cdp.eval(`Boolean(document.body?.dataset?.scene === 'shown' && window.__coastlineQA)`);
      if (ready) { booted = true; break; }
      await sleep(300);
    }
    if (!booted) throw new Error('Scene did not boot within 90s');
    await sleep(1500);

    if (runScenario('fps')) {
      console.log('\n[Scenario 1] FPS & Render Budget (Downtown Driving, DPR 2)');
      await cdp.eval(`window.__coastlineQA.setTimeOfDay(13.5); window.__coastlineQA.resetFrameWindow();`);
      await cdp.key('KeyW', 'keydown');
      await sleep(3200);
      await cdp.key('KeyW', 'keyup');
      const snap = await cdp.eval(`window.__coastlineQA.snapshot()`);
      const profile = await cdp.eval(`window.__coastlineQA.profileScene()`);
      await cdp.shot(resolve(outDir, '01-fps-downtown.png'));
      report.scenarios.fps = { perf: snap.perf, drawn: snap.drawn, renderInfo: snap.renderInfo, quality: snap.quality, profile };
      recordCheck('FPS >= 50', snap.perf.avgFps >= 50, `${snap.perf.avgFps.toFixed(1)} FPS (avg ${snap.perf.avgFrameMs.toFixed(1)}ms, p95 ${snap.perf.p95FrameMs.toFixed(1)}ms, ${snap.drawn.width}x${snap.drawn.height}, calls=${snap.renderInfo.sceneCalls}, tris=${snap.renderInfo.sceneTriangles}, lvl=${snap.renderInfo.dynamicLevel}, msaa=${snap.renderInfo.msaaSamples})`);
    }

    if (runScenario('curbs')) {
      console.log('\n[Scenario 2] Sidewalk & Curb Foot-Plant Alignment');
      const pts = await cdp.eval(`window.__coastlineQA.listSidewalkCurbPoints(10)`);
      let worstSink = -Infinity;
      let worstPoint = null;
      const samples = [];
      for (let i = 0; i < Math.min(6, pts.length); i++) {
        const pt = pts[i];
        await cdp.eval(`window.__coastlineQA.placePlayerOnFoot(${pt.x}, ${pt.visualCurbY + 0.04}, ${pt.z}, ${pt.yaw})`);
        await sleep(550);
        const snap = await cdp.eval(`window.__coastlineQA.snapshot()`);
        const sink = pt.visualCurbY - (snap.feet.minFootY ?? snap.player.y);
        samples.push({ road: pt.road, s: pt.s, residential: pt.residential, visualCurbY: pt.visualCurbY, playerY: snap.player.y, minFootY: snap.feet.minFootY, probeY: snap.feet.probeY, sink });
        if (!worstPoint || sink > worstSink) { worstSink = sink; worstPoint = { pt, snap, sink }; }
      }
      worstSink = Math.max(0, worstSink);
      if (worstPoint) {
        const { pt } = worstPoint;
        await cdp.eval(`window.__coastlineQA.placePlayerOnFoot(${pt.x}, ${pt.visualCurbY + 0.04}, ${pt.z}, ${pt.yaw})`);
        await sleep(500);
        const sideX = Math.cos(pt.yaw), sideZ = -Math.sin(pt.yaw);
        await cdp.eval(`window.__coastlineQA.setCamera({ x: ${pt.x + sideX * 2.1}, y: ${pt.visualCurbY + 0.42}, z: ${pt.z + sideZ * 2.1} }, { x: ${pt.x}, y: ${pt.visualCurbY + 0.16}, z: ${pt.z} })`);
        await sleep(250);
        await cdp.shot(resolve(outDir, '02-curb-feet.png'));
        await cdp.eval(`window.__coastlineQA.clearCamera()`);
      }
      report.scenarios.curbs = { worstSink, samples };
      recordCheck('Curb foot sink <= 0.025m', samples.length > 0 && worstSink <= 0.025, `worst sink=${(worstSink * 100).toFixed(1)}cm across ${samples.length} sidewalk points`);
    }

    if (runScenario('shops')) {
      console.log('\n[Scenario 3] Shop Interior Foot-Plant Alignment');
      const shops = await cdp.eval(`window.__coastlineQA.listShops(6)`);
      let worstSink = 0;
      let shotShop = null;
      const samples = [];
      for (const shop of shops.slice(0, 4)) {
        const visualFloorY = shop.floorTopY ?? shop.floorY;
        await cdp.eval(`window.__coastlineQA.placePlayerOnFoot(${shop.insideX}, ${visualFloorY + 0.05}, ${shop.insideZ}, ${shop.yaw})`);
        await sleep(550);
        const snap = await cdp.eval(`window.__coastlineQA.snapshot()`);
        const sink = visualFloorY - (snap.feet.minFootY ?? snap.player.y);
        samples.push({ name: shop.name, visualFloorY, playerY: snap.player.y, minFootY: snap.feet.minFootY, probeY: snap.feet.probeY, insideGroundAt: shop.insideGroundAt, sink });
        if (!shotShop || sink > worstSink) { worstSink = Math.max(worstSink, sink); shotShop = shop; }
      }
      if (shotShop) {
        const visualFloorY = shotShop.floorTopY ?? shotShop.floorY;
        await cdp.eval(`window.__coastlineQA.placePlayerOnFoot(${shotShop.insideX}, ${visualFloorY + 0.05}, ${shotShop.insideZ}, ${shotShop.yaw})`);
        await sleep(500);
        const fx = Math.sin(shotShop.yaw), fz = Math.cos(shotShop.yaw);
        await cdp.eval(`window.__coastlineQA.setCamera({ x: ${shotShop.insideX + fx * 1.9}, y: ${visualFloorY + 0.45}, z: ${shotShop.insideZ + fz * 1.9} }, { x: ${shotShop.insideX}, y: ${visualFloorY + 0.18}, z: ${shotShop.insideZ} })`);
        await sleep(250);
        await cdp.shot(resolve(outDir, '03-shop-interior-feet.png'));
        await cdp.eval(`window.__coastlineQA.clearCamera()`);
      }
      report.scenarios.shops = { worstSink, samples };
      recordCheck('Shop interior foot sink <= 0.025m', samples.length > 0 && worstSink <= 0.025, `worst sink=${(worstSink * 100).toFixed(1)}cm across ${samples.length} shops`);
    }

    if (runScenario('driveways')) {
      console.log('\n[Scenario 4] Residential Garage -> Driveway -> Curb -> Road Drive-Out');
      const drives = await cdp.eval(`window.__coastlineQA.listHouseDriveways(6)`);
      const results = [];
      let shotDone = false;
      for (const d of drives.slice(0, 3)) {
        await cdp.eval(`window.__coastlineQA.seatPlayerInActiveVehicle(); window.__coastlineQA.placeVehicle(${d.driveX}, ${d.driveZ}, ${d.exitYaw}, 0);`);
        await sleep(300);
        let maxPitch = 0;
        let maxY = -99;
        let minY = 99;
        const startSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
        await cdp.key('KeyW', 'keydown');
        for (let step = 0; step < 18; step++) {
          await sleep(110);
          const s = await cdp.eval(`window.__coastlineQA.snapshot()`);
          if (s.vehicle) {
            maxPitch = Math.max(maxPitch, Math.abs(s.vehicle.pitch));
            maxY = Math.max(maxY, s.vehicle.y);
            minY = Math.min(minY, s.vehicle.y);
            if (!shotDone && step === 5) {
              const sx = Math.cos(d.exitYaw), sz = -Math.sin(d.exitYaw);
              await cdp.eval(`window.__coastlineQA.setCamera({ x: ${s.vehicle.x + sx * 6.5}, y: ${s.vehicle.y + 1.5}, z: ${s.vehicle.z + sz * 6.5} }, { x: ${s.vehicle.x}, y: ${s.vehicle.y + 0.4}, z: ${s.vehicle.z} })`);
              await sleep(120);
              await cdp.shot(resolve(outDir, '04-driveway-curb-crossing.png'));
              await cdp.eval(`window.__coastlineQA.clearCamera()`);
              shotDone = true;
            }
          }
        }
        await cdp.key('KeyW', 'keyup');
        const endSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
        const dist = endSnap.vehicle && startSnap.vehicle ? Math.hypot(endSnap.vehicle.x - startSnap.vehicle.x, endSnap.vehicle.z - startSnap.vehicle.z) : 0;
        results.push({ style: d.style, curbAtDrive: d.curbAtDrive, maxPitch, ySpan: maxY - minY, distMoved: dist });
      }
      const maxCurb = results.length ? Math.max(...results.map((r) => r.curbAtDrive)) : 0;
      const minDist = results.length ? Math.min(...results.map((r) => r.distMoved)) : 0;
      report.scenarios.driveways = { maxCurb, minDist, results };
      recordCheck('Residential driveway curb lowered <= 0.04m and drive-out >= 10m', maxCurb <= 0.04 && minDist >= 10, `max curb at driveway=${(maxCurb * 100).toFixed(1)}cm, min drive-out dist=${minDist.toFixed(1)}m`);
    }

    if (runScenario('doors')) {
      console.log('\n[Scenario 5] Vehicle Door Opening Check Across All 7 Hero Models');
      const models = ['coupe', 'gt4rs', 'vantage', 'gts911', 'gt', 'suv', 'supercar'];
      const doorResults = [];
      for (const kind of models) {
        await cdp.eval(`window.__coastlineQA.seatPlayerInActiveVehicle(); window.__coastlineQA.placeVehicle(2, 160, 0, 0);`);
        const loaded = await cdp.eval(`window.__coastlineQA.selectHeroVehicle(${JSON.stringify(kind)})`);
        await sleep(250);
        const wantShot = kind === 'coupe' || kind === 'gt4rs' || kind === 'vantage' || kind === 'suv';
        if (wantShot) {
          await cdp.eval(`window.__coastlineQA.setCamera({ x: 5.4, y: 1.45, z: 162.8 }, { x: 2.6, y: 0.85, z: 160 })`);
        }
        await cdp.tap('KeyF', 100);
        let peakAngle = 0;
        let shotTaken = false;
        for (let t = 0; t < 10; t++) {
          await sleep(60);
          const s = await cdp.eval(`window.__coastlineQA.snapshot()`);
          const a = Math.abs(s.vehicle?.doorAngle ?? 0);
          if (a >= peakAngle) peakAngle = a;
          if (wantShot && !shotTaken && a > 0.7) {
            await cdp.shot(resolve(outDir, `05-door-${kind}.png`));
            shotTaken = true;
          }
        }
        if (wantShot && !shotTaken) await cdp.shot(resolve(outDir, `05-door-${kind}.png`));
        if (wantShot) await cdp.eval(`window.__coastlineQA.clearCamera()`);
        doorResults.push({ kind, loaded, activeKind: (await cdp.eval(`window.__coastlineQA.snapshot()`)).vehicle?.heroActiveId, doorAngle: peakAngle });
      }
      const openedCount = doorResults.filter((r) => r.loaded && r.activeKind === r.kind && r.doorAngle > 0.35).length;
      report.scenarios.doors = { openedCount, total: doorResults.length, doorResults };
      recordCheck('All tested car models open driver door', openedCount === doorResults.length, `${openedCount}/${doorResults.length} models opened (${doorResults.map((r) => `${r.kind}:${r.doorAngle.toFixed(2)}`).join(', ')})`);
    }

    if (runScenario('hijack')) {
      console.log('\n[Scenario 8] Hijacked NPC Sedan & Police Cruiser Shared Layer');
      const hijackResults = [];
      for (const kind of ['sedan', 'cruiser']) {
        await cdp.eval(`window.__coastlineQA.setTimeOfDay(14.5)`);
        const boarded = await cdp.eval(`window.__coastlineQA.boardStreetVehicle(${JSON.stringify(kind)})`);
        let promoted = false;
        let wheelCount = 0;
        let hasLightbar = false;
        let maxSteer = 0;
        let peakDoor = 0;
        let distMoved = 0;
        if (boarded?.ok) {
          const deadline = Date.now() + 8000;
          while (Date.now() < deadline) {
            await sleep(120);
            const s = await cdp.eval(`window.__coastlineQA.snapshot()`);
            if (s.player?.mode === 'driving' && s.vehicle?.heroActiveId === kind) {
              promoted = true;
              wheelCount = s.vehicle.wheelCount ?? 0;
              hasLightbar = Boolean(s.vehicle.hasLightbar);
              break;
            }
          }
          if (promoted) {
            const startSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
            await cdp.key('KeyW', 'keydown');
            await cdp.key('KeyA', 'keydown');
            if (kind === 'cruiser') await cdp.key('KeyH', 'keydown');
            for (let i = 0; i < 12; i++) {
              await sleep(100);
              const s = await cdp.eval(`window.__coastlineQA.snapshot()`);
              maxSteer = Math.max(maxSteer, Math.abs(s.vehicle?.frontWheelSteer ?? 0));
              if (i === 7 && s.vehicle) {
                const vx = s.vehicle.x, vy = s.vehicle.y, vz = s.vehicle.z, yaw = s.vehicle.yaw;
                const fx = Math.sin(yaw), fz = Math.cos(yaw);
                const rx = fz, rz = -fx;
                await cdp.eval(`window.__coastlineQA.setCamera({ x: ${vx + fx * 3.8 + rx * 2.4}, y: ${vy + 1.3}, z: ${vz + fz * 3.8 + rz * 2.4} }, { x: ${vx + fx * 0.6}, y: ${vy + 0.65}, z: ${vz + fz * 0.6} })`);
                await sleep(80);
                await cdp.shot(resolve(outDir, `08-hijack-${kind}-drive.png`));
                await cdp.eval(`window.__coastlineQA.clearCamera()`);
              }
            }
            if (kind === 'cruiser') await cdp.key('KeyH', 'keyup');
            await cdp.key('KeyA', 'keyup');
            await cdp.key('KeyW', 'keyup');
            const endSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
            if (startSnap.vehicle && endSnap.vehicle) {
              distMoved = Math.hypot(endSnap.vehicle.x - startSnap.vehicle.x, endSnap.vehicle.z - startSnap.vehicle.z);
            }
            const doorZ = kind === 'sedan' ? 142 : 178;
            await cdp.eval(`window.__coastlineQA.placeVehicle(2, ${doorZ}, 0, 0)`);
            await sleep(220);
            await cdp.eval(`window.__coastlineQA.setCamera({ x: 5.4, y: 1.45, z: ${doorZ + 2.8} }, { x: 2.6, y: 0.85, z: ${doorZ} })`);
            await cdp.tap('KeyF', 100);
            let shotTaken = false;
            for (let t = 0; t < 10; t++) {
              await sleep(60);
              const s = await cdp.eval(`window.__coastlineQA.snapshot()`);
              const a = Math.abs(s.vehicle?.doorAngle ?? 0);
              if (a >= peakDoor) peakDoor = a;
              if (!shotTaken && a > 0.7) {
                await cdp.shot(resolve(outDir, `08-hijack-${kind}-door.png`));
                shotTaken = true;
              }
            }
            if (!shotTaken) await cdp.shot(resolve(outDir, `08-hijack-${kind}-door.png`));
            await cdp.eval(`window.__coastlineQA.clearCamera()`);
          }
        }
        hijackResults.push({ kind, boarded: Boolean(boarded?.ok), promoted, wheelCount, hasLightbar, maxSteer, peakDoor, distMoved });
      }
      report.scenarios.hijack = hijackResults;
      const allGood = hijackResults.length === 2 && hijackResults.every((r) => r.promoted && r.wheelCount === 4 && r.maxSteer > 0.15 && r.peakDoor > 0.35 && (r.kind !== 'cruiser' || r.hasLightbar));
      recordCheck('Hijacked sedan & cruiser promote with 4 turning wheels, doors, and lightbar', allGood, JSON.stringify(hijackResults.map((r) => `${r.kind}:prom=${r.promoted}/w=${r.wheelCount}/st=${r.maxSteer.toFixed(2)}/door=${r.peakDoor.toFixed(2)}/bar=${r.hasLightbar}`)));
    }

    if (runScenario('ragdoll')) {
      console.log('\n[Scenario 6] Player Ejection & Pedestrian Hit Ragdoll Frame Strips');
      await cdp.eval(`window.__coastlineQA.setTimeOfDay(14.5)`);
      await cdp.eval(`window.__coastlineQA.seatPlayerInActiveVehicle(); window.__coastlineQA.selectHeroVehicle('coupe')`);
      await cdp.eval(`window.__coastlineQA.placeVehicle(-2.2, 150, 0, 26)`);
      await sleep(250);
      await cdp.eval(`window.__coastlineQA.triggerEjection(20)`);
      const frames = [];
      let minGroundedHips = Infinity;
      const shotTimes = [180, 500, 980, 1400];
      let elapsedMs = 0;
      let nextShot = 0;
      while (elapsedMs <= 1850) {
        await sleep(90);
        elapsedMs += 90;
        const s = await cdp.eval(`window.__coastlineQA.snapshot()`);
        const p = s.player;
        if (p.grounded && typeof s.feet.hipsY === 'number') {
          minGroundedHips = Math.min(minGroundedHips, s.feet.hipsY);
        }
        if (nextShot < shotTimes.length && elapsedMs >= shotTimes[nextShot]) {
          const idx = nextShot + 1;
          nextShot++;
          await cdp.eval(`window.__coastlineQA.setCamera({ x: ${p.x + 3.6}, y: ${Math.max(1.35, p.y + 1.55)}, z: ${p.z + 1.2} }, { x: ${p.x}, y: ${Math.max(0.28, p.y + 0.35)}, z: ${p.z} })`);
          await sleep(45);
          await cdp.shot(resolve(outDir, `06-ragdoll-player-${idx}.png`));
          frames.push({ idx, y: p.y, grounded: p.grounded, hipsY: s.feet.hipsY, headY: s.feet.headY, speed: Math.hypot(p.vx, p.vz) });
        }
      }
      await cdp.eval(`window.__coastlineQA.clearCamera()`);
      await sleep(200);
      await cdp.eval(`window.__coastlineQA.seatPlayerInActiveVehicle(); window.__coastlineQA.placeVehicle(-2.2, 145, 0, 0)`);
      await sleep(300);
      const pedHit = await cdp.eval(`window.__coastlineQA.triggerPedestrianHit(15, -2.2, 152)`);
      const pedFrames = [];
      if (pedHit?.hit) {
        let trackX = pedHit.x, trackZ = pedHit.z;
        for (const [idx, waitMs] of [[1, 90], [2, 200], [3, 350], [4, 520]]) {
          await sleep(waitMs);
          const pos = await cdp.eval(`window.__coastlineQA.findWalkerNear(${trackX}, ${trackZ + (idx <= 2 ? 1.5 : 0.2)}, ${JSON.stringify(pedHit.citizenId)})`);
          if (pos) { trackX = pos.x; trackZ = pos.z; }
          const py = pos?.y ?? pedHit.y;
          await cdp.eval(`window.__coastlineQA.setCamera({ x: ${trackX + 3.8}, y: ${py + 1.75}, z: ${trackZ + 1.4} }, { x: ${trackX}, y: ${py + 0.45}, z: ${trackZ} })`);
          await sleep(50);
          await cdp.shot(resolve(outDir, `06-ragdoll-ped-${idx}.png`));
          pedFrames.push({
            idx, x: trackX, y: py, z: trackZ,
            fallen: pos?.fallen ?? 0, down: pos?.down ?? 0,
            moved: Math.hypot(trackX - pedHit.x, trackZ - pedHit.z),
          });
        }
        await cdp.eval(`window.__coastlineQA.clearCamera()`);
      }
      report.scenarios.ragdoll = { frames, minGroundedHips, pedHit, pedFrames };
      const minHips = Math.min(minGroundedHips, ...(frames.map((f) => typeof f.hipsY === 'number' ? f.hipsY : Infinity)));
      const groundedLow = minGroundedHips < 0.42 || frames.some((f) => f.grounded && typeof f.hipsY === 'number' && f.hipsY < 0.42);
      const finalGrounded = Boolean(frames.at(-1)?.grounded);
      const pedFell = pedFrames.some((f) => f.fallen > 0.3 || f.down > 0);
      const pedMoved = pedFrames.some((f) => f.moved > 1.0);
      recordCheck('Player & pedestrian ragdoll frames captured (grounded impact and recovery)', frames.length === 4 && pedFrames.length === 4 && groundedLow && finalGrounded && pedFell && pedMoved, `minHips=${minHips.toFixed(2)}, finalGrounded=${finalGrounded}, pedFell=${pedFell}, pedMoved=${pedMoved}, player=${JSON.stringify(frames.map((f) => `hips=${f.hipsY?.toFixed(2)}/head=${f.headY?.toFixed(2)}/g=${f.grounded}`))}, ped=${JSON.stringify(pedFrames.map((f) => `f=${f.fallen.toFixed(2)}/m=${f.moved.toFixed(1)}`))}`);
    }

    if (runScenario('damage')) {
      console.log('\n[Scenario 7] 3D Ballistic Hood, Burn-to-Explosion & Night Lighting');
      await cdp.eval(`window.__coastlineQA.seatPlayerInActiveVehicle(); window.__coastlineQA.selectHeroVehicle('coupe')`);
      await cdp.eval(`window.__coastlineQA.placeVehicle(2, 155, 0, 14)`);
      await sleep(250);
      await cdp.eval(`window.__coastlineQA.setTimeOfDay(22.5)`);
      await cdp.eval(`window.__coastlineQA.strikeActiveNose(45); window.__coastlineQA.strikeActiveNose(45);`);
      await sleep(220);
      const hoodSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
      const vx = hoodSnap.vehicle?.x ?? 2, vy = hoodSnap.vehicle?.y ?? 0, vz = hoodSnap.vehicle?.z ?? 155;
      await cdp.eval(`window.__coastlineQA.setCamera({ x: ${vx + 4.4}, y: ${vy + 2.2}, z: ${vz + 4.6} }, { x: ${vx}, y: ${vy + 1.1}, z: ${vz + 0.4} })`);
      await sleep(80);
      await cdp.shot(resolve(outDir, '07-damage-hood-night.png'));
      const hoodAirY = hoodSnap.vehicle?.hoodDebris?.y ?? null;
      await cdp.eval(`window.__coastlineQA.placePlayerOnFoot(${vx + 4.5}, ${vy + 0.05}, ${vz}, 0)`);
      await sleep(300);
      const beforeFire = await cdp.eval(`window.__coastlineQA.snapshot()`);
      const maxHp = beforeFire.vehicle?.maxHp ?? 350;
      const postDmg = await cdp.eval(`window.__coastlineQA.damageActiveVehicle(${Math.round(maxHp * 0.84)})`);
      const postDmgHp = postDmg?.hp ?? null;
      await sleep(1400);
      const burnSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
      const bx = burnSnap.vehicle?.x ?? vx, by = burnSnap.vehicle?.y ?? vy, bz = burnSnap.vehicle?.z ?? vz;
      await cdp.eval(`window.__coastlineQA.setCamera({ x: ${bx + 5.2}, y: ${by + 2.4}, z: ${bz + 5.2} }, { x: ${bx}, y: ${by + 0.9}, z: ${bz + 0.5} })`);
      await sleep(120);
      await cdp.shot(resolve(outDir, '07-damage-fire-night.png'));
      let wreckSnap = burnSnap;
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && (wreckSnap.vehicle?.hp ?? 1) > 0) {
        await sleep(350);
        wreckSnap = await cdp.eval(`window.__coastlineQA.snapshot()`);
      }
      await sleep(450);
      const wx = wreckSnap.vehicle?.x ?? bx, wy = wreckSnap.vehicle?.y ?? by, wz = wreckSnap.vehicle?.z ?? bz;
      await cdp.eval(`window.__coastlineQA.setCamera({ x: ${wx + 5.8}, y: ${wy + 2.8}, z: ${wz + 5.8} }, { x: ${wx}, y: ${wy + 0.8}, z: ${wz} })`);
      await sleep(120);
      await cdp.shot(resolve(outDir, '07-damage-wreck-night.png'));
      await cdp.eval(`window.__coastlineQA.clearCamera()`);
      const debrisList = hoodSnap.vehicle?.debrisKeys ?? [];
      const afterFireHp = burnSnap.vehicle?.hp ?? null;
      const finalHp = wreckSnap.vehicle?.hp ?? null;
      report.scenarios.damage = { hoodDebris: debrisList, hoodAirY, postDmgHp, afterFireHp, finalHp, burning: burnSnap.vehicle?.burning ?? false };
      recordCheck('3D hood detached, engine burned down, and auto-exploded into charred wreck', debrisList.includes('hood') && typeof hoodAirY === 'number' && hoodAirY > vy + 0.5 && typeof postDmgHp === 'number' && typeof afterFireHp === 'number' && afterFireHp > 0 && afterFireHp < postDmgHp - 1 && finalHp === 0, `debris=[${debrisList.join(',')}], hoodY=${hoodAirY?.toFixed(2)}, postDmgHp=${postDmgHp?.toFixed(1)}, burnHp=${afterFireHp?.toFixed(1)}, finalHp=${finalHp}`);
    }

    recordCheck('Zero console/page errors', consoleErrors.length === 0, `${consoleErrors.length} errors`);
    writeFileSync(resolve(outDir, 'report.json'), JSON.stringify(report, null, 2));
    console.log(`\nReport written to ${resolve(outDir, 'report.json')}`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) try { chromeProc.kill('SIGKILL'); } catch {}
    if (serverProc) {
      try {
        if (process.platform !== 'win32' && serverProc.pid) process.kill(-serverProc.pid, 'SIGTERM');
        else serverProc.kill('SIGTERM');
      } catch {
        try { serverProc.kill('SIGTERM'); } catch {}
      }
    }
    try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }

  if (args.strict && report.checks.some((c) => !c.ok)) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Playtest harness error:', err);
  process.exit(1);
});
