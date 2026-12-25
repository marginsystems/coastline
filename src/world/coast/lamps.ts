import { RELIEF_GLSL, RELIEF_UNIFORM } from '../../render/relief.ts';
import { groundOffset, onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAMP_FALL, lampFallAngle, lampFrame, type LampFall } from '../../../sim/world/lamp-fall.ts';
import { fixtureOutput, TOWN_LAMPS, type LampProfile } from '../../../sim/world/town-fixtures.ts';
import { sampleAt, type Track } from '../../../sim/track.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { lightConeGeometry, lightConeMaterial } from '../light-cone.ts';
import { beside, boxes, type BoxPlacement } from './ribbon.ts';
import { sectors } from '../open-world/visibility.ts';

export const STREET_LAMP = {
  height: TOWN_LAMPS.height,
  postMetres: TOWN_LAMPS.postWidth,
  armMetres: LAMP_FALL.armLength,
  hatch: { offset: 0.105, level: 0.65, size: [0.063, 0.31, 0.135] },
  headSize: [0.62, 0.06, 0.26],
  lensDrop: 0.128,
  colour: [3.4, 2.1, 0.8],
  postColour: 0x777d7b,
  daylightLens: 0.68,
  haloSpan: 2.45,
  haloGain: 0.19,
  haloFade: [80, 235],
  postMetalness: 0.5,
  postRoughness: 0.6,
  weathering: [0.82, 1.06],
  poleRadius: [0.15, 0.13, 0.072],
  poleSink: 0.3,
  poleSides: 10,
  bendMetres: 1.15,
  armRadius: 0.068,
  armRise: 0.18,
  armSegments: 28,
  armSides: 8,
  housing: [[0, 0], [0.07, 0.03], [0.15, 0.12], [0.175, 0.3], [0.16, 0.5], [0.1, 0.66], [0.03, 0.72], [0, 0.73]],
  housingSquash: 0.48,
  housingSides: 12,
  housingSetback: 0.3,
  poolHeight: 0.008,
  poolAlong: [34, 84],
  poolAcross: 28,
  poolReach: 1.6,
  poolDrift: 4,
  poolPastEnd: 10,
  roadBreak: 3,
  shareMetres: 20,
  poolTint: [1, 0.8, 0.55],
  coneRadius: 5,
  coneStrength: 0.1,
  coneClearAir: 0.3,
} as const;

export interface PoolShape {
  readonly gain: number;
  readonly core: number;
  readonly edge: readonly [number, number];
}

export const LAMP_POOLS = {
  spot: { gain: 12, core: 7, edge: [0.5, 1] },
  street: { gain: 3.6, core: 4, edge: [0.3, 1] },
} as const satisfies Record<string, PoolShape>;

export function poolFalloffGlsl({ core, edge }: PoolShape): string {
  return `float poolFalloff(float reach) { return (1.0 - smoothstep(${edge.map((metres) => metres.toFixed(2)).join(', ')}, sqrt(reach))) / (1.0 + reach * ${core.toFixed(1)}); }`;
}

const POOL_VERTEX = `${RELIEF_GLSL}varying vec2 vLocal;
#ifdef USE_POOL_TINT
  varying vec3 vPoolTint;
#endif
void main(){
  vLocal = uv * 2.0 - 1.0;
  #ifdef USE_POOL_TINT
    vPoolTint = instanceColor;
  #endif
  vec4 poolWorld = modelMatrix * instanceMatrix * vec4(position, 1.0);
  poolWorld.y += reliefLift(poolWorld.xz);
  gl_Position = projectionMatrix * viewMatrix * poolWorld;
}`;

const poolFragment = (shape: PoolShape): string => `uniform vec3 uColour; uniform float uGain;
varying vec2 vLocal;
#ifdef USE_POOL_TINT
  varying vec3 vPoolTint;
#endif
${poolFalloffGlsl(shape)}
void main(){
  vec3 colour = uColour;
  #ifdef USE_POOL_TINT
    colour *= vPoolTint;
  #endif
  gl_FragColor = vec4(colour * uGain * poolFalloff(dot(vLocal, vLocal)), 1.0);
}`;

export interface PoolFootprint {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly along: number;
  readonly across: number;
}

