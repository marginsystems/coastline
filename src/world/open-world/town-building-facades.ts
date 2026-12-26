import * as THREE from 'three';
import {
  buildingFaces,
  buildingFrontage,
  cutsStorefrontEntry,
  FACADE,
  facadeCharacter,
  facadeRandom,
  facadeTrim,
  facadeWindowDimensions,
  facadeWindowGrid,
  facadeWindowVariation,
  loadingBays,
  TOWER_FACADES,
} from '../../../sim/world/building-facade.ts';
import type { ShopUnit } from '../../../sim/world/shopfronts.ts';
import type { Block, World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { dockHardware } from './dock-hardware.ts';
import { drawHomeWindow, homeBands, HOME_WALLS, homeRearBalcony, homeRearWindows, homeRoomWindows, homeStoreys, type HomeWindow, homeUpperWindows } from './home-walls.ts';
import { louvreBank, solarShade, wallFittings } from './facade-fittings.ts';
import { shopfrontPieces } from './shopfront-pieces.ts';
import {
  coastalHomeByForm,
  entrance,
  rainGutter,
  timberEaves,
  type AddPart,
  type ArchitecturePart as Piece,
  type MaterialKey,
} from './town-architecture.ts';
import {
  hasCarvedLobby,
  lobbyDoorWidthFor,
  openEntranceFrame,
  overlapsOfficeWindow,
  quarterOpeningsFor,
  type VitrineGlassRegistry,
} from './town-commercial-shell.ts';
import { balconyProps, windowRoom } from './town-rooms.ts';
import { WAREHOUSE_FRONT, warehouseFlank, warehouseFront } from './warehouse-front.ts';
import { upperRibbon, windowPlan, windowSurround, WINDOW_PLAN, WINDOW_REVEAL } from './town-window-plan.ts';

export const BUILDINGS = {
  refreshMetres: 19,
  windowShare: 0.65,
  plannedWallHeight: 6.5,
  muralMargin: 0.45,
  muralCentre: 2.55,
  lowWall: { every: 8.5, size: [2.6, 0.95], at: 0.69 },
  balconyDepths: [1.35, 1.76, 2.11],
  balconySection: [0.12, 0.37, 0.68],
  balconyPaint: [0x807c6d, 0x505762, 0x7d5d46],
  balconyDoor: [0x323732, 0x444b49],
  balconyDoorHeight: 2.08,
  balconyShare: 0.26,
  signRoom: 0.62,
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
  litNightIntensity: 0.9,
  litDayIntensity: 0.14,
  facadeShardSeeds: [117, 531, 723],
  facadeShardCount: 26,
  facadeShardClearance: 0.012,
  facadePaneWallGap: 0.22,
} as const;

export const isPane = (kind: MaterialKey): boolean => kind === 'lit' || kind === 'glass' || kind === 'interior';
export const isFrame = ({ kind }: Piece): boolean => kind === 'timber' || kind === 'wall' || kind === 'metal' || kind === 'stucco' || kind === 'brick';

export function isWallBackedPane(piece: Piece, block: Block): boolean {
  if (!(isPane(piece.kind) || piece.kind === 'window') || piece.pitch) return false;
  const nx = Math.sin(piece.yaw), nz = Math.cos(piece.yaw);
  const edge = Math.abs(nx) > 0.5 ? (nx > 0 ? block.maxX : block.minX) : (nz > 0 ? block.maxZ : block.minZ);
  const position = Math.abs(nx) > 0.5 ? piece.x : piece.z;
  return Math.abs(position - edge) < BUILDINGS.facadePaneWallGap;
}

export function facade(
  out: Piece[], near: Piece[], windowParts: Map<Piece, Piece>, vitrineGlass: VitrineGlassRegistry, world: World, block: Block, frontage: ReturnType<typeof buildingFrontage>,
  side: ReturnType<typeof buildingFaces>[number], quarter: number, wallTint: number, units: readonly ShopUnit[] | null,
  signs: readonly number[] = [],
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
  const openings = quarterOpeningsFor(world, block, quarter);
  const trims = facadeTrim(block, side, appliedHeight, form, openings);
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
  const muralSpot = pickMuralBay();
  const muralTop = muralSpot ? BUILDINGS.muralCentre + muralSpot.width / 4.8 : 0;
  const crowdsCentre = muralSpot !== null && Math.abs(muralSpot.u) < (muralSpot.width + span * 0.18) / 2 + 0.3 && appliedHeight * 0.53 - 0.62 < muralTop;
  const muralBay = kind === 'shop' && crowdsCentre ? null : muralSpot;
  const placeMural = (): void => {
    if (!muralBay) return;
    const mw = muralBay.width;
    const mh = mw / 2.4;
    add('mural', muralBay.u, BUILDINGS.muralCentre, BUILDINGS.graffitiOutset, [mw, mh, 1], 0xffffff);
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
    add('metal', 0, appliedHeight * WAREHOUSE_FRONT.belt, 0.09, [span, 0.24, 0.23], fascia);
    if (!front) warehouseFlank(add, span, appliedHeight, form);
    if (front) warehouseFront(add, addNear, span, appliedHeight, form, lit(), openings ?? []);
    for (const [i, { u, width: wide }] of (front ? loadingBays(span, form) : []).entries()) {
      const dock = BUILDINGS.dock, high = dock.crown - dock.foot;
      const paint = dock.curtain[(i + form) % dock.curtain.length] ?? dock.curtain[0];
      const doorway = openings?.find(({ lo, hi }) => u > lo && u < hi);
      if (!doorway) {
        add('metal', u, dock.foot + high / 2, dock.face, [wide, high, dock.face], paint);
        for (let panel = 1; panel <= dock.rolls; panel++) {
          add('metal', u, dock.foot + panel * dock.rollPitch, dock.railOutset, [wide, 0.046, 0.046], dock.joint);
        }
        add('metal', u, dock.foot + dock.kickHeight / 2, dock.railOutset, [wide, dock.kickHeight, dock.railWidth], rail);
      }
      const jambs = doorway ? doorway.hi - doorway.lo + dock.railWidth : wide;
      for (const side of [-1, 1]) {
        add('metal', u + side * jambs / 2, dock.foot + high / 2, dock.railOutset, [dock.railWidth, high, dock.railWidth], rail);
        addNear('metal', u + side * wide * dock.bumperInset, 0.24, 1.73, dock.bumperSize, dock.rubber);
      }
      dockHardware(add, addNear, u, wide, i + form, i, doorway !== undefined);
      add('metal', u, 4.5, 0.8, [wide + 0.5, 0.16, 1.6], rail);
      add(i % 2 === 0 ? 'lit' : 'glass', u, appliedHeight * WAREHOUSE_FRONT.strip.at, 0.14, [wide, WAREHOUSE_FRONT.strip.height, 0.12], i % 2 === 0 ? lit() : BUILDINGS.windowDark);
    }
    return fittings.finish();
  }
  const place = (window: HomeWindow): void => {
    if (!home) return;
    const lamp = random() < BUILDINGS.occupiedShare, tints = lamp ? BUILDINGS.litWindow : BUILDINGS.darkGlass;
    drawHomeWindow(add, addNear, window, home, { lit: lamp, tint: tints[Math.floor(random() * tints.length)] ?? BUILDINGS.windowDark });
  };
  if (face === 'rear' && home) {
    const { rearGlazingShare, rearGlassHeight, rearGlassSill, rearBackset, rearFrame, rearFrameDepth } = BUILDINGS;
    const width = Math.min(FACADE.bayWidth, span * rearGlazingShare);
    const y = rearGlassSill + rearGlassHeight / 2;
    for (const lane of BUILDINGS.rearBays) {
      const u = span * lane;
      const isDoor = lane === 0;
      add(isDoor ? 'glass' : 'lit', u, y, rearBackset, [width, rearGlassHeight, rearFrame], isDoor ? BUILDINGS.windowDark : lit());
      add('wall', u, y - rearGlassHeight / 2, rearFrameDepth, [width + rearFrame, rearFrame, rearFrameDepth * 2], home.trim);
      add('metal', u, y, rearFrameDepth, [rearFrame, rearGlassHeight, rearFrameDepth], home.door);
    }
    const balcony = home.name !== 'cottage';
    homeBands(add, span, appliedHeight, stone);
    if (balcony) homeRearBalcony(add, addNear, span, appliedHeight, home, BUILDINGS.windowDark);
    homeRearWindows(span, appliedHeight, form, balcony).forEach(place);
    return fittings.finish();
  }
  if (!front && !units && kind === 'shop' && appliedHeight < BUILDINGS.plannedWallHeight) {
    const { every, size: [width, height], at } = BUILDINGS.lowWall, count = Math.max(1, Math.round(span / every)), y = appliedHeight * at;
    placeMural();
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.5) / count - 0.5) * span;
      if (muralBay && Math.abs(u - muralBay.u) < (muralBay.width + width) / 2 + BUILDINGS.muralMargin) continue;
      add('glass', u, y, 0.05, [width, height, 0.08], BUILDINGS.darkGlass[(i + form) % BUILDINGS.darkGlass.length] ?? BUILDINGS.windowDark);
      add('wall', u, y - height / 2, 0.14, [width + 0.26, 0.14, 0.28], stone);
      for (const piece of windowSurround('shopfront', width, height)) addNear('wall', u + piece.u, y + piece.y, piece.outset, piece.size, revealTint);
      addNear('metal', u, y, 0.12, [0.06, height, 0.08], rail);
    }
    return fittings.finish();
  }
  const plan = world.homes.get(block);
  if (!front && home && plan) {
    const rooms = homeRoomWindows(plan, quarter);
    homeBands(add, span, appliedHeight, stone);
    for (const window of [...rooms, ...homeUpperWindows(rooms, span, appliedHeight, form)]) place(window);
    if (rooms.length === 0) {
      fittings.panel(span * HOME_WALLS.meter);
      fittings.condenser(span * HOME_WALLS.condenser);
    }
    return fittings.finish();
  }
  const suites = seededRandom(Math.round(tone * 0x5ffebc21));
  const serviceEvery = BUILDINGS.officeServiceEvery[form] ?? BUILDINGS.officeServiceEvery[0];
  const baysPerSuite = BUILDINGS.officeBaysPerSuite[form] ?? BUILDINGS.officeBaysPerSuite[0];
  const character = facadeCharacter(kind, tone);
  const punched = character === 'punched';
  const profile = character === 'curtain' ? TOWER_FACADES[form] : undefined;
  const grid = facadeWindowGrid(span, appliedHeight, character, form), { bays, bay, bayCentre } = grid;
  const storeys = home ? homeStoreys(appliedHeight) : null;
  const floors = storeys ? storeys.upper + 1 : grid.floors, floorHeight = storeys?.height ?? grid.floorHeight;
  const entryColumn = Math.floor(bays / 2);
  const glazed = windowPlan(character, face, floors, bays, (tone * 7919 + Math.abs(yaw) * 0.618) % 1);
  const keepsMural = muralBay !== null && kind === 'shop';
  if (keepsMural) placeMural();
  else if (muralBay && !Array.from({ length: bays }, (_, c) => c).some((c) => (glazed(0, c) || (floorHeight < 3.6 && glazed(1, c))) && Math.abs(bayCentre(c) - muralBay.u) < muralBay.width / 2 + bay * 0.5 + 0.5)) {
    placeMural();
  }
  for (let floor = 0; floor < floors; floor++) {
    if (home && front && floor === 0) continue;
    const base = storeys?.base(floor) ?? floor * floorHeight;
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
      if (keepsMural && muralBay && Math.abs(u - muralBay.u) < (muralBay.width + w) / 2 + BUILDINGS.muralMargin
        && y - h / 2 < muralTop + BUILDINGS.muralMargin) continue;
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
      const signed = signs.some((at) => Math.abs(at - u) < w / 2 + BUILDINGS.signRoom);
      const balcony = front && !signed && floor > 0 && (kind === 'house' || kind === 'shop' || (kind === 'tower' && floor <= 2))
        && (column + Math.floor(tone * 7)) % 3 !== 0;
      const resident = balcony && (kind === 'house' || kind === 'shop') && floor === 1 && w > 2.15
        && occupancy < BUILDINGS.balconyShare;
      const openOfficeBay = front && floor > 0 && overlapsOfficeWindow(world, block, u, y, w, h);
      if (serviceBay && !openOfficeBay) {
        louvreBank(add, addNear, u, y, w, h, BUILDINGS.officePanelTints[form] ?? fascia, BUILDINGS.officeFrameTints[form] ?? rail);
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
      if (!balcony && !signed && floor > 0 && (kind === 'tower' || kind === 'office')) {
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
