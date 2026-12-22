import * as THREE from 'three';
import { ACCESSORY } from './citizen-accessories.ts';
import { PERSON, PERSON_BONE as BONE } from './pedestrian-mesh.ts';
import { GAIT } from './town-gait.ts';

const tone = (hex: number): string => `vec3(${new THREE.Color(hex).toArray().map((part) => part.toFixed(4)).join(', ')})`;
const ELDER_HAIR = 0xc7ccd3;

const VERTEX = `
attribute vec3 aBone;
attribute vec2 aCloth;
attribute vec4 aLegs;
attribute vec4 aArms;
attribute vec4 aLook;
attribute vec3 aTopTint;
attribute vec3 aBottomTint;
attribute vec3 aSkinTint;
attribute vec4 aKit;
varying vec3 vNpcRest;
varying vec3 vNpcPaint;
varying vec3 vNpcSkin;
varying vec3 vNpcCloth;
varying vec2 vNpcStyle;
varying vec3 vNpcKit;

struct NpcJoint { mat3 rotation; vec3 offset; };

mat3 npcPitch(float a) {
  float c = cos(a), s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
}

mat3 npcYaw(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
}

NpcJoint npcJoint(float bone) {
  float strideSwing = (aArms.x - aArms.z) * 0.12;
  if (bone < ${BONE.head}.0) {
    mat3 twist = npcYaw(strideSwing);
    return NpcJoint(twist, vec3(0.0));
  }
  if (bone < ${BONE.leftThigh}.0) {
    mat3 swivel = npcYaw(aLook.x + strideSwing * 0.4);
    vec3 neck = vec3(0.0, ${PERSON.neckY}, 0.0);
    return NpcJoint(swivel, neck - swivel * neck);
  }
  bool leg = bone < ${BONE.leftArm}.0;
  bool left = leg ? bone < ${BONE.rightThigh}.0 : bone < ${BONE.rightArm}.0;
  float firstBone = leg ? (left ? ${BONE.leftThigh}.0 : ${BONE.rightThigh}.0) : (left ? ${BONE.leftArm}.0 : ${BONE.rightArm}.0);
  float direction = left ? 1.0 : -1.0;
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
vNpcKit = aKit.xyz;
float slot = aCloth.x;
vec3 garment = slot < 0.5 ? aTopTint : aBottomTint;
if (slot > 1.5 && slot < 2.5) garment = aTopTint;
if (slot > 2.5 && slot < 4.5) {
  vec3 sneakerUpper = mix(vec3(0.08, 0.09, 0.10), vec3(0.86, 0.85, 0.82), step(0.45, aLook.z));
  vec3 sneakerSole = vec3(0.88, 0.87, 0.84);
  garment = mix(sneakerUpper, sneakerSole, smoothstep(3.0, 4.0, slot));
}
if (slot >= 4.5) garment = aSkinTint;
if (slot > 6.5 && slot < 7.5) garment = aKit.x > 1.5 ? ${tone(ACCESSORY.straw)} : ${tone(ACCESSORY.brim)};
if (slot > 8.5) garment = ${tone(ACCESSORY.pack)};
vNpcSkin = aSkinTint;
vNpcPaint = garment * aCloth.y;
`;

const FRAGMENT = `
varying vec3 vNpcRest;
varying vec3 vNpcPaint;
varying vec3 vNpcSkin;
varying vec3 vNpcCloth;
varying vec2 vNpcStyle;
varying vec3 vNpcKit;

float npcDot(vec2 p, vec2 at, vec2 axes) {
  return 1.0 - smoothstep(0.53, 1.0, length((p - at) / axes));
}
`;

