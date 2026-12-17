import * as THREE from 'three';

export const ROAD_SECTORS = {
  cellMetres: 360,
} as const;

function allocateTypedArray(source: THREE.TypedArray, length: number): THREE.TypedArray {
  if (source instanceof Float32Array) return new Float32Array(length);
  if (source instanceof Uint16Array) return new Uint16Array(length);
  if (source instanceof Uint32Array) return new Uint32Array(length);
  if (source instanceof Int32Array) return new Int32Array(length);
  if (source instanceof Uint8Array) return new Uint8Array(length);
  if (source instanceof Int16Array) return new Int16Array(length);
  if (source instanceof Int8Array) return new Int8Array(length);
  if (source instanceof Float64Array) return new Float64Array(length);
  return new Float32Array(length);
}

function cellId(x: number, z: number, cellSize: number): number {
  const cx = Math.floor(x / cellSize) + 32768;
  const cz = Math.floor(z / cellSize) + 32768;
  return cx * 65536 + cz;
}

export function splitGeometryBySector(
  source: THREE.BufferGeometry,
  cellSize: number = ROAD_SECTORS.cellMetres,
): THREE.BufferGeometry[] {
  const position = source.getAttribute('position');
  if (!position) return [];
  const index = source.getIndex();
  const triCount = Math.floor((index ? index.count : position.count) / 3);
  if (triCount === 0) return [];

  const posArray = position.array;
  const idxArray = index ? index.array : null;
  const cellIndexByKey = new Map<number, number>();
  const cellCounts: number[] = [];
  const triCells = new Uint32Array(triCount);

  for (let t = 0; t < triCount; t++) {
    const base = t * 3;
    const a = idxArray ? (idxArray[base] ?? 0) : base;
    const b = idxArray ? (idxArray[base + 1] ?? 0) : base + 1;
    const c = idxArray ? (idxArray[base + 2] ?? 0) : base + 2;
    const mx = ((posArray[a * 3] ?? 0) + (posArray[b * 3] ?? 0) + (posArray[c * 3] ?? 0)) / 3;
    const mz = ((posArray[a * 3 + 2] ?? 0) + (posArray[b * 3 + 2] ?? 0) + (posArray[c * 3 + 2] ?? 0)) / 3;
    const key = cellId(mx, mz, cellSize);
    let ci = cellIndexByKey.get(key);
    if (ci === undefined) {
      ci = cellCounts.length;
      cellIndexByKey.set(key, ci);
      cellCounts.push(0);
    }
    triCells[t] = ci;
    cellCounts[ci] = (cellCounts[ci] ?? 0) + 1;
  }

  if (cellCounts.length <= 1) {
    source.computeBoundingBox();
    source.computeBoundingSphere();
    return [source];
  }

  const numCells = cellCounts.length;
  const cellOffsets = new Uint32Array(numCells + 1);
  for (let c = 0; c < numCells; c++) {
    cellOffsets[c + 1] = (cellOffsets[c] ?? 0) + (cellCounts[c] ?? 0);
  }
  const writeCursor = cellOffsets.slice(0, numCells);
  const groupedTris = new Uint32Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const ci = triCells[t] ?? 0;
    const slot = writeCursor[ci] ?? 0;
    groupedTris[slot] = t;
    writeCursor[ci] = slot + 1;
  }

  const attributes = Object.entries(source.attributes).filter(
    (entry): entry is [string, THREE.BufferAttribute] => entry[1] instanceof THREE.BufferAttribute,
  );
  const out: THREE.BufferGeometry[] = [];

  if (idxArray) {
    const vertCount = position.count;
    const seenStamp = new Int32Array(vertCount);
    const remap = new Int32Array(vertCount);
    const cellVerts = new Uint32Array(vertCount);
    let stamp = 0;

    for (let c = 0; c < numCells; c++) {
      const start = cellOffsets[c] ?? 0;
      const end = cellOffsets[c + 1] ?? 0;
      const countTris = end - start;
      if (countTris === 0) continue;
      stamp++;
      let uCount = 0;
      const rawIndices = new Uint32Array(countTris * 3);
      for (let i = 0; i < countTris; i++) {
        const t = (groupedTris[start + i] ?? 0) * 3;
        for (let k = 0; k < 3; k++) {
          const v = idxArray[t + k] ?? 0;
          let local = remap[v] ?? 0;
          if (seenStamp[v] !== stamp) {
            seenStamp[v] = stamp;
            local = uCount++;
            remap[v] = local;
            cellVerts[local] = v;
          }
          rawIndices[i * 3 + k] = local;
        }
      }
      const sector = new THREE.BufferGeometry();
      for (const [name, attr] of attributes) {
        const itemSize = attr.itemSize;
        const src = attr.array;
        const dst = allocateTypedArray(src, uCount * itemSize);
        for (let u = 0; u < uCount; u++) {
          const srcBase = (cellVerts[u] ?? 0) * itemSize;
          const dstBase = u * itemSize;
          for (let k = 0; k < itemSize; k++) dst[dstBase + k] = src[srcBase + k] ?? 0;
        }
        sector.setAttribute(name, new THREE.BufferAttribute(dst, itemSize, attr.normalized));
      }
      const sectorIdx = uCount <= 65535 ? new Uint16Array(rawIndices) : rawIndices;
      sector.setIndex(new THREE.BufferAttribute(sectorIdx, 1));
      sector.computeBoundingBox();
      sector.computeBoundingSphere();
      out.push(sector);
    }
    return out;
  }

  for (let c = 0; c < numCells; c++) {
    const start = cellOffsets[c] ?? 0;
    const end = cellOffsets[c + 1] ?? 0;
    const countTris = end - start;
    if (countTris === 0) continue;
    const uCount = countTris * 3;
    const sector = new THREE.BufferGeometry();
    for (const [name, attr] of attributes) {
      const itemSize = attr.itemSize;
      const src = attr.array;
      const dst = allocateTypedArray(src, uCount * itemSize);
      for (let i = 0; i < countTris; i++) {
        const srcBase = (groupedTris[start + i] ?? 0) * 3 * itemSize;
        const dstBase = i * 3 * itemSize;
        for (let k = 0; k < 3 * itemSize; k++) dst[dstBase + k] = src[srcBase + k] ?? 0;
      }
      sector.setAttribute(name, new THREE.BufferAttribute(dst, itemSize, attr.normalized));
    }
    sector.computeBoundingBox();
    sector.computeBoundingSphere();
    out.push(sector);
  }
  return out;
}
