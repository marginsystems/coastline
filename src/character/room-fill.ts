import * as THREE from 'three';
import { clamp, lerp } from '../../sim/math.ts';

export const ROOM_FILL = {
  tint: [1.06, 0.97, 0.85],
  strength: 0.5,
  underside: 0.55,
  follow: 6,
  settle: 0.002,
  lookAgain: 0.25,
  step: 0.4,
} as const;

export interface RoomFill {
  readonly amount: number;
  update(x: number, y: number, z: number, dt: number, snap?: boolean): void;
}

type RoomLight = (x: number, y: number, z: number) => number;

const unlit: RoomLight = () => 0;
let roomLight = unlit;

export function setRoomLight(sample: RoomLight | null): void {
  roomLight = sample ?? unlit;
}

const TINT = ROOM_FILL.tint.map((part) => (part * ROOM_FILL.strength).toFixed(3)).join(', ');

function receiveRoomFill(material: THREE.MeshStandardMaterial, amount: { readonly value: number }): void {
  const previous = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|room-fill`;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uRoomFill = amount;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRoomFill;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float roomUp = 0.5 + 0.5 * dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
totalEmissiveRadiance += diffuseColor.rgb * vec3(${TINT}) * mix(${ROOM_FILL.underside.toFixed(2)}, 1.0, roomUp) * uRoomFill;`);
  };
  material.needsUpdate = true;
}

export function createRoomFill(model: THREE.Object3D): RoomFill {
  const amount = { value: 0 }, seen = new Set<THREE.Material>();
  model.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) continue;
      seen.add(material);
      receiveRoomFill(material, amount);
    }
  });
  let goal = 0, wait = 0, atX = Infinity, atY = 0, atZ = 0;
  return {
    get amount() { return amount.value; },
    update(x, y, z, dt, snap = false) {
      wait -= dt;
      if (snap || wait <= 0 || (x - atX) ** 2 + (y - atY) ** 2 + (z - atZ) ** 2 > ROOM_FILL.step ** 2) {
        goal = clamp(roomLight(x, y, z), 0, 1);
        wait = ROOM_FILL.lookAgain;
        atX = x;
        atY = y;
        atZ = z;
      }
      amount.value = snap || Math.abs(goal - amount.value) < ROOM_FILL.settle ? goal : lerp(amount.value, goal, 1 - Math.exp(-ROOM_FILL.follow * dt));
    },
  };
}
