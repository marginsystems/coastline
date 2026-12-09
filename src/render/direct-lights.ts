const DIRECT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

export function skipUnlitDirectLights(chunk: string): string {
  return chunk.replaceAll(`\t${DIRECT_CALL}`, `\tif ( directLight.visible ) ${DIRECT_CALL}`);
}
