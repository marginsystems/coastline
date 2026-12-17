import { M } from '../dmath.ts';
import {
  buildingFaces,
  buildingFrontage,
  DISPLAY_GLASS,
  facadeCharacter,
  facadeWindowGrid,
  isProceduralBuilding,
  type FrontageMap,
} from './building-facade.ts';
import {
  addPreservedFixtures,
  COMMERCIAL_INTERIOR,
  emitFrontWall,
  fitShopCavity,
  planRoofElevator,
  rectFromFace,
  shopFixtureSolids,
  solidFromFace,
  subtractRect,
  type ElevatorStation,
  type FloorPad,
  type Rect2D,
  type WallOpening,
} from './commercial-layout.ts';
import type { DoorInput } from './doors.ts';
import type { InteriorGlassInput } from './interior-glass.ts';
import { WARD } from './hospital.ts';
import {
  planOfficeBuildingFloors,
  type OfficeBuildingFloors,
  type OfficeFloorBuildResult,
} from './office-floors.ts';
import { axisSolid, type OrientedSolid, type SlopedRamp } from './roof-geometry.ts';
import { faceToWorld, planShopStreet, type ShopFace, type ShopUnit } from './shopfronts.ts';
import { STOREFRONT, type BuildingSolid } from './storefront.ts';
import type { TowerGeometryPlan } from './tower-tiers.ts';
import type { Block } from './world.ts';

export { COMMERCIAL_INTERIOR, type ElevatorStation };

export interface FaceOpening {
  readonly lo: number;
  readonly hi: number;
}

export interface ShopRoom {
  readonly unit: ShopUnit;
  readonly block: Block;
  readonly yaw: number;
  readonly x: number;
  readonly z: number;
  readonly uMin: number;
  readonly uMax: number;
  readonly depth: number;
  readonly height: number;
  readonly floorY: number;
  readonly doorTag: string;
  readonly doorU: number;
  readonly doorWidth: number;
  readonly doorHeight: number;
  readonly fixtures: readonly BuildingSolid[];
}

export interface LobbyRoom {
  readonly block: Block;
  readonly blockIndex: number;
  readonly yaw: number;
  readonly faceX: number;
  readonly faceZ: number;
  readonly uMin: number;
  readonly uMax: number;
  readonly depth: number;
  readonly height: number;
  readonly floorY: number;
  readonly hasOwnLobby: boolean;
  readonly doorTag: string | null;
  readonly doorU: number;
  readonly doorWidth: number;
  readonly doorHeight: number;
  readonly lobbyElevator: ElevatorStation;
  readonly roofElevator: ElevatorStation;
  readonly kioskSolid: BuildingSolid;
  readonly officeArch?: { readonly u0: number; readonly u1: number } | null;
}

export interface CommercialBlockInterior {
  readonly block: Block;
  readonly ceilY: number;
  readonly shell: readonly BuildingSolid[];
  readonly solids: readonly BuildingSolid[];
  readonly openingsByQuarter: ReadonlyMap<number, readonly FaceOpening[]>;
  readonly shops: readonly ShopRoom[];
  readonly lobby: LobbyRoom | null;
}

export interface CommercialInteriorsPlan {
  readonly blocks: ReadonlyMap<Block, CommercialBlockInterior>;
  readonly shops: readonly ShopRoom[];
  readonly lobbies: readonly LobbyRoom[];
  readonly officeFloors: readonly OfficeBuildingFloors[];
  readonly officeFloorsByBlock: ReadonlyMap<Block, OfficeBuildingFloors>;
  readonly doors: readonly DoorInput[];
  readonly interiorGlass: readonly InteriorGlassInput[];
  readonly vitrineGlassByBay: ReadonlyMap<string, number>;
  readonly ramps: readonly SlopedRamp[];
  readonly kioskSolids: readonly OrientedSolid[];
  readonly doorTagByUnit: ReadonlyMap<ShopUnit, string>;
  readonly floors: readonly FloorPad[];
  readonly floorsByBlock: ReadonlyMap<Block, readonly FloorPad[]>;
}

