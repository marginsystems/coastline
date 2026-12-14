import { RELIEF_GLSL, RELIEF_UNIFORM } from '../render/relief.ts';
import * as THREE from 'three';

export const EXHAUST_OUTLET_NAMES = ['ExhaustL', 'ExhaustR'] as const;

const BACKFIRE = {
  duration: 0.14,
  profile: [[0.026, 0], [0.04, 0.065], [0.044, 0.14], [0.032, 0.25], [0.014, 0.33], [0, 0.39]],
  segments: 12,
  initialReach: 0.54,
  secondaryReach: 0.72,
  spillOffset: 0.29,
  spillColour: 0xff741e,
  spillIntensity: 1.25,
  spillDistance: 3,
  spillDecay: 2,
} as const;

const FLAME_VERTEX = `${RELIEF_GLSL}
varying float vFacing;
varying float vAlong;
void main() {
  vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
  viewPosition.xyz += viewMatrix[1].xyz * reliefLift((modelMatrix * vec4(position, 1.0)).xz);
  vFacing = max(dot(normalize(normalMatrix * normal), normalize(-viewPosition.xyz)), 0.0);
  vAlong = uv.y;
  gl_Position = projectionMatrix * viewPosition;
}`;

const FLAME_FRAGMENT = `
uniform float uStrength;
varying float vFacing;
varying float vAlong;
void main() {
  vec3 colour = mix(vec3(2.45, 1.43, 0.72), vec3(1.36, 0.36, 0.05), smoothstep(0.12, 0.85, vAlong));
  float heat = (1.0 - smoothstep(0.23, 1.0, vAlong)) * smoothstep(0.04, 0.9, vFacing);
  gl_FragColor = vec4(colour, heat * uStrength);
}`;

export function createExhaustBackfire(outlets: readonly THREE.Object3D[]) {
  const geometry = new THREE.LatheGeometry(BACKFIRE.profile.map(([radius, distance]) => new THREE.Vector2(radius, distance)), BACKFIRE.segments)
    .rotateX(-Math.PI / 2);
  const flameStrength = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { uRelief: RELIEF_UNIFORM, uStrength: flameStrength },
    vertexShader: FLAME_VERTEX,
    fragmentShader: FLAME_FRAGMENT,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flames = outlets.map((outlet) => {
    const flame = new THREE.Mesh(geometry, material);
    flame.name = 'BackfireFlame';
    flame.visible = false;
    outlet.add(flame);
    return flame;
  });
  const spill = new THREE.PointLight(BACKFIRE.spillColour, 0, BACKFIRE.spillDistance, BACKFIRE.spillDecay);
  spill.name = 'BackfireSpill';
  spill.position.z = -BACKFIRE.spillOffset;
  outlets[0]?.add(spill);
  let primary = 0, remaining = 0;
  return {
    flames,
    reset() {
      remaining = 0;
      spill.intensity = 0;
      for (const flame of flames) flame.visible = false;
    },
    update(trigger: boolean, dt: number) {
      if (trigger && outlets.length > 0) {
        primary = (primary + 1) % outlets.length;
        outlets[primary]?.add(spill);
        remaining = BACKFIRE.duration;
      } else if (remaining === 0) return;
      else remaining = Math.max(0, remaining - dt);

      const strength = (remaining / BACKFIRE.duration) ** 2;
      flameStrength.value = strength;
      spill.intensity = BACKFIRE.spillIntensity * strength;
      const reach = THREE.MathUtils.lerp(BACKFIRE.initialReach, 1, 1 - strength);
      for (const [index, flame] of flames.entries()) {
        flame.visible = remaining > 0;
        flame.scale.z = reach * (index === primary ? 1 : BACKFIRE.secondaryReach);
      }
    },
  };
}
