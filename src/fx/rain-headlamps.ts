import * as THREE from 'three';

const HEADLAMPS = { count: 2, scatter: 0.21, fadeFrom: 0.75, minCone: 0.0001 } as const;

export const RAIN_HEADLAMPS = `
uniform vec4 uHeadlampStart[${HEADLAMPS.count}];
uniform vec4 uHeadlampAxis[${HEADLAMPS.count}];
uniform vec3 uHeadlampRadiance[${HEADLAMPS.count}];
uniform float uHeadlampRange[${HEADLAMPS.count}];

vec3 headlampScatter(vec3 centre) {
  vec3 light = vec3(0.0);
  for (int i = 0; i < ${HEADLAMPS.count}; i++) {
    vec3 reach = centre - uHeadlampStart[i].xyz;
    float dist = max(0.1, length(reach));
    float along = dot(reach, uHeadlampAxis[i].xyz) / dist;
    float cone = smoothstep(uHeadlampStart[i].w, uHeadlampAxis[i].w, along);
    float range = uHeadlampRange[i];
    if (range > 0.0) cone *= 1.0 - smoothstep(${HEADLAMPS.fadeFrom} * range, range, dist);
    light += uHeadlampRadiance[i] * (cone * ${HEADLAMPS.scatter} / (1.0 + dist));
  }
  return light;
}`;

export function createRainHeadlamps() {
  const headlamps: THREE.SpotLight[] = [];
  let car: THREE.Group | undefined;
  const starts = Array.from({ length: HEADLAMPS.count }, () => new THREE.Vector4(0, 0, 0, 0));
  const axes = Array.from({ length: HEADLAMPS.count }, () => new THREE.Vector4(0, 0, 1, 1));
  const radiance = Array.from({ length: HEADLAMPS.count }, () => new THREE.Color(0));
  const ranges = new Float32Array(HEADLAMPS.count);
  const origin = new THREE.Vector3(), axis = new THREE.Vector3();
  return {
    uniforms: {
      uHeadlampStart: { value: starts },
      uHeadlampAxis: { value: axes },
      uHeadlampRadiance: { value: radiance },
      uHeadlampRange: { value: ranges },
    },
    sample(hero?: THREE.Group) {
      if (hero !== car) {
        car = hero;
        headlamps.length = 0;
        hero?.traverse(node => {
          if (node instanceof THREE.SpotLight && headlamps.length < HEADLAMPS.count) headlamps.push(node);
        });
      }
      for (let i = 0; i < HEADLAMPS.count; i++) {
        const lamp = headlamps[i], colour = radiance[i];
        if (!lamp?.visible || !hero?.visible || lamp.intensity <= 0) {
          colour?.setRGB(0, 0, 0);
          continue;
        }
        origin.setFromMatrixPosition(lamp.matrixWorld);
        axis.setFromMatrixPosition(lamp.target.matrixWorld).sub(origin).normalize();
        const outer = Math.cos(lamp.angle);
        starts[i]?.set(origin.x, origin.y, origin.z, outer);
        axes[i]?.set(axis.x, axis.y, axis.z, Math.max(outer + HEADLAMPS.minCone, Math.cos(lamp.angle * (1 - lamp.penumbra))));
        colour?.copy(lamp.color).multiplyScalar(lamp.intensity);
        ranges[i] = lamp.distance;
      }
    },
  };
}
