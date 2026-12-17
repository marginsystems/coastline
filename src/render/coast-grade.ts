import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const COAST_GRADE = {
  whiteBalance: [1.025, 1.012, 0.984],
  toe: [0.013, 0.29],
  highlight: [0.55, 0.97],
  shoulder: 0.25,
  shadow: 0.22,
  deep: [0.001, 0.042],
  knee: 0.78,
  shoulderReach: 0.20,
  saturation: 1.095,
} as const;

export const COAST_GRADE_GLSL = `vec3 coastGrade(vec3 rgb) {
  const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
  float y = dot(rgb, weights);
  float toe = 1.0 - smoothstep(${COAST_GRADE.toe.join(', ')}, y);
  float high = smoothstep(${COAST_GRADE.highlight.join(', ')}, y);
  float density = smoothstep(${COAST_GRADE.deep.join(', ')}, y);
  float gain = mix(${COAST_GRADE.shoulder}, -${COAST_GRADE.shadow} * density, toe);
  float level = y + gain * y * (1.0 - y);
  vec3 adapted = rgb * mix(vec3(${COAST_GRADE.whiteBalance.join(', ')}), vec3(1.0), high);
  vec3 chroma = (adapted - dot(adapted, weights)) * (level / max(dot(adapted, weights), 0.00001));
  float limitHi = (1.0 - level) / max(max(chroma.r, chroma.g), max(chroma.b, 0.00001));
  float limitLo = -level / min(min(chroma.r, chroma.g), min(chroma.b, -0.00001));
  float saturation = mix(${COAST_GRADE.saturation}, 0.96, high);
  float reach = min(limitHi, limitLo);
  float knee = reach * ${COAST_GRADE.knee};
  float excess = max(saturation - knee, 0.0);
  float width = reach * ${COAST_GRADE.shoulderReach};
  float amount = min(saturation, knee) + width * excess / max(width + excess, 0.00001);
  return vec3(level) + chroma * amount;
}`;

const TONE_MAP_ANCHOR = 'AgXToneMapping( gl_FragColor.rgb )';
const GRADED_TONE_MAP = 'coastGrade(AgXToneMapping(gl_FragColor.rgb))';

export function coastGradedOutput(): OutputPass {
  const output = new OutputPass();
  const shader = output.material.fragmentShader
    .replace('void main()', `${COAST_GRADE_GLSL}\nvoid main()`)
    .replace(TONE_MAP_ANCHOR, GRADED_TONE_MAP);
  if (!shader.includes(GRADED_TONE_MAP)) {
    throw new Error('coast grade: OutputPass shader no longer contains the AgX tone-map anchor');
  }
  output.material.fragmentShader = shader;
  return output;
}
