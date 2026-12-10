const WINDOW_ACTIVITY = { periods: [91, 129], occupiedFor: 7.2, colour: [0.89, 0.74, 0.50] } as const;

export const WINDOW_ACTIVITY_GLSL = `
vec3 windowActivity(float seconds, float seed) {
  float period = mix(${WINDOW_ACTIVITY.periods.map(n => n.toFixed(1)).join(', ')}, seed);
  float phase = mod(seconds + 83.0 * seed + 17.0, period);
  float visit = smoothstep(0.0, 0.45, phase) * (1.0 - smoothstep(${WINDOW_ACTIVITY.occupiedFor.toFixed(1)} - 0.6, ${WINDOW_ACTIVITY.occupiedFor.toFixed(1)}, phase));
  float click = 0.77 + 0.23 * smoothstep(0.3, 1.1, phase);
  return vec3(${WINDOW_ACTIVITY.colour.join(', ')}) * visit * click;
}
`;
