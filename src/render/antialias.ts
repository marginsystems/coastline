import { Vector2 } from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

type RenderbufferQuery = Pick<WebGL2RenderingContext, 'getInternalformatParameter' | 'RENDERBUFFER' | 'SAMPLES' | 'DEPTH_COMPONENT24' | 'RGBA16F'>;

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
