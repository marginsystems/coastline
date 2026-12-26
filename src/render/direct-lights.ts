const DIRECT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const POINT_START = '#pragma unroll_loop_start\n\tfor ( int i = 0; i < NUM_POINT_LIGHTS;';
const POINT_END = '#pragma unroll_loop_end';

export function skipUnlitDirectLights(chunk: string): string {
  const lit = chunk.replaceAll(`\t${DIRECT_CALL}`, `\tif ( directLight.visible ) ${DIRECT_CALL}`);
  const start = lit.indexOf(POINT_START);
  const stop = lit.indexOf(POINT_END, start);
  if (start < 0 || stop < 0 || lit.includes('getPointLightInfo( pointLights[i]')) return lit;
  const end = stop + POINT_END.length;
  return `${lit.slice(0, start)}#if NUM_POINT_LIGHT_SHADOWS == 0
  int activePointLights = 0;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    if (pointLights[ i ].color != vec3(0.0)) activePointLights = UNROLLED_LOOP_INDEX + 1;
  }
  #pragma unroll_loop_end
  for (int i = 0; i < activePointLights; ++i) {
    getPointLightInfo( pointLights[i], geometryPosition, directLight );
    if ( directLight.visible ) ${DIRECT_CALL}
  }
  #else
  ${lit.slice(start, end)}
  #endif${lit.slice(end)}`;
}
