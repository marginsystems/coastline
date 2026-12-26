export const PROBE_FORMAT = {
  version: 1,
  levels: 4,
  layersPerLevel: 4,
  channels: 4,
  coefficients: 7,
  fields: 2,
  metadataPlanes: 2,
  maxEdge: 2048,
  maxBytes: 128 * 1024 * 1024,
  maxHeader: 8192,
  midpoint: 128,
  full: 255,
} as const;

type RGB = [number, number, number];

export interface ProbeGrid {
  version: number;
  origin: [number, number];
  width: number;
  depth: number;
  heights: [number, number, number, number];
  spacing: number;
  coarse: number;
  count: number;
  masked: number;
  ranges: [RGB, RGB];
  openSky: [number, number, number, number, number, number, number];
  floorRange: number;
  samples: number;
  bounces: number;
  sun: RGB;
  sceneHash: string;
  skyHash: string;
}

const { levels, layersPerLevel, channels, coefficients, fields, metadataPlanes, midpoint, full } = PROBE_FORMAT;

function vector(values: unknown, size: number): values is number[] {
  return Array.isArray(values) && values.length === size && values.every(Number.isFinite);
}

function readGrid(bytes: Uint8Array): ProbeGrid {
  if (bytes.byteLength < 4) throw new Error('Truncated street probe file');
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  if (size > PROBE_FORMAT.maxHeader || size + 4 > bytes.byteLength) throw new Error('Invalid street probe header');
  const grid = JSON.parse(new TextDecoder().decode(bytes.subarray(4, size + 4))) as ProbeGrid;
  const { version, width, depth, coarse, count, heights, ranges } = grid;
  const shape = [width, depth, coarse, count].every(n => Number.isSafeInteger(n) && n > 0);
  const edge = (n: number) => n <= PROBE_FORMAT.maxEdge && n > coarse && (n - 1) % coarse === 0;
  if (version !== PROBE_FORMAT.version || !shape || !edge(width) || !edge(depth)
    || !vector(grid.openSky, coefficients) || grid.openSky[1] <= 0 || grid.openSky.slice(3).some(n => n <= 0)
    || !vector(grid.origin, 2) || !vector(heights, levels) || heights.some((y, i) => y <= (heights[i - 1] ?? 0))
    || !Array.isArray(ranges) || ranges.length !== fields || !ranges.every(rgb => vector(rgb, 3) && rgb.every(n => n > 0))
    || ![grid.floorRange, grid.spacing].every(n => Number.isFinite(n) && n > 0)) {
    throw new Error('Invalid street probe grid');
  }
  const cells = width * depth;
  if (cells * levels * layersPerLevel * channels > PROBE_FORMAT.maxBytes || count > cells * levels
    || size + 4 + cells * metadataPlanes + count * fields * coefficients !== bytes.byteLength) {
    throw new Error('Invalid street probe dimensions');
  }
  return grid;
}

function restoreChannels(bytes: Uint8Array, from: number, count: number): void {
  for (let channel = 0; channel < coefficients; channel++) {
    const start = from + channel * count;
    let previous = 0;
    for (let i = start; i < start + count; i++) {
      previous = (previous + (bytes[i] ?? 0)) & full;
      bytes[i] = previous;
    }
  }
}

function scatter(bytes: Uint8Array, from: number, mask: Uint8Array, bit: number, count: number, data: Uint8Array,
  base: number, floor: Uint8Array | null): void {
  restoreChannels(bytes, from, count);
  const stride = mask.length * channels;
  let index = from;
  for (let cell = 0, p = base; cell < mask.length; cell++, p += channels) {
    data[p] = data[p + 1] = data[p + 2] = midpoint;
    if (floor) data[p + stride + 3] = floor[cell] ?? 0;
    if (((mask[cell] ?? 0) & bit) === 0) continue;
    data[p] = bytes[index] ?? 0;
    data[p + 1] = bytes[index + count] ?? 0;
    data[p + 2] = bytes[index + 2 * count] ?? 0;
    data[p + 3] = bytes[index + 3 * count] ?? 0;
    const green = bytes[index + 5 * count] ?? 0;
    data[p + stride] = green + (bytes[index + 4 * count] ?? 0);
    data[p + stride + 1] = green;
    data[p + stride + 2] = green + (bytes[index + 6 * count] ?? 0);
    if (!floor) data[p + stride + 3] = full;
    index++;
  }
}

function interpolate(grid: ProbeGrid, data: Uint8Array, mask: Uint8Array, level: number): void {
  const { width, depth, coarse } = grid;
  const stride = width * depth * channels;
  const selected = 1 << level, blocked = selected << levels;
  const row = coarse * width * channels, col = coarse * channels;
  const area = coarse * coarse;
  for (let z = 0; z < depth; z++) {
    const dz = z % coarse;
    const z0 = (z - dz) * width;
    for (let x = 0; x < width; x++) {
      const cell = z * width + x;
      if ((mask[cell] ?? 0) & (selected | blocked)) continue;
      const dx = x % coarse;
      if (dx === 0 && dz === 0) throw new Error('Missing street probe anchor');
      const left = channels * (z0 + x - dx);
      const right = dx ? left + col : left;
      const bottom = dz ? row : 0;
      const a = (coarse - dx) * (coarse - dz), b = dx * (coarse - dz);
      const c = (coarse - dx) * dz, d = dx * dz;
      for (let layer = 0; layer < layersPerLevel; layer++) {
        const start = (level * layersPerLevel + layer) * stride;
        const size = layer === layersPerLevel - 1 ? channels - 1 : channels;
        for (let channel = 0; channel < size; channel++) {
          const p = start + channel;
          const top = a * (data[p + left] ?? 0) + b * (data[p + right] ?? 0);
          const low = c * (data[p + bottom + left] ?? 0) + d * (data[p + bottom + right] ?? 0);
          data[p + cell * channels] = Math.round((top + low) / area);
        }
      }
    }
  }
}

export function decodeStreetProbes(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  const grid = readGrid(bytes);
  const cells = grid.width * grid.depth;
  const offset = 4 + new DataView(buffer).getUint32(0, true);
  const mask = bytes.subarray(offset, offset + cells);
  const floor = bytes.subarray(offset + cells, offset + cells * metadataPlanes);
  const counts = Array.from({ length: levels }, () => 0);
  let masked = 0;
  for (const bits of mask) {
    if (bits & (bits >> levels)) throw new Error('A street probe intersects a solid');
    for (let level = 0; level < levels; level++) {
      counts[level] = (counts[level] ?? 0) + ((bits >> level) & 1);
      masked += (bits >> (level + levels)) & 1;
    }
  }
  if (counts.reduce((total, n) => total + n, 0) !== grid.count || masked !== grid.masked) throw new Error('Street probe count mismatch');
  const data = new Uint8Array(cells * levels * layersPerLevel * channels);
  let from = offset + cells * metadataPlanes;
  for (let level = 0; level < levels; level++) {
    const count = counts[level] ?? 0;
    for (let field = 0; field < fields; field++) {
      const base = (level * layersPerLevel + field * 2) * cells * channels;
      scatter(bytes, from, mask, 1 << level, count, data, base, field ? floor : null);
      from += count * coefficients;
    }
    interpolate(grid, data, mask, level);
  }
  return { grid, data };
}