export function vitrineBayKey(unitId: number, column: number, part: -1 | 0 | 1 = 0): string {
  return part === 0 ? `${unitId}:${column}` : `${unitId}:${column}:${part}`;
}

export interface EntrySidelightSpan {
  readonly direction: -1 | 1;
  readonly u: number;
  readonly width: number;
  readonly lo: number;
  readonly hi: number;
  readonly outset: number;
}

export function entryBaySidelights(unit: ShopUnit, bay: ShopUnit['bays'][number]): readonly EntrySidelightSpan[] {
  if (bay.role !== 'entry' || !bay.door) return [];
  const stile = 0.075;
  const side = (bay.width - bay.door.width) * 0.5 - stile;
  if (side < 0.2) return [];
  const base = Math.max(0, unit.entryDepth + 0.016 - 0.065);
  const out: EntrySidelightSpan[] = [];
  for (const direction of [-1, 1] as const) {
    const u = bay.u + direction * (bay.door.width * 0.5 + stile + side * 0.5);
    out.push({ direction, u, width: side, lo: u - side * 0.5, hi: u + side * 0.5, outset: base + 0.1 });
  }
  return out;
}

interface Cavity {
  readonly quarter: number;
  readonly face: Pick<ShopFace, 'x' | 'z' | 'yaw'>;
  readonly rect: Rect2D;
  readonly uMin: number;
  readonly uMax: number;
  readonly depth: number;
  readonly height: number;
  readonly openFront: boolean;
  readonly openings: readonly WallOpening[];
}

const EPS = 1e-4;

function elevatorDoorPair(lobbyElevator: ElevatorStation, roof: ElevatorStation): readonly DoorInput[] {
  const c = COMMERCIAL_INTERIOR;
  return [
    {
      tag: lobbyElevator.tag,
      kind: 'elevator',
      label: 'Take Elevator to Roof',
      x: lobbyElevator.x,
      y: lobbyElevator.y,
      z: lobbyElevator.z,
      yaw: lobbyElevator.yaw,
      width: 1.5,
      height: 2.3,
      thickness: 0.12,
      interactRadius: c.elevatorInteractRadius,
      visual: 'external',
      style: 'elevator',
      elevatorTarget: { x: roof.standX, y: roof.standY, z: roof.standZ, yaw: roof.yaw },
    },
    {
      tag: roof.tag,
      kind: 'elevator',
      label: 'Take Elevator to Lobby',
      x: roof.x,
      y: roof.y,
      z: roof.z,
      yaw: roof.yaw,
      width: 1.5,
      height: 2.3,
      thickness: 0.12,
      interactRadius: c.elevatorInteractRadius,
      visual: 'external',
      style: 'elevator',
      elevatorTarget: { x: lobbyElevator.standX, y: lobbyElevator.standY, z: lobbyElevator.standZ, yaw: lobbyElevator.yaw },
    },
  ];
}

