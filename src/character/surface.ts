import * as THREE from 'three';

const GRAIN = `
float skinGrain(vec3 point) {
  point = fract(point * vec3(0.1031, 0.11369, 0.13787));
  point += dot(point, point.yxz + 19.19);
  return fract((point.x + point.y) * point.z);
}`;

const SKIN = `
vec3 feature = vec3(abs(vRest.x), vRest.yz);
float nearSkin = 1.0 - smoothstep(0.0002, 0.00125, length(fwidth(vRest)));
float pores = skinGrain(floor(vRest * 950.0)) - 0.5;
float chin = 1.0 - smoothstep(1.579, 1.653, feature.y - feature.x * 0.44);
float whiskers = smoothstep(0.016, 0.067, feature.z) * chin;
float beard = smoothstep(1.544, 1.579, feature.y) * whiskers;
float socket = 1.0 - smoothstep(0.35, 1.38, length((feature - vec3(0.034, 1.703, 0.081)) / vec3(0.027, 0.016, 0.032)));
float flush = 1.0 - smoothstep(0.0, 1.0, length((feature - vec3(0.051, 1.66, 0.066)) / vec3(0.038, 0.026, 0.052)));
float hairline = smoothstep(1.739, 1.794, feature.y);
diffuseColor.rgb *= vec3(1.14, 1.026, 0.986) + vec3(0.06, -0.036, -0.036) * flush;
diffuseColor.rgb *= 1.0 - 0.23 * socket - 0.20 * hairline;
diffuseColor.rgb *= 1.0 - vec3(0.23, 0.19, 0.12) * beard + pores * nearSkin * (0.073 + 0.59 * beard);
roughnessFactor = clamp(0.62 + beard * 0.18 + nearSkin * pores * 0.22 - smoothstep(0.093, 0.115, feature.z) * 0.23, 0.34, 0.94);`;

const FABRIC = `
float boot = 1.0 - smoothstep(0.40, 0.46, vRest.y);
float collar = 1.0 - smoothstep(0.075, 0.20, length((vRest - vec3(0.0, 1.57, 0.01)) * vec3(1.0, 1.5, 1.0)));
float cuff = 1.0 - smoothstep(0.0, 0.047, abs(vRest.y - 0.432));
vec2 threads = vec2(vRest.x + vRest.z * 0.82, vRest.y) * 1430.0;
float nearCloth = 1.0 - smoothstep(0.6, 3.14, length(fwidth(threads)));
float weave = sin(threads.x) * sin(threads.y) * nearCloth;
float fibre = skinGrain(floor(vRest * 235.0)) - 0.5;
float closeUp = 1.0 - smoothstep(0.001, 0.0065, length(fwidth(vRest)));
diffuseColor.rgb *= 1.0 - 0.32 * collar - 0.13 * cuff + (1.0 - boot) * weave * 0.073 + fibre * closeUp * 0.115;
diffuseColor.rgb += vec3(0.019, 0.013, 0.008) * (1.0 - smoothstep(0.01, 0.14, vRest.y)) * (1.0 + fibre * closeUp);
roughnessFactor = mix(0.89, 0.53, boot) + 0.11 * fibre * closeUp;`;

function surface(name: string): string {
  if (name === 'Head_Skin') return SKIN;
  if (name === 'MI_Peasant') return FABRIC;
  if (name === 'M_Char_Eyes' || name === 'MI_Eyes') return 'roughnessFactor = 0.28; diffuseColor.rgb *= 0.84;';
  if (name === 'brows') return 'diffuseColor.rgb += vec3(0.027, 0.013, 0.009); roughnessFactor = 0.89;';
  if (/hair/i.test(name)) return 'diffuseColor.rgb += vec3(0.009, 0.006, 0.004); roughnessFactor = 0.47;';
  return 'roughnessFactor = 0.76;';
}

export function makeCharacterReadable(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardMaterial)) return;
  if (/hair/i.test(material.name)) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
  }
  const detail = surface(material.name);
  material.customProgramCacheKey = () => 'coastline-character-' + material.name;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\n' + GRAIN)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + detail);
  };
  material.needsUpdate = true;
}
