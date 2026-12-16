import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';

export const ENCODE = {
  quality: 210,
  shared: ['-ktx2', '-mipmap', '-y_flip'],
  sources: ['.jpg', '.png'],
} as const;

export type MapKind = 'diff' | 'nor_gl' | 'rough';

export function mapKind(file: string): MapKind {
  const stem = basename(file, extname(file));
  if (stem.endsWith('_nor_gl')) return 'nor_gl';
  if (stem.endsWith('_rough')) return 'rough';
  if (stem.endsWith('_diff')) return 'diff';
  throw new Error(`${file} is not a surface map: name it <surface>_diff, _nor_gl or _rough`);
}

export function encodeArgs(source: string, output: string): string[] {
  const kind = mapKind(source);
  const colour = kind === 'diff' ? [] : kind === 'nor_gl' ? ['-linear', '-normal_map', '-mip_renorm'] : ['-linear'];
  return [...ENCODE.shared, '-q', String(ENCODE.quality), ...colour, '-file', source, '-output_file', output];
}

function run(command: string, args: readonly string[]): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
    child.on('error', rejectRun);
    child.on('exit', code => code === 0 ? resolveRun() : rejectRun(new Error(`${command} exited with ${code} for ${args.join(' ')}`)));
  });
}

async function main(): Promise<void> {
  const [encoder, sourceDir, outputDir] = process.argv.slice(2);
  if (!encoder || !sourceDir || !outputDir) throw new Error('Usage: node tools/encode-surfaces.ts BASISU SOURCE_DIR OUTPUT_DIR');
  const files = (await readdir(sourceDir)).filter(file => (ENCODE.sources as readonly string[]).includes(extname(file))).sort();
  for (const file of files) mapKind(file);
  for (const file of files) {
    const output = join(resolve(outputDir), `${basename(file, extname(file))}.ktx2`);
    await run(encoder, encodeArgs(join(resolve(sourceDir), file), output));
    process.stdout.write(`${output}\n`);
  }
}

if (process.argv[1] === import.meta.filename) await main();
