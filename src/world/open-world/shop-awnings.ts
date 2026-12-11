import * as THREE from 'three';

export const SHOP_AWNING = {
  across: 18,
  along: 7,
  drop: 3,
  stripe: 0.32,
  scallop: 0.34,
  billow: 0.16,
  ripple: 0.055,
  valanceSwing: 0.64,
  overhangStiffness: 0.56,
  gustPeriods: [7.3, 3.1, 1.7],
  windDirection: [0.34, -0.94],
} as const;

export const AWNING_ATTRIBUTES = { shape: 'aAwningShape', style: 'aAwningStyle', colourA: 'aAwningA', colourB: 'aAwningB' } as const;

export function awningGeometry(): THREE.BufferGeometry {
  const { across, along, drop } = SHOP_AWNING;
  const grid: number[] = [], index: number[] = [];
  const strip = (rows: number, part: number): void => {
    const start = grid.length / 3;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= across; i++) grid.push(i / across - 0.5, j / rows, part);
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < across; i++) {
        const a = start + j * (across + 1) + i, b = a + 1, c = a + across + 1, d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
  };
  strip(along, 0);
  strip(drop, 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(grid.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return geometry;
}

const AWNING_VERTEX = `
vec3 awningPoint(vec3 grid) {
  float width = ${AWNING_ATTRIBUTES.shape}.x, reach = ${AWNING_ATTRIBUTES.shape}.y, fall = ${AWNING_ATTRIBUTES.shape}.z, valance = ${AWNING_ATTRIBUTES.shape}.w;
  float stiff = mix(1.0, ${SHOP_AWNING.overhangStiffness.toFixed(2)}, ${AWNING_ATTRIBUTES.style}.w);
  float x = grid.x * width;
  float pin = 1.0 - pow(max(abs(grid.x * 2.0), 0.0), 6.0);
  float phase = ${AWNING_ATTRIBUTES.style}.z;
  float travel = dot(vAwningAnchor, vec2(${SHOP_AWNING.windDirection[0]}, ${SHOP_AWNING.windDirection[1]})) * 0.21;
  float wave = sin(x * 2.1 - uWindSeconds * 4.3 + phase + travel) * 0.6 + sin(x * 4.7 + uWindSeconds * 7.1 + phase * 1.7) * 0.4;
  float gust = uWindGust * (0.65 + 0.35 * sin(uWindSeconds * 1.37 + phase + travel));
  if (grid.z < 0.5) {
    float s = grid.y;
    float sag = 0.035 * sin(3.14159 * s) * width * 0.25;
    float lift = (gust * ${SHOP_AWNING.billow.toFixed(3)} + wave * ${SHOP_AWNING.ripple.toFixed(3)} * (0.4 + uWindGust)) * sin(3.14159 * s) * pin * stiff;
    vec3 normal = normalize(vec3(0.0, reach, fall));
    return vec3(x, -fall * s - sag, reach * s) + normal * lift;
  }
  float d = grid.y * valance;
  float swing = (gust * ${SHOP_AWNING.valanceSwing.toFixed(2)} + wave * 0.18 * (0.3 + uWindGust)) * stiff;
  return vec3(x, -fall - cos(swing) * d, reach + sin(swing) * d);
}`;

export function awningMaterial(wind: { readonly seconds: { value: number }; readonly gust: { value: number } }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  material.customProgramCacheKey = () => 'malibu-shop-awning';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindSeconds = wind.seconds;
    shader.uniforms.uWindGust = wind.gust;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uWindSeconds;
uniform float uWindGust;
attribute vec4 ${AWNING_ATTRIBUTES.shape};
attribute vec4 ${AWNING_ATTRIBUTES.style};
attribute vec3 ${AWNING_ATTRIBUTES.colourA};
attribute vec3 ${AWNING_ATTRIBUTES.colourB};
varying vec3 vAwningGrid;
varying vec4 vAwningShape;
varying vec4 vAwningStyle;
varying vec3 vAwningA;
varying vec3 vAwningB;
vec2 vAwningAnchor;
${AWNING_VERTEX}`)
      .replace('#include <beginnormal_vertex>', `
#ifdef USE_INSTANCING
  vAwningAnchor = instanceMatrix[3].xz;
#else
  vAwningAnchor = vec2(0.0);
#endif
vec3 awningCentre = awningPoint(position);
float stepAcross = 1.0 / ${SHOP_AWNING.across.toFixed(1)};
float stepAlong = position.z < 0.5 ? 1.0 / ${SHOP_AWNING.along.toFixed(1)} : 1.0 / ${SHOP_AWNING.drop.toFixed(1)};
vec3 awningRight = awningPoint(position + vec3(stepAcross, 0.0, 0.0)) - awningPoint(position - vec3(stepAcross, 0.0, 0.0));
vec3 awningDown = awningPoint(position + vec3(0.0, stepAlong * 0.5, 0.0)) - awningPoint(position - vec3(0.0, stepAlong * 0.5, 0.0));
vec3 objectNormal = -normalize(cross(awningRight, awningDown));
#ifdef USE_TANGENT
  vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif`)
      .replace('#include <begin_vertex>', `vec3 transformed = awningCentre;
vAwningGrid = position;
vAwningShape = ${AWNING_ATTRIBUTES.shape};
vAwningStyle = ${AWNING_ATTRIBUTES.style};
vAwningA = ${AWNING_ATTRIBUTES.colourA};
vAwningB = ${AWNING_ATTRIBUTES.colourB};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vAwningGrid;
varying vec4 vAwningShape;
varying vec4 vAwningStyle;
varying vec3 vAwningA;
varying vec3 vAwningB;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float across = vAwningGrid.x * vAwningShape.x;
float stripes = vAwningStyle.x;
float band = stripes > 0.5 ? step(0.5, fract(across / ${SHOP_AWNING.stripe.toFixed(2)} + 0.25)) : 0.0;
vec3 cloth = mix(vAwningA, vAwningB, band);
float seam = stripes > 0.5 ? smoothstep(0.03, 0.0, abs(fract(across / ${SHOP_AWNING.stripe.toFixed(2)} + 0.25) - 0.5)) : 0.0;
float weave = 0.94 + 0.06 * sin(across * 210.0) * sin(vAwningGrid.y * 90.0);
if (vAwningGrid.z > 0.5 && vAwningStyle.y > 0.5) {
  float local = fract(across / ${SHOP_AWNING.scallop.toFixed(2)}) - 0.5;
  float hem = 1.0 - (${SHOP_AWNING.scallop.toFixed(2)} * 0.5 / max(vAwningShape.w, 0.05)) * (1.0 - sqrt(max(1.0 - 4.0 * local * local, 0.0)));
  if (vAwningGrid.y > hem) discard;
}
float underside = gl_FrontFacing ? 1.0 : 0.78;
diffuseColor.rgb = cloth * weave * (1.0 - seam * 0.15) * underside;`);
  };
  return material;
}
