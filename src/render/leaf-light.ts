import { filteredLeafAlpha } from './foliage-coverage.ts';

export const LEAF_LIGHT = { sunShine: 0.1, skyShine: 0.5, skyward: 0.45 } as const;

export function leafLitFragment(shader: string): string {
  return filteredLeafAlpha(shader)
    .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize(normal * faceDirection + viewMatrix[1].xyz * ${LEAF_LIGHT.skyward.toFixed(2)});`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= ${LEAF_LIGHT.sunShine.toFixed(2)};
reflectedLight.indirectSpecular *= ${LEAF_LIGHT.skyShine.toFixed(2)};`);
}