export function sharingLight<T extends { readonly x: number; readonly z: number; readonly profile: LampProfile }>(lamps: readonly T[]): Set<T> {
  const lighting: T[] = [], sharing = new Set<T>();
  for (const lamp of lamps) {
    if (lamp.profile.condition === 'out') continue;
    if (lighting.some((other) => Math.hypot(other.x - lamp.x, other.z - lamp.z) < STREET_LAMP.shareMetres)) sharing.add(lamp);
    else lighting.push(lamp);
  }
  return sharing;
}

export function poolLength(track: Track, index: number): number {
  const [shortest, longest] = STREET_LAMP.poolAlong, lamp = sampleAt(track, index);
  const clear = [-1, 1].map((way) => {
    let last = lamp;
    for (let step = 1; step * track.spacing < longest / 2; step++) {
      const ahead = sampleAt(track, index + way * step), travelled = step * track.spacing;
      if (Math.hypot(ahead.x - last.x, ahead.z - last.z) > track.spacing * STREET_LAMP.roadBreak) return travelled + STREET_LAMP.poolPastEnd;
      last = ahead;
      if (Math.abs((ahead.x - lamp.x) * lamp.nx + (ahead.z - lamp.z) * lamp.nz) > STREET_LAMP.poolDrift) return travelled;
    }
    return longest / 2;
  });
  return Math.min(longest, Math.max(shortest, 2 * Math.min(...clear)));
}

export function poolFootprint(sample: { x: number; z: number; nx: number; nz: number; tx: number; tz: number }, headAt: number, inward: number, along: number): PoolFootprint {
  const lateral = headAt + inward * STREET_LAMP.poolReach;
  return {
    x: sample.x + sample.nx * lateral,
    z: sample.z + sample.nz * lateral,
    yaw: Math.atan2(-sample.tz, sample.tx),
    along,
    across: STREET_LAMP.poolAcross,
  };
}

export function lampPoolMaterial(colour: readonly [number, number, number], instanceTint: boolean, shape: PoolShape = LAMP_POOLS.spot): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: instanceTint ? { USE_POOL_TINT: 1 } : {},
    uniforms: { uRelief: RELIEF_UNIFORM, uColour: { value: new THREE.Vector3(...colour) }, uGain: { value: shape.gain } },
    vertexShader: POOL_VERTEX,
    fragmentShader: poolFragment(shape),
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
    depthWrite: false,
    ...groundOffset('contact'),
    fog: false,
  });
}

function lampHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uRelief: RELIEF_UNIFORM, uGain: { value: STREET_LAMP.haloGain } },
    vertexShader: `${RELIEF_GLSL}varying vec2 vLocal;
varying vec3 vTint;
void main() {
  vec4 centre = modelViewMatrix * instanceMatrix[3];
  centre.xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * instanceMatrix[3]).xz);
  centre.xy += position.xy * length(instanceMatrix[0].xyz);
  vLocal = uv * 2.0 - 1.0;
  vTint = instanceColor * (1.0 - smoothstep(${STREET_LAMP.haloFade.map((n) => n.toFixed(1)).join(', ')}, -centre.z));
  gl_Position = projectionMatrix * centre;
}`,
    fragmentShader: `uniform float uGain;
varying vec2 vLocal;
varying vec3 vTint;
void main() {
  float r2 = dot(vLocal, vLocal);
  float falloff = exp(-34.0 * r2) + 0.26 * exp(-5.5 * r2);
  gl_FragColor = vec4(vTint, uGain * falloff);
}`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

