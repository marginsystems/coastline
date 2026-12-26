export const RANGE_FORMAT = {
  version: 1,
  maxHeader: 4096,
  maxEdge: 2048,
  maxCells: 1024 * 1024,
  columnsPerStrip: 16,
  heightBounds: [-80, 2600],
  centre: 128,
  gain: 127,
  lightPlanes: 5,
} as const;

export interface RangeGrid {
  version: number;
  width: number;
  height: number;
  angle: number;
  radii: [number, number];
  quantum: number;
  origin: [number, number];
  skyScale: number;
  bounceScale: number;
  skyHash: string;
  sourceHash: string;
  samples: number;
  bounces: number;
  blender: string;
}

export interface MountainSurface {
  grid: RangeGrid;
  positions: Float32Array;
  uv: Float32Array;
  indices: Uint32Array;
  strips: number[];
  normal: Uint8Array;
  sunlight: Uint8Array;
  skylight: Uint8Array;
}

function readHeader(bytes: Uint8Array): { grid: RangeGrid; offset: number } {
  if (bytes.length < 4) throw new Error('Missing Malibu terrain header');
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const offset = length + 4;
  if (length > RANGE_FORMAT.maxHeader || offset >= bytes.length) throw new Error('Truncated Malibu terrain header');
  const grid = JSON.parse(new TextDecoder().decode(bytes.subarray(4, offset))) as RangeGrid;
  const { width, height, angle, radii, quantum, skyScale, bounceScale } = grid;
  const extent = (n: number): boolean => Number.isSafeInteger(n) && n > 0 && n <= RANGE_FORMAT.maxEdge;
  const positive = (n: number): boolean => Number.isFinite(n) && n > 0;
  if (grid.version !== RANGE_FORMAT.version || !extent(width) || !extent(height) || width * height > RANGE_FORMAT.maxCells
    || !Array.isArray(radii) || radii.length !== 2 || !radii.every(positive) || radii[0] < 1900 || radii[1] <= radii[0] || radii[1] > 30000
    || ![quantum, skyScale, bounceScale, angle].every(positive) || angle > Math.PI || quantum > 1) {
    throw new Error('Invalid Malibu terrain grid');
  }
  const expected = offset + 2 * (2 * width + 1) * (2 * height + 1) + width * height * RANGE_FORMAT.lightPlanes;
  if (expected !== bytes.length) throw new Error('Invalid Malibu terrain dimensions');
  return { grid, offset };
}

function heightsAt(bytes: Uint8Array, offset: number, grid: RangeGrid): Float32Array {
  const width = 2 * grid.width + 1;
  const values = new Float32Array(width * (2 * grid.height + 1));
  const [min, max] = RANGE_FORMAT.heightBounds;
  let step = 0;
  for (let i = 0; i < values.length; i++) {
    if (i % width === 0) step = 0;
    const code = (bytes[offset + i] ?? 0) | ((bytes[offset + values.length + i] ?? 0) << 8);
    step += ((code >>> 1) ^ -(code & 1)) * grid.quantum;
    const height = step + (values[i - width] ?? 0);
    if (height < min || height > max) throw new Error('Invalid Malibu terrain elevation');
    values[i] = height;
  }
  return values;
}

function triangulate(width: number, height: number): Pick<MountainSurface, 'indices' | 'strips'> {
  const indices = new Uint32Array(width * height * 6);
  const strips: number[] = [];
  const step = RANGE_FORMAT.columnsPerStrip;
  let cursor = 0;
  for (let start = 0; start < width; start += step) {
    const end = Math.min(start + step, width);
    const first = cursor;
    for (let row = 0; row < height; row++) {
      for (let col = start; col < end; col++) {
        const a = row * (width + 1) + col, b = a + 1, c = a + width + 1;
        indices[cursor++] = a;
        indices[cursor++] = b;
        indices[cursor++] = c;
        indices[cursor++] = b;
        indices[cursor++] = c + 1;
        indices[cursor++] = c;
      }
    }
    strips.push(cursor - first);
  }
  return { indices, strips };
}

function relief(grid: RangeGrid, heights: Float32Array): Pick<MountainSurface, 'positions' | 'uv' | 'normal'> {
  const { width, height, radii, angle } = grid;
  const across = 2 * width + 1;
  const points = (width + 1) * (height + 1);
  const positions = new Float32Array(points * 3);
  const uv = new Float32Array(points * 2);
  const normal = new Uint8Array(heights.length * 2);
  const sine = new Float64Array(across), cosine = new Float64Array(across);
  const spacing = angle / width;
  for (let col = 0; col < across; col++) {
    const bearing = (col - width) * spacing;
    sine[col] = Math.sin(bearing);
    cosine[col] = Math.cos(bearing);
  }
  const growth = (radii[1] / radii[0]) ** (1 / (height * 2));
  let vertex = 0;
  for (let row = 0; row <= height * 2; row++) {
    const radius = radii[0] * growth ** row;
    const prev = row === 0 ? 0 : across, next = row === height * 2 ? 0 : across;
    const span = radius * ((next ? growth : 1) - (prev ? 1 / growth : 1));
    for (let col = 0; col < across; col++) {
      const i = row * across + col, s = sine[col] ?? 0, c = cosine[col] ?? 0;
      const left = col > 0 ? 1 : 0, right = col < across - 1 ? 1 : 0;
      const around = ((heights[i + right] ?? 0) - (heights[i - left] ?? 0)) / (radius * spacing * (left + right));
      const radial = ((heights[i + next] ?? 0) - (heights[i - prev] ?? 0)) / span;
      const scale = RANGE_FORMAT.gain / Math.sqrt(1 + around * around + radial * radial);
      normal[2 * i] = Math.round(RANGE_FORMAT.centre - scale * (around * c + radial * s));
      normal[2 * i + 1] = Math.round(RANGE_FORMAT.centre + scale * (radial * c - around * s));
      if ((row | col) & 1) continue;
      positions[vertex * 3] = radius * s;
      positions[vertex * 3 + 1] = heights[i] ?? 0;
      positions[vertex * 3 + 2] = -radius * c;
      uv[vertex * 2] = col / (width * 2);
      uv[vertex * 2 + 1] = row / (height * 2);
      vertex++;
    }
  }
  return { positions, uv, normal };
}

export function decodeMountainSurface(buffer: ArrayBuffer): MountainSurface {
  const bytes = new Uint8Array(buffer);
  const { grid, offset } = readHeader(bytes);
  const heights = heightsAt(bytes, offset, grid);
  const cells = grid.width * grid.height;
  const start = offset + heights.length * 2;
  const sunlight = new Uint8Array(cells * 4);
  for (let i = 0; i < cells; i++) {
    sunlight[i * 4] = bytes[start + i] ?? 0;
    sunlight[i * 4 + 1] = bytes[start + cells + i] ?? 0;
    sunlight[i * 4 + 2] = bytes[start + cells * 2 + i] ?? 0;
    sunlight[i * 4 + 3] = bytes[start + cells * 3 + i] ?? 0;
  }
  const skylight = bytes.slice(start + cells * 4);
  return { grid, ...relief(grid, heights), ...triangulate(grid.width, grid.height), sunlight, skylight };
}
