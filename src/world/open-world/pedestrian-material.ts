import * as THREE from 'three';
import { PERSON, PERSON_BONE as BONE } from './pedestrian-mesh.ts';
import { GAIT } from './town-gait.ts';

const VERTEX = `
attribute vec3 aBone;
attribute vec2 aCloth;
attribute vec4 aLegs;
attribute vec4 aArms;
attribute vec4 aLook;
attribute vec3 aTopTint;
attribute vec3 aBottomTint;
attribute vec3 aSkinTint;
varying vec3 vNpcRest;
varying vec3 vNpcPaint;
varying vec3 vNpcSkin;
varying vec3 vNpcCloth;
varying vec2 vNpcStyle;

struct NpcJoint { mat3 rotation; vec3 offset; };

mat3 npcPitch(float a) {
  float c = cos(a), s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
}

NpcJoint npcJoint(float bone) {
  if (bone < ${BONE.head}.0) return NpcJoint(mat3(1.0), vec3(0.0));
  if (bone < ${BONE.leftThigh}.0) {
    float c = cos(aLook.x), s = sin(aLook.x);
    mat3 swivel = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
    vec3 neck = vec3(0.0, ${PERSON.neckY}, 0.0);
    return NpcJoint(swivel, neck - swivel * neck);
  }
  bool leg = bone < ${BONE.leftArm}.0;
  bool left = leg ? bone < ${BONE.rightThigh}.0 : bone < ${BONE.rightArm}.0;
  float firstBone = leg ? (left ? ${BONE.leftThigh}.0 : ${BONE.rightThigh}.0) : (left ? ${BONE.leftArm}.0 : ${BONE.rightArm}.0);
  float direction = left ? -1.0 : 1.0;
  vec3 root = leg ? vec3(direction * ${PERSON.hipX}, 0.0, 0.0) : vec3(direction * ${PERSON.shoulderX}, ${PERSON.shoulderY}, 0.0);
  vec4 angles = leg ? aLegs : aArms;
  mat3 upper = npcPitch(left ? angles.x : angles.z);
  if (bone < firstBone + 0.5) return NpcJoint(upper, root - upper * root);
  vec3 upperSpan = vec3(0.0, leg ? -${GAIT.femur} : -${PERSON.upperArm}, 0.0);
  vec3 joint = root + upper * upperSpan;
  mat3 lower = npcPitch(left ? angles.y : angles.w);
  if (bone < firstBone + 1.5) return NpcJoint(lower, joint - lower * (root + upperSpan));
  vec3 lowerSpan = vec3(0.0, -${GAIT.shin}, 0.0);
  return NpcJoint(mat3(1.0), joint + lower * lowerSpan - (root + upperSpan + lowerSpan));
}
`;

const BASE_PAINT = `
vNpcRest = position;
vNpcCloth = vec3(aCloth, aLook.w);
vNpcStyle = aLook.yz;
float slot = aCloth.x;
vec3 garment = slot < 0.5 ? aTopTint : aBottomTint;
if (slot > 1.5 && slot < 2.5) garment = aTopTint;
if (slot > 2.5 && slot < 4.5) {
  garment = mix(vec3(0.044, 0.049, 0.048), vec3(0.3, 0.285, 0.242), smoothstep(3.0, 4.0, slot));
  garment = mix(garment, vec3(0.64, 0.61, 0.54), aLook.y * (0.25 + aLook.z * 0.46));
}
if (slot >= 4.5) garment = aSkinTint;
if (slot > 6.5 && slot < 7.5) garment = aBottomTint * 1.28;
vNpcSkin = aSkinTint;
vNpcPaint = garment * aCloth.y;
`;

const FRAGMENT = `
varying vec3 vNpcRest;
varying vec3 vNpcPaint;
varying vec3 vNpcSkin;
varying vec3 vNpcCloth;
varying vec2 vNpcStyle;

float npcDot(vec2 p, vec2 at, vec2 axes) {
  return 1.0 - smoothstep(0.53, 1.0, length((p - at) / axes));
}
`;