export function lampFrameGeometry(): THREE.BufferGeometry {
  const height = STREET_LAMP.height;
  const [foot, collar, top] = STREET_LAMP.poleRadius;
  const bendStart = height - STREET_LAMP.bendMetres;
  const pole = new THREE.LatheGeometry([
    new THREE.Vector2(foot, -STREET_LAMP.poleSink),
    new THREE.Vector2(foot, 0.31),
    new THREE.Vector2(collar, 0.36),
    new THREE.Vector2(foot, 0.39),
    new THREE.Vector2(foot, 0.435),
    new THREE.Vector2(collar, 0.45),
    new THREE.Vector2(top, bendStart),
  ], STREET_LAMP.poleSides);
  const armEnd = STREET_LAMP.armMetres - STREET_LAMP.housingSetback;
  const crown = height + STREET_LAMP.armRise;
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, bendStart, 0),
    new THREE.Vector3(0, crown - STREET_LAMP.bendMetres * 0.2, 0),
    new THREE.Vector3(STREET_LAMP.bendMetres * 0.25, crown, 0),
    new THREE.Vector3(STREET_LAMP.bendMetres, crown, 0),
  ));
  path.add(new THREE.LineCurve3(new THREE.Vector3(STREET_LAMP.bendMetres, crown, 0), new THREE.Vector3(armEnd, height, 0)));
  const arm = new THREE.TubeGeometry(path, STREET_LAMP.armSegments, STREET_LAMP.armRadius, STREET_LAMP.armSides, false);
  const housing = new THREE.LatheGeometry(STREET_LAMP.housing.map(([radius, along]) => new THREE.Vector2(radius, along)), STREET_LAMP.housingSides)
    .rotateZ(-Math.PI / 2)
    .scale(1, STREET_LAMP.housingSquash, 1)
    .translate(armEnd - STREET_LAMP.armRadius, height - STREET_LAMP.armRadius, 0);
  const parts = [pole, arm, housing].map((part) => part.index ? part.toNonIndexed() : part);
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error('lamp frame parts do not merge');
  return merged;
}

export function lampYaw(nx: number, nz: number, inward: number): number {
  return Math.atan2(-inward * nz, inward * nx);
}

export interface LampSpot {
  readonly index: number;
  readonly lateral: number;
  readonly base: number;
}

export interface StreetLamps {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  setFall(index: number, fall: LampFall): void;
  setOutput(amount: number, seconds?: number, haze?: number): void;
}

export interface LampRowInput<T extends LampSpot = LampSpot> {
  readonly track: Track;
  readonly spots: readonly T[];
  readonly profiles: readonly LampProfile[];
}

export interface TownStreetLamps<T extends LampSpot = LampSpot> {
  readonly group: THREE.Group;
  readonly overlays: THREE.Object3D[];
  setFall(spot: T, fall: LampFall): void;
  setOutput(amount: number, seconds?: number, haze?: number): void;
}

const LAMP_SECTORS = {
  cellMetres: 420,
  cullPad: 16,
  poolPad: 24,
} as const;

function padBounds(mesh: THREE.InstancedMesh, pad: number): void {
  mesh.frustumCulled = true;
  mesh.computeBoundingSphere();
  if (mesh.boundingSphere) mesh.boundingSphere.radius += pad;
}

function uploadMatrixRange(mesh: THREE.InstancedMesh, index: number): void {
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(index * 16, 16);
  mesh.instanceMatrix.needsUpdate = true;
}

