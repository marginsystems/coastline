import * as THREE from 'three';
import type { RoadBuffers } from './road-surfaces.ts';

interface PavingAttribute {
  readonly name: string;
  readonly array: THREE.TypedArray;
  readonly size: number;
  readonly normalized: boolean;
}

interface PavingGeometry {
  readonly index: THREE.TypedArray | null;
  readonly attributes: readonly PavingAttribute[];
}

export type PavingPacket = RoadBuffers<PavingGeometry>;

function mapBuffers<T, U>(roads: RoadBuffers<T>, convert: (data: T) => U): RoadBuffers<U> {
  return {
    asphalt: roads.asphalt.map(convert),
    deck: roads.deck.map(convert),
    paint: roads.paint.map(convert),
    walks: roads.walks.map(convert),
    streetWalks: roads.streetWalks.map(convert),
    curbs: roads.curbs.map(convert),
    gutters: roads.gutters.map(convert),
    yellow: roads.yellow.map(convert),
    markers: roads.markers,
  };
}

export function packPaving(roads: RoadBuffers): { packet: PavingPacket; transfer: Transferable[] } {
  const buffers = new Set<ArrayBuffer>();
  const pack = (array: THREE.TypedArray): THREE.TypedArray => {
    if (array.buffer instanceof ArrayBuffer) buffers.add(array.buffer);
    return array;
  };
  const packet = mapBuffers(roads, (geometry) => ({
    index: geometry.index ? pack(geometry.index.array) : null,
    attributes: Object.entries(geometry.attributes).map(([name, attr]) => {
      if (!(attr instanceof THREE.BufferAttribute)) throw new Error('Cannot transfer interleaved pavement');
      return { name, array: pack(attr.array), size: attr.itemSize, normalized: attr.normalized };
    }),
  }));
  return { packet, transfer: [...buffers] };
}

export function unpackPaving(packet: PavingPacket): RoadBuffers {
  return mapBuffers(packet, ({ index, attributes }) => {
    const geometry = new THREE.BufferGeometry();
    if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
    for (const { name, array, size, normalized } of attributes) {
      geometry.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
    }
    return geometry;
  });
}
