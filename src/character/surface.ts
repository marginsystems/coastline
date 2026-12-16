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
diffuseColor.rgb *= 1.0 + pores * nearSkin * 0.11;
roughnessFactor = clamp(0.62 + nearSkin * pores * 0.18 - smoothstep(0.075, 0.10, feature.z) * 0.13, 0.39, 0.87);`;

const EYES = `
#ifdef USE_MAP
vec2 irisOffset = vMapUv - (vMapUv.y < 0.5 ? vec2(0.707, 0.296) : vec2(0.294, 0.702));
float irisRadius = length(irisOffset);
float feather = max(fwidth(irisRadius), 0.001);
float pupil = 1.0 - smoothstep(0.032 - feather, 0.036 + feather, irisRadius);
float iris = 1.0 - smoothstep(0.084 - feather, 0.091 + feather, irisRadius);
float glint = 1.0 - smoothstep(0.008 - feather, 0.012 + feather, length(irisOffset + vec2(0.032, 0.033)));
diffuseColor.rgb *= vec3(0.78, 0.84, 0.85) * (1.0 - 0.42 * iris);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.006), pupil);
diffuseColor.rgb += 0.52 * glint * (1.0 - smoothstep(0.009, 0.035, feather));
#endif
roughnessFactor = 0.21;`;

const STUBBLE = `
float jaw = 1.0 - smoothstep(1.595, 1.641, feature.y - feature.x * 0.45);
float lip = smoothstep(1.632, 1.639, feature.y) * (1.0 - smoothstep(1.642, 1.652, feature.y)) * (1.0 - smoothstep(0.018, 0.032, feature.x));
float growth = max(jaw, lip) * smoothstep(1.574, 1.603, feature.y) * smoothstep(0.003, 0.057, feature.z);
diffuseColor.rgb *= 1.0 - vec3(0.38, 0.31, 0.26) * growth + nearSkin * pores * growth * 0.55;
roughnessFactor += growth * 0.11;`;

const FABRIC = `
vec2 threads = vec2(vRest.x + vRest.z * 0.82, vRest.y) * 1430.0;
float nearCloth = 1.0 - smoothstep(0.6, 3.14, length(fwidth(threads)));
float weave = sin(threads.x) * sin(threads.y) * nearCloth;
float fibre = skinGrain(floor(vRest * 235.0)) - 0.5;
float closeUp = 1.0 - smoothstep(0.001, 0.0065, length(fwidth(vRest)));
diffuseColor.rgb *= 1.0 + weave * 0.073 + fibre * closeUp * 0.115;
roughnessFactor = 0.86 + 0.11 * fibre * closeUp;`;

function surfaceKind(name: string): 'skin' | 'fabric' | 'eyes' | 'complexion' | 'brows' | 'hair' | 'default' {
  if (name === 'Skin') return 'skin';
  if (name === 'Shirting' || name === 'Denim') return 'fabric';
  if (name === 'Iris') return 'eyes';
  if (name === 'Complexion') return 'complexion';
  if (name === 'Brows') return 'brows';
  if (name === 'Hair') return 'hair';
  return 'default';
}

function surface(kind: ReturnType<typeof surfaceKind>): string {
  if (kind === 'skin') return SKIN;
  if (kind === 'fabric') return FABRIC;
  if (kind === 'eyes') return EYES;
  if (kind === 'complexion') return SKIN + STUBBLE;
  if (kind === 'brows') return 'diffuseColor.rgb += vec3(0.029, 0.018, 0.012); roughnessFactor = 0.87;';
  if (kind === 'hair') return 'roughnessFactor = 0.58;';
  return 'roughnessFactor = 0.68;';
}

export function makeCharacterReadable(material: THREE.Material): void {
  if (!(material instanceof THREE.MeshStandardMaterial)) return;
  if (/hair/i.test(material.name)) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
  }
  const kind = surfaceKind(material.name);
  if (kind === 'default' && material.roughnessMap) return;
  const detail = surface(kind);
  material.customProgramCacheKey = () => 'coastline-character-' + kind;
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