export function buildTownStreetLamps<T extends LampSpot>(rows: readonly LampRowInput<T>[], poolLift = 0): TownStreetLamps<T> {
  const group = new THREE.Group();
  const entries: {
    readonly spot: T;
    readonly track: Track;
    readonly profile: LampProfile;
    readonly x: number;
    readonly z: number;
    readonly rowIndex: number;
  }[] = [];
  for (const row of rows) {
    row.spots.forEach((spot, rowIndex) => {
      const profile = row.profiles[rowIndex];
      if (!profile) return;
      const sample = sampleAt(row.track, spot.index);
      entries.push({
        spot,
        track: row.track,
        profile,
        x: sample.x + sample.nx * spot.lateral,
        z: sample.z + sample.nz * spot.lateral,
        rowIndex,
      });
    });
  }
  const total = entries.length;
  const frameGeo = lampFrameGeometry();
  const postMat = new THREE.MeshStandardMaterial({ color: STREET_LAMP.postColour, metalness: STREET_LAMP.postMetalness, roughness: STREET_LAMP.postRoughness });
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1) });
  const hatchMat = new THREE.MeshStandardMaterial({ color: 0x626461, metalness: 0.42, roughness: 0.71 });
  const poolGeo = new THREE.PlaneGeometry(1, 1, 16, 5).rotateX(-Math.PI / 2);
  const coneGeo = lightConeGeometry(STREET_LAMP.coneRadius, STREET_LAMP.height);
  const haloGeo = new THREE.PlaneGeometry(STREET_LAMP.haloSpan, STREET_LAMP.haloSpan);
  const poolMat = lampPoolMaterial([1, 1, 1], true, LAMP_POOLS.street);
  const coneMat = lightConeMaterial([1, 1, 1], STREET_LAMP.coneStrength, true);
  const haloMat = lampHaloMaterial();
  const hatchPose = new THREE.Matrix4().makeScale(...STREET_LAMP.hatch.size).setPosition(STREET_LAMP.hatch.offset, STREET_LAMP.hatch.level, 0);
  const matrix = new THREE.Matrix4(), spin = new THREE.Matrix4();
  const weather = new THREE.Color(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), place = new THREE.Vector3(), unit = new THREE.Vector3(1, 1, 1);
  const tilt = new THREE.Quaternion(), hidden = new THREE.Matrix4().makeScale(0, 0, 0), tint = new THREE.Color();

  const heads: BoxPlacement[] = [];
  const repairDoors: BoxPlacement[] = [];
  const profiles: LampProfile[] = [];
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, total);
  onGround(pools, 'contact');
  const cones = new THREE.InstancedMesh(coneGeo, coneMat, total);
  const aura = new THREE.InstancedMesh(haloGeo, haloMat, total);
  aura.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(total * 3), 3);

  interface LampLocation {
    readonly globalIndex: number;
    readonly frames: THREE.InstancedMesh;
    readonly frameIndex: number;
    readonly frame: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number };
  }

  const locations = new Map<T, LampLocation>(), sharing = sharingLight(entries);
  let globalIndex = 0;

  for (const cell of sectors(entries, LAMP_SECTORS.cellMetres)) {
    const frames = new THREE.InstancedMesh(frameGeo, postMat, cell.length);
    cell.forEach((entry, localIndex) => {
      const { spot, track, profile, rowIndex } = entry;
      const sample = sampleAt(track, spot.index);
      const inward = -Math.sign(spot.lateral);
      const headAt = spot.lateral + inward * STREET_LAMP.armMetres;
      const frame = { x: sample.x + sample.nx * spot.lateral, y: spot.base, z: sample.z + sample.nz * spot.lateral, yaw: lampYaw(sample.nx, sample.nz, inward) };
      frames.setMatrixAt(localIndex, matrix.compose(place.set(frame.x, frame.y, frame.z), turn.setFromAxisAngle(up, frame.yaw), unit));
      const [low, high] = STREET_LAMP.weathering;
      frames.setColorAt(localIndex, weather.setScalar(low + (high - low) * (0.5 + 0.5 * Math.sin(rowIndex * 12.9898 + frame.x * 0.071))));
      profiles.push(profile);
      const base = spot.base;
      repairDoors.push(beside(sample, spot.lateral, base + TOWN_LAMPS.baseHeight / 2, [TOWN_LAMPS.baseWidth, TOWN_LAMPS.baseHeight, TOWN_LAMPS.baseWidth]));
      repairDoors.push(beside(sample, spot.lateral + inward * STREET_LAMP.hatch.offset, base + STREET_LAMP.hatch.level, [...STREET_LAMP.hatch.size]));
      heads.push(beside(sample, headAt, spot.base + STREET_LAMP.height - STREET_LAMP.lensDrop, STREET_LAMP.headSize));
      const x = sample.x + sample.nx * headAt, z = sample.z + sample.nz * headAt;
      const pool = poolFootprint(sample, headAt, inward, poolLength(track, spot.index));
      pools.setMatrixAt(globalIndex, sharing.has(entry) ? hidden : spin.makeRotationY(pool.yaw).multiply(matrix.makeScale(pool.along, 1, pool.across)).setPosition(pool.x, poolLift + STREET_LAMP.poolHeight, pool.z));
      cones.setMatrixAt(globalIndex, matrix.makeTranslation(x, STREET_LAMP.height - 0.2, z));
      aura.setMatrixAt(globalIndex, matrix.makeTranslation(x, spot.base + STREET_LAMP.height - STREET_LAMP.lensDrop - 0.04, z));
      locations.set(spot, { globalIndex, frames, frameIndex: localIndex, frame });
      globalIndex += 1;
    });
    frames.instanceMatrix.needsUpdate = true;
    frames.castShadow = true;
    frames.receiveShadow = true;
    padBounds(frames, LAMP_SECTORS.cullPad);
    group.add(frames);
  }

  const overlays: THREE.Object3D[] = [pools, cones, aura];
  for (const overlay of [pools, cones, aura]) {
    overlay.instanceMatrix.needsUpdate = true;
    overlay.layers.set(UNREFLECTED_LAYER);
  }
  padBounds(pools, LAMP_SECTORS.poolPad);
  padBounds(cones, LAMP_SECTORS.cullPad);
  padBounds(aura, LAMP_SECTORS.cullPad);
  const lit = boxes(heads, headMat);
  padBounds(lit, LAMP_SECTORS.cullPad);
  const hatches = boxes(repairDoors, hatchMat);
  padBounds(hatches, LAMP_SECTORS.cullPad);
  group.add(hatches, lit, pools, cones, aura);

  const colored: readonly THREE.InstancedMesh[] = [lit, pools, cones, aura];
  const previous = Array.from({ length: total }, () => -1);
  const fallen = new Map<number, number>();
  let poolsDrawn = false, conesDrawn = false;
  pools.onAfterRender = () => { poolsDrawn = true; };
  cones.onAfterRender = () => { conesDrawn = true; };

  const updateProfiles = (seconds: number): void => {
    let first = total, last = -1;
    for (let index = 0; index < total; index++) {
      if (fallen.has(index)) continue;
      const profile = profiles[index];
      if (!profile) continue;
      const intensity = fixtureOutput(profile, seconds);
      if (previous[index] === intensity) continue;
      previous[index] = intensity;
      if (index < first) first = index;
      if (index > last) last = index;
      tint.setRGB(...profile.colour).multiplyScalar(intensity);
      pools.setColorAt(index, tint);
      cones.setColorAt(index, tint);
      aura.setColorAt(index, tint);
      tint.addScalar(0.085);
      lit.setColorAt(index, tint);
    }
    if (last < first) return;
    for (const batch of colored) {
      const colors = batch.instanceColor;
      if (!colors) continue;
      colors.clearUpdateRanges();
      colors.addUpdateRange(first * 3, (last - first + 1) * 3);
      colors.needsUpdate = true;
    }
  };
  updateProfiles(0);

  return {
    group,
    overlays,
    setFall(spot, fall) {
      const located = locations.get(spot);
      if (!located) return;
      const { globalIndex: index, frames, frameIndex, frame } = located;
      const angle = fall.slide?.stamp ?? lampFallAngle(fall);
      if (fallen.get(index) === angle) return;
      if (!fallen.has(index)) {
        for (const batch of colored) {
          batch.setMatrixAt(index, hidden);
          uploadMatrixRange(batch, index);
        }
      }
      fallen.set(index, angle);
      const pose = lampFrame(frame.yaw, frame.y, frame.x, frame.z, fall);
      const { x, y, z, w } = pose.rotation;
      tilt.set(x, y, z, w);
      place.set(pose.x, pose.y, pose.z);
      frames.setMatrixAt(frameIndex, matrix.compose(place, tilt, unit));
      uploadMatrixRange(frames, frameIndex);
      hatches.setMatrixAt(index * 2 + 1, matrix.multiply(hatchPose));
      uploadMatrixRange(hatches, index * 2 + 1);
    },
    setOutput(amount, seconds = 0, haze = 1) {
      const on = amount > 0.015;
      pools.visible = on || !poolsDrawn;
      cones.visible = on || !conesDrawn;
      const output = THREE.MathUtils.lerp(STREET_LAMP.daylightLens, 1, amount);
      headMat.color.setScalar(output);
      if (haloMat.uniforms.uGain) haloMat.uniforms.uGain.value = STREET_LAMP.haloGain * output * (1 + haze);
      const shown = on ? amount : 0;
      if (poolMat.uniforms.uGain) poolMat.uniforms.uGain.value = LAMP_POOLS.street.gain * shown;
      const clearAir = STREET_LAMP.coneClearAir + (1 - STREET_LAMP.coneClearAir) * haze;
      if (coneMat.uniforms.uStrength) coneMat.uniforms.uStrength.value = STREET_LAMP.coneStrength * shown * clearAir;
      updateProfiles(seconds);
    },
  };
}

