import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const COAST_GRADE = {
  slate: [0.89, 0.96, 1.09],
  amber: [1.095, 1.022, 0.88],
  shadowFade: [0.025, 0.28],
  warmRange: [0.025, 0.20],
  whiteFade: [0.56, 0.95],
  contrastRange: [0.035, 0.29],
  contrastGain: [-0.24, 0.27],
  saturation: 1.095,
} as const;

const grade = `vec3 coastGrade(vec3 rgb) {
  const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
  float luma = dot(rgb, weights);
  float shade = 1.0 - smoothstep(${COAST_GRADE.shadowFade.join(', ')}, luma);
  float warm = smoothstep(${COAST_GRADE.warmRange.join(', ')}, rgb.r - rgb.b);
  vec3 tint = mix(vec3(1.0), vec3(${COAST_GRADE.slate.join(', ')}), shade * (1.0 - warm));
  tint *= mix(vec3(1.0), vec3(${COAST_GRADE.amber.join(', ')}), warm * (1.0 - smoothstep(${COAST_GRADE.whiteFade.join(', ')}, luma)));
  vec3 tinted = rgb * tint;
  float gain = mix(${COAST_GRADE.contrastGain.join(', ')}, smoothstep(${COAST_GRADE.contrastRange.join(', ')}, luma));
  float level = luma + gain * luma * (1.0 - luma) * (1.0 - smoothstep(${COAST_GRADE.whiteFade.join(', ')}, luma));
  return clamp(mix(vec3(level), tinted * (level / max(dot(tinted, weights), 0.00001)), ${COAST_GRADE.saturation}), 0.0, 1.0);
}`;

const TONE_MAP_ANCHOR = 'AgXToneMapping( gl_FragColor.rgb )';
const GRADED_TONE_MAP = 'coastGrade(AgXToneMapping(gl_FragColor.rgb))';

export function coastGradedOutput(): OutputPass {
  const output = new OutputPass();
  const shader = output.material.fragmentShader
    .replace('void main()', `${grade}\nvoid main()`)
    .replace(TONE_MAP_ANCHOR, GRADED_TONE_MAP);
  if (!shader.includes(GRADED_TONE_MAP)) {
    throw new Error('coast grade: OutputPass shader no longer contains the AgX tone-map anchor');
  }
  output.material.fragmentShader = shader;
  return output;
}