const PAINT = `
vec3 npc = vNpcPaint;
vec3 rest = vNpcRest;
float slot = vNpcCloth.x;
float scaleOnScreen = length(fwidth(rest));
float closeDetail = 1.0 - smoothstep(0.012, 0.042, scaleOnScreen);
float front = smoothstep(0.05, 0.105, rest.z);
if (slot < 0.5) {
  float polo = vNpcStyle.x;
  float edge = mix(0.012, 0.028, vNpcStyle.y);
  float placket = (1.0 - smoothstep(edge, edge + 0.01, abs(rest.x))) * front;
  float neck = smoothstep(0.37, 0.5, rest.y);
  float ribbing = 0.83 + 0.11 * smoothstep(0.08, 0.111, rest.y);
  float seam = (1.0 - smoothstep(0.008, 0.023, abs(abs(rest.x) - 0.136))) * (1.0 - front) * closeDetail;
  npc *= ribbing - seam * 0.087 + 0.12 * smoothstep(0.13, 0.44, rest.y);
  npc = mix(npc, mix(npc * 0.46, vec3(0.27, 0.256, 0.215), neck * 0.98), placket * (1.0 - polo) * 0.82);
  float neckline = 1.0 - smoothstep(0.01, 0.023, abs(rest.y - 0.494 + abs(rest.x) * 0.16));
  npc *= 1.0 - neckline * front * 0.29;
  float pocket = npcDot(vec2(rest.x, rest.y), vec2(-0.093, 0.294), vec2(0.058, 0.044));
  npc = mix(npc, npc * 0.79, pocket * front * closeDetail * (1.0 - polo));
  float cut = smoothstep(0.10, 0.13, abs(rest.x));
  npc *= 1.0 - cut * (0.12 + vNpcStyle.y * 0.22) * vNpcCloth.z;
} else if (slot < 1.5) {
  float knee = 1.0 - smoothstep(0.023, 0.18, abs(rest.y + 0.452));
  float fold = sin(rest.y * 71.0 + rest.z * 53.0 + rest.x * 47.0) * closeDetail * 0.023;
  float fabric = 1.0 - vNpcStyle.x * (1.0 - smoothstep(-0.42, -0.36, rest.y));
  float hem = mix(-0.408, -0.315, vNpcCloth.z);
  float bareLeg = vNpcStyle.x * (1.0 - smoothstep(hem - 0.012, hem, rest.y));
  npc *= 1.0 + (knee * 0.11 + fold) * fabric;
  npc = mix(npc, vNpcSkin, bareLeg);
} else if (slot < 2.5) {
  float cuff = mix(-0.097, mix(0.216, 0.325, vNpcCloth.z), vNpcStyle.x);
  float bareArm = 1.0 - smoothstep(cuff - 0.007, cuff + 0.009, rest.y);
  float cuffRib = 1.0 - smoothstep(0.01, 0.032, abs(rest.y - cuff));
  npc *= 1.0 - cuffRib * 0.18;
  npc = mix(npc, vNpcSkin, bareArm);
} else if (slot > 5.5 && slot < 6.5) {
  float back = 1.0 - smoothstep(-0.066, 0.054, rest.z);
  float hairline = 0.779 - back * mix(0.043, 0.092, vNpcStyle.y);
  hairline += abs(rest.x) * (0.12 + vNpcCloth.z * 0.31);
  float hair = smoothstep(hairline - 0.014, hairline + 0.004, rest.y);
  float fringe = sin(rest.x * 57.0 + vNpcStyle.y * 2.4) * 0.006;
  hair = max(hair, smoothstep(0.775 + fringe, 0.791 + fringe, rest.y));
  vec3 hairTone = mix(vec3(0.023, 0.019, 0.015), vec3(0.185, 0.116, 0.062), vNpcStyle.y * vNpcStyle.y);
  hairTone *= 0.86 + 0.24 * smoothstep(0.69, 0.83, rest.y);
  float faceFront = smoothstep(0.041, 0.078, rest.z);
  vec2 mirrorFace = vec2(abs(rest.x), rest.y);
  float eye = npcDot(mirrorFace, vec2(0.031, 0.727), vec2(0.018, 0.009)) * faceFront * closeDetail;
  float pupil = npcDot(mirrorFace, vec2(0.029, 0.727), vec2(0.0072, 0.009)) * eye;
  float brow = npcDot(mirrorFace, vec2(0.037, 0.744), vec2(0.023, 0.007)) * faceFront * closeDetail;
  float mouth = npcDot(rest.xy, vec2(0.0, 0.656), vec2(0.027, 0.008)) * faceFront * closeDetail;
  npc = mix(npc, npc * vec3(0.87, 0.61, 0.55), mouth * 0.63);
  npc = mix(npc, vec3(0.48, 0.454, 0.405), eye * 0.61);
  npc = mix(npc, hairTone * 0.63, max(pupil, brow * 0.68));
  npc = mix(npc, hairTone, hair);
  if (vNpcCloth.z > 0.71) {
    float capHeight = 0.755 + (1.0 - front) * 0.015;
    npc = mix(npc, vec3(0.117, 0.135, 0.121), smoothstep(capHeight - 0.006, capHeight + 0.005, rest.y));
  }
} else if (slot > 7.5) {
  npc = mix(vec3(0.023, 0.019, 0.015), vec3(0.185, 0.116, 0.062), vNpcStyle.y * vNpcStyle.y);
}
float weave = sin(rest.x * 580.0 + rest.y * 552.0) * sin(rest.y * 496.0 - rest.z * 597.0);
float weaveLod = 1.0 - smoothstep(0.0012, 0.0046, scaleOnScreen);
npc *= 1.0 + weave * weaveLod * 0.028 * (1.0 - step(2.5, slot));
diffuseColor.rgb *= npc;
`;

export function pedestrianMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.86 });
  material.customProgramCacheKey = () => 'pedestrian-instanced-skin';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERTEX)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
NpcJoint npcA = npcJoint(aBone.x);
NpcJoint npcB = npcA;
if (aBone.x != aBone.y) npcB = npcJoint(aBone.y);
objectNormal = normalize(mix(npcA.rotation * objectNormal, npcB.rotation * objectNormal, aBone.z));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aCloth.x > 5.5 && aCloth.x < 6.5) {
  float jaw = 1.0 - smoothstep(0.64, 0.728, transformed.y);
  transformed.x *= mix(0.91, 1.09, aLook.z) - jaw * aLook.w * 0.045;
  transformed.y = ${PERSON.neckY} + (transformed.y - ${PERSON.neckY}) * mix(0.976, 1.04, aLook.w);
}
if (aCloth.x > 6.5 && aCloth.x < 7.5 && aLook.w <= 0.71) transformed = vec3(0.0, ${PERSON.neckY}, 0.0);
if (aCloth.x > 7.5 && aLook.w >= 0.27) transformed = vec3(0.0, ${PERSON.neckY}, 0.0);
transformed = mix(npcA.rotation * transformed + npcA.offset, npcB.rotation * transformed + npcB.offset, aBone.z);
${BASE_PAINT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PAINT);
  };
  return material;
}