export function buildStreetLamps(track: Track, spots: readonly LampSpot[], profiles?: readonly LampProfile[], poolLift = 0): StreetLamps {
  const group = new THREE.Group();
  const heads: BoxPlacement[] = [], repairDoors: BoxPlacement[] = [];
  const frameAt: { x: number; y: number; z: number; yaw: number }[] = [];
  const rgb: readonly [number, number, number] = profiles ? [1, 1, 1] : STREET_LAMP.colour;
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 16, 5).rotateX(-Math.PI / 2), lampPoolMaterial(profiles ? [1, 1, 1] : STREET_LAMP.poolTint, profiles !== undefined, LAMP_POOLS.street), spots.length);
  onGround(pools, 'contact');
  const cones = new THREE.InstancedMesh(lightConeGeometry(STREET_LAMP.coneRadius, STREET_LAMP.height), lightConeMaterial(rgb, STREET_LAMP.coneStrength, profiles !== undefined), spots.length);
  const aura = new THREE.InstancedMesh(new THREE.PlaneGeometry(STREET_LAMP.haloSpan, STREET_LAMP.haloSpan), lampHaloMaterial(), spots.length);
  aura.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3);
  const matrix = new THREE.Matrix4(), spin = new THREE.Matrix4();
  spots.forEach((spot, i) => {
    const sample = sampleAt(track, spot.index);
    const inward = -Math.sign(spot.lateral);
    const headAt = spot.lateral + inward * STREET_LAMP.armMetres;
    frameAt.push({ x: sample.x + sample.nx * spot.lateral, y: spot.base, z: sample.z + sample.nz * spot.lateral, yaw: lampYaw(sample.nx, sample.nz, inward) });
    if (profiles) {
      const base = spot.base;
      repairDoors.push(beside(sample, spot.lateral, base + TOWN_LAMPS.baseHeight / 2, [TOWN_LAMPS.baseWidth, TOWN_LAMPS.baseHeight, TOWN_LAMPS.baseWidth]));
      repairDoors.push(beside(sample, spot.lateral + inward * STREET_LAMP.hatch.offset, base + STREET_LAMP.hatch.level, [...STREET_LAMP.hatch.size]));
    }
    heads.push(beside(sample, headAt, spot.base + STREET_LAMP.height - STREET_LAMP.lensDrop, STREET_LAMP.headSize));
    const x = sample.x + sample.nx * headAt, z = sample.z + sample.nz * headAt;
    const pool = poolFootprint(sample, headAt, inward, poolLength(track, spot.index));
    pools.setMatrixAt(i, spin.makeRotationY(pool.yaw).multiply(matrix.makeScale(pool.along, 1, pool.across)).setPosition(pool.x, poolLift + STREET_LAMP.poolHeight, pool.z));
    cones.setMatrixAt(i, matrix.makeTranslation(x, STREET_LAMP.height - 0.2, z));
    aura.setMatrixAt(i, matrix.makeTranslation(x, spot.base + STREET_LAMP.height - STREET_LAMP.lensDrop - 0.04, z));
  });
  const overlays = profiles ? [pools, cones, aura] : [pools, cones];
  for (const overlay of overlays) {
    overlay.instanceMatrix.needsUpdate = true;
    overlay.frustumCulled = false;
    overlay.layers.set(UNREFLECTED_LAYER);
  }
  const frames = new THREE.InstancedMesh(lampFrameGeometry(), new THREE.MeshStandardMaterial({ color: STREET_LAMP.postColour, metalness: STREET_LAMP.postMetalness, roughness: STREET_LAMP.postRoughness }), frameAt.length);
  const weather = new THREE.Color(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), place = new THREE.Vector3(), unit = new THREE.Vector3(1, 1, 1);
  frameAt.forEach((frame, i) => {
    frames.setMatrixAt(i, matrix.compose(place.set(frame.x, frame.y, frame.z), turn.setFromAxisAngle(up, frame.yaw), unit));
    const [low, high] = STREET_LAMP.weathering;
    frames.setColorAt(i, weather.setScalar(low + (high - low) * (0.5 + 0.5 * Math.sin(i * 12.9898 + frame.x * 0.071))));
  });
  frames.instanceMatrix.needsUpdate = true;
  frames.frustumCulled = false;
  frames.castShadow = true;
  frames.receiveShadow = true;
  const headMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...rgb) });
  const lit = boxes(heads, headMaterial);
  const hatches = repairDoors.length ? boxes(repairDoors, new THREE.MeshStandardMaterial({ color: 0x626461, metalness: 0.42, roughness: 0.71 })) : null;
  if (hatches) group.add(hatches);
  const hatchPose = new THREE.Matrix4().makeScale(...STREET_LAMP.hatch.size).setPosition(STREET_LAMP.hatch.offset, STREET_LAMP.hatch.level, 0);
  group.add(frames, lit, ...overlays);
  const previous = Array.from({ length: spots.length }, () => -1);
  const fallen = new Map<number, number>();
  const tilt = new THREE.Quaternion();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const tint = new THREE.Color();
  const colored = [lit, ...overlays];
  const updateProfiles = (seconds: number): void => {
    if (!profiles) return;
    let first = spots.length, last = -1;
    profiles.forEach((profile, index) => {
      if (fallen.has(index)) return;
      const intensity = fixtureOutput(profile, seconds);
      if (previous[index] === intensity || index >= spots.length) return;
      previous[index] = intensity;
      first = Math.min(first, index); last = Math.max(last, index);
      tint.setRGB(...profile.colour).multiplyScalar(intensity);
      pools.setColorAt(index, tint);
      cones.setColorAt(index, tint);
      aura.setColorAt(index, tint);
      tint.addScalar(0.085);
      lit.setColorAt(index, tint);
    });
    if (last < first) return;
    for (const batch of colored) {
      const colors = batch.instanceColor;
      if (!colors) continue;
      colors.clearUpdateRanges();
      colors.addUpdateRange(first * 3, (last - first + 1) * 3);
      colors.needsUpdate = true;
    }
  };
  updateProfiles(0);
  let poolsDrawn = false, conesDrawn = false;
  pools.onAfterRender = () => { poolsDrawn = true; };
  cones.onAfterRender = () => { conesDrawn = true; };
  return {
    group, overlays,
    setFall(index, fall) {
      const frame = frameAt[index];
      const angle = fall.slide?.stamp ?? lampFallAngle(fall);
      if (!frame || fallen.get(index) === angle) return;
      if (!fallen.has(index)) {
        for (const batch of colored) {
          batch.setMatrixAt(index, hidden);
          batch.instanceMatrix.needsUpdate = true;
        }
      }
      fallen.set(index, angle);
      const pose = lampFrame(frame.yaw, frame.y, frame.x, frame.z, fall);
      const { x, y, z, w } = pose.rotation;
      tilt.set(x, y, z, w);
      place.set(pose.x, pose.y, pose.z);
      frames.setMatrixAt(index, matrix.compose(place, tilt, unit));
      frames.instanceMatrix.needsUpdate = true;
      if (hatches) {
        hatches.setMatrixAt(index * 2 + 1, matrix.multiply(hatchPose));
        hatches.instanceMatrix.needsUpdate = true;
      }
    },
    setOutput(amount, seconds = 0, haze = 1) {
      const on = amount > 0.015;
      pools.visible = on || !poolsDrawn;
      cones.visible = on || !conesDrawn;
      if (profiles) {
        const output = THREE.MathUtils.lerp(STREET_LAMP.daylightLens, 1, amount);
        headMaterial.color.setScalar(output);
        if (aura.material.uniforms.uGain) aura.material.uniforms.uGain.value = STREET_LAMP.haloGain * output * (1 + haze);
        updateProfiles(seconds);
      } else {
        const [r, g, b] = STREET_LAMP.colour;
        headMaterial.color.setRGB(r * amount + 0.042, g * amount + 0.042, b * amount + 0.042);
      }
      const shown = on ? amount : 0;
      const gain = pools.material.uniforms.uGain;
      if (gain) gain.value = LAMP_POOLS.street.gain * shown;
      const material = cones.material;
      const clearAir = STREET_LAMP.coneClearAir + (1 - STREET_LAMP.coneClearAir) * haze;
      if (material instanceof THREE.ShaderMaterial && material.uniforms.uStrength) material.uniforms.uStrength.value = STREET_LAMP.coneStrength * shown * clearAir;
    },
  };
}
