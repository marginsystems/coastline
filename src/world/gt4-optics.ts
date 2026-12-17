import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const OPTICS = {
  rows: [
    [[.626, .605, 1.816], [.663, .605, 1.801]],
    [[.712, .605, 1.78], [.749, .605, 1.762]],
    [[.667, .672, 1.686], [.704, .672, 1.683]],
    [[.747, .672, 1.667], [.784, .672, 1.646]],
  ],
  lampRadius: .009,
  sides: 8,
  lampRoughness: .17,
  weaveSize: 64,
  weavePitch: 8,
  repeats: 26,
  weaveBase: 168,
  weaveSheen: 64,
  glassCoat: .24,
  glassMetalness: 0,
  glassRoughness: .068,
  brakeColour: 0xf2ac25,
  brakeRoughness: .31,
  brakeMetal: .32,
  brakeGlaze: .36,
} as const;

export function gt4Projectors(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const [a, b] of OPTICS.rows) {
      const start = new THREE.Vector3(...a);
      const end = new THREE.Vector3(...b);
      start.x *= side;
      end.x *= side;
      const delta = end.clone().sub(start);
      const tube = new THREE.CapsuleGeometry(OPTICS.lampRadius, delta.length(), 2, OPTICS.sides);
      tube.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
      tube.translate(...start.lerp(end, .5).toArray());
      parts.push(tube);
    }
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const material = new THREE.MeshStandardMaterial({ name: 'Headlight', roughness: OPTICS.lampRoughness });
  return new THREE.Mesh(geometry, material);
}

export function carbonWeave(): THREE.DataTexture {
  const { weaveSize: size, weavePitch: pitch, weaveSheen, weaveBase } = OPTICS;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = (Math.floor(x / pitch) + Math.floor(y / pitch)) % 4 < 2;
      const u = ((warp ? x : y) % pitch + .5) / pitch;
      const value = weaveBase + weaveSheen * Math.sin(u * Math.PI) * (warp ? 1 : .38);
      const index = (y * size + x) * 4;
      data.fill(value, index, index + 3);
      data[index + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(OPTICS.repeats);
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function finishOptics(material: THREE.MeshPhysicalMaterial): void {
  if (material.name === 'Carbon' && !material.map) material.map = carbonWeave();
  if (material.name === 'Glass') {
    material.clearcoat = OPTICS.glassCoat;
    material.metalness = OPTICS.glassMetalness;
    material.roughness = OPTICS.glassRoughness;
  }
  if (material.name === 'Caliper') {
    material.color.setHex(OPTICS.brakeColour);
    material.roughness = OPTICS.brakeRoughness;
    material.metalness = OPTICS.brakeMetal;
    material.clearcoat = OPTICS.brakeGlaze;
  }
}
