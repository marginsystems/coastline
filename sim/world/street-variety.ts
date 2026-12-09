import { nearestRoad, roadSample, type Road, type RoadIndex } from './roads.ts';
import type { Block } from './world.ts';

export const FACADES = {
  forms: 4,
  finishes: 4,
  roadReach: 94,
  facingGap: 6,
  nextDoorGap: 23,
} as const;

export interface FacadeIdentity {
  readonly form: number;
  readonly finish: number;
}

export interface RoadFront {
  readonly block: Block;
  readonly road: Road;
  readonly at: number;
  readonly halfFront: number;
  readonly side: number;
  readonly distance: number;
}

export interface RoadPair {
  readonly road: Road;
  readonly a: Block;
  readonly b: Block;
  readonly relation: 'opposite' | 'adjacent';
}

function frontage(block: Block, index: RoadIndex): RoadFront | null {
  const x = (block.minX + block.maxX) / 2, z = (block.minZ + block.maxZ) / 2;
  const hit = nearestRoad(index, x, z, FACADES.roadReach);
  if (!hit) return null;
  const sample = roadSample(hit.road, hit.index);
  const halfFront = ((block.maxX - block.minX) * Math.abs(sample.tx) + (block.maxZ - block.minZ) * Math.abs(sample.tz)) / 2;
  return { block, road: hit.road, at: sample.s, halfFront, side: Math.sign(hit.lateral), distance: hit.distance };
}

function frontageGap(a: RoadFront, b: RoadFront): number {
  const difference = Math.abs(a.at - b.at);
  const along = a.road.closed ? Math.min(difference, a.road.length - difference) : difference;
  return along - a.halfFront - b.halfFront;
}

const isOffice = (kind: Block['kind']): boolean => kind === 'office' || kind === 'tower';

export function roadsidePairs(blocks: readonly Block[], index: RoadIndex): RoadPair[] {
  const rows = new Map<Road, RoadFront[]>();
  for (const block of blocks) {
    if (block.kind === 'garage') continue;
    const front = frontage(block, index);
    if (!front || front.side === 0) continue;
    const row = rows.get(front.road);
    if (row) row.push(front);
    else rows.set(front.road, [front]);
  }
  const pairs: RoadPair[] = [];
  for (const [road, fronts] of rows) {
    for (const [i, a] of fronts.entries()) {
      for (const b of fronts.slice(i + 1)) {
        const gap = frontageGap(a, b);
        if (a.side !== b.side && gap < FACADES.facingGap) {
          pairs.push({ road, a: a.block, b: b.block, relation: 'opposite' });
        } else if (a.side === b.side && gap < FACADES.nextDoorGap && ((a.block.kind === 'house' && b.block.kind === 'house') || (isOffice(a.block.kind) && isOffice(b.block.kind)))) {
          pairs.push({ road, a: a.block, b: b.block, relation: 'adjacent' });
        }
      }
    }
  }
  return pairs;
}

export function resembles(a: Block, aLook: FacadeIdentity, b: Block, bLook: FacadeIdentity): boolean {
  const sameUse = a.kind === b.kind || (isOffice(a.kind) && isOffice(b.kind));
  return sameUse && aLook.form === bLook.form && aLook.finish === bLook.finish;
}

export function planFacades(blocks: readonly Block[], pairs: readonly RoadPair[]): ReadonlyMap<Block, FacadeIdentity> {
  const near = new Map<Block, Block[]>();
  for (const { a, b } of pairs) {
    near.set(a, [...(near.get(a) ?? []), b]);
    near.set(b, [...(near.get(b) ?? []), a]);
  }
  const result = new Map<Block, FacadeIdentity>();
  const ordered = [...blocks].sort((a, b) => (near.get(b)?.length ?? 0) - (near.get(a)?.length ?? 0));
  for (const block of ordered) {
    const neighbors = near.get(block) ?? [];
    const preferredForm = Math.min(FACADES.forms - 1, Math.floor(block.tone * FACADES.forms));
    const preferredFinish = Math.floor(block.tone * FACADES.forms * FACADES.finishes) % FACADES.finishes;
    let best: FacadeIdentity | undefined;
    let score = Infinity;
    for (let f = 0; f < FACADES.forms; f++) {
      for (let p = 0; p < FACADES.finishes; p++) {
        const candidate = { form: (preferredForm + f) % FACADES.forms, finish: (preferredFinish + p) % FACADES.finishes };
        let sameForm = 0, duplicate = false;
        for (const other of neighbors) {
          const look = result.get(other);
          if (!look) continue;
          if (resembles(block, candidate, other, look)) { duplicate = true; break; }
          if (candidate.form === look.form) sameForm++;
        }
        if (!duplicate && sameForm < score) {
          best = candidate;
          score = sameForm;
        }
      }
    }
    if (!best) throw new Error('Roadside facade palette exhausted');
    result.set(block, best);
  }
  return result;
}