const PAINT = `
vec3 npc = vNpcPaint;
vec3 rest = vNpcRest;
float slot = vNpcCloth.x;
float scaleOnScreen = length(fwidth(rest));
float closeDetail = 1.0 - smoothstep(0.012, 0.045, scaleOnScreen);
float front = smoothstep(0.05, 0.115, rest.z);
if (slot < 0.5) {
  float tee = vNpcStyle.x;
  float edge = mix(0.025, 0.052, vNpcStyle.y);
  float openJacket = (1.0 - smoothstep(edge, edge + 0.014, abs(rest.x))) * front;
  float neck = smoothstep(0.39, 0.52, rest.y);
  float ribbing = 0.86 + 0.12 * smoothstep(0.07, 0.12, rest.y);
  float seam = (1.0 - smoothstep(0.008, 0.024, abs(abs(rest.x) - 0.145))) * (1.0 - front) * closeDetail;
  vec3 innerShirt = mix(vec3(0.84, 0.82, 0.78), vec3(0.18, 0.20, 0.22), step(0.55, vNpcCloth.z));
  npc *= ribbing - seam * 0.09 + 0.10 * smoothstep(0.13, 0.44, rest.y);
  npc = mix(npc, innerShirt * (0.85 + 0.15 * neck), openJacket * (1.0 - tee) * 0.92);
  float neckline = 1.0 - smoothstep(0.01, 0.025, abs(rest.y - 0.50 + abs(rest.x) * 0.18));
  npc *= 1.0 - neckline * front * 0.24;
  float pocket = npcDot(vec2(rest.x, rest.y), vec2(-0.098, 0.30), vec2(0.056, 0.044));
  npc = mix(npc, npc * 0.82, pocket * front * closeDetail * (1.0 - tee));
} else if (slot < 1.5) {
  float knee = 1.0 - smoothstep(0.025, 0.18, abs(rest.y + 0.44));
  float fold = sin(rest.y * 64.0 + rest.z * 48.0 + rest.x * 42.0) * closeDetail * 0.026;
  float fabric = 1.0 - vNpcStyle.x * (1.0 - smoothstep(-0.42, -0.35, rest.y));
  float hem = mix(-0.40, -0.31, vNpcCloth.z);
  float bareLeg = vNpcStyle.x * (1.0 - smoothstep(hem - 0.012, hem, rest.y));
  npc *= 1.0 + (knee * 0.09 + fold) * fabric;
  npc = mix(npc, vNpcSkin, bareLeg);
} else if (slot < 2.5) {
  float cuff = mix(-0.095, mix(0.22, 0.32, vNpcCloth.z), vNpcStyle.x);
  float bareArm = 1.0 - smoothstep(cuff - 0.008, cuff + 0.01, rest.y);
  float cuffRib = 1.0 - smoothstep(0.01, 0.032, abs(rest.y - cuff));
  npc *= 1.0 - cuffRib * 0.16;
  npc = mix(npc, vNpcSkin, bareArm);
} else if (slot > 5.5 && slot < 6.5) {
  float back = 1.0 - smoothstep(-0.06, 0.055, rest.z);
  float hairline = 0.785 - back * mix(0.05, 0.10, vNpcStyle.y);
  hairline += abs(rest.x) * (0.11 + vNpcCloth.z * 0.28);
  float hair = smoothstep(hairline - 0.014, hairline + 0.005, rest.y);
  vec3 hairTone = mix(vec3(0.035, 0.028, 0.022), vec3(0.26, 0.17, 0.09), vNpcStyle.y * vNpcStyle.y);
  hairTone = mix(hairTone, ${tone(ELDER_HAIR)}, vNpcKit.z);
  hairTone *= 0.84 + 0.24 * smoothstep(0.69, 0.84, rest.y);
  float faceFront = smoothstep(0.048, 0.085, rest.z);
  vec2 mirrorFace = vec2(abs(rest.x), rest.y);
  float shades = vNpcKit.y * npcDot(mirrorFace, vec2(0.032, 0.735), vec2(0.028, 0.016)) * faceFront;
  float bridge = vNpcKit.y * npcDot(rest.xy, vec2(0.0, 0.738), vec2(0.016, 0.005)) * faceFront;
  float eye = npcDot(mirrorFace, vec2(0.031, 0.732), vec2(0.016, 0.009)) * faceFront * closeDetail;
  float pupil = npcDot(mirrorFace, vec2(0.029, 0.732), vec2(0.007, 0.008)) * eye;
  float brow = npcDot(mirrorFace, vec2(0.036, 0.750), vec2(0.022, 0.007)) * faceFront * closeDetail;
  float mouth = npcDot(rest.xy, vec2(0.0, 0.664), vec2(0.026, 0.007)) * faceFront * closeDetail;
  npc = mix(npc, npc * vec3(0.86, 0.62, 0.56), mouth * 0.55);
  npc = mix(npc, vec3(0.52, 0.50, 0.46), eye * 0.58);
  npc = mix(npc, hairTone * 0.62, max(pupil, brow * 0.66));
  npc = mix(npc, vec3(0.03, 0.035, 0.045), max(shades, bridge) * 0.92);
  npc = mix(npc, hairTone, hair);
  vec3 hatTone = vNpcKit.x > 1.5 ? ${tone(ACCESSORY.straw)} : ${tone(ACCESSORY.cap)};
  npc = mix(npc, hatTone, step(0.5, vNpcKit.x) * smoothstep(0.764, 0.774, rest.y));
} else if (slot > 7.5 && slot < 8.5) {
  vec3 hairTone = mix(vec3(0.035, 0.028, 0.022), vec3(0.28, 0.19, 0.10), vNpcStyle.y * vNpcStyle.y);
  hairTone = mix(hairTone, ${tone(ELDER_HAIR)}, vNpcKit.z);
  float strand = sin(rest.x * 160.0 + rest.z * 110.0) * 0.05;
  npc = hairTone * (0.94 + strand) * vNpcCloth.y;
}
float weave = sin(rest.x * 520.0 + rest.y * 490.0) * sin(rest.y * 440.0 - rest.z * 530.0);
float weaveLod = 1.0 - smoothstep(0.0014, 0.005, scaleOnScreen);
npc *= 1.0 + weave * weaveLod * 0.032 * (1.0 - step(2.5, slot));
float collar = 1.0 - smoothstep(0.035, 0.16, abs(rest.y - 0.52));
float waist = 1.0 - smoothstep(0.025, 0.10, abs(rest.y));
npc *= 1.0 - collar * 0.2 - waist * 0.12;
diffuseColor.rgb *= npc;
`;

