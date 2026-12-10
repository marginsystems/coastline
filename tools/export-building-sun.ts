import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createServer } from 'vite';

const [browserPath, output] = process.argv.slice(2);
if (!browserPath || !output) throw new Error('Usage: node tools/export-building-sun.ts CHROMIUM_EXECUTABLE SCENE.json');
const target = resolve(output);
const profile = await mkdtemp(join(tmpdir(), 'coastline-building-sun-'));
const page = '/building-sun-capture';
let complete: () => void = () => {};
let fail: (error: unknown) => void = () => {};
const captured = new Promise<void>((resolveCapture, rejectCapture) => {
  complete = resolveCapture;
  fail = rejectCapture;
});
const server = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, open: false, ws: false },
  plugins: [{
    name: 'coastline-building-sun-export',
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        if (request.url === page && request.method === 'GET') {
          response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.end('<!doctype html><script type="module" src="/tools/town-building-sun-scene.ts"></script>');
        } else if (request.url === '/building-sun-scene' && request.method === 'POST') {
          void pipeline(request, createWriteStream(target)).then(() => {
            response.end('Saved');
            complete();
          }, fail);
        } else if (request.url === '/building-sun-error' && request.method === 'POST') {
          request.setEncoding('utf8');
          request.on('data', (error: string) => fail(new Error(error)));
          response.end();
        } else next();
      });
    },
  }],
});
await server.listen();
const address = server.httpServer?.address();
if (!address || typeof address === 'string') throw new Error('The geometry export server did not start');
const browser = spawn(browserPath, [
  '--headless', '--disable-background-networking', '--disable-extensions', '--no-first-run',
  '--no-default-browser-check', `--user-data-dir=${profile}`, `http://127.0.0.1:${address.port}${page}`,
]);
browser.on('error', fail);
browser.on('exit', (code) => fail(new Error(`Chromium exited before finishing the geometry export (${code})`)));
const timeout = setTimeout(() => fail(new Error('Timed out exporting the Malibu building geometry')), 120_000);
try {
  await captured;
  process.stdout.write(`Saved ${target}\n`);
} finally {
  clearTimeout(timeout);
  browser.kill();
  server.httpServer?.closeAllConnections();
  await server.close();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
