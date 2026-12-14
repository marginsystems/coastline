import * as THREE from 'three';
import { RELIEF_HILLS, RELIEF_LIMITS, reliefAt } from '../../sim/world/relief.ts';

const literal = (value: number): string => {
  const text = String(Number(value.toPrecision(9)));
  return /[.e]/.test(text) ? text : `${text}.0`;
};

const HILL_LINES = RELIEF_HILLS.map(({ x, z, rx, rz, height }) =>
  `  reliefHill(at, vec2(${literal(x)}, ${literal(z)}), vec2(${literal(1 / rx)}, ${literal(1 / rz)}), ${literal(height)}, land);`).join('\n');

export const RELIEF_GLSL = `
#ifndef COAST_RELIEF
#define COAST_RELIEF
uniform highp vec4 uRelief;
void reliefHill(highp vec2 at, highp vec2 centre, highp vec2 reach, highp float height, inout highp vec3 land) {
  highp vec2 d = (at - centre) * reach;
  highp float q = max(0.0, 1.0 - dot(d, d));
  land.x += height * q * q * q;
  land.yz -= 6.0 * height * q * q * d * reach;
}
highp vec3 reliefLand(highp vec2 at) {
  highp vec3 land = vec3(0.0);
${HILL_LINES}
  return land;
}
highp float reliefLift(highp vec2 at) {
  if (uRelief.y == 0.0) return 0.0;
  return uRelief.y * (reliefLand(at).x - uRelief.x);
}
#endif
`;

const PROJECT = `
highp vec2 reliefPoint = (modelMatrix * mvPosition).xz;
mvPosition = modelViewMatrix * mvPosition;
mvPosition.xyz += viewMatrix[1].xyz * reliefLift(reliefPoint);`;

const WORLD = `
worldPosition = modelMatrix * worldPosition;
worldPosition.y += reliefLift(worldPosition.xz);`;

const NORMAL = `
if (uRelief.y != 0.0) {
  highp vec4 reliefSeat = vec4(position, 1.0);
#ifdef USE_INSTANCING
  reliefSeat = instanceMatrix * reliefSeat;
#endif
  vec2 reliefTilt = uRelief.y * reliefLand((modelMatrix * reliefSeat).xz).yz;
  transformedNormal -= (viewMatrix[0].xyz * reliefTilt.x + viewMatrix[2].xyz * reliefTilt.y) * dot(transformedNormal, viewMatrix[1].xyz);
}
`;

const LAMPS = { refreshFrames: 30 } as const;

const state = new Float32Array(4);

export const RELIEF_UNIFORM: THREE.IUniform<Float32Array> = { value: state };

export const reliefState = { eye: 0, sign: 0 };

function swap(chunk: string, from: string, to: string): string {
  if (!chunk.includes(from)) throw new Error(`Three.js changed a shader chunk relief depends on: ${from}`);
  return chunk.replace(from, to);
}

export function liftAt(x: number, z: number): number {
  return reliefState.sign === 0 ? 0 : reliefState.sign * (reliefAt(x, z) - reliefState.eye);
}

export function seenFrom<T extends THREE.Vector3>(point: T): T {
  point.y += liftAt(point.x, point.z);
  return point;
}

let installed = false;

export function installRelief(): void {
  if (installed) return;
  installed = true;
  const chunks = THREE.ShaderChunk;
  chunks.common = `${chunks.common}\n${RELIEF_GLSL}`;
  chunks.project_vertex = swap(chunks.project_vertex, 'mvPosition = modelViewMatrix * mvPosition;', PROJECT);
  chunks.worldpos_vertex = swap(chunks.worldpos_vertex, 'worldPosition = modelMatrix * worldPosition;', WORLD);
  chunks.defaultnormal_vertex = swap(chunks.defaultnormal_vertex, 'transformedNormal = normalMatrix * transformedNormal;', `transformedNormal = normalMatrix * transformedNormal;${NORMAL}`);
  for (const shader of Object.values(THREE.ShaderLib)) shader.uniforms['uRelief'] = { value: state };
  const sphereTest = THREE.Frustum.prototype.intersectsSphere;
  const boxTest = THREE.Frustum.prototype.intersectsBox;
  const ball = new THREE.Sphere(), box = new THREE.Box3(), centre = new THREE.Vector3(), size = new THREE.Vector3();
  const highest = RELIEF_HILLS.reduce((sum, hill) => sum + Math.max(0, hill.height), 0);
  const slack = (reach: number): number => Math.min(reach * RELIEF_LIMITS.slope, highest);
  THREE.Frustum.prototype.intersectsSphere = function (this: THREE.Frustum, sphere: THREE.Sphere): boolean {
    if (reliefState.sign === 0 || sphere.radius < 0) return sphereTest.call(this, sphere);
    ball.copy(sphere);
    ball.center.y += liftAt(ball.center.x, ball.center.z);
    ball.radius += slack(ball.radius);
    return sphereTest.call(this, ball);
  };
  THREE.Frustum.prototype.intersectsBox = function (this: THREE.Frustum, bounds: THREE.Box3): boolean {
    if (reliefState.sign === 0 || bounds.isEmpty()) return boxTest.call(this, bounds);
    box.copy(bounds);
    box.getCenter(centre);
    box.getSize(size);
    const lift = liftAt(centre.x, centre.z), spare = slack(Math.hypot(size.x, size.z) / 2);
    box.min.y += lift - spare;
    box.max.y += lift + spare;
    return boxTest.call(this, box);
  };
}

export const BELOW_GROUND = 'belowGround';

function enter(sign: number, eye: number): void {
  if ((globalThis as unknown as Record<string, unknown>)['flat']) sign = 0;
  reliefState.sign = sign;
  reliefState.eye = eye;
  state[0] = eye;
  state[1] = sign;
}

function raiseLamps(landscape: THREE.Scene): void {
  const raised = new Map<THREE.Object3D, number>();
  let lamps: THREE.Object3D[] = [], frames = 0;
  const raise = (object: THREE.Object3D): void => {
    const at = object.matrixWorld.elements;
    const lift = liftAt(at[12] ?? 0, at[14] ?? 0);
    at[13] = (at[13] ?? 0) + lift;
    raised.set(object, lift);
  };
  landscape.onBeforeRender = () => {
    if (frames++ % LAMPS.refreshFrames === 0) {
      lamps = [];
      landscape.traverse((object) => {
        if (object instanceof THREE.PointLight) lamps.push(object);
        else if (object instanceof THREE.SpotLight) lamps.push(object, object.target);
      });
    }
    for (const lamp of lamps) if (!raised.has(lamp)) raise(lamp);
  };
  landscape.onAfterRender = () => {
    for (const [lamp, lift] of raised) lamp.matrixWorld.elements[13] = (lamp.matrixWorld.elements[13] ?? 0) - lift;
    raised.clear();
  };
}

export function reliefRenderer(renderer: Pick<THREE.WebGLRenderer, 'render'>, landscape: THREE.Scene): void {
  installRelief();
  raiseLamps(landscape);
  const draw = renderer.render.bind(renderer);
  renderer.render = (scene, camera) => {
    const { sign, eye } = reliefState;
    if (scene === landscape) {
      const at = camera.matrixWorld.elements;
      if (!camera.parent && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
      enter(camera.userData[BELOW_GROUND] === true ? -1 : 1, reliefAt(at[12] ?? 0, at[14] ?? 0));
    } else enter(0, 0);
    try {
      draw(scene, camera);
    } finally {
      if (scene === landscape) enter(1, reliefState.eye);
      else enter(sign, eye);
    }
  };
}
