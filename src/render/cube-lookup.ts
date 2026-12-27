const CUBE_FACE = `
vec4 coastCubeFace(vec3 direction) {
  vec3 magnitude = abs(direction);
  bool xOverZ = magnitude.x > magnitude.z;
  bool useY = magnitude.y >= max(magnitude.x, magnitude.z);
  float axis = useY ? direction.y : (xOverZ ? direction.x : direction.z);
  float side = axis > 0.0 ? 1.0 : -1.0;
  vec2 projected = useY ? vec2(-direction.x, -side * direction.z)
    : vec2(xOverZ ? side * direction.z : -side * direction.x, direction.y);
  vec2 cell = vec2(useY ? 1.0 : (xOverZ ? 0.0 : 2.0), axis > 0.0 ? 0.0 : 1.0);
  return vec4(0.5 * (projected / abs(axis) + 1.0), cell);
}
`;

const CUBE_SAMPLE = 'vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt )';
const CUBE_TILE = 'vec3 coastCubeTile( sampler2D envMap, vec4 projected, float mipInt )';
const SAMPLE_BASE = 'vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );';
const SAMPLE_NEXT = 'bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 )';

export function shareCubeProjection(chunk: string): string {
  if (chunk.includes(CUBE_TILE)) return chunk;
  const start = chunk.indexOf(CUBE_SAMPLE);
  const filter = chunk.indexOf('float filterInt =', start);
  const projection = chunk.indexOf('getUV( direction, face )', filter);
  const inset = chunk.indexOf('if ( face > 2.0 )', projection);
  const offset = chunk.indexOf('uv.x += filterInt', inset);
  const end = chunk.indexOf('}', offset);
  if (start < 0 || filter < 0 || projection < 0 || inset < 0 || offset < 0 || end < 0 ||
    !chunk.includes(SAMPLE_BASE) || !chunk.includes(SAMPLE_NEXT)) return chunk;
  return chunk.slice(0, start) + CUBE_FACE + CUBE_TILE + ' {\n' +
    chunk.slice(filter, projection) + 'projected.xy' +
    chunk.slice(projection + 'getUV( direction, face )'.length, inset) +
    'uv += projected.zw * faceSize;\n' + chunk.slice(offset, end + 1) +
    `\n${CUBE_SAMPLE} {
      return coastCubeTile( envMap, coastCubeFace(direction), mipInt );
    }` + chunk.slice(end + 1)
    .replace(SAMPLE_BASE, 'vec4 projected = coastCubeFace(sampleDir);\n vec3 color0 = coastCubeTile( envMap, projected, mipInt );')
    .replace(SAMPLE_NEXT, 'coastCubeTile( envMap, projected, mipInt + 1.0 )');
}
