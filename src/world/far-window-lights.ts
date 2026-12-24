export const FAR_WINDOWS = {
  hold: [0.3, 0.6],
  cell: 0.26,
  merge: [0.35, 0.95],
  pane: { x: [0.1, 0.9], y: [0.35, 0.65] },
  spread: [0.55, 1.45],
  energy: 0.3,
  picks: 2 ** 15,
} as const;

export function farWindowGain(): number {
  const { x, y } = FAR_WINDOWS.pane;
  return FAR_WINDOWS.energy / ((x[1] - x[0]) * (y[1] - y[0]));
}

const glsl = (value: number): string => value.toFixed(4);
const range = (values: readonly number[]): string => values.map(glsl).join(', ');

export const FAR_WINDOW_AXIS_GLSL = `
float farLevel(float soft) { return max(0.0, log2(soft / ${glsl(FAR_WINDOWS.cell)})); }
float farSize(float level) { return floor(exp2(floor(level)) + 0.5); }
float farMerge(float level) { return smoothstep(${range(FAR_WINDOWS.merge)}, fract(level)); }
float farAnchor(float window, float size, float pick) { return floor(window / size) * size + mod(floor(pick * ${glsl(FAR_WINDOWS.picks)}), size); }
float farPane(float window, float size, float soft, float low, float high) { return smoothstep(low - soft / size, low + soft / size, fract(window / size)) * (1.0 - smoothstep(high - soft / size, high + soft / size, fract(window / size))); }`;

export const FAR_WINDOW_GLSL = `${FAR_WINDOW_AXIS_GLSL}
vec3 farWindowGroup(vec2 window, vec2 soft, vec2 size, float office) {
  float floorAt = farAnchor(window.y, size.y, fract(vSeed * 7.31));
  vec2 anchor = vec2(farAnchor(window.x, size.x, towerHash(vec2(floorAt, vSeed * 29.0))), floorAt);
  vec4 room = towerRoom(anchor, office);
  TowerBay bay = towerBay(anchor, office);
  float body = farPane(window.x, size.x, soft.x, ${range(FAR_WINDOWS.pane.x)}) * farPane(window.y, size.y, soft.y, ${range(FAR_WINDOWS.pane.y)});
  float strength = mix(${range(FAR_WINDOWS.spread)}, towerHash(anchor * 1.7 + vSeed * 53.0)) * ${glsl(farWindowGain())};
  return towerRoomTint(room, office) * towerRoomLit(room, office) * (1.0 - bay.utility) * (1.0 - bay.blank) * body * strength;
}
vec3 farWindows(vec2 window, vec2 soft, float office) {
  vec2 level = vec2(farLevel(soft.x), farLevel(soft.y));
  vec2 size = vec2(farSize(level.x), farSize(level.y));
  vec2 merged = vec2(farMerge(level.x), farMerge(level.y));
  vec3 light = farWindowGroup(window, soft, size, office) * (1.0 - merged.x) * (1.0 - merged.y);
  if (merged.x > 0.0) light += farWindowGroup(window, soft, size * vec2(2.0, 1.0), office) * merged.x * (1.0 - merged.y);
  if (merged.y > 0.0) light += farWindowGroup(window, soft, size * vec2(1.0, 2.0), office) * (1.0 - merged.x) * merged.y;
  if (merged.x * merged.y > 0.0) light += farWindowGroup(window, soft, size * 2.0, office) * merged.x * merged.y;
  return light;
}`;
