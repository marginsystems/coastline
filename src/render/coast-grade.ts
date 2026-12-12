import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const COAST_GRADE = {
  whiteBalance: [1.022, 1.006, 0.979],
  toe: [0.012, 0.22],
  highlight: [0.55, 0.97],
  shoulder: 0.20,
  shadow: 0.18,
  saturation: 1.07,
} as const;

const grade = `vec3 coastGrade(vec3 rgb) {
  const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
  float y = dot(rgb, weights);
  float toe = 1.0 - smoothstep(${COAST_GRADE.toe.join(', ')}, y);
  float high = smoothstep(${COAST_GRADE.highlight.join(', ')}, y);
  float gain = mix(${COAST_GRADE.shoulder}, -${COAST_GRADE.shadow}, toe);
  float level = y + gain * y * (1.0 - y);
  vec3 adapted = rgb * mix(vec3(${COAST_GRADE.whiteBalance.join(', ')}), vec3(1.0), high);
  vec3 chroma = (adapted - dot(adapted, weights)) * (level / max(dot(adapted, weights), 0.00001));
  float limitHi = (1.0 - level) / max(max(chroma.r, chroma.g), max(chroma.b, 0.00001));
  float limitLo = -level / min(min(chroma.r, chroma.g), min(chroma.b, -0.00001));
  float saturation = mix(${COAST_GRADE.saturation}, 0.96, high);
  return vec3(level) + chroma * min(saturation, min(limitHi, limitLo));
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
