import * as THREE from 'three';
import { PIER } from '../../sim/world/pier.ts';
import type { World } from '../../sim/world/world.ts';

export const PIER_LIGHT = {
  capacity: 24,
  evening: [0.13, 0.65],
  tint: 0xffc787,
  bulb: 6.8,
  candela: 17.5,
  radius: 13.5,
  softness: 0.9,
  bounce: 0.21,
  spread: 5.4,
  timber: [0.84, 0.58, 0.36],
  specular: 0.055,
} as const;

const L = PIER_LIGHT;
const receivers = new WeakSet<THREE.Material>();
export const pierLightUniforms = {
  uPierPower: { value: 0 },
  uPierBounds: { value: new THREE.Vector4() },
  uPierColour: { value: new THREE.Color(L.tint) },
  uPierSources: { value: Array.from({ length: L.capacity }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uPierCount: { value: 0 },
};

export function pierReceiver<T extends THREE.Material>(material: T): T {
  receivers.add(material);
  return material;
}

export function receivesPierLight(material: THREE.Material): boolean {
  return receivers.has(material);
}

export function pierLights(world: Pick<World, 'scenery' | 'looseMotions'>) {
  const lamps = world.scenery.pier.filter(prop => prop.model === 'pier-light').sort((a, b) => a.z - b.z);
  if (lamps.length > L.capacity) throw new Error('Pier lamp capacity exceeded');
  const u = pierLightUniforms;
  const bounds = new THREE.Box2();
  for (const lamp of lamps) bounds.expandByPoint(new THREE.Vector2(lamp.x, lamp.z));
  bounds.expandByScalar(L.radius);
  u.uPierPower.value = 0;
  u.uPierCount.value = 0;
  if (lamps.length) u.uPierBounds.value.set(bounds.min.x, bounds.min.y, bounds.max.x, bounds.max.y);
  return {
    update(night: number): void {
      const gain = THREE.MathUtils.smoothstep(night, ...L.evening);
      let count = 0;
      if (gain > 0) {
        for (const lamp of lamps) {
          if (world.looseMotions.has(lamp)) continue;
          u.uPierSources.value[count++]?.set(lamp.x, lamp.y + PIER.globeY, lamp.z, lamp.y);
        }
      }
      u.uPierCount.value = count;
      u.uPierPower.value = count ? gain : 0;
    },
    dispose(): void {
      u.uPierCount.value = 0;
      u.uPierPower.value = 0;
    },
  };
}

export const PIER_LIGHT_SHADER = `
uniform float uPierPower;
uniform vec4 uPierBounds;
uniform vec3 uPierColour;
uniform int uPierCount;
uniform vec4 uPierSources[${L.capacity}];
`;

export const PIER_LIGHT_FRAGMENT = `
if (uPierPower > 0.0 && all(greaterThan(vBuildingSunWorld.xz, uPierBounds.xy)) && all(lessThan(vBuildingSunWorld.xz, uPierBounds.zw))) {
  vec3 pierN = transformDirectionByInverseViewMatrix(normal, viewMatrix);
  vec3 pierView = transformDirectionByInverseViewMatrix(geometryViewDir, viewMatrix);
  vec3 pierTint = uPierColour * uPierPower;
  for (int i = 0; i < ${L.capacity}; i++) {
    if (i >= uPierCount) break;
    vec4 source = uPierSources[i];
    vec3 delta = source.xyz - vBuildingSunWorld;
    if (delta.z > ${L.radius}) break;
    if (delta.z < -${L.radius}) continue;
    float r2 = dot(delta, delta);
    if (r2 >= ${L.radius ** 2}) continue;
    vec3 lightDir = delta * inversesqrt(max(0.0001, r2));
    float fade = 1.0 - r2 / ${L.radius ** 2};
    float incident = ${L.candela} * fade * fade / (r2 + ${L.softness});
    float down = smoothstep(-0.5, 0.45, lightDir.y);
    float lit = max(0.0, dot(pierN, lightDir));
    vec3 localLight = pierTint * incident * down;
    reflectedLight.directDiffuse += localLight * lit * material.diffuseContribution * RECIPROCAL_PI;
    vec3 deck = vec3(delta.x, source.w - vBuildingSunWorld.y, delta.z);
    float bounce = ${L.bounce} * fade * fade * (0.59 - 0.33 * pierN.y) / (1.0 + dot(deck, deck) / ${L.spread ** 2});
    reflectedLight.indirectDiffuse += pierTint * vec3(${L.timber.join(', ')}) * bounce * material.diffuseContribution;
    vec3 halfDir = lightDir + pierView;
    float lobe = max(0.0, dot(pierN, halfDir)) * inversesqrt(max(0.0001, dot(halfDir, halfDir)));
    float sharpness = mix(96.0, 7.0, roughnessFactor);
    reflectedLight.directSpecular += localLight * lit * pow(max(lobe, 0.0), sharpness) * sharpness * ${L.specular} * (1.0 - roughnessFactor);
    #ifdef PIER_GLOBE
      if (r2 < ${(PIER.globe + 0.01) ** 2}) totalEmissiveRadiance += pierTint * ${L.bulb};
    #endif
  }
}
`;
