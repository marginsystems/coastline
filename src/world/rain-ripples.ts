export const RAIN_HASH_GLSL = `float roadHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`;

export const PUDDLE_RIPPLES_GLSL = `vec2 puddleRipples(vec2 pos, float time, float detail) {
  if (detail <= 0.01) return vec2(0.0);
  vec2 offset = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 p = pos * mix(1.85, 3.15, fi) + vec2(fi * 17.3, fi * 9.7);
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float h1 = roadHash(cell + fi * 31.0);
    float h2 = roadHash(cell * 1.7 + vec2(7.3, 19.1) + fi * 13.0);
    float cycle = time * mix(1.02, 1.37, h1) + h2;
    float life = fract(cycle);
    vec2 center = 0.21 + 0.58 * fract(vec2(h1, h2) + floor(cycle) * vec2(0.61803, 0.41421));
    vec2 delta = f - center;
    float d = length(delta);
    float radius = life * 0.46;
    float ring = sin((d - radius) * 44.0) * exp(-abs(d - radius) * 18.0) * (1.0 - life) * smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.32, 0.48, d));
    float fadeEdge = smoothstep(0.0, 0.09, min(min(f.x, f.y), min(1.0 - f.x, 1.0 - f.y)));
    offset += delta * inversesqrt(dot(delta, delta) + 0.0004) * ring * fadeEdge;
  }
  return offset * detail;
}`;

export const RAIN_RIPPLES_GLSL = `${RAIN_HASH_GLSL}\n${PUDDLE_RIPPLES_GLSL}`;
