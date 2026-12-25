import * as THREE from 'three';

export const STREET_SIDE = { attribute: 'streetSide', define: 'STREET_SIDE', from: 0.25, to: 0.85 } as const;

export function streetSided<T extends THREE.MeshStandardMaterial>(material: T): T {
  material.defines = { ...material.defines, [STREET_SIDE.define]: '' };
  return material;
}

function sharing(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.getIndex());
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  return geometry;
}

export function facingStreet(source: THREE.BufferGeometry, yaw: number): THREE.BufferGeometry {
  const geometry = sharing(source), count = source.getAttribute('position').count;
  const side = [Math.sin(yaw), Math.cos(yaw)];
  geometry.setAttribute(STREET_SIDE.attribute, new THREE.Float32BufferAttribute(Array.from({ length: count * 2 }, (_, i) => side[i % 2] ?? 0), 2));
  return geometry;
}

export interface StreetSides {
  readonly geometry: THREE.BufferGeometry;
  set(index: number, yaw: number | null): void;
  upload(count: number): void;
}

export function streetSides(source: THREE.BufferGeometry, capacity: number): StreetSides {
  const geometry = sharing(source);
  const sides = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute(STREET_SIDE.attribute, sides);
  return {
    geometry,
    set(index, yaw) {
      sides.setXY(index, yaw === null ? 0 : Math.sin(yaw), yaw === null ? 0 : Math.cos(yaw));
    },
    upload(count) {
      sides.clearUpdateRanges();
      sides.addUpdateRange(0, count * 2);
      sides.needsUpdate = true;
    },
  };
}
