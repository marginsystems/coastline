import * as THREE from 'three';
import { YARD_SHAPES, type YardPiece } from '../../../sim/world/yard-life.ts';

export const PARK_CUTS = { most: 16, away: 1e6, fade: [0.02, 0.22] } as const;

export const PARK_CUT_GLSL = `uniform vec4 uParkCut[${PARK_CUTS.most}];
  uniform vec2 uParkHalf[${PARK_CUTS.most}];
  float parkGrass(vec2 at) {
    float open = 1.0;
    for (int i = 0; i < ${PARK_CUTS.most}; i++) {
      vec2 d = at - uParkCut[i].xy, turn = uParkCut[i].zw;
      vec2 local = abs(vec2(d.x * turn.x - d.y * turn.y, d.x * turn.y + d.y * turn.x)) - uParkHalf[i];
      open = min(open, smoothstep(${PARK_CUTS.fade.join(', ')}, max(local.x, local.y)));
    }
    return open;
  }`;

export interface ParkCutUniforms {
  readonly uParkCut: THREE.IUniform<readonly THREE.Vector4[]>;
  readonly uParkHalf: THREE.IUniform<readonly THREE.Vector2[]>;
}

export function parkCuts(grounds: readonly YardPiece[]): ParkCutUniforms {
  if (grounds.length > PARK_CUTS.most) throw new Error(`The grass can leave out ${PARK_CUTS.most} park pads, not ${grounds.length}`);
  const slots = Array.from({ length: PARK_CUTS.most }, (_, i) => grounds[i]);
  return {
    uParkCut: { value: slots.map((piece) => piece ? new THREE.Vector4(piece.x, piece.z, Math.cos(piece.yaw), Math.sin(piece.yaw)) : new THREE.Vector4(PARK_CUTS.away, PARK_CUTS.away, 1, 0)) },
    uParkHalf: { value: slots.map((piece) => piece ? new THREE.Vector2(...YARD_SHAPES[piece.kind].plot).multiplyScalar(0.5) : new THREE.Vector2()) },
  };
}
