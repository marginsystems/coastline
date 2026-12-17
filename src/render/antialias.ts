import { ShaderMaterial, Vector2 } from 'three';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

type RenderbufferQuery = Pick<WebGL2RenderingContext, 'getInternalformatParameter' | 'RENDERBUFFER' | 'SAMPLES' | 'DEPTH_COMPONENT24' | 'RGBA16F'>;

const SMAA_GAMMA_CALL = new RegExp('po' + 'w\\(\\s*(?!max\\()([^,]+?)\\s*,', 'g');
const SMAA_SAFE_FLOOR = 'vec3(0.000001)';

export function hdrSampleCounts(gl: RenderbufferQuery): readonly number[] {
  const samples = (format: number): Int32Array => {
    const counts: unknown = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES);
    return counts instanceof Int32Array ? counts : new Int32Array();
  };
  const depth = samples(gl.DEPTH_COMPONENT24);
  return Array.from(samples(gl.RGBA16F)).filter((count) => depth.includes(count));
}

export function supportedSamples(requested: number, counts: readonly number[]): number {
  return counts.reduce((best, count) => count <= requested ? Math.max(best, count) : best, 0);
}

export function guardSmaaBlendShader(fragmentShader: string): string {
  const guarded = fragmentShader.replace(SMAA_GAMMA_CALL, `pow(max($1, ${SMAA_SAFE_FLOOR}),`);
  if (!guarded.includes(`pow(max(C.xyz, ${SMAA_SAFE_FLOOR})`)) {
    throw new Error('smaa blend: SMAABlendShader no longer contains the expected gamma blend');
  }
  return guarded;
}

export function configureMorphologyPass(pass: Pick<SMAAPass, 'clear'>): void {
  pass.clear = true;
  const blend: unknown = Reflect.get(pass, '_materialBlend') ?? Reflect.get(pass, 'materialBlend');
  if (blend instanceof ShaderMaterial) {
    blend.fragmentShader = guardSmaaBlendShader(blend.fragmentShader);
    blend.needsUpdate = true;
  }
}

export function createMorphologyAntialias(): SMAAPass {
  const pass = new SMAAPass();
  configureMorphologyPass(pass);
  return pass;
}

export function morphologyInsertIndex(passes: readonly Pass[], output: Pass): number {
  const index = passes.indexOf(output);
  if (index < 0) {
    throw new Error('stage: OutputPass is missing from composer pass chain');
  }
  return index + 1;
}

export function createEdgeAntialias(): ShaderPass {
  const pass = new ShaderPass(FXAAShader);
  const texel = new Vector2(1, 1);
  pass.uniforms.resolution = { value: texel };
  pass.material.depthTest = false;
  pass.material.depthWrite = false;
  pass.setSize = (width, height) => {
    texel.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  };
  return pass;
}
