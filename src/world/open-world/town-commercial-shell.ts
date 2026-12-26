import { warehouseOpenings } from '../../../sim/world/building-facade.ts';
import type { Block, World } from '../../../sim/world/world.ts';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import { COMMERCIAL_INTERIOR, vitrineBayKey, type FaceOpening } from '../../../sim/world/commercial-interiors.ts';
import type { ShopUnit } from '../../../sim/world/shopfronts.ts';
import type { AddPart, ArchitecturePart, MaterialKey } from './town-architecture.ts';

const LOBBY_FRAME = {
  frame: 0.116,
  casingDepth: 0.19,
  doorHeight: 2.45,
  stepHeight: 0.136,
  stoopDepth: 0.34,
  stoopWiden: 0.58,
  stoopProjection: 0.68,
  casingProjection: 0.28,
  lintelProjection: 0.29,
} as const;

const DOOR_SILL = { base: -0.1, lip: 0.008, lap: 0.05, tint: 0xa39c90 } as const;

export function doorSill(add: AddPart, u: number, width: number): void {
  const { base, lip, lap, tint } = DOOR_SILL, top = COMMERCIAL_INTERIOR.floorTopY + lip, deep = COMMERCIAL_INTERIOR.wall + 2 * lap;
  add('paving', u, (base + top) / 2, -COMMERCIAL_INTERIOR.wall / 2, [width, top - base, deep], tint);
}

export function hollowShellFor(world: World, block: Block): readonly BuildingSolid[] | undefined {
  return (
    world.commercialInteriors.blocks.get(block)?.shell ??
    world.storefronts.get(block)?.wall ??
    world.hospitals.get(block)?.wall ??
    world.standaloneInteriors.get(block)?.shell
  );
}

export function pushHollowShell(
  target: ArchitecturePart[],
  parts: readonly BuildingSolid[],
  finish: MaterialKey,
  height: number,
  tint: number,
): void {
  for (const part of parts) {
    const top = Math.min(part.maxY, height);
    if (top <= part.minY) continue;
    target.push({
      kind: finish,
      x: (part.minX + part.maxX) * 0.5,
      y: (part.minY + top) * 0.5,
      z: (part.minZ + part.maxZ) * 0.5,
      yaw: 0,
      size: [part.maxX - part.minX, top - part.minY, part.maxZ - part.minZ],
      tint,
    });
  }
}

export function quarterOpeningsFor(world: World, block: Block, quarter: number): readonly FaceOpening[] | undefined {
  return world.commercialInteriors.blocks.get(block)?.openingsByQuarter.get(quarter) ?? warehouseOpenings(world, block, quarter);
}

export function hasCarvedLobby(world: World, block: Block): boolean {
  return Boolean(world.commercialInteriors.blocks.get(block)?.lobby?.hasOwnLobby);
}

export function lobbyDoorWidthFor(world: World, block: Block): number | undefined {
  const lobby = world.commercialInteriors.blocks.get(block)?.lobby;
  return lobby?.hasOwnLobby ? lobby.doorWidth : undefined;
}

export function openEntranceFrame(add: AddPart, u: number, base: number, width: number, surround: number): void {
  const f = LOBBY_FRAME;
  const lintel = base + f.doorHeight;
  add('wall', u, base + f.stepHeight * 0.5, f.stoopDepth, [width + f.stoopWiden, f.stepHeight, f.stoopProjection], surround);
  for (const side of [-1, 1]) {
    add('wall', u + side * (width * 0.5 + f.frame * 0.5), base + f.doorHeight * 0.5, f.casingProjection, [f.frame, f.doorHeight + f.frame, f.casingDepth], surround);
  }
  doorSill(add, u, width);
  add('wall', u, lintel + f.frame, f.lintelProjection, [width + 2 * f.frame, f.frame, f.casingDepth], surround);
}

export function overlapsOfficeWindow(world: World, block: Block, u: number, y: number, w: number, h: number): boolean {
  const office = world.commercialInteriors.officeFloorsByBlock.get(block);
  if (!office) return false;
  const uLo = u - w * 0.5;
  const uHi = u + w * 0.5;
  const yLo = y - h * 0.5;
  const yHi = y + h * 0.5;
  for (const floor of office.floors) {
    if (yHi <= floor.floorY || yLo >= floor.ceilY) continue;
    for (const bay of floor.windowBays) {
      if (uHi > bay.u0 + 0.08 && uLo < bay.u1 - 0.08 && yHi > bay.sillY + 0.08 && yLo < bay.headY - 0.08) {
        return true;
      }
    }
  }
  return false;
}

export interface VitrineGlassBinding {
  readonly idFor: (column: number, part?: -1 | 0 | 1) => number | undefined;
  readonly link: (part: ArchitecturePart, glassId: number) => void;
}

export interface VitrineGlassRegistry {
  forUnit(unit: ShopUnit): VitrineGlassBinding;
  sync(markBroken: (piece: ArchitecturePart) => void): void;
}

export function createVitrineGlassRegistry(world: World): VitrineGlassRegistry {
  const byGlassId = new Map<number, ArchitecturePart[]>();
  const vitrines = world.commercialInteriors.vitrineGlassByBay;
  return {
    forUnit(unit: ShopUnit): VitrineGlassBinding {
      return {
        idFor: (column: number, part: -1 | 0 | 1 = 0): number | undefined => vitrines.get(vitrineBayKey(unit.id, column, part)),
        link: (part: ArchitecturePart, glassId: number): void => {
          const list = byGlassId.get(glassId);
          if (list) list.push(part);
          else byGlassId.set(glassId, [part]);
        },
      };
    },
    sync(markBroken: (piece: ArchitecturePart) => void): void {
      const onBreak = (paneId: number): void => {
        const list = byGlassId.get(paneId);
        if (!list) return;
        for (const piece of list) markBroken(piece);
      };
      world.interiorGlass.listeners.add(onBreak);
      for (const paneId of world.interiorGlass.brokenIds) onBreak(paneId);
    },
  };
}
