import * as THREE from 'three';

const FOLIAGE_COVERAGE = {
  mipTexels: [2.5, 12.0],
  cutoffRelaxation: 0.075,
  minimumFeather: 0.09,
} as const;

const ALPHA_TEST = '#include <alphatest_fragment>';

export function filteredLeafAlpha(shader: string, shadowCutoff?: number): string {
  const cutoff = shadowCutoff?.toFixed(4) ?? 'alphaTest';
  const discard = 'if (diffuseColor.a < leafCutoff) discard;';
  const test = shadowCutoff === undefined ? `#ifdef ALPHA_TO_COVERAGE
    float halfWidth = max(fwidth(diffuseColor.a), max(0.001, softLeaf * ${FOLIAGE_COVERAGE.minimumFeather})) * 0.5;
    diffuseColor.a = smoothstep(leafCutoff - halfWidth, leafCutoff + halfWidth, diffuseColor.a);
    if (diffuseColor.a <= 0.0) discard;
  #else
    ${discard}
  #endif` : discard;
  return shader.replace(ALPHA_TEST, `#if defined( USE_MAP ) && defined( USE_ALPHATEST )
  vec2 alphaTexels = fwidth(vMapUv) * vec2(textureSize(map, 0));
  float softLeaf = smoothstep(${FOLIAGE_COVERAGE.mipTexels.map((value) => value.toFixed(1)).join(', ')}, max(alphaTexels.x, alphaTexels.y));
  float leafCutoff = ${cutoff} - softLeaf * ${FOLIAGE_COVERAGE.cutoffRelaxation};
  ${test}
#else
  ${ALPHA_TEST}
#endif`);
}

export function leafDepthMaterial(source: THREE.MeshStandardMaterial): THREE.MeshDepthMaterial {
  const cutoff = source.alphaTest;
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: source.side, map: source.map, alphaTest: cutoff });
  depth.customProgramCacheKey = () => `filtered-leaf-depth-${cutoff}`;
  depth.onBeforeCompile = (shader) => {
    shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader, cutoff);
  };
  return depth;
}
