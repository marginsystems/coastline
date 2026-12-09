import type { BlockKind } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';

export type FacadeFace = 'front' | 'rear' | 'side';
export type FacadeCharacter = 'curtain' | 'punched' | 'shopfront' | 'house' | 'plain';

export const WINDOW_PLAN = {
  punchedOfficeShare: 0.55,
  pierEvery: 3,
  punchedDropout: 0.1,
  shopUpperDropout: 0.18,
  houseDropout: 0.08,
  curtainSideShare: 0.3,
  blankSideShare: 0.25,
  sideDropout: 0.2,
  rearDropout: 0.42,
  punchedWidth: 0.44,
  punchedHeight: 0.6,
  ventShare: 0.5,
} as const;

export function facadeCharacter(kind: BlockKind, tone: number): FacadeCharacter {
  if (kind === 'house') return 'house';
  if (kind === 'shop' || kind === 'cafe') return 'shopfront';
  if (kind === 'office') return seededRandom(Math.round(tone * 0x3c6ef372))() < WINDOW_PLAN.punchedOfficeShare ? 'punched' : 'curtain';
  if (kind === 'tower') return 'curtain';
  return 'plain';
}

export type WindowAt = (floor: number, column: number) => boolean;

export function windowPlan(character: FacadeCharacter, face: FacadeFace, floors: number, bays: number, seed: number): WindowAt {
  const random = seededRandom(Math.round(seed * 0x7fffffff) ^ 0x2545f491);
  const fill = (rule: (floor: number, column: number) => boolean): WindowAt => {
    const open = Array.from({ length: floors }, (_, floor) => Array.from({ length: bays }, (_, column) => rule(floor, column)));
    return (floor, column) => open[floor]?.[column] ?? false;
  };
  if (face === 'side') {
    if (character === 'curtain' && random() < WINDOW_PLAN.curtainSideShare) return fill(() => true);
    if (random() < WINDOW_PLAN.blankSideShare) {
      const stair = random() < 0.5 ? 0 : bays - 1;
      return fill((floor, column) => column === stair && floor > 0);
    }
    const offset = Math.floor(random() * 2);
    return fill((floor, column) => (column + offset) % 2 === 0 && random() >= WINDOW_PLAN.sideDropout);
  }
  if (face === 'rear') return fill((floor) => floor > 0 && random() >= WINDOW_PLAN.rearDropout);
  const pierOffset = Math.floor(random() * WINDOW_PLAN.pierEvery);
  switch (character) {
    case 'curtain': return fill(() => true);
    case 'punched': return fill((floor, column) => floor === 0
      || ((column + pierOffset) % WINDOW_PLAN.pierEvery !== WINDOW_PLAN.pierEvery - 1 && random() >= WINDOW_PLAN.punchedDropout));
    case 'shopfront': return fill((floor, column) => floor === 0 || ((column + pierOffset) % 2 === 0 && random() >= WINDOW_PLAN.shopUpperDropout));
    case 'house': return fill((floor) => floor === 0 || random() >= WINDOW_PLAN.houseDropout);
    default: return fill(() => true);
  }
}

export const WINDOW_REVEAL = {
  paneFace: 0.105,
  jamb: 0.17,
  head: 0.2,
  shade: 0.78,
  reach: { punched: 0.3, shopfront: 0.24, house: 0.22, plain: 0.2 },
} as const;

export interface SurroundPiece {
  readonly u: number;
  readonly y: number;
  readonly outset: number;
  readonly size: [number, number, number];
}

export function windowSurround(character: FacadeCharacter, width: number, height: number): SurroundPiece[] {
  if (character === 'curtain') return [];
  const reach = WINDOW_REVEAL.reach[character];
  const { jamb, head } = WINDOW_REVEAL;
  const outset = reach / 2;
  return [
    { u: -(width + jamb) / 2, y: 0, outset, size: [jamb, height, reach] },
    { u: (width + jamb) / 2, y: 0, outset, size: [jamb, height, reach] },
    { u: 0, y: (height + head) / 2, outset, size: [width + jamb * 2, head, reach] },
  ];
}

export function glazedShare(plan: WindowAt, floors: number, bays: number): number {
  let open = 0;
  for (let floor = 0; floor < floors; floor++) for (let column = 0; column < bays; column++) if (plan(floor, column)) open++;
  return floors * bays === 0 ? 0 : open / (floors * bays);
}
