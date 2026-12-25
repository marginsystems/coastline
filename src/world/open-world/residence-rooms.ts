export const RESIDENCE_ROOMS = {
  depth: [2.9, 4.4],
  beside: [0.4, 1.7],
  head: 0.45,
  sill: [0.85, 0.1],
  tallPane: [1.5, 2],
  closedShare: 0.26,
  walls: [[0.72, 0.62, 0.48], [0.5, 0.56, 0.46], [0.66, 0.46, 0.34], [0.52, 0.56, 0.62]],
  cloths: [[0.62, 0.52, 0.4], [0.5, 0.3, 0.22], [0.42, 0.46, 0.44], [0.66, 0.6, 0.52]],
  light: [1, 0.64, 0.33],
  gain: 1.25,
  cloth: 0.3,
  peak: 1.2,
  far: [0.3, 0.17, 0.075],
  fade: [0.05, 0.17],
  daylight: 0.42,
  dayFalloff: 0.2,
  dayCloth: 0.5,
  dayFar: [0.07, 0.072, 0.075],
  bulb: 0.42,
  lampDepth: 0.56,
  folds: 0.24,
  glassShine: { day: 0.11, night: 0.025 },
  nightGlint: 0.07,
  paneTilt: 0.012,
} as const;

const R = RESIDENCE_ROOMS;
const float = (value: number): string => value.toFixed(3);
const vector = (values: readonly number[]): string => `vec${values.length}(${values.map(float).join(', ')})`;
const choice = (tints: readonly (readonly number[])[], pick: string): string =>
  tints.slice(1).reduce((chosen, tint, i) => `mix(${chosen}, ${vector(tint)}, step(${float((i + 1) / tints.length)}, ${pick}))`, vector(tints[0] ?? [0.5, 0.5, 0.5]));

