import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SHIMMER = {
  defaultUrl: 'http://localhost:5190/tools/road-shimmer.html',
  viewportWidth: 1720,
  viewportHeight: 900,
  referenceScale: 3,
  timeoutMs: 240000,
  runs: [
    { pose: 'road', pan: 0.0004, dpr: 1 },
    { pose: 'road', pan: 0.002, dpr: 1 },
    { pose: 'crossing', pan: 0.0004, dpr: 1 },
    { pose: 'sun', pan: 0.002, dpr: 1 },
    { pose: 'road', pan: 0.002, dpr: 2 },
  ],
  stills: ['road', 'crossing', 'sun', 'hills', 'ranges'],
} as const;

interface ProbePage {
  on(event: 'console', listener: (message: { type(): string; text(): string }) => void): void;
  goto(url: string, opts: { waitUntil: string }): Promise<unknown>;
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>;
  evaluate<T>(fn: string): Promise<T>;
  close(): Promise<void>;
}

interface ProbeContext {
  newPage(): Promise<ProbePage>;
  close(): Promise<void>;
}

interface ProbeBrowser {
  newContext(opts: { viewport: { width: number; height: number }; deviceScaleFactor: number }): Promise<ProbeContext>;
  close(): Promise<void>;
}

interface ProbeModule {
  chromium: { launch(opts: { headless: boolean; args: string[] }): Promise<ProbeBrowser> };
}

interface BandStats {
  pixels: number;
  temporalVariance: number;
  flicker: number;
}

interface ProbeResult {
  error?: string;
  total: BandStats;
  bands: Record<string, BandStats>;
  drawMs: number;
  heat: string;
}

interface Run {
  readonly pose: string;
  readonly pan: number;
  readonly dpr: number;
}

const playwright = [process.env['PLAYWRIGHT_PATH'] ?? '', resolve(process.cwd(), 'node_modules/playwright/index.mjs')].find((path) => path.length > 0 && existsSync(path));
if (!playwright) {
  console.error('Playwright not found. Set PLAYWRIGHT_PATH or run: npm install --no-save playwright && npx playwright install chromium');
  process.exit(1);
}

const pw = (await import(pathToFileURL(playwright).href)) as ProbeModule;
const baseUrl = process.env['SHIMMER_URL'] ?? SHIMMER.defaultUrl;
const outDir = process.env['SHIMMER_OUT'] ?? '';
const tag = process.env['SHIMMER_TAG'] ?? 'probe';
const extra = process.env['SHIMMER_QUERY'] ?? '';
const quick = process.env['SHIMMER_QUICK'] === '1';
const stillsOnly = process.env['SHIMMER_STILLS'];
const stills: readonly string[] = stillsOnly ? stillsOnly.split(',') : SHIMMER.stills;
const runs: readonly Run[] = stillsOnly ? [] : quick
  ? [{ pose: process.env['SHIMMER_POSE'] ?? 'road', pan: Number(process.env['SHIMMER_PAN'] ?? '0.002'), dpr: 1 }]
  : SHIMMER.runs;
const browser = await pw.chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist'] });

async function probe(run: Run, supersample: number): Promise<ProbeResult> {
  const context = await browser.newContext({ viewport: { width: SHIMMER.viewportWidth, height: SHIMMER.viewportHeight }, deviceScaleFactor: run.dpr * supersample });
  try {
    const page = await context.newPage();
    const ss = supersample > 1 ? `&ss=${run.dpr * supersample}` : '';
    await page.goto(`${baseUrl}?pose=${run.pose}&pan=${run.pan}${ss}${extra}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('window.probeResult !== undefined', undefined, { timeout: SHIMMER.timeoutMs });
    const result = await page.evaluate<ProbeResult>('window.probeResult');
    if (result.error) throw new Error(result.error);
    return result;
  } finally {
    await context.close();
  }
}

const cell = (value: number): string => value.toFixed(3).padStart(9);

try {
  if (outDir) mkdirSync(outDir, { recursive: true });
  for (const run of runs) {
    const native = await probe(run, 1);
    const reference = quick ? null : await probe(run, SHIMMER.referenceScale);
    console.log(`${run.pose} pan ${run.pan} rad/frame at ${run.dpr}x, draw ${native.drawMs.toFixed(1)} ms/frame`);
    console.log('  band    variance reference   excess  |  flicker reference   excess');
    const rows: [string, BandStats, BandStats | undefined][] = [['road', native.total, reference?.total], ...Object.entries(native.bands).map(([band, stats]): [string, BandStats, BandStats | undefined] => [band, stats, reference?.bands[band]])];
    for (const [band, stats, truth] of rows) {
      if (!truth) {
        console.log(`  ${band.padEnd(5)}${cell(stats.temporalVariance)}       -        -  |${cell(stats.flicker)}       -        -`);
        continue;
      }
      const v = truth.temporalVariance, f = truth.flicker;
      console.log(`  ${band.padEnd(5)}${cell(stats.temporalVariance)}${cell(v)}${cell(stats.temporalVariance - v)}  |${cell(stats.flicker)}${cell(f)}${cell(stats.flicker - f)}`);
    }
    if (outDir) writeFileSync(resolve(outDir, `${tag}-flicker-${run.pose}-${run.pan}-${run.dpr}x.png`), Buffer.from(native.heat.split(',')[1] ?? '', 'base64'));
  }
  if (outDir && !quick) {
    const context = await browser.newContext({ viewport: { width: SHIMMER.viewportWidth, height: SHIMMER.viewportHeight }, deviceScaleFactor: 1 });
    for (const pose of stills) {
      const page = await context.newPage();
      page.on('console', (message) => { if (message.type() === 'error') console.error(message.text().slice(0, 1500)); });
      await page.goto(`${baseUrl}?pose=${pose}&measure=0${extra}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction('window.probeReady === true || window.probeResult !== undefined', undefined, { timeout: SHIMMER.timeoutMs });
      const data = await page.evaluate<string>('window.probeStill ? window.probeStill() : ""');
      if (data) writeFileSync(resolve(outDir, `${tag}-${pose}.png`), Buffer.from(data.split(',')[1] ?? '', 'base64'));
      await page.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
}
