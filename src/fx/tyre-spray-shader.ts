import { NEON_BOUNCE_SHADER } from '../render/neon-bounce-shader.ts';
import { RELIEF_GLSL } from '../render/relief.ts';
import { STREET_PROBE_SHADER } from '../render/street-probe-shader.ts';
import { RAIN_HEADLAMPS } from './rain-headlamps.ts';
import { VAPOUR, VAPOUR_TILE } from './vehicle-vapour.ts';

export const SPRAY_OPTICS = {
  lamps: 3,
  gravity: 9.81,
  dropDrag: 2.7,
  mistDrag: 4.3,
  contact: 0.055,
  shutter: 0.006,
  maxStreak: 0.13,
  minWidthPerMetre: 0.0018,
  nearFade: [1.3, 2.65],
  farFade: [27, 46],
  mistStart: 0.35,
  mistStretch: 0.018,
  lowMist: 0.24, mistCurl: 0.21,
  lampScatter: 0.41,
  neonScatter: 0.28,
} as const;

const O = SPRAY_OPTICS;
const COLUMNS = VAPOUR.tileColumns;
const TILE = VAPOUR_TILE.spray;

export const SPRAY_VERTEX = `
${RELIEF_GLSL}
${STREET_PROBE_SHADER}
${NEON_BOUNCE_SHADER}
${RAIN_HEADLAMPS}
attribute vec4 aContact;
attribute vec4 aFlow;
attribute vec4 aShape;
uniform float uStreetDay;
uniform vec3 uMotion;
uniform vec4 uLamp[${O.lamps}];
uniform vec3 uLampColour[${O.lamps}];
varying vec4 vShape;
varying vec4 vColour;

vec3 sprayLight(vec3 world) {
  vec3 up = vec3(0.0, 1.0, 0.0);
  vec3 sky = mix(vec3(0.024, 0.037, 0.061), vec3(0.52, 0.59, 0.65), uStreetDay);
  vec3 light = sky;
  float cover = 0.0;
  sampleStreetProbes(world, up, up, uStreetDay, sky, light, cover, vec3(0.72));
  if (uNeonBounce > 0.001) {
    vec4 energy, direction;
    float coverage = sampleNeonVolume(world, energy, direction);
    light += energy.rgb * energy.rgb * uNeonParams.y * coverage * uNeonBounce * ${O.neonScatter};
  }
  for (int i = 0; i < ${O.lamps}; ++i) {
    vec3 delta = world - uLamp[i].xyz;
    float d2 = dot(delta, delta);
    float attenuation = (1.0 - smoothstep(0.0, max(1.0, uLamp[i].w), d2)) / (1.0 + d2);
    light += uLampColour[i] * attenuation * ${O.lampScatter};
  }
  return light + headlampScatter(world);
}

void main() {
  float age = max(0.0, aContact.w);
  float progress = age / max(0.001, aFlow.w);
  float mist = aShape.w;
  float drag = mix(${O.dropDrag}, ${O.mistDrag}, mist);
  float decay = exp(-drag * age);
  float travel = (1.0 - decay) / drag;
  vec3 world = aContact.xyz + aFlow.xyz * travel;
  float climb = aFlow.y * age - ${O.gravity * 0.5} * age * age;
  float height = ${O.contact} + mix(climb, aFlow.y * travel, mist);
  world.y = aContact.y + height;
  vec4 view = viewMatrix * vec4(world, 1.0);
  view.xyz += viewMatrix[1].xyz * reliefLift(world.xz);
  float depth = -view.z;
  float visibility = smoothstep(${O.nearFade[0]}, ${O.nearFade[1]}, depth)
    * (1.0 - smoothstep(${O.farFade[0].toFixed(1)}, ${O.farFade[1].toFixed(1)}, depth));
  if (visibility <= 0.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  vec3 velocity = aFlow.xyz * decay;
  velocity.y = mix(aFlow.y - ${O.gravity} * age, velocity.y, mist);
  vec3 motion = mat3(viewMatrix) * (velocity - uMotion);
  vec2 projected = motion.xy + view.xy * (motion.z / depth);
  float pace = length(projected);
  vec2 along = pace > 0.001 ? projected / pace : vec2(0.0, 1.0);
  vec2 across = vec2(along.y, -along.x);
  float alpha = aShape.y * (1.0 - smoothstep(0.12, 1.0, progress));
  vec2 offset;
  if (mist > 0.5) {
    float angle = (aShape.z - 0.5) * (0.8 + progress);
    float c = cos(angle), s = sin(angle);
    float size = mix(${O.mistStart}, aShape.x, sqrt(progress));
    offset = mat2(c, s, -s, c) * position.xy;
    offset = offset * size + along * (dot(offset, along) * min(0.65, pace * ${O.mistStretch}));
    alpha *= smoothstep(0.0, 0.08, progress);
  } else {
    float width = max(aShape.x, depth * ${O.minWidthPerMetre});
    float streak = min(${O.maxStreak}, pace * ${O.shutter});
    offset = across * (position.x * width) + along * (position.y * (width + streak));
    alpha *= aShape.x / width;
  }
  view.xy += offset;
  gl_Position = projectionMatrix * view;
  vShape = vec4(uv, mist, height + dot(offset, viewMatrix[1].xy));
  vColour = vec4(sprayLight(world) * mix(1.55, 1.0, mist), alpha * visibility);
}
`;

export const SPRAY_FRAGMENT = `
uniform sampler2D uMist;
varying vec4 vShape;
varying vec4 vColour;

void main() {
  float alpha = vColour.a;
  if (vShape.z > 0.5) {
    float contact = smoothstep(0.0, ${O.lowMist}, vShape.w);
    alpha *= contact * (0.68 + 0.32 * contact);
    vec2 tile = vec2(${(TILE % COLUMNS).toFixed(1)}, ${Math.floor(TILE / COLUMNS).toFixed(1)});
    vec2 sheet = (vShape.xy + tile) / ${COLUMNS.toFixed(1)};
    float veil = texture2D(uMist, sheet).a;
    vec2 curl = (fract(vShape.yx * 2.3 + vec2(0.73, 0.24)) + tile) / ${COLUMNS.toFixed(1)};
    float eddy = texture2D(uMist, curl).a;
    alpha *= veil * mix(1.0 - ${O.mistCurl}, 1.0 + ${O.mistCurl}, eddy);
  } else {
    vec2 d = vShape.xy * 2.0 - 1.0;
    d.x *= 1.0 - 0.32 * d.y;
    alpha *= smoothstep(0.0, ${O.contact}, vShape.w) * (1.0 - smoothstep(0.03, 1.0, dot(d, d)));
  }
  gl_FragColor = vec4(vColour.rgb, alpha);
}
`;
