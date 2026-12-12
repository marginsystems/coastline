const DRAPE = {
  depth: 0.115, grazing: 0.16, minimum: 0.0001, small: 0.38, full: 0.78,
  jamb: 0.065, blind: 0.39, cloth: 0.94, bar: 0.031, slat: 0.057, cord: 0.12, tape: 0.006,
  rail: [0.09, 0.66], opening: [0.045, 0.37], bias: 0.083, sway: 0.026, pleat: 0.154,
  flax: [0.37, 0.313, 0.222], pearl: [0.36, 0.362, 0.336], dusk: [0.151, 0.198, 0.225],
  fold: [0.16, 1.08], lace: [0.46, 0.94], cut: [0.24, 0.5], screen: 0.92, spill: 0.23,
  tint: 0.48, bounce: 0.68, pitch: 11.71, phase: 13.4, tau: Math.PI * 2,
  pool: [0.14, 0.38], recess: 0.41, lamp: 0.72, floor: 0.014,
} as const;

export const WINDOW_DRAPERY = `
void dressOpening(vec2 uv, vec2 span, vec2 footprint, vec3 view, vec3 facing,
    float style, float seed, float day, float softness, inout vec3 room, inout float lamp,
    out vec3 cloth, out float coverage) {
  cloth = vec3(${DRAPE.floor});
  coverage = 0.0;
  float fit = smoothstep(${DRAPE.small}, ${DRAPE.full}, min(span.x, span.y)) * (1.0 - softness);
  if (fit <= 0.0 || abs(facing.y) >= 0.5) return;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), facing));
  vec2 st = uv * span - vec2(dot(view, right), view.y) * ${DRAPE.depth} / max(dot(view, facing), ${DRAPE.grazing});
  vec2 px = max(span * footprint, vec2(${DRAPE.minimum}));
  vec2 edges = min(st, span - st);
  float edge = min(edges.x, edges.y);
  float threshold = max(${DRAPE.jamb}, max(px.x, px.y));
  float shade = smoothstep(-threshold, threshold, edge);
  float phase = fract(seed * ${DRAPE.pitch});
  float tone = fract(seed * ${DRAPE.phase});
  float aperture = mix(${DRAPE.pool.join(', ')}, phase);
  float sun = day * fit;
  room *= mix(1.0, aperture * mix(${DRAPE.recess}, 1.0, shade), sun);
  lamp *= 1.0 - ${DRAPE.lamp} * sun;
  if (style >= ${DRAPE.cloth}) return;
  vec3 linen = mix(vec3(${DRAPE.flax.join(', ')}), vec3(${DRAPE.pearl.join(', ')}), tone);
  linen = mix(linen, vec3(${DRAPE.dusk.join(', ')}), smoothstep(${DRAPE.bounce}, 1.0, phase));
  if (style < ${DRAPE.blind}) {
    float hem = st.y - span.y * mix(${DRAPE.rail.join(', ')}, seed);
    float slats = cos(${DRAPE.tau} * hem / ${DRAPE.slat});
    float fade = 1.0 - smoothstep(${DRAPE.cut.join(', ')}, px.y / ${DRAPE.slat});
    float tape = sashLine(edges.x - ${DRAPE.cord}, ${DRAPE.tape}, px.x);
    float rail = sashLine(hem, ${DRAPE.bar}, px.y);
    coverage = smoothstep(-px.y, px.y, hem) * ${DRAPE.screen};
    cloth = linen * mix(${DRAPE.lace.join(', ')}, 0.5 + 0.5 * slats * fade) * (1.0 - max(tape, rail) * ${DRAPE.bounce});
  } else {
    float curve = sin(${DRAPE.tau} * (st.y / span.y + phase)) * ${DRAPE.sway};
    float u = st.x - span.x * (0.5 + (phase - 0.5) * ${DRAPE.bias}) + curve;
    float drape = abs(u) - span.x * mix(${DRAPE.opening.join(', ')}, seed);
    float fold = cos(${DRAPE.tau} * drape / ${DRAPE.pleat});
    float fade = 1.0 - smoothstep(${DRAPE.cut.join(', ')}, px.x / ${DRAPE.pleat});
    coverage = smoothstep(-px.x, px.x, drape) * ${DRAPE.screen};
    cloth = linen * mix(${DRAPE.fold.join(', ')}, 0.5 + 0.5 * fold * fade);
  }
  coverage *= shade * fit;
  room = mix(room, cloth * ${DRAPE.tint}, coverage);
  lamp *= mix(1.0, ${DRAPE.spill}, coverage);
}
`;