export function planCommercialInteriors(
  world: FrontageMap,
  towers: TowerGeometryPlan,
): CommercialInteriorsPlan {
  const street = planShopStreet(world);
  const blocks = new Map<Block, CommercialBlockInterior>();
  const allShops: ShopRoom[] = [];
  const allLobbies: LobbyRoom[] = [];
  const allOfficeFloors: OfficeBuildingFloors[] = [];
  const officeFloorsByBlock = new Map<Block, OfficeBuildingFloors>();
  const doors: DoorInput[] = [];
  const interiorGlass: InteriorGlassInput[] = [];
  const vitrineGlassByBay = new Map<string, number>();
  const ramps: SlopedRamp[] = [];
  const kioskSolids: OrientedSolid[] = [];
  const doorTagByUnit = new Map<ShopUnit, string>();
  const floors: FloorPad[] = [];
  const floorsByBlock = new Map<Block, readonly FloorPad[]>();
  const c = COMMERCIAL_INTERIOR;

  for (let blockIndex = 0; blockIndex < world.blocks.length; blockIndex++) {
    const block = world.blocks[blockIndex];
    if (!block || !isProceduralBuilding(block)) continue;
    if (block.kind !== 'shop' && block.kind !== 'office' && block.kind !== 'tower') continue;

    const frontage = buildingFrontage(world, block);
    const faces = buildingFaces(frontage);
    const character = facadeCharacter(block.kind, block.tone);
    const sf = world.storefronts.get(block);
    const hosp = world.hospitals.get(block);
    const streetFaces = street.faces.get(block);

    let minFloorH = Infinity;
    for (const side of faces) {
      const grid = facadeWindowGrid(side.span, frontage.height, character, frontage.form);
      if (grid.floorHeight < minFloorH) minFloorH = grid.floorHeight;
    }
    const minNeeded = hosp ? WARD.height : sf ? STOREFRONT.height : c.minFloorClear;
    const ceilY = Math.min(block.height - 0.4, Math.max(minNeeded, minFloorH));

    const cavities: Cavity[] = [];
    const occupied: Rect2D[] = [];
    const openingsByQuarter = new Map<number, FaceOpening[]>();
    const addOpening = (quarter: number, lo: number, hi: number): void => {
      const list = openingsByQuarter.get(quarter);
      if (list) list.push({ lo, hi });
      else openingsByQuarter.set(quarter, [{ lo, hi }]);
    };

    const faceRef = (quarter: number): Pick<ShopFace, 'x' | 'z' | 'yaw'> & { readonly span: number; readonly depth: number } => {
      const side = faces[quarter] ?? faces[0];
      const yaw = side ? side.yaw : frontage.yaw;
      const depth = side ? side.depth : frontage.depth;
      const span = side ? side.span : frontage.width;
      const nx = M.sin(yaw);
      const nz = M.cos(yaw);
      return { x: frontage.x + nx * depth * 0.5, z: frontage.z + nz * depth * 0.5, yaw, span, depth };
    };

    const frontFace = faceRef(0);
    if (sf || hosp) {
      const half = (sf ? sf.width : WARD.width) * 0.5;
      const d = sf ? STOREFRONT.depth : WARD.depth;
      const h = sf ? STOREFRONT.height : WARD.height;
      const rect = rectFromFace(frontFace, -half, half, -d, 0);
      cavities.push({ quarter: 0, face: frontFace, rect, uMin: -half, uMax: half, depth: d, height: h, openFront: true, openings: [] });
      occupied.push(rect);
    }

    let lobby: LobbyRoom | null = null;
    let officeResult: OfficeFloorBuildResult | null = null;
    const lobbyFixtures: BuildingSolid[] = [];
    if (block.kind === 'office' || block.kind === 'tower') {
      const { roof, kioskSolid } = planRoofElevator(block, blockIndex, towers);
      const elevUpTag = `elev-up:${blockIndex}`;

      if (!sf && !hosp) {
        const grid = facadeWindowGrid(frontFace.span, frontage.height, character, frontage.form);
        const entryU = grid.bayCentre(Math.floor(grid.bays / 2));
        const halfLobby = Math.min(grid.bay * 0.48, c.lobbyWidth * 0.5);
        const uMin = entryU - halfLobby;
        const uMax = entryU + halfLobby;
        const doorW = Math.min(c.lobbyDoorWidth, halfLobby * 1.45);
        const doorH = Math.min(c.lobbyDoorHeight, ceilY - 0.3);
        const rect = rectFromFace(frontFace, uMin, uMax, -c.lobbyDepth, -c.wall);
        cavities.push({
          quarter: 0, face: frontFace, rect, uMin, uMax, depth: c.lobbyDepth, height: ceilY, openFront: false,
          openings: [{ lo: entryU - doorW * 0.5, hi: entryU + doorW * 0.5, bottom: 0, top: doorH }],
        });
        officeResult = planOfficeBuildingFloors(
          block,
          blockIndex,
          frontFace,
          uMin,
          uMax,
          c.lobbyDepth,
          ceilY,
          occupied,
          towers.sites.has(block),
          grid,
        );
        occupied.push(rect);
        addOpening(0, entryU - doorW * 0.5 - 0.12, entryU + doorW * 0.5 + 0.12);
        if (officeResult) {
          occupied.push(officeResult.foyerRect);
          allOfficeFloors.push(officeResult.building);
          officeFloorsByBlock.set(block, officeResult.building);
          doors.push(...officeResult.doors);
          interiorGlass.push(...officeResult.glassPanes);
          ramps.push(...officeResult.ramps);
          lobbyFixtures.push(...officeResult.groundSolids);
        }

        const doorTag = `lobby:${blockIndex}`;
        const doorAt = faceToWorld(frontFace, entryU, c.doorOutset);
        doors.push({
          tag: doorTag, kind: 'sliding', label: `${block.kind === 'tower' ? 'Tower' : 'Office'} Lobby Doors`,
          x: doorAt.x, y: c.floorY, z: doorAt.z, yaw: frontFace.yaw, width: doorW, height: doorH - c.floorY,
          thickness: 0.08, doubleLeaf: true, openSeconds: 0.48, interactRadius: 3.1, visual: 'external', style: 'glass',
        });

        const elevU = officeResult ? officeResult.lobbyElevU : entryU;
        const elevPos = faceToWorld(frontFace, elevU, -c.lobbyDepth + 0.16);
        const elevStand = faceToWorld(frontFace, elevU, -c.lobbyDepth + 1.5);
        const lobbyElevator: ElevatorStation = {
          x: elevPos.x, y: c.floorY, z: elevPos.z, yaw: frontFace.yaw, tag: elevUpTag,
          standX: elevStand.x, standY: c.floorY + 0.05, standZ: elevStand.z,
        };
        if (uMax - uMin > 3.8) {
          lobbyFixtures.push(solidFromFace(frontFace, uMin + 0.18, uMin + 1.02, -4.6, -2.4, c.floorY, c.floorY + 1.04));
        }
        doors.push(...elevatorDoorPair(lobbyElevator, roof));
        lobby = {
          block, blockIndex, yaw: frontFace.yaw, faceX: frontFace.x, faceZ: frontFace.z,
          uMin, uMax, depth: c.lobbyDepth, height: ceilY, floorY: c.floorY, hasOwnLobby: true,
          doorTag, doorU: entryU, doorWidth: doorW, doorHeight: doorH, lobbyElevator, roofElevator: roof, kioskSolid,
          officeArch: officeResult ? { u0: officeResult.building.archU0, u1: officeResult.building.archU1 } : null,
        };
      } else {
        const elevU = hosp ? -4.8 : 0;
        const elevV = hosp ? -4.85 : -STOREFRONT.depth + 0.16;
        const standV = hosp ? -3.4 : -STOREFRONT.depth + 1.6;
        const floor = hosp ? WARD.floor : 0.04;
        const elevPos = faceToWorld(frontFace, elevU, elevV);
        const elevStand = faceToWorld(frontFace, elevU, standV);
        const lobbyElevator: ElevatorStation = {
          x: elevPos.x, y: floor, z: elevPos.z, yaw: frontFace.yaw, tag: elevUpTag,
          standX: elevStand.x, standY: floor + 0.05, standZ: elevStand.z,
        };
        doors.push(...elevatorDoorPair(lobbyElevator, roof));
        lobby = {
          block, blockIndex, yaw: frontFace.yaw, faceX: frontFace.x, faceZ: frontFace.z,
          uMin: elevU - 1, uMax: elevU + 1, depth: hosp ? WARD.depth : STOREFRONT.depth,
          height: hosp ? WARD.height : STOREFRONT.height, floorY: floor, hasOwnLobby: false,
          doorTag: null, doorU: elevU, doorWidth: 0, doorHeight: 0, lobbyElevator, roofElevator: roof, kioskSolid,
        };
      }
      allLobbies.push(lobby);
    }

    const blockShops: ShopRoom[] = [];
    const shopFixtures: BuildingSolid[] = [];
    const cornerLimit = (quarter: number, end: -1 | 1): number | null => {
      const adjQ = end > 0 ? (quarter + 1) % 4 : (quarter + 3) % 4;
      const adjUnits = streetFaces?.get(adjQ);
      if (!adjUnits || adjUnits.length === 0) return null;
      const adjSpan = faceRef(adjQ).span;
      let nearest = Infinity;
      for (const au of adjUnits) {
        const ad = au.bays.find((b) => b.door)?.door;
        if (!ad) continue;
        const distFromEdge = end > 0 ? adjSpan * 0.5 + ad.u - ad.width * 0.5 : adjSpan * 0.5 - (ad.u + ad.width * 0.5);
        if (distFromEdge < nearest) nearest = distFromEdge;
      }
      if (nearest >= c.shopDepth + 0.6) return null;
      return Math.max(1.02, nearest - (nearest < 1.35 ? 0.09 : c.divider + 0.22));
    };

    for (const quarter of [0, 2, 1, 3]) {
      const units = streetFaces?.get(quarter);
      if (!units) continue;
      const qSpan = faceRef(quarter).span;
      const negAdjDepth = quarter % 2 === 0 ? cornerLimit(quarter, -1) : null;
      const posAdjDepth = quarter % 2 === 0 ? cornerLimit(quarter, 1) : null;
      for (const unit of units) {
        const doorSpan = unit.bays.find((b) => b.door)?.door;
        if (!doorSpan) continue;
        let desiredUMin = unit.u - unit.width * 0.5;
        let desiredUMax = unit.u + unit.width * 0.5;
        let desiredDepth: number = c.shopDepth;
        const fullReserve = c.shopDepth + c.divider + 0.16;
        const minReserve = 2.45;
        if (quarter % 2 === 0 && streetFaces?.has((quarter + 3) % 4) && desiredUMin < -qSpan * 0.5 + fullReserve) {
          const fullTrim = -qSpan * 0.5 + fullReserve;
          const minTrim = -qSpan * 0.5 + minReserve;
          const doorLo = doorSpan.u - doorSpan.width * 0.5;
          if (doorLo > fullTrim + 0.15) {
            desiredUMin = fullTrim;
          } else if (doorLo > minTrim + 0.15) {
            desiredUMin = Math.max(desiredUMin, Math.min(fullTrim, doorLo - 0.15));
          } else {
            desiredUMin = Math.max(desiredUMin, doorLo - 0.08);
            if (negAdjDepth !== null) desiredDepth = Math.min(desiredDepth, negAdjDepth);
          }
        }
        if (quarter % 2 === 0 && streetFaces?.has((quarter + 1) % 4) && desiredUMax > qSpan * 0.5 - fullReserve) {
          const fullTrim = qSpan * 0.5 - fullReserve;
          const minTrim = qSpan * 0.5 - minReserve;
          const doorHi = doorSpan.u + doorSpan.width * 0.5;
          if (doorHi < fullTrim - 0.15) {
            desiredUMax = fullTrim;
          } else if (doorHi < minTrim - 0.15) {
            desiredUMax = Math.min(desiredUMax, Math.max(fullTrim, doorHi + 0.15));
          } else {
            desiredUMax = Math.min(desiredUMax, doorHi + 0.08);
            if (posAdjDepth !== null) desiredDepth = Math.min(desiredDepth, posAdjDepth);
          }
        }
        const fitted = fitShopCavity(unit.face, desiredUMin, desiredUMax, doorSpan.u, doorSpan.width * 0.5, desiredDepth, occupied);
        if (!fitted) continue;
        const doorH = unit.sliding
          ? Math.min(unit.head - c.sliderTopMargin, ceilY - 0.25)
          : Math.min(c.hingedDoorHeight, unit.head - 0.16, ceilY - 0.25);

        const wallOps: WallOpening[] = [];
        for (const bay of unit.bays) {
          if (bay.door) {
            wallOps.push({ lo: bay.door.u - bay.door.width * 0.5, hi: bay.door.u + bay.door.width * 0.5, bottom: 0, top: doorH });
            addOpening(quarter, bay.door.u - bay.door.width * 0.5 - 0.12, bay.door.u + bay.door.width * 0.5 + 0.12);
            for (const sl of entryBaySidelights(unit, bay)) {
              if (sl.lo >= fitted.uMin - 0.08 && sl.hi <= fitted.uMax + 0.08) {
                const glassTop = Math.min(unit.head, ceilY - 0.15);
                wallOps.push({ lo: sl.lo, hi: sl.hi, bottom: unit.sill, top: glassTop });
                const paneH = glassTop - unit.sill;
                if (sl.width > 0.2 && paneH > 0.2) {
                  const glassPos = faceToWorld(unit.face, sl.u, sl.outset);
                  const glassIndex = interiorGlass.length;
                  interiorGlass.push({
                    x: glassPos.x,
                    y: unit.sill,
                    z: glassPos.z,
                    yaw: unit.face.yaw,
                    width: sl.width,
                    height: paneH,
                    thickness: DISPLAY_GLASS.thickness + 0.06,
                    blockIndex,
                    floorNumber: 1,
                    kind: 'shop-vitrine',
                  });
                  vitrineGlassByBay.set(vitrineBayKey(unit.id, bay.column, sl.direction), glassIndex);
                }
              }
            }
          }
          if (bay.vitrine) {
            const vLo = bay.vitrine.u - bay.vitrine.width * 0.5;
            const vHi = bay.vitrine.u + bay.vitrine.width * 0.5;
            if (vLo >= fitted.uMin - 0.08 && vHi <= fitted.uMax + 0.08) {
              const glassTop = Math.min(unit.head, ceilY - 0.15);
              wallOps.push({ lo: vLo, hi: vHi, bottom: unit.sill, top: glassTop });
              const paneW = bay.vitrine.width - DISPLAY_GLASS.frame;
              const paneH = glassTop - unit.sill - DISPLAY_GLASS.frame;
              if (paneW > 0.2 && paneH > 0.2) {
                const glassPos = faceToWorld(unit.face, bay.vitrine.u, DISPLAY_GLASS.depth);
                const glassIndex = interiorGlass.length;
                interiorGlass.push({
                  x: glassPos.x,
                  y: unit.sill + DISPLAY_GLASS.frame * 0.5,
                  z: glassPos.z,
                  yaw: unit.face.yaw,
                  width: paneW,
                  height: paneH,
                  thickness: DISPLAY_GLASS.thickness + 0.06,
                  blockIndex,
                  floorNumber: 1,
                  kind: 'shop-vitrine',
                });
                vitrineGlassByBay.set(vitrineBayKey(unit.id, bay.column), glassIndex);
              }
            }
          }
        }

        cavities.push({
          quarter, face: unit.face, rect: fitted.rect, uMin: fitted.uMin, uMax: fitted.uMax,
          depth: fitted.depth, height: ceilY, openFront: false, openings: wallOps,
        });
        occupied.push(fitted.rect);

        const doorTag = `shop:${unit.id}`;
        doorTagByUnit.set(unit, doorTag);
        const doorPos = faceToWorld(unit.face, doorSpan.u, c.doorOutset);
        doors.push({
          tag: doorTag, kind: unit.sliding ? 'sliding' : 'hinged', label: `${unit.name} Door`,
          x: doorPos.x, y: c.floorY, z: doorPos.z, yaw: unit.face.yaw, width: doorSpan.width, height: doorH - c.floorY,
          thickness: 0.08, doubleLeaf: unit.sliding, hingeSide: -1, swingDir: -1,
          openSeconds: unit.sliding ? 0.5 : 0.4, interactRadius: unit.sliding ? 3.1 : 2.6, visual: 'external', style: 'glass',
        });

        const fixtures = shopFixtureSolids(unit.face, unit, fitted.uMin, fitted.uMax, fitted.depth, c.floorY);
        shopFixtures.push(...fixtures);
        const room: ShopRoom = {
          unit, block, yaw: unit.face.yaw, x: unit.face.x, z: unit.face.z,
          uMin: fitted.uMin, uMax: fitted.uMax, depth: fitted.depth, height: ceilY, floorY: c.floorY,
          doorTag, doorU: doorSpan.u, doorWidth: doorSpan.width, doorHeight: doorH, fixtures,
        };
        blockShops.push(room);
        allShops.push(room);
      }
    }

    let groundRects: Rect2D[] = [{ minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ }];
    for (const cav of cavities) {
      groundRects = subtractRect(groundRects, rectFromFace(cav.face, cav.uMin, cav.uMax, -cav.depth, 0));
    }
    if (officeResult) {
      groundRects = subtractRect(groundRects, officeResult.foyerRect);
    }

    const shell: BuildingSolid[] = [];
    if (officeResult) {
      shell.push(...officeResult.upperShellSolids);
    } else if (block.height > ceilY + EPS) {
      shell.push({ minX: block.minX, maxX: block.maxX, minZ: block.minZ, maxZ: block.maxZ, minY: ceilY, maxY: block.height });
    }
    for (const r of groundRects) shell.push({ ...r, minY: 0, maxY: ceilY });
    for (const cav of cavities) {
      if (cav.height < ceilY - EPS) {
        shell.push({ ...rectFromFace(cav.face, cav.uMin, cav.uMax, -cav.depth, 0), minY: cav.height, maxY: ceilY });
      }
      if (!cav.openFront) emitFrontWall(shell, cav.face, cav.uMin, cav.uMax, c.wall, cav.height, cav.openings);
    }

    const solids: BuildingSolid[] = [
      ...shell,
      ...(officeResult ? officeResult.upperInteriorSolids : []),
      ...shopFixtures,
      ...lobbyFixtures,
    ];
    addPreservedFixtures(solids, sf, hosp);
    if (lobby) {
      const k = lobby.kioskSolid;
      kioskSolids.push(axisSolid(k.minX, k.maxX, k.minZ, k.maxZ, k.minY, k.maxY));
    }
    const blockFloors: FloorPad[] = [];
    for (const shop of blockShops) {
      const pad: FloorPad = { ...rectFromFace(shop, shop.uMin, shop.uMax, -shop.depth, 0), topY: c.floorTopY };
      blockFloors.push(pad);
      floors.push(pad);
    }
    if (lobby?.hasOwnLobby) {
      const lobbyFace = { x: lobby.faceX, z: lobby.faceZ, yaw: lobby.yaw };
      const pad: FloorPad = { ...rectFromFace(lobbyFace, lobby.uMin, lobby.uMax, -lobby.depth, 0), topY: c.floorTopY };
      blockFloors.push(pad);
      floors.push(pad);
    }
    if (officeResult) {
      const pad: FloorPad = { ...officeResult.foyerRect, topY: c.floorTopY };
      blockFloors.push(pad);
      floors.push(pad);
    }
    if (blockFloors.length > 0) floorsByBlock.set(block, blockFloors);
    blocks.set(block, { block, ceilY, shell, solids, openingsByQuarter, shops: blockShops, lobby });
  }

  return { blocks, shops: allShops, lobbies: allLobbies, officeFloors: allOfficeFloors, officeFloorsByBlock, doors, interiorGlass, vitrineGlassByBay, ramps, kioskSolids, doorTagByUnit, floors, floorsByBlock };
}