const SKIN_DISPLACE = `
if (aCloth.x > 6.5 && aCloth.x < 7.5) {
  if (aKit.x < 0.5) transformed = vec3(0.0, ${PERSON.neckY}, 0.0);
  else if (aKit.x > 1.5) transformed.xz = vec2(transformed.x * 2.9, (transformed.z - 0.084) * 2.9);
}
if (aCloth.x > 8.5 && aKit.w < 0.5) transformed = vec3(0.0, 0.3, 0.0);
transformed = mix(npcA.rotation * transformed + npcA.offset, npcB.rotation * transformed + npcB.offset, aBone.z);
`;

export function pedestrianMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.91, metalness: 0, side: THREE.DoubleSide });
  material.customProgramCacheKey = () => 'pedestrian-instanced-skin-v3';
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
  transformed.x *= mix(0.92, 1.07, aLook.z) - jaw * aLook.w * 0.04;
}
${SKIN_DISPLACE}
${BASE_PAINT}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PAINT);
  };
  return material;
}

export function pedestrianDepthMaterial(): THREE.MeshDepthMaterial {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking });
  depth.customProgramCacheKey = () => 'pedestrian-instanced-depth-v3';
  depth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERTEX)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
NpcJoint npcA = npcJoint(aBone.x);
NpcJoint npcB = npcA;
if (aBone.x != aBone.y) npcB = npcJoint(aBone.y);
${SKIN_DISPLACE}`);
  };
  return depth;
}