export const RESIDENCE_ROOM_GLSL = `
float homeBox(vec2 p, vec2 low, vec2 high) { return step(low.x, p.x) * step(p.x, high.x) * step(low.y, p.y) * step(p.y, high.y); }
bool homeClosed(float seed) { return fract(seed * 61.7) < ${float(R.closedShare)}; }
vec3 homeCloth(vec2 p, float seed, float foot) {
  float folds = sin(p.x * 34.0 + sin(p.x * 7.0 + seed * 40.0) * 2.0);
  return ${choice(R.cloths, 'fract(seed * 23.9)')} * (1.0 + ${float(R.folds)} * folds * (1.0 - smoothstep(0.02, 0.09, foot)));
}
vec3 homeRoom(vec2 p, vec2 size, vec3 eye, float seed, out vec3 inside) {
  float a = fract(seed * 17.31), b = fract(seed * 43.77), c = fract(seed * 91.13);
  float sill = mix(${float(R.sill[0])}, ${float(R.sill[1])}, smoothstep(${float(R.tallPane[0])}, ${float(R.tallPane[1])}, size.y));
  vec3 low = vec3(-mix(${float(R.beside[0])}, ${float(R.beside[1])}, a), -sill, 0.0);
  vec3 high = vec3(size.x + mix(${float(R.beside[1])}, ${float(R.beside[0])}, a), size.y + ${float(R.head)}, mix(${float(R.depth[0])}, ${float(R.depth[1])}, b));
  vec3 way = vec3(abs(eye.x) < 0.0001 ? 0.0001 : eye.x, abs(eye.y) < 0.0001 ? 0.0001 : eye.y, max(eye.z, 0.05));
  vec3 from = vec3(p, 0.0), reach = (mix(low, high, step(0.0, way)) - from) / way;
  float run = min(reach.x, min(reach.y, reach.z));
  vec3 hit = from + way * run, spot = hit - low, room = high - low;
  vec3 wall = ${choice(R.walls, 'fract(seed * 7.13)')}, paint = wall;
  if (run == reach.z) {
    vec2 q = spot.xy;
    float left = room.x * mix(0.12, 0.34, a);
    if (c < 0.4) {
      paint = mix(paint, vec3(0.34, 0.27, 0.2), homeBox(q, vec2(left, 0.0), vec2(left + 2.1, 0.86)));
      paint = mix(paint, vec3(0.5, 0.41, 0.31), homeBox(q, vec2(left + 0.14, 0.4), vec2(left + 1.96, 0.62)));
      paint = mix(paint, vec3(0.16, 0.13, 0.1), homeBox(q, vec2(left + 0.55, 1.3), vec2(left + 1.55, 1.98)));
      paint = mix(paint, vec3(0.46, 0.5, 0.48), homeBox(q, vec2(left + 0.61, 1.36), vec2(left + 1.49, 1.92)));
    } else if (c < 0.74) {
      vec2 shelf = vec2(q.x - left, q.y);
      float unit = homeBox(shelf, vec2(0.0), vec2(1.7, 2.05)), row = floor(shelf.y / 0.4), book = floor(shelf.x / 0.07);
      float tone = fract(sin(book * 12.99 + row * 78.23 + seed * 37.0) * 43758.5);
      float filled = step(0.07, fract(shelf.y / 0.4)) * step(fract(shelf.y / 0.4), 0.52 + 0.3 * tone) * step(0.18, tone);
      paint = mix(paint, mix(vec3(0.17, 0.11, 0.07), mix(vec3(0.46, 0.2, 0.13), vec3(0.34, 0.42, 0.4), tone), filled), unit);
    } else {
      paint = mix(paint, vec3(0.78, 0.74, 0.66), homeBox(q, vec2(left - 0.09, 0.0), vec2(left + 0.99, 2.14)));
      paint = mix(paint, vec3(0.4, 0.29, 0.2), homeBox(q, vec2(left, 0.0), vec2(left + 0.9, 2.05)));
      paint = mix(paint, vec3(0.2, 0.15, 0.11), homeBox(q, vec2(left + 1.4, 0.0), vec2(left + 2.5, 0.8)));
    }
  } else if (run == reach.y) {
    paint = way.y > 0.0 ? vec3(0.8, 0.76, 0.68) : vec3(0.34, 0.22, 0.13);
  }
  vec3 lamp = vec3(mix(low.x, high.x, mix(0.3, 0.7, c)), high.y - 0.42, high.z * ${float(R.lampDepth)}), off = hit - lamp;
  vec3 corner = min(spot, room - spot);
  float edge = min(max(min(corner.x, corner.y), min(max(corner.x, corner.y), corner.z)), 0.4) / 0.4;
  vec3 lit = paint * ${vector(R.light)} * ${float(R.gain)} * mix(0.7, 1.0, edge) / (1.0 + dot(off, off) * 0.42);
  vec3 aim = normalize(way), shade = lamp - from;
  float bulb = 1.0 - smoothstep(0.13, 0.17, length(shade - aim * dot(shade, aim)));
  vec3 deep = hit - vec3(size * 0.5, 0.0);
  inside = mix(paint * mix(0.6, 1.0, edge), vec3(${float(R.bulb)}), bulb) * ${float(R.daylight)} / (1.0 + dot(deep, deep) * ${float(R.dayFalloff)});
  return min(mix(lit, ${vector(R.light)} * 1.3, bulb), vec3(${float(R.peak)}));
}
vec3 homeWindow(vec2 uv, vec3 across, vec3 along, vec2 du, vec2 dv, vec3 eye, float seed, float curtain, float foot, out vec3 inside) {
  vec3 far = ${vector(R.far)};
  float fade = smoothstep(${float(R.fade[0])}, ${float(R.fade[1])}, foot), area = du.x * dv.y - dv.x * du.y;
  bool flatly = fade >= 1.0 || abs(area) < 1e-12;
  vec3 wide = flatly ? vec3(1.0, 0.0, 0.0) : (across * dv.y - along * du.y) / area, tall = flatly ? vec3(0.0, 1.0, 0.0) : (along * du.x - across * dv.x) / area;
  vec2 size = vec2(length(wide), length(tall)), p = uv * size;
  vec3 cloth = homeCloth(p, seed, flatly ? 1.0 : foot * size.x), near = vec3(0.0), room = ${vector(R.dayFar)};
  if (!flatly && curtain < 0.99) {
    wide /= size.x;
    tall /= size.y;
    near = homeRoom(p, size, vec3(dot(eye, wide), dot(eye, tall), abs(dot(eye, cross(wide, tall)))), seed, room);
  }
  inside = mix(mix(room, ${vector(R.dayFar)}, fade), cloth * ${float(R.dayCloth)}, curtain);
  return mix(mix(near, cloth * ${vector(R.light)} * ${float(R.cloth)} * (0.8 + 0.16 * p.y), curtain), far, fade);
}
`;
