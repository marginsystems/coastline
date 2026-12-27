import { NEON_BOUNCE } from './neon-bounce.ts';

const [H0, H1, H2, H3] = NEON_BOUNCE.heights;

export const NEON_BOUNCE_SHADER = `
uniform mediump sampler3D uNeonIrradiance;
uniform mediump sampler3D uNeonDirection;
uniform sampler2D uNeonPages;
uniform vec4 uNeonPageGrid;
uniform vec4 uNeonAtlas;
uniform vec4 uNeonParams;
uniform float uNeonBounce;
uniform float uNeonWetness;

float neonHeightLayer(float y) {
  if (y <= ${H0.toFixed(2)}) return 0.0;
  if (y <= ${H1.toFixed(2)}) return (y - ${H0.toFixed(2)}) / ${(H1 - H0).toFixed(2)};
  if (y <= ${H2.toFixed(2)}) return 1.0 + (y - ${H1.toFixed(2)}) / ${(H2 - H1).toFixed(2)};
  if (y <= ${H3.toFixed(2)}) return 2.0 + (y - ${H2.toFixed(2)}) / ${(H3 - H2).toFixed(2)};
  return 3.0;
}

float sampleNeonVolume(vec3 worldPos, out vec4 irradTap, out vec4 dirTap) {
  irradTap = vec4(0.0);
  dirTap = vec4(0.5, 0.5, 0.5, 0.0);
  if (uNeonPageGrid.z <= 0.0 || uNeonPageGrid.w <= 0.0) return 0.0;
  float topAtten = 1.0 - smoothstep(${NEON_BOUNCE.topFade[0].toFixed(1)}, ${NEON_BOUNCE.topFade[1].toFixed(1)}, worldPos.y);
  if (topAtten <= 0.0001) return 0.0;
  vec2 pageF = floor(worldPos.xz / uNeonParams.x);
  vec2 page = pageF - uNeonPageGrid.xy;
  if (any(lessThan(page, vec2(0.0))) || any(greaterThanEqual(page, uNeonPageGrid.zw))) return 0.0;
  vec4 slot = texelFetch(uNeonPages, ivec2(page), 0);
  if (slot.b < 0.5) return 0.0;
  vec2 slotOrigin = floor(slot.rg * 255.0 + 0.5);
  vec2 frac = clamp((worldPos.xz - pageF * uNeonParams.x) / uNeonParams.x, vec2(0.0), vec2(1.0));
  vec2 irradSize = uNeonAtlas.xy * uNeonAtlas.z;
  vec2 dirSize = uNeonAtlas.xy * uNeonAtlas.w;
  vec2 irradUv = (slotOrigin * uNeonAtlas.z + 0.5 + frac * uNeonParams.z) / irradSize;
  vec2 dirUv = (slotOrigin * uNeonAtlas.w + 0.5 + frac * uNeonParams.w) / dirSize;
  float layerW = (neonHeightLayer(worldPos.y) + 0.5) / ${NEON_BOUNCE.heights.length.toFixed(1)};
  irradTap = textureLod(uNeonIrradiance, vec3(irradUv, layerW), 0.0);
  dirTap = textureLod(uNeonDirection, vec3(dirUv, layerW), 0.0);
  return topAtten;
}
`;

export const NEON_BOUNCE_FRAGMENT = `
if (uNeonBounce > 0.001) {
  vec3 neonWorldN = normalize(inverseTransformDirection(geometryNormal, viewMatrix));
  vec3 neonSampleAt = vBuildingSunWorld + streetNormal * mix(${NEON_BOUNCE.sampleOffset.toFixed(2)}, ${NEON_BOUNCE.groundSampleOffset.toFixed(2)}, abs(streetNormal.y));
  vec4 neonIrradTap;
  vec4 neonDirTap;
  float neonTop = sampleNeonVolume(neonSampleAt, neonIrradTap, neonDirTap);
  if (neonTop > 0.0001) {
    vec3 neonIrrad = neonIrradTap.rgb * neonIrradTap.rgb * uNeonParams.y * neonTop;
    vec3 neonDirVec = clamp((neonDirTap.rgb * 255.0 - 128.0) / 127.0, -1.0, 1.0);
    float neonDirLen = min(length(neonDirVec), 1.0);
    vec3 neonDominant = neonDirLen > 0.001 ? neonDirVec / neonDirLen : vec3(0.0, 1.0, 0.0);
    float neonFacing = max(0.0, dot(neonWorldN, neonDominant));
    float neonWrap = max(${NEON_BOUNCE.ambientFloor.toFixed(2)}, neonIrradTap.a * ${NEON_BOUNCE.bounceWrap.toFixed(2)});
    float neonDiffuseWeight = mix(neonWrap, 1.0, mix(1.0 - neonDirLen, neonFacing, neonDirLen));
    float neonWall = 1.0 - smoothstep(${NEON_BOUNCE.wallFade[0].toFixed(1)}, ${NEON_BOUNCE.wallFade[1].toFixed(1)}, neonSampleAt.y);
    vec3 neonDiffuse = neonIrrad * neonWall * neonDiffuseWeight * material.diffuseContribution * (RECIPROCAL_PI * ${NEON_BOUNCE.diffuseGain.toFixed(2)});
    reflectedLight.indirectDiffuse += neonDiffuse * uNeonBounce;
    float neonSmooth = clamp(1.0 - roughnessFactor, 0.0, 1.0);
    float neonWetBoost = mix(1.0, ${NEON_BOUNCE.wetSpecularBoost.toFixed(2)}, uNeonWetness);
    vec3 neonViewWorld = normalize(inverseTransformDirection(geometryViewDir, viewMatrix));
    vec3 neonRefl = reflect(-neonViewWorld, neonWorldN);
    float neonSpecPow = mix(4.0, 26.0, neonSmooth);
    float neonSpecLobe = pow(max(dot(neonRefl, neonDominant), 0.0), neonSpecPow);
    float neonSpecIso = mix(0.25, neonSpecLobe, neonDirLen);
    float neonFresnel = 0.06 + 0.94 * pow(max(1.0 - max(dot(neonWorldN, neonViewWorld), 0.0), 0.0), 4.0);
    float neonUpWet = smoothstep(0.55, 0.92, streetNormal.y) * uNeonWetness;
    float neonSpecScale = (neonSmooth * neonSmooth * ${NEON_BOUNCE.specularGain.toFixed(2)} * neonWetBoost + neonUpWet * neonSmooth * ${NEON_BOUNCE.wetRoadSheen.toFixed(2)}) * neonFresnel * uNeonBounce;
    reflectedLight.indirectSpecular += neonIrrad * mix(material.specularColorBlended, vec3(1.0), 0.35) * neonSpecIso * neonSpecScale;
    #ifdef USE_CLEARCOAT
      float neonCoatRough = clamp(1.0 - material.clearcoatRoughness, 0.0, 1.0);
      float neonCoatLobe = pow(max(dot(neonRefl, neonDominant), 0.0), mix(6.0, 32.0, neonCoatRough));
      float neonCoatIso = mix(0.22, neonCoatLobe, neonDirLen);
      clearcoatSpecularIndirect += neonIrrad * neonCoatIso * neonFresnel * neonCoatRough * ${NEON_BOUNCE.clearcoatGain.toFixed(2)} * neonWetBoost * uNeonBounce;
    #endif
  }
}
`;
