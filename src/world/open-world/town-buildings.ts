import { byContour, celled } from '../../render/contour.ts';
import { shadeWallContacts } from './wall-contact.ts';
import { solarShade, wallFittings } from './facade-fittings.ts';
import { castScreen, screenFinish } from './cast-screen.ts';
import { condenserBox, condenserFinish } from './condenser.ts';
import { onGround } from '../ground-layers.ts';
import { harborApron, paintLoadingZones, paveHarbor } from './harbor-paving.ts';
import { gardenGeometry, gardenMaterial, displayGarden } from './window-gardens.ts';
import { dockHardware } from './dock-hardware.ts';
import * as THREE from 'three';
import { buildingSunSource } from '../../render/building-sun.ts';
import { buildingFaces, buildingFrontage, cutsStorefrontEntry, FACADE, facadeCharacter, facadeRandom, facadeTrim, facadeWindowDimensions, facadeWindowGrid, facadeWindowVariation, isProceduralBuilding, loadingBays, TOWER_FACADES } from '../../../sim/world/building-facade.ts';
import { STOREFRONT, type GlassImpact } from '../../../sim/world/storefront.ts';
import type { Block, BlockKind, World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { buildSkyline, type SkylinePlan } from '../skyline.ts';
import { bakeGrid, planTownTowers, TOWN_TOWERS } from './town-tower-plan.ts';
import { buildTownTowerDetails } from './town-tower-details.ts';
import { createLodFade, LOD_CLASS_ATTRIBUTE } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { surfaceMaps } from '../surfaces.ts';
import { glassLettering, SHOP_INK } from './shop-glass.ts';
import { attachPaneAttributes, PANE_BROKEN_ATTRIBUTE, ROOM_ACTIVITY_ATTRIBUTE, townWindowMaterials } from './town-window-materials.ts';
import { createFacadeGlassHitTest, FACADE_SHOT_REACH, type FacadeShot } from './facade-glass-hit.ts';
import { createGlassShards } from './glass-shards.ts';
import { beachTimber } from './beach-timber.ts';
import { buildHomeInterior } from './home-interiors.ts';
import { signGlow } from './shop-signs.ts';
import { paveShopEntries, pavingMaterial } from './shop-paving.ts';
import { SHOP_INTERIOR, shopInteriorMaterial } from './shop-interiors.ts';
import { buildShopStreet } from './shop-street.ts';
import { shopfrontPieces } from './shopfront-pieces.ts';
import { SHOPFRONT, planShopStreet, type ShopUnit } from '../../../sim/world/shopfronts.ts';
import { MASONRY_TILE, townMasonry } from './town-masonry.ts';
import { facadeWearTexture, type FacadeWear } from './town-facade-wear.ts';
import type { BalconyDoor } from './coastal-people.ts';
import { balconyProps, windowRoom } from './town-rooms.ts';
import { roofline, type RooflineBlock } from './town-roofline.ts';
import { upperRibbon, windowPlan, windowSurround, WINDOW_PLAN, WINDOW_REVEAL } from './town-window-plan.ts';
import { pieceStanding, pieceWriter, coastalHomeByForm, coastalRoof, entrance, rainGutter, roofGeometry, timberEaves, type AddPart, type ArchitecturePart as Piece, type MaterialKey } from './town-architecture.ts';
import { createVitrineGlassRegistry, hasCarvedLobby, hollowShellFor, lobbyDoorWidthFor, openEntranceFrame, overlapsOfficeWindow, pushHollowShell, quarterOpeningsFor, type VitrineGlassRegistry } from './town-commercial-shell.ts';
export const BUILDINGS = {
  refreshMetres: 19,
  windowShare: 0.65,
  balconyDepths: [1.35, 1.76, 2.11],
  balconySection: [0.12, 0.37, 0.68],
  balconyPaint: [0x807c6d, 0x505762, 0x7d5d46],
  balconyDoor: [0x323732, 0x444b49],
  balconyDoorHeight: 2.08,
  balconyShare: 0.26,
  railHeight: 1.04,
  warehouseRoof: 2.5,
  cafeRoof: [1.38, 0.43, 0.58],
  cafeRoofTints: [0x66736a, 0x795a4c],
  dock: { curtain: [0xb4bab5, 0x899799, 0xa7a391], rollPitch: 0.43, rolls: 8, joint: 0x656d6b,
    railWidth: 0.16, railOutset: 0.27, bumperInset: 0.37, bumperSize: [0.28, 0.42, 0.22],
    rubber: 0x343533, kickHeight: 0.23, foot: 0.4, crown: 4.3, face: 0.18 },
  maxDetailedBlocks: 42,
  maxWindowBlocks: 14,
  windowReach: 78,
  windowReachShare: 0.82,
  detailFadeMetres: 30,
  walls: {
    house: [0xead9c3, 0xc3d3ca, 0xf2e4cc],
    shop: [0xd9b8a0, 0xe4dcc8, 0xb2c9bf],
    cafe: [0xd7ddd2, 0xe1d0b1],
    office: [0xb9cfc9, 0xe5c4a5, 0x889995, 0xe9d9bd, 0x9da3a6],
    tower: [0xdac8ae, 0xa1b4b5, 0xcf9374, 0xe0dbca, 0x98aba7],
    warehouse: [0x99a7b0, 0xc4b59b, 0xb29686],
    garage: [0xafa696],
  },
  finishTints: [0xfff7eb, 0xd0e4e5, 0xbeb6a6, 0xe1d4d7],
  trim: [0xdad6cb, 0x2f353b, 0x7c7970],
  hoods: [0x3b584d, 0x874636, 0x355369],
  windowDark: 0x3b586e,
  litWindow: [0xe8d3ac, 0xbacfd9, 0xecd6b5, 0xc3c0a7, 0xe6c199],
  darkGlass: [0x304950, 0x456170, 0x404e4d, 0x526067],
  occupiedShare: 0.34,
  retailLightShare: 0.73,
  cornerDamageShare: 0.042,
  graffitiShare: 0.38,
  graffitiOutset: 0.025,
  graffitiSideShare: 0.16,
  storeMarkSideShare: -0.27,
  crackSize: [0.55, 0.5],
  crackOffset: [-0.17, -0.22, 0.111],
  decal: { mark: { opacity: 0.86, fade: [32, 64] }, crack: { opacity: 0.85, fade: [13, 26] }, mural: { opacity: 0.90, fade: [52, 96] } },
  officeServiceEvery: [6, 8, 5, 7],
  officeBaysPerSuite: [2, 3, 2, 4],
  officeFloorOn: 0.56,
  officeSuiteOn: 0.47,
  officePanelTints: [0x8c8980, 0x687276, 0x9c9b90, 0x4f5c5e],
  officeFrameTints: [0x655d51, 0x899090, 0x585c59, 0x4e5d61],
  apronTint: 0xaaa497,
  roof: 0x6c7274,
  upperRoofTint: 0x46494c,
  hvacTint: 0x9da3a6,
  gutterSideSwitch: 0.46,
  rearBays: [-0.25, 0, 0.25],
  rearGlazingShare: 0.19,
  rearGlassHeight: 2.12,
  rearGlassSill: 0.28,
  rearBackset: 0.065,
  rearFrame: 0.12,
  rearFrameDepth: 0.14,
  rearBalconySize: [0.2, 1.38],
  litNightIntensity: 0.9,
  litDayIntensity: 0.14,
  facadeShardSeeds: [117, 531, 723],
  facadeShardCount: 26,
  facadeShardClearance: 0.012,
  facadePaneWallGap: 0.22,
} as const;
interface BuildingDetail {
  readonly block: Block;
  readonly facadePanes: readonly Piece[];
  readonly frame: readonly Piece[];
  readonly nearFrame: readonly Piece[];
  readonly centreX: number; readonly centreZ: number; readonly radius: number;
  readonly pieces: readonly Piece[];
  readonly near: readonly Piece[];
}
type Pieces = Record<MaterialKey, Piece[]>;
const isPane = (kind: MaterialKey): boolean => kind === 'lit' || kind === 'glass' || kind === 'interior';
const isFrame = ({ kind }: Piece): boolean => kind === 'timber' || kind === 'wall' || kind === 'metal' || kind === 'stucco' || kind === 'brick';
function isWallBackedPane(piece: Piece, block: Block): boolean {
  if (!(isPane(piece.kind) || piece.kind === 'window') || piece.pitch) return false;
  const nx = Math.sin(piece.yaw), nz = Math.cos(piece.yaw);
  const edge = Math.abs(nx) > 0.5 ? (nx > 0 ? block.maxX : block.minX) : (nz > 0 ? block.maxZ : block.minZ);
  const position = Math.abs(nx) > 0.5 ? piece.x : piece.z;
  return Math.abs(position - edge) < BUILDINGS.facadePaneWallGap;
}
const empty = (): Pieces => ({ relief: [], condenser: [], garden: [], wall: [], timber: [], stucco: [], brick: [], sign: [], metal: [], glass: [], lit: [], roof: [], 'hip-roof': [], 'shed-roof': [], window: [], interior: [], paving: [], crack: [], mark: [], mural: [] });
const palette = (kind: Exclude<BlockKind, 'roadside'>, tone: number): number => {
  const colours = BUILDINGS.walls[kind];
  return colours[Math.min(colours.length - 1, Math.floor(tone * colours.length))] ?? colours[0];
};
function facade(
  out: Piece[], near: Piece[], balconies: BalconyDoor[], windowParts: Map<Piece, Piece>, vitrineGlass: VitrineGlassRegistry, world: World, block: Block, frontage: ReturnType<typeof buildingFrontage>,
  side: ReturnType<typeof buildingFaces>[number], quarter: number, wallTint: number, units: readonly ShopUnit[] | null,
): void {
  const { x, z, form, height: appliedHeight } = frontage;
  const { face, span, depth, yaw, entryWidth } = side;
  const front = face === 'front';
  const sine = Math.sin(yaw), cosine = Math.cos(yaw);
  const facadeParts = (parts: Piece[]): AddPart => (kind, u, y, outset, size, tint, pitch = 0, planted = false) => {
    const v = depth / 2 + outset;
    parts.push({ kind, x: x + u * cosine + v * sine, y, z: z - u * sine + v * cosine, yaw, size, tint, pitch, planted });
  };
  const fittings = wallFittings(span, appliedHeight, entryWidth, facadeParts(out), facadeParts(near));
  const { add, near: addNear } = fittings;
  for (const unit of units ?? []) {
    const accessible = world.commercialInteriors.doorTagByUnit.has(unit);
    shopfrontPieces({ add, last: () => out.at(-1), link: (pane, glass) => { windowParts.set(pane, glass); windowParts.set(glass, pane); } }, unit, accessible, vitrineGlass.forUnit(unit));
  }
  const shopColumns = new Set((units ?? []).flatMap((unit) => unit.bays.map((bay) => bay.column)));
  const [stone, rail, fascia] = BUILDINGS.trim;
  const { kind, tone } = block;
  const hood = BUILDINGS.hoods[Math.floor(tone * BUILDINGS.hoods.length)] ?? BUILDINGS.hoods[0];
  const lit = (): number => BUILDINGS.litWindow[Math.floor(tone * BUILDINGS.litWindow.length)] ?? BUILDINGS.litWindow[0];
  const random = facadeRandom(tone, yaw);
  const home = kind === 'house' ? coastalHomeByForm(form) : null;
  const revealTint = new THREE.Color(wallTint).multiplyScalar(WINDOW_REVEAL.shade).getHex();
  add('wall', 0, appliedHeight - 0.12, 0.11, [span + 0.3, 0.32, 0.38], stone);
  const trims = facadeTrim(block, side, appliedHeight, form, quarterOpeningsFor(world, block, quarter));
  for (const trim of trims) {
    add('wall', trim.u, trim.y, trim.outset, trim.size, trim.finish === 'stone' ? stone : fascia);
  }
  if (front && home) timberEaves(add, home, span, appliedHeight);
  const pickMuralBay = (): { readonly u: number; readonly width: number } | null => {
    if (front || home || units !== null || entryWidth > 0 || span < 11 || appliedHeight < 6.2) return null;
    const piers = [-span * 0.47, ...trims.filter((t) => t.size[1] > 3 && t.size[0] < 1.2).map((t) => t.u), span * 0.47].sort((a, b) => a - b);
    const targetU = span >= 24 ? span * 0.24 : 0.5;
    let best: { u: number; width: number; score: number } | null = null;
    for (let i = 0; i < piers.length - 1; i++) {
      const rawLo = piers[i];
      const hi = piers[i + 1];
      if (rawLo === undefined || hi === undefined) continue;
      const lo = Math.max(rawLo, -span * 0.39);
      const gap = hi - lo;
      if (gap < 6.0) continue;
      const u = (lo + hi) / 2;
      const score = Math.abs(u - targetU);
      if (!best || score < best.score) best = { u, width: Math.min(7.2, gap - 1.45), score };
    }
    return best ? { u: best.u, width: best.width } : null;
  };
  const muralBay = pickMuralBay();
  const placeMural = (): void => {
    if (!muralBay) return;
    const mw = muralBay.width;
    const mh = mw / 2.4;
    add('mural', muralBay.u, 2.55, BUILDINGS.graffitiOutset, [mw, mh, 1], 0xffffff);
    const sconceOffset = mw / 2 + 0.36;
    for (const su of [muralBay.u - sconceOffset, muralBay.u + sconceOffset]) {
      addNear('metal', su, 3.68, 0.18, [0.06, 0.06, 0.36], rail);
      addNear('metal', su, 3.60, 0.34, [0.24, 0.12, 0.24], rail);
      addNear('lit', su, 3.48, 0.34, [0.12, 0.12, 0.12], 0xf4deb4);
    }
  };
  if ((entryWidth > 0 || (!front && (kind === 'warehouse' || kind === 'tower' || kind === 'office' || kind === 'shop' || kind === 'cafe') && random() < BUILDINGS.graffitiShare)) && span > FACADE.bayWidth) {
    const tagU = entryWidth > 0 ? span * BUILDINGS.storeMarkSideShare : span >= 24 ? span * 0.04 : span * BUILDINGS.graffitiSideShare;
    fittings.graphic(tagU);
  }
  if (!front && !home && units === null && entryWidth === 0 && span > FACADE.bayWidth * 1.2) {
    add('wall', 0, 0.36, 0.045, [span + 0.06, 0.72, 0.09], fascia);
    for (const pu of [-span * 0.47, span * 0.47]) {
      add('wall', pu, appliedHeight * 0.5, 0.08, [0.34, appliedHeight, 0.16], stone);
    }
    if (appliedHeight >= 6.5) add('wall', 0, 4.35, 0.085, [span + 0.12, 0.22, 0.18], stone);
    const conduitU = span * -0.42;
    add('metal', conduitU, appliedHeight * 0.48, 0.06, [0.12, appliedHeight * 0.94, 0.12], rail);
    add('metal', conduitU + 0.18, appliedHeight * 0.34, 0.035, [0.07, appliedHeight * 0.66, 0.07], BUILDINGS.hvacTint);
    fittings.panel(conduitU + 0.62);
    const acU = muralBay ? (muralBay.u >= 0 ? -span * 0.34 : span * 0.34) : span * 0.34;
    fittings.condenser(acU);
  }
  if (kind === 'warehouse') {
    placeMural();
    add('metal', 0, appliedHeight * 0.61, 0.09, [span, 0.24, 0.23], fascia);
    for (const [i, { u, width: wide }] of (front ? loadingBays(span, form) : []).entries()) {
      const dock = BUILDINGS.dock, high = dock.crown - dock.foot;
      const paint = dock.curtain[(i + form) % dock.curtain.length] ?? dock.curtain[0];
      add('metal', u, dock.foot + high / 2, dock.face, [wide, high, dock.face], paint);
      for (let panel = 1; panel <= dock.rolls; panel++) {
        add('metal', u, dock.foot + panel * dock.rollPitch, dock.railOutset, [wide, 0.046, 0.046], dock.joint);
      }
      add('metal', u, dock.foot + dock.kickHeight / 2, dock.railOutset, [wide, dock.kickHeight, dock.railWidth], rail);
      for (const side of [-1, 1]) {
        add('metal', u + side * wide / 2, dock.foot + high / 2, dock.railOutset, [dock.railWidth, high, dock.railWidth], rail);
        addNear('metal', u + side * wide * dock.bumperInset, 0.24, 1.73, dock.bumperSize, dock.rubber);
      }
      dockHardware(add, addNear, u, wide, i + form, i);
      add('metal', u, 4.5, 0.8, [wide + 0.5, 0.16, 1.6], rail);
      add(i % 2 === 0 ? 'lit' : 'glass', u, appliedHeight * 0.73, 0.14, [wide, 0.9, 0.12], i % 2 === 0 ? lit() : BUILDINGS.windowDark);
    }
    return fittings.finish();
  }
  if (face === 'rear' && home) {
    const { rearGlazingShare, rearGlassHeight, rearGlassSill, rearBackset, rearFrame, rearFrameDepth, rearBalconySize } = BUILDINGS;
    const width = Math.min(FACADE.bayWidth, span * rearGlazingShare);
    const y = rearGlassSill + rearGlassHeight / 2;
    for (const lane of BUILDINGS.rearBays) {
      const u = span * lane;
      const isDoor = lane === 0;
      add(isDoor ? 'glass' : 'lit', u, y, rearBackset, [width, rearGlassHeight, rearFrame], isDoor ? BUILDINGS.windowDark : lit());
      add('wall', u, y - rearGlassHeight / 2, rearFrameDepth, [width + rearFrame, rearFrame, rearFrameDepth * 2], home.trim);
      add('metal', u, y, rearFrameDepth, [rearFrame, rearGlassHeight, rearFrameDepth], home.door);
    }
    if (home.name !== 'cottage') {
      const level = appliedHeight / 2;
      const [thickness, reach] = rearBalconySize;
      const balcony = width * 1.65;
      add('wall', 0, level, reach / 2, [balcony, thickness, reach], home.trim);
      add('glass', 0, level + rearGlassSill + rearGlassHeight / 2, rearBackset, [width, rearGlassHeight, rearFrame], BUILDINGS.windowDark);
      add('metal', 0, level + BUILDINGS.railHeight, reach, [balcony, rearFrame, rearFrame], home.door);
      for (const at of BUILDINGS.rearBays) {
        const u = at * balcony * 2;
        add('metal', u, level + BUILDINGS.railHeight / 2, reach, [rearFrame, BUILDINGS.railHeight, rearFrame], home.door);
      }
    }
    return fittings.finish();
  }
  if (!front && !units && (kind === 'shop' || kind === 'house')) {
    const windowY = appliedHeight * 0.53;
    const windowOverlapsMural = muralBay !== null
      && Math.abs(muralBay.u) < (muralBay.width + span * 0.18) / 2 + 0.3
      && windowY - 0.62 < 2.55 + muralBay.width / 4.8;
    if (muralBay && !windowOverlapsMural) placeMural();
    add('glass', 0, windowY, 0.05, [span * 0.18, 1.18, 0.08], BUILDINGS.windowDark);
    return fittings.finish();
  }
  const suites = seededRandom(Math.round(tone * 0x5ffebc21));
  const serviceEvery = BUILDINGS.officeServiceEvery[form] ?? BUILDINGS.officeServiceEvery[0];
  const baysPerSuite = BUILDINGS.officeBaysPerSuite[form] ?? BUILDINGS.officeBaysPerSuite[0];
  const character = facadeCharacter(kind, tone);
  const punched = character === 'punched';
  const profile = character === 'curtain' ? TOWER_FACADES[form] : undefined;
  const { bays, floors, bay, floorHeight, bayCentre } = facadeWindowGrid(span, appliedHeight, character, form);
  const entryColumn = Math.floor(bays / 2);
  const glazed = windowPlan(character, face, floors, bays, (tone * 7919 + Math.abs(yaw) * 0.618) % 1);
  if (muralBay && !Array.from({ length: bays }, (_, c) => c).some((c) => (glazed(0, c) || (floorHeight < 3.6 && glazed(1, c))) && Math.abs(bayCentre(c) - muralBay.u) < muralBay.width / 2 + bay * 0.5 + 0.5)) {
    placeMural();
  }
  for (let floor = 0; floor < floors; floor++) {
    if (home && front && floor === 0) continue;
    const base = floor * floorHeight;
    const occupiedFloor = suites() < BUILDINGS.officeFloorOn;
    let occupiedSuite = false;
    const retail = floor === 0 && units !== null;
    const [bandY, bandOutset, bandHeight, bandDepth] = FACADE.floorBand;
    if (front && floor > 0) add('wall', 0, base + bandY, bandOutset, [span, bandHeight, bandDepth], stone);
    for (let column = 0; column < bays; column++) {
      const u = bayCentre(column);
      if (column % baysPerSuite === 0) occupiedSuite = suites() < BUILDINGS.officeSuiteOn;
      const serviceBay = profile && floor > 0 && (column + Math.floor(tone * serviceEvery)) % serviceEvery === 0;
      if (floor < 2 && cutsStorefrontEntry(u, bay, entryWidth)) continue;
      if (retail && shopColumns.has(column)) continue;
      const variation = facadeWindowVariation(random);
      const { variant, occupancy } = variation;
      const opening = facadeWindowDimensions(
        bay, floorHeight, profile?.podiumWidth ?? (punched ? WINDOW_PLAN.punchedWidth : BUILDINGS.windowShare),
        profile?.podiumHeight ?? (punched ? WINDOW_PLAN.punchedHeight : 0.51), variation, retail,
      );
      const { width: w, height: h } = opening;
      const y = base + opening.y;
      const doorway = front && floor === 0 && column === entryColumn && (home !== null || retail || kind === 'office' || hasCarvedLobby(world, block));
      const shopLit = occupancy < BUILDINGS.retailLightShare;
      if (doorway) {
        if (hasCarvedLobby(world, block)) openEntranceFrame(add, u, base, lobbyDoorWidthFor(world, block) ?? Math.min(w * 0.7, 2.3), stone);
        else entrance(add, u, base, home ? 1.1 : Math.min(w * 0.7, 2.3), home?.door ?? hood, home?.trim ?? stone, !home);
        continue;
      }
      if (!retail && !glazed(floor, column)) {
        const ribbon = upperRibbon(character, glazed, floor, column, bays, bay, floorHeight);
        if (ribbon) add('glass', u, ribbon.y, ribbon.outset, ribbon.size, ribbon.tint);
        continue;
      }
      const balcony = front && floor > 0 && (kind === 'house' || kind === 'shop' || (kind === 'tower' && floor <= 2))
        && (column + Math.floor(tone * 7)) % 3 !== 0;
      const resident = balcony && (kind === 'house' || kind === 'shop') && floor === 1 && w > 2.15
        && occupancy < BUILDINGS.balconyShare;
      const openOfficeBay = front && floor > 0 && overlapsOfficeWindow(world, block, u, y, w, h);
      if (serviceBay && !openOfficeBay) {
        const panel = BUILDINGS.officePanelTints[form] ?? fascia;
        add('metal', u, y, 0.098, [w, h, 0.15], panel);
        add('wall', u, y - h / 2, 0.18, [w + 0.22, 0.15, 0.38], stone);
        continue;
      }
      const warm = retail ? shopLit : profile ? occupiedFloor && occupiedSuite : occupancy < BUILDINGS.occupiedShare;
      const paneTint = warm ? BUILDINGS.litWindow[variant % BUILDINGS.litWindow.length] : BUILDINGS.darkGlass[variant % BUILDINGS.darkGlass.length];
      let pane: Piece | undefined;
      if (!resident && !openOfficeBay) {
        add(warm ? 'lit' : 'glass', u, y, 0.065, [w, h, 0.08], paneTint ?? BUILDINGS.windowDark);
        pane = out.at(-1);
      }
      if (!balcony && floor > 0 && (kind === 'tower' || kind === 'office')) {
        solarShade(add, addNear, tone, bay, column, u, y, w, h, appliedHeight);
      }
      const surround = resident || retail ? [] : windowSurround(character, w, h);
      for (const piece of surround) addNear('wall', u + piece.u, y + piece.y, piece.outset, piece.size, revealTint);
      add('wall', u, y - h / 2, 0.22, [w + 0.26, 0.16, 0.47], stone);
      if (front && !resident) {
        const trimPane = kind === 'office' ? addNear : add;
        const frame = profile ? BUILDINGS.officeFrameTints[form] ?? rail : rail;
        if (retail || variant % 3 !== 0) trimPane('metal', u + (profile ? 0 : (variant % 3 - 1) * w * 0.19), y, 0.15, [0.084, h, 0.12], frame);
        if (!retail && variant % 4 === 0) trimPane('metal', u, y + h * 0.26, 0.138, [w, 0.083, 0.08], rail);
        if (kind !== 'office' && surround.length === 0) add('wall', u, y + h / 2, 0.15, [w + 0.26, 0.13, 0.34], fascia);
        if (!retail && floor === 1 && !balcony && (column + variant) % 3 === 0) {
          addNear('wall', u, y - h / 2 + 0.11, 0.28, [w * 0.78, 0.20, 0.22], 0x9b543a);
          addNear('wall', u, y - h / 2 + 0.25, 0.28, [w * 0.72, 0.16, 0.20], 0x385735, 0, true);
        }
      }
      if (!resident && front && home?.shutters && !retail && w > 1.65) for (const side of [-1, 1]) {
        const shutter = u + side * (w / 2 + (surround.length > 0 ? WINDOW_REVEAL.jamb : 0) + 0.24);
        add('metal', shutter, y, 0.13, [0.42, h, 0.103], home.door);
        for (let slat = -2; slat <= 2; slat++) add('metal', shutter, y + slat * h * 0.16, 0.196, [0.34, 0.067, 0.042], home.trim);
      }
      if (front && floor === 0 && home && w > 1.5 && column % 2 === 0) {
        const first = near.length;
        windowRoom(addNear, { x: u, y, width: w, height: h, variant });
        const display = near.slice(first).find((part) => part.kind === 'window');
        if (pane && display) {
          windowParts.set(pane, display);
          windowParts.set(display, pane);
        }
      } else if ((!warm && floor < 2 && occupancy > 1 - BUILDINGS.cornerDamageShare)
        || (entryWidth > 0 && floor === 0 && column === 1)) {
        const [dx, dy, outset] = BUILDINGS.crackOffset;
        const [width, height] = BUILDINGS.crackSize;
        addNear('crack', u + w * dx, y + h * dy, outset, [w * width, h * height, 1], 0xffffff);
        const decal = near.at(-1);
        if (pane && decal) windowParts.set(pane, decal);
      }
      if (balcony) {
        const style = (form + Math.floor(tone * 19)) % BUILDINGS.balconyDepths.length;
        const d = BUILDINGS.balconyDepths[style] ?? BUILDINGS.balconyDepths[0];
        const cap = BUILDINGS.balconyPaint[style] ?? rail;
        const deck = y - h / 2 - 0.13;
        const width = w + (style === 2 ? 0.94 : 0.44);
        add('wall', u, deck, d / 2, [width, 0.23, d], style === 2 ? fascia : stone);
        add('metal', u, deck + BUILDINGS.railHeight, d, [width - 0.09, style === 2 ? 0.16 : 0.08, 0.11], cap);
        if (style === 1) {
          add('window', u, deck + 0.54, d, [width - 0.19, 0.91, 0.035], 0x788e91);
        } else if (style === 2) {
          add('wall', u, deck + 0.37, d, [width - 0.11, 0.62, 0.19], stone);
        } else {
          for (const tier of BUILDINGS.balconySection) add('metal', u, deck + tier, d, [width - 0.11, 0.061, 0.085], cap);
        }
        for (const side of [-1, 1]) {
          const edge = u + side * (width / 2 - 0.13);
          add('metal', edge, deck + BUILDINGS.railHeight, d / 2, [0.11, 0.09, d], cap);
          add('metal', edge, deck + BUILDINGS.railHeight / 2, d, [0.086, BUILDINGS.railHeight, 0.088], cap);
          if (style === 1) add('metal', u + side * width * 0.18, deck + 0.51, d, [0.075, 1.02, 0.081], cap);
        }
        if (variant % 3 !== 0) balconyProps(addNear, u, deck, width, d, variant, resident);
        if (resident) {
          const level = deck + 0.115, high = BUILDINGS.balconyDoorHeight;
          add('metal', u, level + high / 2, 0.057, [w * 0.56, high, 0.09], BUILDINGS.balconyDoor[0]);
          for (const side of [-1, 1]) {
            add('metal', u + side * w * 0.285, level + high / 2, 0.102, [0.091, high, 0.12], cap);
            add('glass', u + side * w * 0.39, level + high / 2, 0.062, [w * 0.2, high, 0.089], BUILDINGS.balconyDoor[1]);
          }
          add('metal', u, level + high, 0.12, [w * 0.59, 0.11, 0.19], cap);
          balconies.push({ x: x + u * cosine + depth / 2 * sine, z: z - u * sine + depth / 2 * cosine,
            y: level, yaw, depth: d, seed: variant });
        }
      }
    }
  }
  if (face === 'side' && !home && random() < WINDOW_PLAN.ventShare) {
    const edge = (random() < 0.5 ? -1 : 1) * (span / 2 - 0.45);
    add('metal', edge, appliedHeight / 2, 0.08, [0.16, appliedHeight, 0.16], rail);
    const vents = 1 + Math.floor(random() * Math.min(3, floors));
    for (let i = 0; i < vents; i++) {
      const at = (random() - 0.5) * span * 0.6, level = (Math.floor(random() * floors) + 0.72) * floorHeight;
      if (!units) fittings.vent(at, level);
    }
  }
  if (front && home) {
    rainGutter(add, span, appliedHeight, home.trim, tone < BUILDINGS.gutterSideSwitch ? -1 : 1);
  }
  const relief = face === 'side' && !home && !units && (kind === 'tower' || kind === 'office' || kind === 'shop');
  fittings.finish(relief ? tone : undefined);
}
export function detailEnds(reach: number): { readonly facade: number; readonly rooms: number } {
  const middle = BUILDINGS.detailFadeMetres / 2;
  return { facade: reach + middle, rooms: Math.min(BUILDINGS.windowReach, reach * BUILDINGS.windowReachShare) + middle };
}
export function detailUploaded(edgeDistance: number, end: number): boolean {
  return edgeDistance < end + BUILDINGS.refreshMetres;
}
export function buildTownBuildings(world: World, exportBuildingSun = false) {
  const group = new THREE.Group(), shell = empty(), detail: BuildingDetail[] = [], balconies: BalconyDoor[] = [];
  const plan: SkylinePlan = { boxes: [], streetBlocks: [], spires: [], billboards: [] };
  const occupiedPanes = new WeakSet<Piece>();
  const contactWalls = new Map<Piece, readonly Piece[]>();
  const windowParts = new Map<Piece, Piece>();
  const vitrineGlass = createVitrineGlassRegistry(world);
  const towerLayout = planTownTowers(world);
  const shops = planShopStreet(world);
  paveShopEntries(shops.entries, shell.paving, BUILDINGS.apronTint);
  const shopStreet = buildShopStreet(world);
  group.add(shopStreet.group);
  const interior = shopInteriorMaterial();
  const towerDetails = buildTownTowerDetails(towerLayout);
  group.add(towerDetails.group);
  const stripes: Piece[] = [];
  let homeCount = 0;
  for (const block of world.blocks) {
    const apron = harborApron(world, block);
    if (apron) paveHarbor(apron, shell.paving, stripes);
    if (!isProceduralBuilding(block)) continue;
    const { kind, tone } = block;
    const frontage = buildingFrontage(world, block);
    const { x, z, width: w, depth: d, height, form, yaw: face } = frontage;
    const look = world.facades.get(block);
    const home = kind === 'house' ? coastalHomeByForm(form) : null;
    const tint = new THREE.Color(home?.walls ?? palette(kind, tone))
      .multiply(new THREE.Color(BUILDINGS.finishTints[look?.finish ?? 0] ?? BUILDINGS.finishTints[0])).getHex();
    const hollowWall = hollowShellFor(world, block);
    const homePlan = world.homes.get(block);
    const rooms = homePlan && home ? buildHomeInterior(homePlan, home, form, tint, homeCount++) : null;
    const firedBrick = (kind === 'warehouse' || kind === 'shop') && (look?.finish ?? 0) % 2 === 1;
    const finish = firedBrick ? 'brick' : (kind === 'office' || kind === 'house' || kind === 'cafe') && (look?.finish ?? 0) % 2 === 0 ? 'stucco' : 'wall';
    if (rooms) {
      for (const part of rooms.porch) shell[part.kind].push(part);
      for (const piece of rooms.shell) shell[finish].push({ ...piece, kind: finish });
    } else if (hollowWall) {
      pushHollowShell(shell[finish], hollowWall, finish, height, tint);
    } else {
      shell[finish].push({ kind: finish, x, y: height / 2, z, yaw: 0, size: [w, height, d], tint });
    }
    let reserved: RooflineBlock['reserved'];
    const placed = towerLayout.sections.get(block);
    if (placed) {
      const punched = facadeCharacter(kind, tone) === 'punched';
      plan.boxes.push(...placed.map((section) => ({ ...section, punched })));
      const [base] = placed;
      if (base) reserved = { x: base.x, z: base.z, width: base.width, depth: base.depth };
      const crown = placed[placed.length - 1];
      if (crown) {
        const roofRandom = seededRandom(Math.round(x * 131 + z * 977) ^ Math.round(tone * 0x9e3779b1));
        const parts = roofline(roofRandom, { kind, x: crown.x, z: crown.z, width: crown.width, depth: crown.depth, height: crown.base + crown.height, face, tint: BUILDINGS.upperRoofTint });
        for (const part of parts) shell[part.kind].push(part);
      }
      const width = Math.min(w * 0.22, 9), depth = Math.min(d * 0.3, 10);
      shell.metal.push({ kind: 'metal', x: x + w * 0.29, y: height + 1.3, z, yaw: 0, size: [width, 2.6, depth], tint: BUILDINGS.roof });
    }
    if (home) {
      const parts: Piece[] = [];
      coastalRoof(parts, home, x, z, height, face, w, d);
      for (const part of parts) shell[part.kind].push(part);
    } else if (kind === 'cafe') {
      const [rise, shedRise, margin] = BUILDINGS.cafeRoof;
      const style = form % 2 === 0 ? 'roof' : 'shed-roof';
      shell[style].push({ kind: style, x, z, y: height, yaw: 0, size: [w + margin, style === 'roof' ? rise : shedRise, d + margin], tint: BUILDINGS.cafeRoofTints[style === 'roof' ? 0 : 1] });
    } else if (kind === 'warehouse' && tone > 0.44) shell.roof.push({ kind: 'roof', x, y: height - 0.08, z, yaw: w > d ? Math.PI / 2 : 0, size: [Math.min(w, d) + 0.55, BUILDINGS.warehouseRoof, Math.max(w, d) + 0.55], tint: BUILDINGS.roof });
    else {
      shell.metal.push({ kind: 'metal', x, y: height - 0.02, z, yaw: 0, size: [w + 0.34, 0.28, d + 0.34], tint: BUILDINGS.roof });
      const roofRandom = seededRandom(Math.round(x * 131 + z * 977) ^ Math.round(tone * 0x9e3779b1));
      if (!towerLayout.sites.has(block)) {
        for (const part of roofline(roofRandom, { kind, x, z, width: w, depth: d, height, face, tint, reserved })) shell[part.kind].push(part);
      }
    }
    const pieces: Piece[] = [...(rooms?.front ?? [])], near: Piece[] = [...(rooms?.interior ?? [])];
    for (const [quarter, side] of buildingFaces(frontage).entries()) {
      const units = world.standaloneInteriors.has(block) ? null : (shops.faces.get(block)?.get(quarter) ?? null);
      facade(pieces, near, balconies, windowParts, vitrineGlass, world, block, frontage, side, quarter, tint, units);
      if (!units) continue;
      const nx = Math.sin(side.yaw), nz = Math.cos(side.yaw);
      const out = side.depth / 2 + SHOPFRONT.apronDepth / 2;
      shell.paving.push({ kind: 'paving', x: x + nx * out, y: SHOPFRONT.apronTop / 2, z: z + nz * out, yaw: side.yaw, size: [side.span, SHOPFRONT.apronTop, SHOPFRONT.apronDepth], tint: BUILDINGS.apronTint });
    }
    const baseWall = !rooms && !hollowWall && finish === 'wall' ? shell.wall.at(-1) : undefined;
    if (baseWall) contactWalls.set(baseWall, pieces);
    if (!placed && !towerLayout.sites.has(block)) {
      const activePane = pieces.find((piece) => isPane(piece.kind));
      if (activePane) occupiedPanes.add(activePane);
    }
    detail.push({
      block, centreX: x, centreZ: z, radius: Math.hypot(w, d) / 2, pieces,
      near: exportBuildingSun ? near : displayGarden(near, homePlan, form),
      facadePanes: pieces.filter((piece) => isWallBackedPane(piece, block)),
      frame: pieces.filter(isFrame), nearFrame: near.filter(isFrame),
    });
  }
  const grid = bakeGrid(plan.boxes.length);
  const skyline = plan.boxes.length > 0 ? buildSkyline(plan, {
    ...TOWN_TOWERS.bake,
    ...grid,
  }) : null;
  if (skyline) group.add(skyline);
  const { lit, glass, displayGlass, paneDay, paneSeconds, signs } = townWindowMaterials(homeCount, interior);
  const roofing = new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), roughness: 0.86 });
  const makeDecal = (kind: FacadeWear): THREE.MeshStandardMaterial => {
    const { opacity, fade } = BUILDINGS.decal[kind];
    const material = new THREE.MeshStandardMaterial({
      map: facadeWearTexture(kind), transparent: true, opacity, depthWrite: false, roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uWearFade = { value: new THREE.Vector2(...fade) };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uWearFade;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= 1.0 - smoothstep(uWearFade.x, uWearFade.y, length(vViewPosition));');
    };
    return material;
  };
  const glassBursts = BUILDINGS.facadeShardSeeds.map((seed) => ({
    ...createGlassShards(seed, BUILDINGS.facadeShardCount, 'away-from-wall'),
    start: 0, width: 0, height: 0, impact: null as GlassImpact | null,
  }));
  const overlays: THREE.Object3D[] = glassBursts.map(({ mesh }) => mesh);
  group.add(...overlays);
  overlays.push(...shopStreet.overlays);
  const mats: Record<MaterialKey, THREE.Material> = {
    relief: screenFinish(), condenser: condenserFinish(), sign: signs,
    wall: townMasonry(),
    stucco: townMasonry(MASONRY_TILE.stucco, 'stucco'),
    brick: townMasonry(MASONRY_TILE.brick, 'brick'),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.42 }),
    glass,
    lit,
    roof: roofing, 'hip-roof': roofing, 'shed-roof': roofing,
    window: displayGlass,
    interior: interior.material,
    crack: makeDecal('crack'), mark: makeDecal('mark'), mural: makeDecal('mural'),
    garden: gardenMaterial(paneSeconds), paving: pavingMaterial(), timber: beachTimber(),
  };
  const box = new THREE.BoxGeometry(), decal = new THREE.PlaneGeometry();
  const roofs = { roof: roofGeometry('roof'), 'hip-roof': roofGeometry('hip-roof'), 'shed-roof': roofGeometry('shed-roof') };
  const set = pieceWriter(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const fade = createLodFade(BUILDINGS.detailFadeMetres, 0);
  const fading = (source: THREE.Material): THREE.Material => {
    const material = source.clone();
    material.onBeforeCompile = source.onBeforeCompile;
    material.customProgramCacheKey = source.customProgramCacheKey;
    return fade.apply(material, 'near', true);
  };
  const detailMats = new Map<MaterialKey, THREE.Material>();
  const make = (kind: MaterialKey, count: number, distant: boolean, cells = 1): THREE.InstancedMesh => {
    const isDecal = kind === 'crack' || kind === 'mark' || kind === 'mural';
    const shared = kind === 'relief' ? castScreen() : kind === 'condenser' ? condenserBox() : kind === 'garden' ? gardenGeometry() : kind === 'roof' || kind === 'hip-roof' || kind === 'shed-roof' ? roofs[kind] : isDecal || kind === 'sign' || kind === 'interior' ? decal : box;
    const pane = isPane(kind);
    const geometry = distant && !pane && kind !== 'window' ? celled(shared, cells) : shared.clone();
    let material = mats[kind];
    if (!distant) {
      material = detailMats.get(kind) ?? fading(material);
      detailMats.set(kind, material);
      geometry.setAttribute(LOD_CLASS_ATTRIBUTE, new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
    }
    if (pane || kind === 'window') attachPaneAttributes(geometry, count, pane);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = `Town ${distant ? 'shell' : 'detail'} ${kind}`;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = !isDecal && distant && (kind === 'wall' || kind === 'timber' || kind === 'stucco' || kind === 'brick' || kind === 'metal' || shared !== box);
    if (isDecal) {
      overlays.push(mesh);
      mesh.layers.set(UNREFLECTED_LAYER);
    }
    if (!distant) {
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    }
    group.add(mesh);
    return mesh;
  };
  if (stripes.length) group.add(onGround(paintLoadingZones(stripes), 'paint'));
  const keys = Object.keys(shell) as MaterialKey[];
  const batches = new Map<MaterialKey, THREE.InstancedMesh>();
  for (const key of keys) {
    for (const { cells, items } of byContour(shell[key], pieceStanding)) {
      const mesh = buildingSunSource(make(key, items.length, true, cells));
      if (key === 'wall' && !exportBuildingSun) shadeWallContacts(mesh, items, contactWalls);
      if (key === 'paving') onGround(mesh, 'lot');
      items.forEach((piece, index) => set(mesh, index, piece));
    }
    if (exportBuildingSun) {
      const architectural = key !== 'relief' && key !== 'garden' && key !== 'crack' && key !== 'mark' && key !== 'mural' && key !== 'sign' && key !== 'window' && !isPane(key);
      if (architectural) {
        const staticParts = detail.flatMap(({ pieces, near }) => [...pieces, ...near]).filter(({ kind }) => kind === key);
        if (staticParts.length > 0) {
          const mesh = buildingSunSource(make(key, staticParts.length, true));
          staticParts.forEach((piece, index) => set(mesh, index, piece));
        }
      }
      continue;
    }
    const counts = detail.map((building) => building.pieces.filter((piece) => piece.kind === key).length).sort((a, b) => b - a);
    const roomCounts = detail.map((building) => building.near.filter((piece) => piece.kind === key).length).sort((a, b) => b - a);
    const capacity = counts.slice(0, BUILDINGS.maxDetailedBlocks).reduce((sum, count) => sum + count, 0)
      + roomCounts.slice(0, BUILDINGS.maxWindowBlocks).reduce((sum, count) => sum + count, 0);
    if (capacity > 0) batches.set(key, make(key, capacity, false));
  }
  const skylineFacade = skyline?.getObjectByName('Skyline facades');
  const towerMaterial = skylineFacade instanceof THREE.InstancedMesh && skylineFacade.material instanceof THREE.ShaderMaterial ? skylineFacade.material : null;
  const litDetail = detailMats.get('lit');
  const litMaterials = [lit, ...(litDetail instanceof THREE.MeshStandardMaterial ? [litDetail] : [])];
  let lastX = Infinity, lastZ = Infinity, lastFacade = -1, lastRooms = -1;
  const close: { building: BuildingDetail; distance: number }[] = [];
  const visible: { building: BuildingDetail; rooms: boolean }[] = [];
  const uploadedWindows = new Map<Piece, number>();
  const brokenPanes = new WeakSet<Piece>();
  const markBroken = (piece: Piece): void => {
    brokenPanes.add(piece);
    const mesh = batches.get(piece.kind);
    const index = uploadedWindows.get(piece);
    if (!mesh || index === undefined) return;
    if (piece.kind === 'crack') {
      mesh.setMatrixAt(index, hidden);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    } else {
      const broken = mesh.geometry.getAttribute(PANE_BROKEN_ATTRIBUTE) as THREE.InstancedBufferAttribute;
      broken.setX(index, 1);
      broken.addUpdateRange(index, 1);
      broken.needsUpdate = true;
    }
  };
  vitrineGlass.sync(markBroken);
  const testGlassHit = createFacadeGlassHitTest();
  let nextBurst = 0;
  const lodShows = (piece: Piece, end: number): boolean =>
    Math.hypot(piece.x - fade.centre.value.x, piece.z - fade.centre.value.y) < end;
  return {
    group, overlays, balconies, shopGroup: shopStreet.group,
    breakFacadeGlass(shot: FacadeShot, seconds: number) {
      const { tx, ty, tz } = shot;
      for (const { building, rooms } of visible) {
        const { minX, minZ, maxX, maxZ, height: blockHeight } = building.block;
        if (tx < minX - FACADE_SHOT_REACH || tx > maxX + FACADE_SHOT_REACH ||
            tz < minZ - FACADE_SHOT_REACH || tz > maxZ + FACADE_SHOT_REACH || ty < 0 || ty > blockHeight) continue;
        const panes: Piece[] = [];
        for (const piece of building.facadePanes) {
          if (brokenPanes.has(piece)) continue;
          if (lodShows(piece, fade.ends.value.x)) panes.push(piece);
          const display = windowParts.get(piece);
          if (rooms && display?.kind === 'window' && lodShows(display, fade.ends.value.y)) panes.push(display);
        }
        if (panes.length === 0) continue;
        const frame = rooms
          ? [...building.frame, ...building.nearFrame.filter((piece) => lodShows(piece, fade.ends.value.y))]
          : building.frame;
        const hit = testGlassHit(shot, panes, frame);
        if (!hit) continue;
        const { pane } = hit;
        if (!uploadedWindows.has(pane)) continue;
        markBroken(pane);
        const other = windowParts.get(pane);
        if (other) markBroken(other);
        const nx = Math.sin(pane.yaw), nz = Math.cos(pane.yaw);
        const [width, height] = pane.size;
        const bottom = pane.y - height / 2;
        const dx = tx - shot.ox, dz = tz - shot.oz;
        const length = Math.hypot(dx, ty - shot.oy, dz);
        const burst = glassBursts[nextBurst];
        nextBurst = (nextBurst + 1) % glassBursts.length;
        if (burst) {
          const u = (hit.x - pane.x) * nz - (hit.z - pane.z) * nx;
          const clearance = BUILDINGS.facadeShardClearance;
          burst.mesh.position.set(hit.x - nz * u + nx * clearance, bottom, hit.z + nx * u + nz * clearance);
          burst.mesh.rotation.y = pane.yaw;
          burst.mesh.updateMatrix(); burst.mesh.updateMatrixWorld(true);
          burst.start = seconds;
          burst.width = width; burst.height = height;
          burst.impact = {
            u,
            y: hit.y - bottom,
            inwardSpeed: Math.abs(dx * nx + dz * nz) / length * STOREFRONT.shotShardSpeed,
            lateralSpeed: (dx * nz - dz * nx) / length * STOREFRONT.shotShardSpeed,
          };
        }
        return hit;
      }
      return null;
    },
    update(x: number, z: number, reach: number, daylight: number, seconds: number, clouds: number) {
      towerDetails.update(seconds);
      shopStreet.update(x, z, seconds);
      interior.glow.value = daylight * SHOP_INTERIOR.dayGlow + (1 - daylight) * SHOP_INTERIOR.nightGlow;
      const signDetail = detailMats.get('sign');
      if (signDetail instanceof THREE.MeshStandardMaterial) signDetail.emissiveIntensity = signGlow(daylight);
      for (const burst of glassBursts) burst.update(seconds - burst.start, burst.impact, burst.width, burst.height);
      paneDay.value = daylight;
      paneSeconds.value = seconds;
      const glow = (1 - daylight) * BUILDINGS.litNightIntensity + daylight * BUILDINGS.litDayIntensity;
      for (const material of litMaterials) material.emissiveIntensity = glow;
      const ends = detailEnds(reach);
      fade.follow(x, z);
      fade.setEnds(ends.facade, ends.rooms);
      if (towerMaterial) {
        const day = towerMaterial.uniforms.uDaylight;
        if (day) day.value = daylight;
        const clock = towerMaterial.uniforms.uTowerSeconds;
        const cover = towerMaterial.uniforms.uTowerClouds;
        if (clock) clock.value = seconds;
        if (cover) cover.value = clouds;
      }
      const uploaded = fade.extent.high;
      if (uploaded.x === lastFacade && uploaded.y === lastRooms && (x - lastX) ** 2 + (z - lastZ) ** 2 < BUILDINGS.refreshMetres ** 2) return;
      lastX = x; lastZ = z; lastFacade = uploaded.x; lastRooms = uploaded.y;
      close.length = 0;
      for (const building of detail) {
        const distance = Math.hypot(building.centreX - x, building.centreZ - z) - building.radius;
        if (detailUploaded(distance, uploaded.x)) close.push({ building, distance });
      }
      close.sort((a, b) => a.distance - b.distance);
      visible.length = 0;
      uploadedWindows.clear();
      for (const mesh of batches.values()) mesh.count = 0;
      const upload = (parts: readonly Piece[], lodClass: number): void => {
        for (const piece of parts) {
          const mesh = batches.get(piece.kind);
          if (!mesh || (piece.kind === 'crack' && brokenPanes.has(piece))) continue;
          mesh.geometry.getAttribute(LOD_CLASS_ATTRIBUTE).setX(mesh.count, lodClass);
          if (piece.kind === 'window') mesh.geometry.getAttribute(SHOP_INK).setX(mesh.count, glassLettering.get(piece) ?? 0);
          if (isPane(piece.kind)) mesh.geometry.getAttribute(ROOM_ACTIVITY_ATTRIBUTE).setX(mesh.count, Number(occupiedPanes.has(piece)));
          if (isPane(piece.kind) || piece.kind === 'window') {
            mesh.geometry.getAttribute(PANE_BROKEN_ATTRIBUTE).setX(mesh.count, Number(brokenPanes.has(piece)));
          }
          if (isPane(piece.kind) || piece.kind === 'window' || piece.kind === 'crack') uploadedWindows.set(piece, mesh.count);
          set(mesh, mesh.count++, piece);
        }
      };
      let windows = 0;
      for (const { building, distance } of close.slice(0, BUILDINGS.maxDetailedBlocks)) {
        upload(building.pieces, 0);
        const rooms = windows < BUILDINGS.maxWindowBlocks && building.near.length > 0 && detailUploaded(distance, uploaded.y);
        visible.push({ building, rooms });
        if (rooms) {
          upload(building.near, 1);
          windows++;
        }
      }
      for (const mesh of batches.values()) {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        for (const attributeName of [LOD_CLASS_ATTRIBUTE, ROOM_ACTIVITY_ATTRIBUTE, PANE_BROKEN_ATTRIBUTE, SHOP_INK]) {
          const attribute = mesh.geometry.getAttribute(attributeName);
          if (!(attribute instanceof THREE.InstancedBufferAttribute)) continue;
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, mesh.count);
          attribute.needsUpdate = true;
        }
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}
