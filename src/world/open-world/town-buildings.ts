import * as THREE from 'three';
import { lerp } from '../../../sim/math.ts';
import { STOREFRONT } from '../../../sim/world/storefront.ts';
import { nearestRoad, roadSample } from '../../../sim/world/roads.ts';
import type { Block, BlockKind, World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { buildSkyline, stack, towerFacadeStyle, TOWER_FACADES, type SkylinePlan } from '../skyline.ts';
import { createLodFade, LOD_CLASS_ATTRIBUTE } from '../../render/lod-fade.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { surfaceMaps } from '../surfaces.ts';
import { buildHomeInterior } from './home-interiors.ts';
import { shopSigns } from './town-signs.ts';
import { MASONRY_TILE, townMasonry } from './town-masonry.ts';
import { facadeWearTexture, type FacadeWear } from './town-facade-wear.ts';
import type { BalconyDoor } from './coastal-people.ts';
import { balconyProps, windowRoom } from './town-rooms.ts';
import { roofline, type RooflineBlock } from './town-roofline.ts';
import { facadeCharacter, windowPlan, windowSurround, WINDOW_PLAN, WINDOW_REVEAL } from './town-window-plan.ts';
import { coastalHomeByForm, coastalRoof, entrance, porch, rainGutter, roofGeometry, storefrontCanopy, timberEaves, type AddPart, type ArchitecturePart as Piece, type MaterialKey } from './town-architecture.ts';

export const BUILDINGS = {
  paneFootprint: [0.18, 0.54],
  litRoughness: [0.25, 0.56],
  glassRoughness: [0.23, 0.53],
  minPaneEnergy: 0.38,
  shopSign: { width: 5.6, spanShare: 0.36, height: 1.12, depth: 0.23, lift: 0.63, frame: 0.085, parapet: 0.2, housing: 0x4e4b43 },
  pier: { spacing: 3, width: 0.54, reach: 0.31, baseHeight: 0.88, plinthWidth: 0.77, plinthReach: 0.43, corniceClearance: 0.24 },
  studioHeight: 3.25,
  podium: 14,
  broadReach: 180,
  refreshMetres: 19,
  bayWidth: 5.2,
  maxBays: 10,
  punchedBay: 3.5,
  maxPunchedBays: 14,
  maxFloors: 5,
  windowShare: 0.65,
  balconyDepths: [1.35, 1.76, 2.11],
  balconySection: [0.12, 0.37, 0.68],
  balconyPaint: [0x807c6d, 0x505762, 0x7d5d46],
  balconyDoor: [0x323732, 0x444b49],
  balconyDoorHeight: 2.08,
  balconyShare: 0.26,
  railHeight: 1.04,
  recessDepth: 0.19,
  warehouseRoof: 2.5,
  cafeRoof: [1.38, 0.43, 0.58],
  cafeRoofTints: [0x66736a, 0x795a4c],
  dock: { curtain: [0xb4bab5, 0x899799, 0xa7a391], rollPitch: 0.43, rolls: 8, joint: 0x656d6b,
    railWidth: 0.16, railOutset: 0.27, widthShare: 0.74, bumperInset: 0.37, bumperSize: [0.28, 0.42, 0.22],
    rubber: 0x343533, kickHeight: 0.23, foot: 0.4, crown: 4.3, face: 0.18 },
  warehouseBays: 5,
  maxDetailedBlocks: 42,
  maxWindowBlocks: 14,
  windowReach: 78,
  windowReachShare: 0.82,
  detailFadeMetres: 30,
  walls: {
    house: [0xead9c3, 0xc3d3ca, 0xf2e4cc],
    shop: [0xd9b8a0, 0xe4dcc8, 0xb2c9bf],
    cafe: [0xd7ddd2, 0xe1d0b1],
    office: [0xb4bec4, 0xd4cab8, 0xa8b6be],
    tower: [0xc6c8be, 0x9faab6, 0xc2b7ac],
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
  graffitiShare: 0.21,
  graffitiOutset: 0.018,
  graffitiHeight: 0.87,
  graffitiWidth: 2.6,
  graffitiY: 0.88,
  graffitiSideShare: 0.29,
  storeMarkSideShare: -0.27,
  crackSize: [0.55, 0.5],
  crackOffset: [-0.17, -0.22, 0.111],
  decal: { mark: { opacity: 0.72, fade: [20, 39] }, crack: { opacity: 0.85, fade: [13, 26] } },
  paneWidthRange: [0.93, 1.05],
  paneHeightRange: [0.9, 1.06],
  paneVerticalVariation: 0.19,
  officeServiceEvery: [6, 8, 5, 7],
  officeBaysPerSuite: [2, 3, 2, 4],
  officeFloorOn: 0.56,
  officeSuiteOn: 0.47,
  officePanelTints: [0x8c8980, 0x687276, 0x9c9b90, 0x4f5c5e],
  officeFrameTints: [0x655d51, 0x899090, 0x585c59, 0x4e5d61],
  asphalt: 0x4b4c52,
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
} as const;

interface BuildingDetail {
  readonly centreX: number; readonly centreZ: number; readonly radius: number;
  readonly pieces: readonly Piece[];
  readonly near: readonly Piece[];
}
type Pieces = Record<MaterialKey, Piece[]>;
const empty = (): Pieces => ({ wall: [], stucco: [], brick: [], sign: [], metal: [], glass: [], lit: [], roof: [], 'hip-roof': [], 'shed-roof': [], window: [], paving: [], crack: [], mark: [] });

const palette = (kind: Exclude<BlockKind, 'roadside'>, tone: number): number => {
  const colours = BUILDINGS.walls[kind];
  return colours[Math.min(colours.length - 1, Math.floor(tone * colours.length))] ?? colours[0];
};

function facingRoad(world: World, x: number, z: number): number {
  const hit = nearestRoad(world.index, x, z, BUILDINGS.broadReach);
  if (!hit) return 0;
  const target = roadSample(hit.road, hit.index);
  const dx = target.x - x, dz = target.z - z;
  return Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) * Math.PI / 2 : (dz < 0 ? Math.PI : 0);
}

function facade(
  out: Piece[], near: Piece[], balconies: BalconyDoor[], block: Block, x: number, z: number, yaw: number, appliedHeight: number,
  span: number, depth: number, face: 'front' | 'rear' | 'side', tone: number, entryWidth: number, form: number, homeEntry: number | undefined,
  wallTint: number,
): void {
  const front = face === 'front';
  const sine = Math.sin(yaw), cosine = Math.cos(yaw);
  const facadeParts = (parts: Piece[]): AddPart => (kind, u, y, outset, size, tint, pitch = 0) => {
    const v = depth / 2 + outset;
    parts.push({ kind, x: x + u * cosine + v * sine, y, z: z - u * sine + v * cosine, yaw, size, tint, pitch });
  };
  const add = facadeParts(out), addNear = facadeParts(near);
  const [stone, rail, fascia] = BUILDINGS.trim;
  const hood = BUILDINGS.hoods[Math.floor(tone * BUILDINGS.hoods.length)] ?? BUILDINGS.hoods[0];
  const lit = (): number => BUILDINGS.litWindow[Math.floor(tone * BUILDINGS.litWindow.length)] ?? BUILDINGS.litWindow[0];
  const { kind } = block;
  const random = seededRandom(Math.round(tone * 0x7fffffff) ^ Math.round(yaw * 524287));
  const home = kind === 'house' ? coastalHomeByForm(form) : null;
  const revealTint = new THREE.Color(wallTint).multiplyScalar(WINDOW_REVEAL.shade).getHex();
  add('wall', 0, appliedHeight - 0.12, 0.11, [span + 0.3, 0.32, 0.38], stone);
  const band = (y: number, outset: number, thickness: number, depth: number, tint: number): void => {
    if (entryWidth === 0 || y > STOREFRONT.height) {
      add('wall', 0, y, outset, [span, thickness, depth], tint);
      return;
    }
    const width = (span - entryWidth) / 2;
    for (const side of [-1, 1]) add('wall', side * (entryWidth + width) / 2, y, outset, [width, thickness, depth], tint);
  };
  if (front && home) timberEaves(add, home, span, appliedHeight);
  if (!home || !front) band(0.32, 0.09, 0.64, 0.24, fascia);
  if ((entryWidth > 0 || (!front && (kind === 'warehouse' || kind === 'tower' || kind === 'office') && random() < BUILDINGS.graffitiShare)) && span > BUILDINGS.bayWidth) {
    const tagU = span * (entryWidth > 0 ? BUILDINGS.storeMarkSideShare : BUILDINGS.graffitiSideShare);
    addNear('mark', tagU, BUILDINGS.graffitiY, BUILDINGS.graffitiOutset, [BUILDINGS.graffitiWidth, BUILDINGS.graffitiHeight, 1], 0xffffff);
  }
  if (kind === 'warehouse') {
    const bays = front ? Math.min(BUILDINGS.warehouseBays, Math.max(2, Math.round(span / (6.4 + form * 1.4)))) : 0;
    add('metal', 0, appliedHeight * 0.61, 0.09, [span, 0.24, 0.23], fascia);
    for (let i = 0; i < bays; i++) {
      const gap = span / (bays + 1), u = -span / 2 + (i + 1) * gap, wide = gap * BUILDINGS.dock.widthShare;
      const dock = BUILDINGS.dock, high = dock.crown - dock.foot;
      const paint = dock.curtain[(i + form) % dock.curtain.length] ?? dock.curtain[0];
      add('metal', u, dock.foot + high / 2, dock.face, [wide, high, dock.face], paint);
      add('wall', u, 0.2, 0.85, [wide + 0.72, 0.4, 1.7], stone);
      for (let panel = 1; panel <= dock.rolls; panel++) {
        add('metal', u, dock.foot + panel * dock.rollPitch, dock.railOutset, [wide, 0.046, 0.046], dock.joint);
      }
      add('metal', u, dock.foot + dock.kickHeight / 2, dock.railOutset, [wide, dock.kickHeight, dock.railWidth], rail);
      for (const side of [-1, 1]) {
        add('metal', u + side * wide / 2, dock.foot + high / 2, dock.railOutset, [dock.railWidth, high, dock.railWidth], rail);
        addNear('metal', u + side * wide * dock.bumperInset, 0.24, 1.73, dock.bumperSize, dock.rubber);
      }
      add('metal', u, 4.5, 0.8, [wide + 0.5, 0.16, 1.6], rail);
      add(i % 2 === 0 ? 'lit' : 'glass', u, appliedHeight * 0.73, 0.14, [wide, 0.9, 0.12], i % 2 === 0 ? lit() : BUILDINGS.windowDark);
    }
    return;
  }
  if (face === 'rear' && home) {
    const { rearGlazingShare, rearGlassHeight, rearGlassSill, rearBackset, rearFrame, rearFrameDepth, rearBalconySize } = BUILDINGS;
    const width = Math.min(BUILDINGS.bayWidth, span * rearGlazingShare);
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
    return;
  }
  if (!front && (kind === 'shop' || kind === 'house')) {
    add('glass', 0, appliedHeight * 0.53, 0.05, [span * 0.18, 1.18, 0.08], BUILDINGS.windowDark);
    return;
  }
  const suites = seededRandom(Math.round(tone * 0x5ffebc21));
  const serviceEvery = BUILDINGS.officeServiceEvery[form] ?? BUILDINGS.officeServiceEvery[0];
  const baysPerSuite = BUILDINGS.officeBaysPerSuite[form] ?? BUILDINGS.officeBaysPerSuite[0];
  const character = facadeCharacter(kind, tone);
  const punched = character === 'punched';
  const profile = character === 'curtain' ? TOWER_FACADES[form] : undefined;
  const bayTarget = profile?.podiumBay ?? (punched ? BUILDINGS.punchedBay : BUILDINGS.bayWidth * (0.82 + form * 0.14));
  const bays = Math.max(2, Math.min(punched ? BUILDINGS.maxPunchedBays : BUILDINGS.maxBays, Math.round(span / bayTarget)));
  const floors = Math.max(1, Math.min(BUILDINGS.maxFloors, Math.floor(appliedHeight / BUILDINGS.studioHeight)));
  const bay = span / bays;
  const floorHeight = appliedHeight / floors;
  if ((kind === 'office' || kind === 'tower') && face !== 'rear') {
    const pier = BUILDINGS.pier, height = appliedHeight - pier.corniceClearance;
    for (let joint = 0; joint <= bays; joint++) {
      if (joint !== 0 && joint !== bays && (joint + form) % pier.spacing !== 0) continue;
      const u = (joint / bays - 0.5) * (span - pier.plinthWidth);
      if (entryWidth > 0 && Math.abs(u) <= (entryWidth + pier.plinthWidth) / 2) continue;
      add('wall', u, height / 2, pier.reach / 2, [pier.width, height, pier.reach], stone);
      add('wall', u, pier.baseHeight / 2, pier.plinthReach / 2, [pier.plinthWidth, pier.baseHeight, pier.plinthReach], fascia);
    }
  }
  let signBottom = Infinity, signReach = 0;
  if (front && kind === 'shop') {
    const sign = BUILDINGS.shopSign, width = Math.min(span * sign.spanShare, sign.width);
    const frameHeight = sign.height + sign.frame;
    const level = Math.min(floorHeight + sign.lift, appliedHeight - sign.parapet - frameHeight / 2);
    signBottom = level - frameHeight / 2;
    signReach = (width + sign.frame) / 2;
    add('metal', 0, level, sign.depth / 2, [width + sign.frame, frameHeight, sign.depth], sign.housing);
    add('sign', 0, level, sign.depth + sign.frame / 2, [width, sign.height, 1], 0xffffff);
  }
  const entryColumn = Math.floor(bays / 2);
  const bayCentre = (column: number): number => -span / 2 + bay * (column + 0.5);
  const glazed = windowPlan(character, face, floors, bays, (tone * 7919 + Math.abs(yaw) * 0.618) % 1);
  for (let floor = 0; floor < floors; floor++) {
    if (home && front && floor === 0) continue;
    const base = floor * floorHeight;
    const occupiedFloor = suites() < BUILDINGS.officeFloorOn;
    let occupiedSuite = false;
    const retail = floor === 0 && (kind === 'cafe' || (front && (kind === 'shop' || kind === 'tower')));
    if (front) band(base + 0.36, BUILDINGS.recessDepth, 0.17, 0.39, stone);
    for (let column = 0; column < bays; column++) {
      const u = bayCentre(column);
      if (column % baysPerSuite === 0) occupiedSuite = suites() < BUILDINGS.officeSuiteOn;
      const serviceBay = profile && floor > 0 && (column + Math.floor(tone * serviceEvery)) % serviceEvery === 0;
      if (entryWidth > 0 && floor < 2 && Math.abs(u) < (bay + entryWidth) / 2) continue;
      const variant = Math.floor(random() * 10_000);
      const occupancy = random(), heightVariation = random(), widthVariation = random();
      const w = bay * (retail ? 0.86 : profile?.podiumWidth ?? (punched ? WINDOW_PLAN.punchedWidth : BUILDINGS.windowShare)) * lerp(...BUILDINGS.paneWidthRange, widthVariation);
      const h = floorHeight * (retail ? 0.7 : profile?.podiumHeight ?? (punched ? WINDOW_PLAN.punchedHeight : 0.51)) * lerp(...BUILDINGS.paneHeightRange, heightVariation);
      const y = base + floorHeight * 0.5 + (heightVariation - 0.5) * BUILDINGS.paneVerticalVariation;
      const doorway = front && floor === 0 && column === entryColumn && (home !== null || retail || kind === 'office');
      const shopLit = occupancy < BUILDINGS.retailLightShare;
      if (retail && (front || (kind === 'cafe' && face === 'rear'))) storefrontCanopy(add, u, bay, floorHeight, column === entryColumn ? fascia : hood, rail, shopLit, (kind === 'cafe' || kind === 'shop') && (form % 2 === 1), signBottom);
      if (doorway) {
        entrance(add, u, base, home ? 1.1 : Math.min(w * 0.7, 2.3), home?.door ?? hood, home?.trim ?? stone, !home);
        continue;
      }
      if (!retail && !glazed(floor, column)) continue;
      const balcony = front && floor > 0 && (kind === 'house' || kind === 'shop' || (kind === 'tower' && floor <= 2))
        && (column + Math.floor(tone * 7)) % 3 !== 0
        && !(kind === 'shop' && floor === 1 && Math.abs(u) < signReach + (w + 0.94) / 2);
      const resident = balcony && (kind === 'house' || kind === 'shop') && floor === 1 && w > 2.15
        && occupancy < BUILDINGS.balconyShare;
      if (serviceBay) {
        const panel = BUILDINGS.officePanelTints[form] ?? fascia;
        add('metal', u, y, 0.098, [w, h, 0.15], panel);
        add('wall', u, y - h / 2, 0.18, [w + 0.22, 0.15, 0.38], stone);
        continue;
      }
      const warm = retail ? shopLit : profile ? occupiedFloor && occupiedSuite : occupancy < BUILDINGS.occupiedShare;
      const paneTint = warm ? BUILDINGS.litWindow[variant % BUILDINGS.litWindow.length] : BUILDINGS.darkGlass[variant % BUILDINGS.darkGlass.length];
      if (!resident) add(warm ? 'lit' : 'glass', u, y, 0.065, [w, h, 0.08], paneTint ?? BUILDINGS.windowDark);
      const surround = resident || retail ? [] : windowSurround(character, w, h);
      for (const piece of surround) addNear('wall', u + piece.u, y + piece.y, piece.outset, piece.size, revealTint);
      add('wall', u, y - h / 2, 0.22, [w + 0.26, 0.16, 0.47], stone);
      if (front && !resident) {
        const trimPane = kind === 'office' ? addNear : add;
        const frame = profile ? BUILDINGS.officeFrameTints[form] ?? rail : rail;
        if (retail || variant % 3 !== 0) trimPane('metal', u + (profile ? 0 : (variant % 3 - 1) * w * 0.19), y, 0.15, [0.084, h, 0.12], frame);
        if (!retail && variant % 4 === 0) trimPane('metal', u, y + h * 0.26, 0.138, [w, 0.083, 0.08], rail);
        if (kind !== 'office' && surround.length === 0) add('wall', u, y + h / 2, 0.15, [w + 0.26, 0.13, 0.34], fascia);
      }
      if (!resident && front && home?.shutters && !retail && w > 1.65) for (const side of [-1, 1]) {
        const shutter = u + side * (w / 2 + (surround.length > 0 ? WINDOW_REVEAL.jamb : 0) + 0.24);
        add('metal', shutter, y, 0.13, [0.42, h, 0.103], home.door);
        for (let slat = -2; slat <= 2; slat++) add('metal', shutter, y + slat * h * 0.16, 0.196, [0.34, 0.067, 0.042], home.trim);
      }

      if (front && floor === 0 && w > 1.5 && ((home && column % 2 === 0) || (retail && column % 3 !== 1))) {
        windowRoom(addNear, { x: u, y, width: w, height: h, retail, variant, lit: warm });
      } else if ((!warm && floor < 2 && occupancy > 1 - BUILDINGS.cornerDamageShare)
        || (entryWidth > 0 && floor === 0 && column === 1)) {
        const [dx, dy, outset] = BUILDINGS.crackOffset;
        const [width, height] = BUILDINGS.crackSize;
        addNear('crack', u + w * dx, y + h * dy, outset, [w * width, h * height, 1], 0xffffff);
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
      add('metal', at, level, 0.06, [0.9, 0.55, 0.12], BUILDINGS.hvacTint);
      for (let slat = -1; slat <= 1; slat++) add('metal', at, level + slat * 0.15, 0.13, [0.82, 0.05, 0.06], rail);
    }
  }
  if (front && home) {
    porch(add, home, homeEntry ?? bayCentre(entryColumn), span, floorHeight, bay);
    rainGutter(add, span, appliedHeight, home.trim, tone < BUILDINGS.gutterSideSwitch ? -1 : 1);
  }
}

export function detailEnds(reach: number): { readonly facade: number; readonly rooms: number } {
  const middle = BUILDINGS.detailFadeMetres / 2;
  return { facade: reach + middle, rooms: Math.min(BUILDINGS.windowReach, reach * BUILDINGS.windowReachShare) + middle };
}

export function detailUploaded(edgeDistance: number, end: number): boolean {
  return edgeDistance < end + BUILDINGS.refreshMetres;
}

export function buildTownBuildings(world: World) {
  const group = new THREE.Group(), shell = empty(), detail: BuildingDetail[] = [], balconies: BalconyDoor[] = [];
  const plan: SkylinePlan = { boxes: [], streetBlocks: [], spires: [], billboards: [] };
  const random = seededRandom(world.map.seed + 7);
  for (const block of world.blocks) {
    const { kind, tone, minX, maxX, minZ, maxZ } = block;
    if (kind === 'garage' || kind === 'roadside' || block.streetBuilding) continue;
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2, w = maxX - minX, d = maxZ - minZ;
    const high = kind === 'tower' || kind === 'office';
    const height = high ? Math.min(BUILDINGS.podium, block.height) : block.height;
    const look = world.facades.get(block);
    const form = look?.form ?? towerFacadeStyle(x, z);
    const home = kind === 'house' ? coastalHomeByForm(form) : null;
    const tint = new THREE.Color(home?.walls ?? palette(kind, tone))
      .multiply(new THREE.Color(BUILDINGS.finishTints[look?.finish ?? 0] ?? BUILDINGS.finishTints[0])).getHex();
    const storefront = world.storefronts.get(block);
    const homePlan = world.homes.get(block);
    const face = storefront?.yaw ?? homePlan?.yaw ?? facingRoad(world, x, z);
    const rooms = homePlan && home ? buildHomeInterior(homePlan, home, form, tint) : null;
    const firedBrick = (kind === 'warehouse' || kind === 'shop') && (look?.finish ?? 0) % 2 === 1;
    const finish = firedBrick ? 'brick' : (kind === 'office' || kind === 'house' || kind === 'cafe') && (look?.finish ?? 0) % 2 === 0 ? 'stucco' : 'wall';
    if (rooms) {
      for (const piece of rooms.shell) shell[finish].push({ ...piece, kind: finish });
    } else if (storefront) {
      for (const part of storefront.wall) {
        const top = Math.min(part.maxY, height);
        shell[finish].push({
          kind: finish, x: (part.minX + part.maxX) / 2, y: (part.minY + top) / 2, z: (part.minZ + part.maxZ) / 2, yaw: 0,
          size: [part.maxX - part.minX, top - part.minY, part.maxZ - part.minZ], tint,
        });
      }
    } else {
      shell[finish].push({ kind: finish, x, y: height / 2, z, yaw: 0, size: [w, height, d], tint });
    }
    let reserved: RooflineBlock['reserved'];
    if (high && block.height > height) {
      const profile = TOWER_FACADES[form] ?? TOWER_FACADES[0];
      const footprint = profile.upperFootprint;
      const upper = stack(random, x, z, 0, block.height - height, w * footprint, d * footprint);
      const punched = facadeCharacter(kind, tone) === 'punched';
      const placed = upper.map((box) => ({
        ...box,
        x: x + (w - box.width) * profile.setbackOffset,
        z: z - (d - box.depth) * profile.setbackOffset,
        base: box.base + height,
        facadeForm: form,
        punched,
      }));
      plan.boxes.push(...placed);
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
      for (const part of roofline(roofRandom, { kind, x, z, width: w, depth: d, height, face, tint, reserved })) shell[part.kind].push(part);
    }
    if (kind === 'warehouse' || kind === 'shop') {
      const side = Math.abs(Math.sin(face)) > 0.5 ? w : d;
      shell.paving.push({ kind: 'paving', x: x + Math.sin(face) * (side / 2), y: 0.027, z: z + Math.cos(face) * (side / 2), yaw: face, size: [Math.abs(Math.sin(face)) > 0.5 ? d : w, 0.055, 4.8], tint: BUILDINGS.asphalt });
    }
    const pieces: Piece[] = [...(rooms?.front ?? [])], near: Piece[] = [...(rooms?.interior ?? [])];
    for (let quarter = 0; quarter < 4; quarter++) {
      const yaw = face + quarter * Math.PI / 2;
      const side = Math.abs(Math.sin(yaw)) > 0.5;
      const facadeFace = quarter === 0 ? 'front' : quarter === 2 ? 'rear' : 'side';
      facade(pieces, near, balconies, block, x, z, yaw, height, side ? d : w, side ? w : d, facadeFace, tone, quarter === 0 ? storefront?.width ?? 0 : 0, form, homePlan?.entry.x, tint);
    }
    detail.push({ centreX: x, centreZ: z, radius: Math.hypot(w, d) / 2, pieces, near });
  }
  const skyline = plan.boxes.length > 0 ? buildSkyline(plan) : null;
  if (skyline) group.add(skyline);
  const lit = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8eb, emissiveIntensity: 0.32, roughness: BUILDINGS.litRoughness[0], metalness: 0.22 });
  const paneDay = { value: 0 };
  lit.customProgramCacheKey = () => 'malibu-lit-window';
  lit.onBeforeCompile = (shader) => {
    shader.uniforms.uPaneDay = paneDay;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPaneUv;\nvarying vec3 vPaneCentre;\nvarying vec3 vPaneFacing;\nvarying float vPaneExtent;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPaneUv = uv;
vPaneExtent = 0.0;
vPaneFacing = normal;
vec4 paneCentre = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  paneCentre = instanceMatrix * paneCentre;
  vPaneFacing = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vPaneExtent = min(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
#endif
vPaneCentre = (modelMatrix * paneCentre).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vPaneUv;
varying vec3 vPaneCentre;
varying vec3 vPaneFacing;
varying float vPaneExtent;
uniform float uPaneDay;
float paneHash(vec3 p){ return fract(sin(dot(p, vec3(41.7, 87.6, 289.3))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float roomSeed = paneHash(vPaneCentre);
float roomStyle = paneHash(vPaneCentre + vec3(2.7, 8.2, 1.5));
vec2 edgeDistance = min(vPaneUv, 1.0 - vPaneUv);
float frameFade = smoothstep(0.0, 0.08, min(edgeDistance.x, edgeDistance.y));
vec2 paneFootprint = fwidth(vPaneUv);
float paneSoftening = smoothstep(${BUILDINGS.paneFootprint.join(', ')}, max(paneFootprint.x, paneFootprint.y));
float interiorShade = mix(0.57, 1.16, smoothstep(0.05, 0.93, vPaneUv.y));
if (roomStyle < 0.36) {
  float hem = mix(0.17, 0.83, roomSeed);
  float band = 0.87 + 0.13 * cos(vPaneUv.y * 46.0) * (1.0 - smoothstep(1.5, 3.14, paneFootprint.y * 46.0));
  interiorShade *= mix(1.0, band * 0.46, smoothstep(hem - 0.02, hem + 0.02, vPaneUv.y));
} else if (roomStyle < 0.72) {
  float gapFrom = mix(0.02, 0.39, roomSeed);
  float gapTo = mix(0.53, 0.98, roomSeed);
  float fabric = 1.0 - smoothstep(gapFrom - 0.02, gapFrom + 0.02, vPaneUv.x) * (1.0 - smoothstep(gapTo - 0.02, gapTo + 0.02, vPaneUv.x));
  float folds = 0.79 + 0.21 * cos(vPaneUv.x * 63.0) * (1.0 - smoothstep(1.5, 3.14, paneFootprint.x * 63.0));
  interiorShade *= mix(1.0, folds * 0.42, fabric);
} else {
  float hotspot = 1.0 - smoothstep(0.08, 0.86, distance(vPaneUv, vec2(mix(0.2, 0.79, roomSeed), 0.77)));
  interiorShade *= mix(0.53, 1.05, hotspot);
}
interiorShade = mix(interiorShade * mix(0.39, 1.0, frameFade), 0.74, paneSoftening) * mix(0.53, 1.19, roomSeed);
diffuseColor.rgb *= interiorShade;
float daylightPane = uPaneDay * smoothstep(0.65, 1.05, vPaneExtent);
float facing = abs(dot(normalize(cameraPosition - vPaneCentre), normalize(vPaneFacing)));
float skyShare = (1.0 - facing) * (1.0 - facing) * daylightPane;
vec3 skyGlass = mix(vec3(0.10, 0.14, 0.16), vec3(0.24, 0.31, 0.34), vPaneUv.y);
diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.55, daylightPane), skyGlass, skyShare);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${BUILDINGS.litRoughness[1]}, paneSoftening);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= interiorShade * diffuseColor.rgb * mix(1.0, ${BUILDINGS.minPaneEnergy}, paneSoftening);`);
  };
  const glass = new THREE.MeshStandardMaterial({ roughness: BUILDINGS.glassRoughness[0], metalness: 0.22, envMapIntensity: 1.4 });
  glass.customProgramCacheKey = () => 'malibu-architectural-glass';
  glass.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlassUv;\nvarying vec3 vGlassWorld;\nvarying vec3 vGlassNormal;\nvarying vec3 vGlassCentre;\nvarying vec2 vPaneMetres;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vGlassUv = uv;
vec4 glassPos = vec4(transformed, 1.0);
vec3 glassNorm = objectNormal;
vPaneMetres = vec2(1.0);
vec4 glassCentre = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  glassPos = instanceMatrix * glassPos;
  glassCentre = instanceMatrix * glassCentre;
  glassNorm = mat3(instanceMatrix) * glassNorm;
  vPaneMetres = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
#endif
vGlassWorld = (modelMatrix * glassPos).xyz;
vGlassCentre = (modelMatrix * glassCentre).xyz;
vGlassNormal = normalize(mat3(modelMatrix) * glassNorm);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlassUv;\nvarying vec3 vGlassWorld;\nvarying vec3 vGlassNormal;\nvarying vec3 vGlassCentre;\nvarying vec2 vPaneMetres;')
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 glassView = normalize(cameraPosition - vGlassWorld);
float fresnel = pow(max(1.0 - abs(dot(normalize(vGlassNormal), glassView)), 0.0), 2.4);
vec2 edgeDistance = min(vGlassUv, 1.0 - vGlassUv);
vec2 glassFootprint = fwidth(vGlassUv);
float glassSoftening = smoothstep(${BUILDINGS.paneFootprint.join(', ')}, max(glassFootprint.x, glassFootprint.y));
float frameEdge = smoothstep(0.0, 0.08, min(edgeDistance.x, edgeDistance.y));
vec3 skyTint = mix(vec3(0.14, 0.22, 0.28), vec3(0.42, 0.54, 0.64), smoothstep(0.1, 0.95, vGlassUv.y));
vec3 paneTone = mix(diffuseColor.rgb * 0.7, skyTint, 0.2 + 0.52 * fresnel);
float shadeStyle = fract(sin(dot(vGlassCentre, vec3(14.1, 57.3, 83.7))) * 12515.3);
float treatment = fract(shadeStyle * 8.31);
float reveal = smoothstep(0.85, 1.5, min(vPaneMetres.x, vPaneMetres.y)) * (1.0 - fresnel) * (1.0 - glassSoftening);
if (reveal > 0.0 && abs(vGlassNormal.y) < 0.5) {
  vec3 paneRight = normalize(cross(vec3(0.0, 1.0, 0.0), vGlassNormal));
  vec2 acrossPane = vec2(dot(glassView, paneRight), glassView.y);
  vec2 rearUv = vGlassUv - acrossPane * (mix(0.65, 1.35, treatment) / max(dot(glassView, vGlassNormal), 0.15)) / max(vPaneMetres, vec2(0.1));
  vec2 feather = max(glassFootprint * 1.5, vec2(0.009));
  vec2 backWall = smoothstep(-feather, feather, rearUv) * (1.0 - smoothstep(1.0-feather, 1.0+feather, rearUv));
  vec3 jamb = mix(vec3(0.13, 0.112, 0.09), vec3(0.24, 0.23, 0.20), smoothstep(0.08, 0.88, rearUv.y));
  vec3 inside = mix(jamb, vec3(0.105, 0.122, 0.13) * mix(0.8, 1.3, treatment), backWall.x * backWall.y);
  paneTone = mix(paneTone, inside, reveal * 0.55);
}
if (shadeStyle < 0.36) {
  float bottomBar = mix(0.22, 0.83, treatment);
  float hem = max(0.025, 0.5 * glassFootprint.y);
  float shade = smoothstep(bottomBar - hem, bottomBar + hem, vGlassUv.y);
  float slats = 0.88 + 0.12 * cos(vGlassUv.y * 43.0) * (1.0 - smoothstep(1.5, 3.14, glassFootprint.y * 43.0));
  paneTone = mix(paneTone, vec3(0.19, 0.185, 0.16) * slats, shade * (0.67 - fresnel * 0.37));
} else if (shadeStyle < 0.58) {
  float curtain = 1.0 - smoothstep(0.03, 0.07, min(abs(vGlassUv.x - treatment * 0.34), abs(1.0 - vGlassUv.x)));
  paneTone = mix(paneTone, vec3(0.27, 0.25, 0.22), curtain * 0.46);
}
diffuseColor.rgb = mix(paneTone * mix(0.45, 1.0, frameEdge), skyTint * 0.72, glassSoftening);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${BUILDINGS.glassRoughness[1]}, glassSoftening);`);
  };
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
  const overlays: THREE.Object3D[] = [];
  const mats: Record<MaterialKey, THREE.Material> = {
    sign: shopSigns(),
    wall: townMasonry(),
    stucco: townMasonry(MASONRY_TILE.stucco, 'stucco'),
    brick: townMasonry(MASONRY_TILE.brick, 'brick'),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.42 }),
    glass,
    lit,
    roof: roofing, 'hip-roof': roofing, 'shed-roof': roofing,
    window: new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.26, depthWrite: false, roughness: 0.16, metalness: 0.28 }),
    crack: makeDecal('crack'), mark: makeDecal('mark'),
    paving: new THREE.MeshStandardMaterial({ ...surfaceMaps('sidewalk'), roughness: 0.88 }),
  };
  const box = new THREE.BoxGeometry(), decal = new THREE.PlaneGeometry();
  const roofs = { roof: roofGeometry('roof'), 'hip-roof': roofGeometry('hip-roof'), 'shed-roof': roofGeometry('shed-roof') };
  const mat = new THREE.Matrix4(), point = new THREE.Vector3(), scale = new THREE.Vector3();
  const orientation = new THREE.Euler(0, 0, 0, 'YXZ'), turn = new THREE.Quaternion(), tint = new THREE.Color();
  const fade = createLodFade(BUILDINGS.detailFadeMetres, 0);
  const fading = (source: THREE.Material): THREE.Material => {
    const material = source.clone();
    material.onBeforeCompile = source.onBeforeCompile;
    material.customProgramCacheKey = source.customProgramCacheKey;
    return fade.apply(material, 'near', true);
  };
  const detailMats = new Map<MaterialKey, THREE.Material>();
  const make = (kind: MaterialKey, count: number, distant: boolean): THREE.InstancedMesh => {
    const isDecal = kind === 'crack' || kind === 'mark';
    const shared = kind === 'roof' || kind === 'hip-roof' || kind === 'shed-roof' ? roofs[kind] : isDecal || kind === 'sign' ? decal : box;
    const geometry = distant ? shared : shared.clone();
    let material = mats[kind];
    if (!distant) {
      material = detailMats.get(kind) ?? fading(material);
      detailMats.set(kind, material);
      geometry.setAttribute(LOD_CLASS_ATTRIBUTE, new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
    }
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = `Town ${distant ? 'shell' : 'detail'} ${kind}`;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = !isDecal && distant && (kind === 'wall' || kind === 'stucco' || kind === 'brick' || kind === 'metal' || geometry !== box);
    if (isDecal) {
      overlays.push(mesh);
      mesh.layers.set(UNREFLECTED_LAYER);
    }
    if (!distant) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    }
    group.add(mesh);
    return mesh;
  };
  const set = (mesh: THREE.InstancedMesh, index: number, piece: Piece): void => {
    mesh.setMatrixAt(index, mat.compose(point.set(piece.x, piece.y, piece.z), turn.setFromEuler(orientation.set(piece.pitch ?? 0, piece.yaw, 0)), scale.set(...piece.size)));
    mesh.setColorAt(index, tint.setHex(piece.tint));
  };
  const keys = Object.keys(shell) as MaterialKey[];
  const batches = new Map<MaterialKey, THREE.InstancedMesh>();
  for (const key of keys) {
    const pieces = shell[key];
    if (pieces.length > 0) {
      const mesh = make(key, pieces.length, true);
      pieces.forEach((piece, index) => set(mesh, index, piece));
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
  return {
    group, overlays, balconies,
    update(x: number, z: number, reach: number, daylight: number) {
      paneDay.value = daylight;
      const glow = (1 - daylight) * BUILDINGS.litNightIntensity + daylight * BUILDINGS.litDayIntensity;
      for (const material of litMaterials) material.emissiveIntensity = glow;
      const ends = detailEnds(reach);
      fade.follow(x, z);
      fade.setEnds(ends.facade, ends.rooms);
      if (towerMaterial) {
        const day = towerMaterial.uniforms.uDaylight;
        if (day) day.value = daylight;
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
      for (const mesh of batches.values()) mesh.count = 0;
      const upload = (parts: readonly Piece[], lodClass: number): void => {
        for (const piece of parts) {
          const mesh = batches.get(piece.kind);
          if (!mesh) continue;
          mesh.geometry.getAttribute(LOD_CLASS_ATTRIBUTE).setX(mesh.count, lodClass);
          set(mesh, mesh.count++, piece);
        }
      };
      let windows = 0;
      for (const { building, distance } of close.slice(0, BUILDINGS.maxDetailedBlocks)) {
        upload(building.pieces, 0);
        if (windows < BUILDINGS.maxWindowBlocks && building.near.length && detailUploaded(distance, uploaded.y)) {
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
        const lodClass = mesh.geometry.getAttribute(LOD_CLASS_ATTRIBUTE);
        if (lodClass instanceof THREE.InstancedBufferAttribute) {
          lodClass.clearUpdateRanges();
          lodClass.addUpdateRange(0, mesh.count);
          lodClass.needsUpdate = true;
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
