export const STAR_FIELD = {
  cellsAcross: 120,
  share: 0.16,
  margin: 0.3,
  faintest: 0.035,
  brightest: 2.6,
  falloff: 0.95,
  pixelRadius: 1,
  radius: 0.0008,
  brightGrowth: 0.15,
  unresolvedPixel: [0.0028, 0.004],
  warm: [1, 0.86, 0.7],
  cool: [0.8, 0.89, 1],
  twinkle: 0.1,
} as const;

const glsl = (value: number): string => value.toFixed(5);
const half = STAR_FIELD.cellsAcross / 2;

export const STAR_SCALAR_GLSL = `
float starFlux(float rank) { return min(${glsl(STAR_FIELD.brightest)}, ${glsl(STAR_FIELD.faintest)} * exp2(-${glsl(STAR_FIELD.falloff)} * log2(max(rank, 0.0001)))); }
float starRadius(float flux, float pixel) { return max(${glsl(STAR_FIELD.pixelRadius)} * pixel, ${glsl(STAR_FIELD.radius)}) * (1.0 + ${glsl(STAR_FIELD.brightGrowth)} * flux / ${glsl(STAR_FIELD.brightest)}); }
float starShape(float apart, float radius) { return exp2(-1.4427 * apart * apart / (radius * radius)); }
float starResolved(float pixel) { return 1.0 - smoothstep(${STAR_FIELD.unresolvedPixel.map(glsl).join(', ')}, pixel); }
float starGrid(float slope) { return atan(slope) * ${glsl(half * 4 / Math.PI)}; }
float starSlope(float grid) { return tan(grid / ${glsl(half * 4 / Math.PI)}); }`;

export const STAR_FIELD_GLSL = `${STAR_SCALAR_GLSL}
float starHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
vec3 starField(vec3 dir, float seconds) {
  float pixel = max(length(dFdx(dir)), length(dFdy(dir)));
  vec3 reach = abs(dir);
  float face = reach.y >= max(reach.x, reach.z) ? 0.0 : reach.x >= reach.z ? 1.0 : 2.0;
  vec3 turned = face < 0.5 ? dir.yxz : face < 1.5 ? dir.xyz : dir.zxy;
  float side = turned.x < 0.0 ? -1.0 : 1.0;
  vec2 slope = turned.yz / abs(turned.x);
  vec2 cell = floor(vec2(starGrid(slope.x), starGrid(slope.y)));
  vec3 key = vec3(cell, face * 2.0 + side * 0.5 + 0.5);
  if (starHash(key) > ${glsl(STAR_FIELD.share)}) return vec3(0.0);
  vec2 place = cell + mix(vec2(${glsl(STAR_FIELD.margin)}), vec2(${glsl(1 - STAR_FIELD.margin)}), vec2(starHash(key + 11.0), starHash(key + 23.0)));
  vec3 star = normalize(vec3(side, starSlope(place.x), starSlope(place.y)));
  float flux = starFlux(starHash(key + 37.0));
  float glint = 1.0 + ${glsl(STAR_FIELD.twinkle)} * sin(seconds * (1.0 + 4.0 * starHash(key + 41.0)) + 60.0 * starHash(key + 53.0));
  vec3 tint = mix(vec3(${STAR_FIELD.warm.map(glsl).join(', ')}), vec3(${STAR_FIELD.cool.map(glsl).join(', ')}), sqrt(starHash(key + 67.0)));
  return tint * flux * glint * starShape(length(turned - star), starRadius(flux, pixel)) * starResolved(pixel);
}`;

export function withoutStars<T>(stars: { value: number }, draw: () => T): T {
  const shown = stars.value;
  stars.value = 0;
  try {
    return draw();
  } finally {
    stars.value = shown;
  }
}
