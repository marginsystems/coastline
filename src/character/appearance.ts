import * as THREE from 'three';

export const PLAYER_CUTS = ['short01', 'short02', 'short04'] as const;

const CAST = {
  skin: [0xfff3e6, 0xe9c4a8, 0xa5745b, 0xf8dac2, 0xc89475, 0x8e614c, 0xfff7ed],
  hair: [0x725645, 0xe6b07c, 0x96745b, 0xffe3ad, 0x93796a, 0x594639],
  seedMultiplier: 0x9e3779b1,
  features: 255, strength: 0.6,
  shirtTint: 0.57,
} as const;

export function choice<T>(choices: readonly T[], code: number): T {
  const result = choices[code % choices.length];
  if (result === undefined) throw new Error('Empty appearance set');
  return result;
}

export function skinTone(packed: number) {
  return choice(CAST.skin, packed >>> 3);
}

export function styleFeatures(part: THREE.SkinnedMesh, material: THREE.MeshStandardMaterial, packed: number, original = false) {
  if (material.name === 'Skin' || material.name === 'Complexion') material.color.setHex(original ? 0xffffff : skinTone(packed));
  if (material.name === 'Hair' || material.name === 'Brows') material.color.setHex(original ? 0xffffff : choice(CAST.hair, packed >>> 20));
  const shapes = part.morphTargetDictionary, weights = part.morphTargetInfluences;
  if (!shapes || !weights) return;
  const jaw = shapes['Jaw'], profile = shapes['Profile'];
  if (jaw !== undefined) weights[jaw] = original ? 0 : (((packed >>> 7) & CAST.features) / CAST.features * 2 - 1) * CAST.strength;
  if (profile !== undefined) weights[profile] = original ? 0 : (((packed >>> 16) & CAST.features) / CAST.features * 2 - 1) * CAST.strength;
}

export function dressPlayer(model: THREE.Object3D, seed: number, tintHex?: number) {
  const value = Math.imul(seed, CAST.seedMultiplier);
  const packed = (value ^ (value >>> 16)) >>> 0;
  const hair = seed === 1 ? PLAYER_CUTS[0] : choice(PLAYER_CUTS, packed >>> 6);
  const tint = tintHex === undefined ? null : new THREE.Color(tintHex);
  model.traverse((part) => {
    if (!(part instanceof THREE.SkinnedMesh) || !(part.material instanceof THREE.MeshStandardMaterial)) return;
    if (part.name.startsWith('Hair_')) part.visible = part.name === 'Hair_' + hair;
    styleFeatures(part, part.material, packed, seed === 1);
    if (part.material.name === 'Shirting') {
      part.material.color.setHex(0xffffff);
      if (tint) part.material.color.lerp(tint, CAST.shirtTint);
    }
  });
}
