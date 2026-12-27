import { DataUtils } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export const PANORAMA_RGBE = {
  original: 'malibu_sky_4k.hdr',
  packed: 'malibu_sky_4k.bin',
  width: 4096,
  height: 2048,
  maxHalf: 65504,
  gzipMinBytes: 18,
} as const;

function halfFloatTable(): Uint16Array {
  const table = new Uint16Array(256 * 256);
  for (let exponent = 0; exponent < 256; exponent++) {
    const scale = 2 ** (exponent - 128) / 255;
    for (let channel = 0; channel < 256; channel++) {
      table[exponent * 256 + channel] = DataUtils.toHalfFloat(Math.min(channel * scale, PANORAMA_RGBE.maxHalf));
    }
  }
  return table;
}

export interface PanoramaSource {
  readonly source: Blob;
  readonly packed: boolean;
}

export async function decodePanorama({ source, packed }: PanoramaSource) {
  if (!packed) {
    const { width, height, data } = new HDRLoader().parse(await source.arrayBuffer());
    if (!width || !height || !(data instanceof Uint16Array) || !(data.buffer instanceof ArrayBuffer)) {
      throw new Error('Expected a half-float panorama');
    }
    return { width, height, data: new Uint16Array(data.buffer, data.byteOffset, data.length) };
  }
  if (typeof DecompressionStream === 'undefined') {
    const { gunzipSync } = await import('three/examples/jsm/libs/fflate.module.js');
    const data = await source.arrayBuffer();
    const { width, height, gzipMinBytes } = PANORAMA_RGBE;
    if (data.byteLength < gzipMinBytes || new DataView(data).getUint32(data.byteLength - 4, true) !== width * height * 4) {
      throw new Error('Invalid packed sky trailer');
    }
    return decodePanoramaRgbe(gunzipSync(new Uint8Array(data)));
  }
  const stream = source.stream().pipeThrough(new DecompressionStream('gzip'));
  return decodePanoramaRgbe(new Uint8Array(await new Response(stream).arrayBuffer()));
}

export function decodePanoramaRgbe(source: Uint8Array) {
  const { width, height } = PANORAMA_RGBE;
  const plane = width * height;
  if (source.length !== plane * 4) throw new Error('Invalid packed sky dimensions');
  const half = halfFloatTable();
  const opaque = DataUtils.toHalfFloat(1);
  const data = new Uint16Array(plane * 4);
  for (let i = 1; i < source.length; i++) source[i] = (source[i] ?? 0) + (source[i - 1] ?? 0);
  for (let pixel = 0; pixel < plane; pixel++) {
    const green = source[pixel + plane] ?? 0;
    const red = ((source[pixel] ?? 0) + green) & 255;
    const blue = ((source[pixel + 2 * plane] ?? 0) + green) & 255;
    const base = (source[pixel + 3 * plane] ?? 0) << 8;
    data[4 * pixel] = half[base + red] ?? 0;
    data[4 * pixel + 1] = half[base + green] ?? 0;
    data[4 * pixel + 2] = half[base + blue] ?? 0;
    data[4 * pixel + 3] = opaque;
  }
  return { data, width, height };
}
