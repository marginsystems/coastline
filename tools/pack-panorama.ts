import { createHash } from 'node:crypto';
import { readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { PANORAMA_RGBE } from '../src/render/panorama-rgbe.ts';

const { width, height } = PANORAMA_RGBE;
const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`;

export function packPanorama(source: Uint8Array): Uint8Array {
  for (let i = 0; i < header.length; i++) {
    if (source[i] !== header.charCodeAt(i)) throw new Error('Invalid 4K RGBE panorama');
  }
  let offset = header.length;
  const scanline = new Uint8Array(width * 4);
  const plane = width * height;
  const delta = new Uint8Array(plane * 4);
  for (let y = 0; y < height; y++) {
    if (source[offset++] !== 2 || source[offset++] !== 2 ||
        source[offset++] !== (width >> 8) || source[offset++] !== (width & 255)) throw new Error('Invalid 4K RGBE panorama');
    let written = 0;
    for (let end: number = width; end <= scanline.length; end += width) {
      while (written < end) {
        const packet = source[offset++] ?? 0;
        const repeated = packet > 128;
        const count = repeated ? packet - 128 : packet;
        const next = written + count;
        if (!count || next > end || offset + (repeated ? 1 : count) > source.length) throw new Error('Invalid 4K RGBE panorama');
        if (repeated) {
          const value = source[offset++] ?? 0;
          while (written < next) scanline[written++] = value;
        } else {
          while (written < next) scanline[written++] = source[offset++] ?? 0;
        }
      }
    }
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x;
      const green = scanline[x + width] ?? 0;
      delta[pixel] = (scanline[x] ?? 0) - green;
      delta[pixel + plane] = green;
      delta[pixel + 2 * plane] = (scanline[x + 2 * width] ?? 0) - green;
      delta[pixel + 3 * plane] = scanline[x + 3 * width] ?? 0;
    }
  }
  if (offset !== source.length) throw new Error('Trailing 4K RGBE data');
  for (let i = delta.length - 1; i > 0; i--) delta[i] = (delta[i] ?? 0) - (delta[i - 1] ?? 0);
  return gzipSync(delta);
}

const digest = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

export async function packBuiltPanorama(directory: string): Promise<void> {
  const output = await realpath(join(directory, 'hdr'));
  if (output === await realpath('public/hdr')) throw new Error('The sky build needs a separate output directory');
  const original = join(output, PANORAMA_RGBE.original);
  const manifest = join(output, 'sky.json');
  const source = await readFile(original);
  const metadata = JSON.parse(await readFile(manifest, 'utf8'));
  if (metadata.sha256 !== digest(source)) throw new Error('Unexpected sky panorama digest');
  const packed = packPanorama(source);
  const runtime = { file: PANORAMA_RGBE.packed, encoding: 'gzip-rgbe-delta-v1', sha256: digest(packed) };
  await writeFile(join(output, runtime.file), packed);
  await writeFile(manifest, JSON.stringify({ ...metadata, runtime }, null, 2) + '\n');
  await unlink(original);
}
