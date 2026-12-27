import { STREET_PROBES } from './street-probes.ts';

export const STREET_PROBE_SHADER = `
uniform highp sampler2DArray uStreetProbes;
uniform float uStreetProbeBlend;
uniform vec4 uProbeGrid;
uniform vec4 uProbeHeights;
uniform vec3 uProbeRanges[2];
uniform vec4 uOpenSkyMoment;
uniform vec3 uSkyMomentDelta;
uniform vec3 uOpenSkyEnergy;
uniform vec3 uProbeSunTint;

float streetProbeHeight(float height) {
  if (height < uProbeHeights.y) return smoothstep(uProbeHeights.x, uProbeHeights.y, height);
  if (height < uProbeHeights.z) return 1.0 + smoothstep(uProbeHeights.y, uProbeHeights.z, height);
  return 2.0 + smoothstep(uProbeHeights.z, uProbeHeights.w, height);
}

vec4 streetProbePair(vec2 uv, float level, float fraction) {
  return mix(textureLod(uStreetProbes, vec3(uv, level), 0.0), textureLod(uStreetProbes, vec3(uv, level + 4.0), 0.0), fraction);
}

vec3 streetProbeLobe(vec4 moment, vec3 energy, vec3 worldN) {
  float intensity = dot(energy, vec3(0.2126, 0.7152, 0.0722));
  float facing = max(0.0, dot(moment.xyz, worldN));
  float gain = min(1.0, (moment.w + facing) / max(intensity, ${STREET_PROBES.ambientFloor}));
  return energy * gain;
}

vec4 decodeStreetMoment(vec4 direction, vec3 ranges, float weight) {
  vec3 incomingMoment = (direction.xyz * 255.0 - 128.0) * (ranges.x / 127.0);
  return vec4(incomingMoment, direction.w * ranges.y) / weight;
}

void sampleStreetProbes(vec3 position, vec3 worldN, vec3 geometricN, float day, vec3 liveSky, inout vec3 diffuse, inout float skyCover, vec3 albedo) {
  if (uProbeGrid.z <= 0.0 || day <= 0.0) return;
  vec2 grid = (position.xz + geometricN.xz * ${STREET_PROBES.offset} - uProbeGrid.xy) / uProbeGrid.z;
  vec2 size = vec2(textureSize(uStreetProbes, 0).xy);
  vec2 margin = min(grid, size - 1.0 - grid);
  float edgeDistance = min(margin.x, margin.y) * uProbeGrid.z;
  if (edgeDistance <= 0.0) return;
  float border = smoothstep(0.0, ${STREET_PROBES.border.toFixed(1)}, edgeDistance);
  vec2 uv = (grid + 0.5) / size;
  float ground = textureLod(uStreetProbes, vec3(uv, 3.0), 0.0).a * uProbeGrid.w;
  float height = position.y + geometricN.y * ${STREET_PROBES.lift} - ground;
  float fade = 1.0 - smoothstep(uProbeHeights.w, ${STREET_PROBES.ceiling.toFixed(1)}, height);
  if (fade <= 0.0) return;
  float level = streetProbeHeight(height);
  float lower = min(floor(level), 2.0);
  float fraction = level - lower;
  float base = lower * 4.0;
  vec4 skyColor = streetProbePair(uv, base + 1.0, fraction);
  float confidence = smoothstep(${STREET_PROBES.minConfidence}, ${STREET_PROBES.fullConfidence}, skyColor.a);
  if (confidence <= 0.0) return;
  vec4 skyDirection = streetProbePair(uv, base, fraction);
  vec4 sunDirection = streetProbePair(uv, base + 2.0, fraction);
  vec3 sunColor = streetProbePair(uv, base + 3.0, fraction).rgb;
  vec4 skyMoment = decodeStreetMoment(skyDirection, uProbeRanges[0], skyColor.a);
  vec4 sunMoment = decodeStreetMoment(sunDirection, uProbeRanges[1], skyColor.a);
  vec3 skyEnergy = skyColor.rgb * (uProbeRanges[0].z / skyColor.a);
  float skyShare = min(1.0, skyEnergy.g / uOpenSkyEnergy.g);
  skyMoment.xyz += skyShare * uSkyMomentDelta;
  vec3 sky = streetProbeLobe(skyMoment, skyEnergy, worldN);
  vec3 sun = streetProbeLobe(sunMoment, sunColor * (uProbeRanges[1].z / skyColor.a), worldN);
  float influence = day * confidence * fade * border * uStreetProbeBlend;
  vec3 reference = streetProbeLobe(uOpenSkyMoment + vec4(uSkyMomentDelta, 0.0), uOpenSkyEnergy, worldN);
  vec3 visibility = min(vec3(1.0), sky / max(reference, vec3(${STREET_PROBES.ambientFloor})));
  vec3 bounce = albedo * sun * uProbeSunTint * ${STREET_PROBES.sunGain.toFixed(2)};
  diffuse = mix(diffuse, liveSky * visibility + bounce, influence);
  skyCover = mix(skyCover, 1.0 - visibility.g, influence);
}
`;
